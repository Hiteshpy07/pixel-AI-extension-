// Background service worker for Pixel Chrome Extension
// Handles tab capture, background tasks, and universal injection across all browser tabs

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'CAPTURE_TAB') {
    handleCapture(sender.tab, message.cropData, sendResponse);
    return true; // Keep channel open for async sendResponse
  }
  if (message.type === 'PIXEL_API_REQUEST') {
    handleApiRequest(message.url, message.options, sendResponse);
    return true; // Keep channel open for async sendResponse
  }
});

async function handleApiRequest(url, options, sendResponse) {
  const timeoutMs = options?.timeoutMs || 65000;
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        method: options?.method || 'GET',
        headers: options?.headers || {},
        body: options?.body,
        signal: controller.signal,
      });

      // Retry once after 3s if Render's proxy returns transient 502/503 during cold boot
      if ((res.status === 502 || res.status === 503) && attempt < maxAttempts) {
        clearTimeout(timer);
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }

      const data = await res.json().catch(() => null);
      sendResponse({
        ok: res.ok,
        status: res.status,
        data: data,
        error: res.ok ? null : (data?.detail || `Server returned ${res.status}`),
      });
      return;
    } catch (err) {
      if (attempt < maxAttempts && err.name !== 'AbortError') {
        clearTimeout(timer);
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      const message =
        err.name === 'AbortError'
          ? `Request timed out after ${Math.round(timeoutMs / 1000)}s`
          : err.message;
      sendResponse({ ok: false, status: 0, error: message });
      return;
    } finally {
      clearTimeout(timer);
    }
  }
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x4000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function handleCapture(tab, cropData, sendResponse) {
  try {
    // Capture visible viewport of the tab's window
    const dataUrl = await chrome.tabs.captureVisibleTab(tab?.windowId ?? null, { format: 'png' });
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);

    // Account for Retina / High-DPI display scaling safely
    const tabWidth = tab?.width || cropData.viewportWidth || bitmap.width;
    const tabHeight = tab?.height || cropData.viewportHeight || bitmap.height;
    const scaleX = bitmap.width / tabWidth;
    const scaleY = bitmap.height / tabHeight;

    const targetX = Math.max(0, Math.min(bitmap.width - 1, Math.round(cropData.x * scaleX)));
    const targetY = Math.max(0, Math.min(bitmap.height - 1, Math.round(cropData.y * scaleY)));
    const targetWidth = Math.max(1, Math.min(bitmap.width - targetX, Math.round(cropData.width * scaleX)));
    const targetHeight = Math.max(1, Math.min(bitmap.height - targetY, Math.round(cropData.height * scaleY)));

    const canvas = new OffscreenCanvas(targetWidth, targetHeight);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(
      bitmap,
      targetX, targetY, targetWidth, targetHeight,
      0, 0, targetWidth, targetHeight
    );
    bitmap.close?.();

    const outBlob = await canvas.convertToBlob({ type: 'image/png' });
    const base64 = await blobToBase64(outBlob);
    sendResponse({ success: true, base64 });
  } catch (err) {
    console.error('Pixel tab capture failed:', err);
    sendResponse({ success: false, error: err.message });
  }
}

// Helper to check if a URL is eligible for content script injection
function isInjectableUrl(url) {
  if (!url) return false;
  return (
    !url.startsWith('chrome://') &&
    !url.startsWith('chrome-extension://') &&
    !url.startsWith('edge://') &&
    !url.startsWith('about:') &&
    !url.startsWith('view-source:') &&
    !url.startsWith('devtools://') &&
    !url.includes('chromewebstore.google.com')
  );
}

// When extension is installed or reloaded, inject into ALL currently open tabs immediately!
chrome.runtime.onInstalled.addListener(async () => {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id || !isInjectableUrl(tab.url)) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['content.js'],
        });
      } catch (e) {
        // Tab may have closed or restricted, ignore
      }
    }
  } catch (err) {
    console.warn('Error during onInstalled broadcast injection:', err);
  }
});

// When keyboard shortcut is triggered globally in Chrome
chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'toggle-snip') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !isInjectableUrl(tab?.url)) return;

    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'PIXEL_START_SELECTION' });
    } catch (err) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['content.js'],
        });
        setTimeout(() => {
          chrome.tabs.sendMessage(tab.id, { type: 'PIXEL_START_SELECTION' }).catch(() => {});
        }, 150);
      } catch (injectErr) {
        console.warn('Could not inject content script on shortcut:', injectErr.message);
      }
    }
  }
});
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id || !isInjectableUrl(tab?.url)) return;

  try {
    // Try sending message to existing content script in tab
    await chrome.tabs.sendMessage(tab.id, { type: 'PIXEL_TOGGLE_POPUP' });
  } catch (err) {
    // If not injected yet, inject on the fly and open
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js'],
      });
      setTimeout(() => {
        chrome.tabs.sendMessage(tab.id, { type: 'PIXEL_TOGGLE_POPUP' }).catch(() => {});
      }, 150);
    } catch (injectErr) {
      console.warn('Could not inject content script:', injectErr.message);
    }
  }
});
