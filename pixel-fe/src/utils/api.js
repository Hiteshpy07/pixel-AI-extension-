/**
 * Universal API Fetcher for Pixel AI
 * Resolves the backend base URL from:
 *   1. chrome.storage.local ("pixelApiBaseUrl" runtime override, when running as extension)
 *   2. localStorage ("pixelApiBaseUrl" runtime override, when running in web app)
 *   3. Build-time VITE_API_BASE_URL (or "http://localhost:5001" fallback)
 *
 * Inside Chrome Extension content scripts, requests proxy through background.js
 * to bypass Mixed Content / CORS restrictions on HTTPS pages.
 */

export const STORAGE_KEY_API_URL = "pixelApiBaseUrl";
export const DEFAULT_API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5001"
).replace(/\/+$/, "");

const DEFAULT_TIMEOUT_MS = 65000;

function normalizeBaseUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function isExtensionContext() {
  return (
    typeof chrome !== "undefined" &&
    Boolean(chrome.runtime?.sendMessage)
  );
}

/**
 * Resolve active backend base URL asynchronously.
 */
export async function getApiBaseUrl() {
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    try {
      const stored = await new Promise((resolve) => {
        chrome.storage.local.get([STORAGE_KEY_API_URL], (res) => {
          resolve(res?.[STORAGE_KEY_API_URL] || "");
        });
      });
      const normalized = normalizeBaseUrl(stored);
      if (normalized) return normalized;
    } catch {
      // Ignore storage access errors and fall back
    }
  }

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY_API_URL);
      const normalized = normalizeBaseUrl(stored);
      if (normalized) return normalized;
    } catch {
      // Ignore localStorage errors
    }
  }

  return DEFAULT_API_BASE_URL;
}

/**
 * Persist (or clear when empty) a runtime backend URL override.
 */
export async function setApiBaseUrl(url) {
  const normalized = normalizeBaseUrl(url);

  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    await new Promise((resolve) => {
      if (normalized) {
        chrome.storage.local.set({ [STORAGE_KEY_API_URL]: normalized }, resolve);
      } else {
        chrome.storage.local.remove([STORAGE_KEY_API_URL], resolve);
      }
    });
  }

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      if (normalized) {
        window.localStorage.setItem(STORAGE_KEY_API_URL, normalized);
      } else {
        window.localStorage.removeItem(STORAGE_KEY_API_URL);
      }
    } catch {
      // Ignore localStorage errors
    }
  }

  return normalized || DEFAULT_API_BASE_URL;
}

/**
 * Fetch helper accepting either relative API paths (e.g. "/graph") or full URLs.
 */
export async function apiFetch(endpointOrUrl, options = {}) {
  const isAbsolute = /^https?:\/\//i.test(endpointOrUrl);
  const url = isAbsolute
    ? endpointOrUrl
    : `${await getApiBaseUrl()}${endpointOrUrl.startsWith("/") ? "" : "/"}${endpointOrUrl}`;

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  // 1. Chrome Extension context -> proxy via background worker
  if (isExtensionContext()) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        {
          type: "PIXEL_API_REQUEST",
          url,
          options: {
            method: options.method || "GET",
            headers: options.headers || {},
            body: options.body,
            timeoutMs,
          },
        },
        (res) => {
          if (chrome.runtime.lastError) {
            return reject(new Error(chrome.runtime.lastError.message));
          }
          if (!res) {
            return reject(new Error("No response from extension background"));
          }
          if (!res.ok) {
            const err = new Error(res.error || `HTTP ${res.status}`);
            err.status = res.status;
            return reject(err);
          }
          resolve(res.data);
        }
      );
    });
  }

  // 2. Regular browser web app context (with 1 retry on transient 502/503 Render cold boot)
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...options,
        signal: controller.signal,
      });
      if ((res.status === 502 || res.status === 503) && attempt < maxAttempts) {
        clearTimeout(timer);
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        const err = new Error(errPayload.detail || `Server returned ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return res.json();
    } catch (err) {
      if (err.name === "AbortError") {
        throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
      }
      if (attempt < maxAttempts && !err.status) {
        clearTimeout(timer);
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}
