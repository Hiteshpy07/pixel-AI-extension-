import React, { useState, useRef, useEffect } from "react";
import SelectionOverlay from "../SelectionOverlay";
import MascotAvatar from "./MascotAvatar";
import GraphCanvas, { getGraphNodeColor } from "./GraphCanvas";
import {
  apiFetch,
  getApiBaseUrl,
  setApiBaseUrl,
  DEFAULT_API_BASE_URL,
} from "../utils/api";
import {
  Sparkles,
  Terminal,
  Camera,
  MessageSquare,
  Send,
  X,
  Minus,
  Copy,
  Check,
  Maximize2,
  Trash2,
  Folder,
  Share2,
  RefreshCw,
  ArrowRight,
} from "lucide-react";

export default function FloatingPixelAssistant({ isExtension = false }) {
  // ---------------------------------------------------------------------------
  // 1. UI & Widget State
  // ---------------------------------------------------------------------------
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [activeTab, setActiveTab] = useState("chat"); // "chat" | "graph"
  const [showOverlay, setShowOverlay] = useState(false);
  const [backendState, setBackendState] = useState("waking"); // "waking" | "online" | "offline"
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [apiUrlInput, setApiUrlInput] = useState("");
  const [activeApiUrl, setActiveApiUrl] = useState(DEFAULT_API_BASE_URL);

  // ---------------------------------------------------------------------------
  // 2. Data & Memory State
  // ---------------------------------------------------------------------------
  const [selectedImage, setSelectedImage] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeNodeId, setActiveNodeId] = useState(null);

  // Chat State
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);

  // Graph State
  const [graphData, setGraphData] = useState({ nodes: [], links: [] });
  const [isGraphLoading, setIsGraphLoading] = useState(false);
  const [selectedGraphNode, setSelectedGraphNode] = useState(null);
  const [graphFilterType, setGraphFilterType] = useState("all");

  // UI Utilities
  const [copiedCodeIndex, setCopiedCodeIndex] = useState(null);
  const [copiedMsgIndex, setCopiedMsgIndex] = useState(null);

  const isBusy = isLoading || isChatLoading;
  const mascotState = isLoading
    ? "thinking"
    : isChatLoading
    ? "responding"
    : "idle";

  // ---------------------------------------------------------------------------
  // 3. Dragging & Positioning State
  // ---------------------------------------------------------------------------
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef({ startX: 0, startY: 0, origX: 0, origY: 0, hasMoved: false });
  const chatBottomRef = useRef(null);
  const popupRef = useRef(null);

  // Wake-on-intent health checks (saves Render Free 750h/mo quota when closed)
  const checkHealth = async ({ allowWake = true } = {}) => {
    try {
      const currentUrl = await getApiBaseUrl();
      setActiveApiUrl(currentUrl);
      const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(currentUrl);
      if (!isLocal && backendState !== "online" && allowWake) {
        setBackendState("waking");
      }
      const res = await apiFetch("/health", { timeoutMs: isLocal ? 6000 : 65000 });
      const ok = !!res && (res.status === "online" || res.status === "ok");
      setBackendState(ok ? "online" : "offline");
      return ok;
    } catch {
      setBackendState("offline");
      return false;
    }
  };

  useEffect(() => {
    getApiBaseUrl().then((url) => {
      setActiveApiUrl(url);
      setApiUrlInput(url);
    });
  }, []);

  useEffect(() => {
    if (!isOpen && !showOverlay) return;
    checkHealth();
    if (!isOpen) return;
    const intervalMs = backendState === "online" ? 12000 : 5000;
    const interval = setInterval(() => checkHealth({ allowWake: false }), intervalMs);
    return () => clearInterval(interval);
  }, [isOpen, showOverlay, backendState]);

  // ---------------------------------------------------------------------------
  // 4. Shortcuts: Alt+P (Option+P on macOS via e.code), Space+P, Esc
  // ---------------------------------------------------------------------------
  const keysPressed = useRef(new Set());

  useEffect(() => {
    const isInputElement = (e) => {
      // composedPath()[0] sees the real <input> inside Shadow DOM instead of retargeted host
      const target = e.composedPath?.()[0] || e.target;
      if (!target) return false;
      const tagName = target.tagName?.toLowerCase();
      return (
        tagName === "input" ||
        tagName === "textarea" ||
        tagName === "select" ||
        target.isContentEditable ||
        Boolean(target.closest?.("[contenteditable='true']"))
      );
    };

    const handleKeyDown = (e) => {
      if (e.key === "Escape" && isOpen && !showOverlay) {
        setIsOpen(false);
        return;
      }

      if (isInputElement(e)) {
        return;
      }

      // Check physical key code so macOS Option+P ('π') / Option+S ('ß') works reliably
      if (e.altKey && (e.code === "KeyP" || e.code === "KeyS")) {
        e.preventDefault();
        keysPressed.current.clear();
        setShowOverlay(true);
        return;
      }

      if (e.repeat) return;

      if (e.code === "Space") {
        keysPressed.current.add("Space");
      } else if (e.code === "KeyP") {
        keysPressed.current.add("KeyP");
      }

      if (keysPressed.current.has("Space") && keysPressed.current.has("KeyP")) {
        e.preventDefault();
        keysPressed.current.clear();
        setShowOverlay(true);
      }
    };

    const handleKeyUp = (e) => {
      if (e.code === "Space") {
        keysPressed.current.delete("Space");
      } else if (e.code === "KeyP") {
        keysPressed.current.delete("KeyP");
      }
    };

    const clearKeys = () => keysPressed.current.clear();

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", clearKeys);
    document.addEventListener("visibilitychange", clearKeys);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", clearKeys);
      document.removeEventListener("visibilitychange", clearKeys);
    };
  }, [isOpen, showOverlay]);

  // Chrome Extension message listener
  useEffect(() => {
    if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
      const handleRuntimeMessage = (message, sender, sendResponse) => {
        if (message.type === "PIXEL_TOGGLE_POPUP") {
          setIsOpen((prev) => !prev);
          setIsMinimized(false);
          sendResponse({ success: true });
        } else if (message.type === "PIXEL_START_SELECTION") {
          setShowOverlay(true);
          sendResponse({ success: true });
        }
        return true;
      };
      chrome.runtime.onMessage.addListener(handleRuntimeMessage);
      return () => chrome.runtime.onMessage.removeListener(handleRuntimeMessage);
    }
  }, []);

  // Load graph data when popup opens
  useEffect(() => {
    if (isOpen) {
      fetchGraph();
    }
  }, [isOpen]);

  // Auto-scroll chat view
  useEffect(() => {
    if (activeTab === "chat" && isOpen) {
      chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages, isLoading, isChatLoading, activeTab, isOpen]);

  // Avatar dragging handlers
  const handleMouseDown = (e) => {
    setIsDragging(true);
    dragRef.current.startX = e.clientX - position.x;
    dragRef.current.startY = e.clientY - position.y;
    dragRef.current.origX = e.clientX;
    dragRef.current.origY = e.clientY;
    dragRef.current.hasMoved = false;
  };

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isDragging) return;
      const dx = Math.abs(e.clientX - (dragRef.current.origX ?? e.clientX));
      const dy = Math.abs(e.clientY - (dragRef.current.origY ?? e.clientY));
      if (dx > 4 || dy > 4) {
        dragRef.current.hasMoved = true;
      }
      setPosition({
        x: e.clientX - dragRef.current.startX,
        y: e.clientY - dragRef.current.startY,
      });
    };

    const handleMouseUp = () => {
      if (isDragging) setIsDragging(false);
    };

    if (isDragging) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
      };
    }
  }, [isDragging]);

  // ---------------------------------------------------------------------------
  // 5. Backend Ingestion & Analysis: POST /capture
  // ---------------------------------------------------------------------------
  const handleImageReady = (rawBase64) => {
    const fullDataUrl = `data:image/png;base64,${rawBase64}`;
    setSelectedImage(fullDataUrl);
    setShowOverlay(false);
    setIsOpen(true);
    setIsMinimized(false);
    setActiveTab("chat");

    const img = new Image();
    img.onload = () => {
      runCapture(fullDataUrl, null, { width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      runCapture(fullDataUrl);
    };
    img.src = fullDataUrl;
  };

  const runCapture = async (imageData = selectedImage, promptOverride = null, dims = null) => {
    if (!imageData) return;

    setIsLoading(true);
    setActiveTab("chat");

    const promptToSend =
      promptOverride ||
      "Analyze this screen. Explain the code, diagnose any errors, and describe the diagrams.";

    const msgId = `cap_${Date.now()}`;
    const userCaptureMsg = {
      id: msgId,
      role: "user",
      text: promptToSend,
      image: imageData,
      dimensions: dims,
      meta: null,
      timestamp: Date.now(),
    };
    setChatMessages((prev) => [...prev, userCaptureMsg]);

    try {
      const data = await apiFetch("/capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: imageData,
          prompt: promptToSend,
          parent_node_id: activeNodeId,
          page_title: typeof document !== "undefined" ? document.title : undefined,
          page_url: typeof window !== "undefined" ? window.location.hostname : undefined,
        }),
      });
      setBackendState("online");

      const meta = {
        project: data.project || "General Workspace",
        tabs: data.detected_tabs || [],
        diagrams: data.diagrams_found || 0,
      };
      setChatMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, meta } : m))
      );

      if (data.screen_node_id) {
        setActiveNodeId(data.screen_node_id);
      }

      const reply =
        data.ai_response ||
        "Screen analyzed, diagram contours extracted, and memory indexed.";
      setChatMessages((prev) => [
        ...prev,
        { role: "model", text: reply, timestamp: Date.now() },
      ]);

      fetchGraph();
    } catch (error) {
      console.error("Capture error:", error);
      const isConnectionRefused =
        error.message?.includes("Failed to fetch") ||
        error.message?.includes("NetworkError") ||
        error.message?.includes("timed out");
      const errMsg = isConnectionRefused
        ? `⚠️ Could not reach Pixel backend at \`${activeApiUrl}\`.\n\nIf using Render Free, it may be waking from sleep (~45s)—click the status badge to retry or switch to local.`
        : `⚠️ Error during analysis: ${error.message}`;
      setChatMessages((prev) => [
        ...prev,
        { role: "model", text: errMsg, timestamp: Date.now() },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 6. Branching Follow-up Chat: POST /chat
  // ---------------------------------------------------------------------------
  const handleSendChatMessage = async (msgText = chatInput) => {
    if (!msgText.trim() || isChatLoading) return;

    const userMsg = msgText.trim();
    setChatInput("");
    setChatMessages((prev) => [...prev, { role: "user", text: userMsg, timestamp: Date.now() }]);
    setIsChatLoading(true);
    setActiveTab("chat");

    try {
      const data = await apiFetch("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userMsg,
          parent_node_id: activeNodeId,
        }),
      });
      setBackendState("online");

      if (data.ai_node_id) {
        setActiveNodeId(data.ai_node_id);
      }

      setChatMessages((prev) => [
        ...prev,
        { role: "model", text: data.reply, timestamp: Date.now() },
      ]);
      fetchGraph();
    } catch (err) {
      console.error("Chat error:", err);
      setChatMessages((prev) => [
        ...prev,
        { role: "model", text: `⚠️ Error sending message: ${err.message}`, timestamp: Date.now() },
      ]);
    } finally {
      setIsChatLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 7. Knowledge Graph: GET /graph & GET /graph/branch/:id
  // ---------------------------------------------------------------------------
  const fetchGraph = async () => {
    setIsGraphLoading(true);
    try {
      const data = await apiFetch("/graph");
      if (data && data.nodes) {
        setGraphData(data);
      }
    } catch (e) {
      console.log("Graph fetch failed:", e);
    } finally {
      setIsGraphLoading(false);
    }
  };

  const handleSelectBranch = async (nodeId) => {
    try {
      const data = await apiFetch(`/graph/branch/${nodeId}`);
      if (data && data.chain) {
        const reconstructedMessages = data.chain
          .filter((n) => n.type === "chat_message")
          .map((n) => ({
            role: n.title.startsWith("User:") ? "user" : "model",
            text: n.content,
          }));

        setChatMessages(reconstructedMessages);
        setActiveNodeId(nodeId);
        setActiveTab("chat");
      }
    } catch (e) {
      console.error("Branch load error:", e);
    }
  };

  const handleReset = () => {
    setSelectedImage(null);
    setChatMessages([]);
    setChatInput("");
    setActiveNodeId(null);
    setSelectedGraphNode(null);
  };

  const handleCopyMessage = (text, idx) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedMsgIndex(idx);
    setTimeout(() => setCopiedMsgIndex(null), 1800);
  };

  // Isolate keyboard & scroll events inside popup so host page (e.g. YouTube) never reacts
  const handlePopupKeyDown = (e) => {
    if (e.key === "Escape" && !showOverlay) {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      return;
    }
    if (e.altKey && (e.code === "KeyP" || e.code === "KeyS")) {
      e.preventDefault();
      e.stopPropagation();
      setShowOverlay(true);
      return;
    }
    e.stopPropagation();
  };

  // Markdown code renderer
  const renderFormattedMarkdown = (content) => {
    if (!content) return null;
    const parts = content.split(/(```[\s\S]*?```)/g);

    return parts.map((part, index) => {
      if (part.startsWith("```") && part.endsWith("```")) {
        const codeLines = part.slice(3, -3).trim().split("\n");
        const language = codeLines[0].trim();
        const isLang = /^[a-zA-Z0-9_-]+$/.test(language);
        const code = (isLang ? codeLines.slice(1) : codeLines).join("\n");

        return (
          <div
            key={index}
            className="my-2 rounded-xl overflow-hidden border border-white/10 bg-zinc-950 font-mono text-xs"
          >
            <div className="flex items-center justify-between px-3 py-1 bg-zinc-900 border-b border-white/5 text-[10.5px] text-zinc-400">
              <div className="flex items-center gap-1.5 font-sans">
                <Terminal className="w-3 h-3 text-purple-400" />
                <span>{language || "code"}</span>
              </div>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(code);
                  setCopiedCodeIndex(index);
                  setTimeout(() => setCopiedCodeIndex(null), 2000);
                }}
                className="flex items-center gap-1 text-zinc-400 hover:text-white transition-colors py-0.5 px-1.5 rounded hover:bg-white/5"
              >
                {copiedCodeIndex === index ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedCodeIndex === index ? "Copied" : "Copy"}</span>
              </button>
            </div>
            <pre className="p-2.5 text-[11px] leading-relaxed text-purple-200/90 overflow-x-auto whitespace-pre font-mono">
              <code>{code}</code>
            </pre>
          </div>
        );
      }

      return (
        <div key={index} className="whitespace-pre-wrap leading-relaxed text-zinc-200 text-xs my-0.5 font-sans">
          {part}
        </div>
      );
    });
  };

  return (
    <>
      {/* ----------------------------------------------------------------- */}
      {/* Selection Overlay for screen sniping                               */}
      {/* ----------------------------------------------------------------- */}
      {showOverlay && (
        <SelectionOverlay
          onCaptured={() => setShowOverlay(false)}
          onImageReady={handleImageReady}
          onCaptureError={(errMsg) => {
            setShowOverlay(false);
            setIsOpen(true);
            setIsMinimized(false);
            setActiveTab("chat");
            setChatMessages((prev) => [
              ...prev,
              { role: "model", text: `⚠️ Screen capture failed: ${errMsg}`, timestamp: Date.now() },
            ]);
          }}
        />
      )}

      {/* ----------------------------------------------------------------- */}
      {/* Floating Widget Anchor (Bottom-Left)                               */}
      {/* ----------------------------------------------------------------- */}
      <div
        className="fixed bottom-6 left-6 z-[2147483640] select-none flex flex-col items-start gap-2.5 pointer-events-auto font-sans"
        style={{
          transform: `translate(${position.x}px, ${position.y}px)`,
          transition: isDragging ? "none" : "transform 0.1s ease",
        }}
      >
        {/* --------------------------------------------------------------- */}
        {/* STREAMLINED POPUP DIALOG (2 Tabs: Chat + Graph)                 */}
        {/* --------------------------------------------------------------- */}
        {isOpen && !isMinimized && (
          <div
            ref={popupRef}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={handlePopupKeyDown}
            onKeyUp={(e) => e.stopPropagation()}
            onKeyPress={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="w-[385px] h-[535px] max-h-[82vh] bg-zinc-950/95 border border-white/10 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.85)] flex flex-col backdrop-blur-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            {/* Compact Header */}
            <div className="flex items-center justify-between px-3.5 py-2.5 bg-zinc-900/90 border-b border-white/10 shrink-0">
              <div
                className="flex items-center gap-2.5 cursor-move flex-1 min-w-0"
                onMouseDown={handleMouseDown}
                title="Drag to reposition"
              >
                <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-amber-400 via-orange-400 to-amber-500 p-0.5 shrink-0">
                  <div className="w-full h-full bg-amber-300 rounded-[6px] flex items-center justify-center overflow-hidden">
                    <MascotAvatar state={mascotState} className="w-full h-full" />
                  </div>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-bold text-white tracking-wide">Pixel</span>
                  <button
                    type="button"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowApiConfig((prev) => !prev);
                    }}
                    title={`Backend: ${activeApiUrl} (click to configure)`}
                    className={`inline-flex items-center gap-1 text-[9.5px] px-2 py-0.5 rounded-full font-mono border cursor-pointer transition-colors ${
                      backendState === "online"
                        ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20"
                        : backendState === "waking"
                        ? "bg-amber-500/10 text-amber-300 border-amber-500/25 hover:bg-amber-500/20"
                        : "bg-rose-500/10 text-rose-400 border-rose-500/20 hover:bg-rose-500/20"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        backendState === "online"
                          ? "bg-emerald-400"
                          : backendState === "waking"
                          ? "bg-amber-400 animate-ping"
                          : "bg-rose-400"
                      }`}
                    />
                    {backendState === "online"
                      ? "Live"
                      : backendState === "waking"
                      ? "Waking..."
                      : "Offline"}
                  </button>
                </div>
              </div>

              {/* Compact Header Actions */}
              <div className="flex items-center gap-1 shrink-0" onMouseDown={(e) => e.stopPropagation()}>
                <button
                  onClick={() => setShowOverlay(true)}
                  title="Snip Screen (Alt+P or Space+P)"
                  className="px-2 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[10.5px] font-medium flex items-center gap-1 transition-colors mr-1"
                >
                  <Camera className="w-3 h-3" />
                  <span>Snip</span>
                </button>
                {chatMessages.length > 0 && (
                  <button
                    onClick={handleReset}
                    title="Clear chat"
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={() => setIsMinimized(true)}
                  title="Minimize"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setIsOpen(false)}
                  title="Close (Esc)"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Optional Runtime Backend URL Switcher */}
            {showApiConfig && (
              <div className="px-3 py-2 bg-zinc-900/95 border-b border-white/10 flex flex-col gap-1.5 shrink-0">
                <div className="flex items-center justify-between text-[10px] text-zinc-400">
                  <span>Backend URL (Render or Local)</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const resetUrl = await setApiBaseUrl("");
                      setApiUrlInput(resetUrl);
                      setActiveApiUrl(resetUrl);
                      setShowApiConfig(false);
                      checkHealth();
                    }}
                    className="text-purple-400 hover:text-purple-300 font-mono"
                  >
                    Reset Default
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={apiUrlInput}
                    onChange={(e) => setApiUrlInput(e.target.value)}
                    placeholder={DEFAULT_API_BASE_URL}
                    className="flex-1 text-[11px] font-mono bg-zinc-950 border border-white/10 rounded-lg px-2.5 py-1 text-white outline-none focus:border-purple-500"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const saved = await setApiBaseUrl(apiUrlInput);
                      setApiUrlInput(saved);
                      setActiveApiUrl(saved);
                      setShowApiConfig(false);
                      setBackendState("waking");
                      checkHealth();
                    }}
                    className="bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-semibold px-2.5 py-1 rounded-lg"
                  >
                    Save
                  </button>
                </div>
              </div>
            )}

            {/* 2 Clean Navigation Tabs: Chat & Graph */}
            <div className="flex border-b border-white/5 bg-zinc-900/40 px-2 text-xs shrink-0">
              <button
                onClick={() => setActiveTab("chat")}
                className={`flex-1 py-2 text-[11px] font-semibold border-b-2 flex items-center justify-center gap-1.5 transition-all ${
                  activeTab === "chat"
                    ? "border-purple-500 text-white"
                    : "border-transparent text-zinc-400 hover:text-zinc-300"
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 text-purple-400" />
                Chat {chatMessages.length > 0 && `(${chatMessages.length})`}
              </button>

              <button
                onClick={() => {
                  setActiveTab("graph");
                  fetchGraph();
                }}
                className={`flex-1 py-2 text-[11px] font-semibold border-b-2 flex items-center justify-center gap-1.5 transition-all ${
                  activeTab === "graph"
                    ? "border-emerald-500 text-white"
                    : "border-transparent text-zinc-400 hover:text-zinc-300"
                }`}
              >
                <Share2 className="w-3.5 h-3.5 text-emerald-400" />
                Graph ({graphData.nodes?.length || 0})
              </button>
            </div>

            {/* ------------------------------------------------------------- */}
            {/* TAB 1: UNIFIED CHAT & SCREEN SNIP STREAM                      */}
            {/* ------------------------------------------------------------- */}
            {activeTab === "chat" && (
              <div className="flex-1 min-h-0 overflow-y-auto p-3 text-xs flex flex-col gap-3">
                {chatMessages.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-zinc-400 text-center gap-3 p-4">
                    <div className="w-11 h-11 rounded-2xl bg-zinc-900 border border-white/10 flex items-center justify-center text-purple-400">
                      <Camera className="w-5 h-5" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <p className="text-xs font-semibold text-zinc-200">
                        Ready to analyze your screen
                      </p>
                      <p className="text-[11px] text-zinc-500 max-w-[230px]">
                        Snip any code, error, or diagram—or ask a question below.
                      </p>
                    </div>
                    <button
                      onClick={() => setShowOverlay(true)}
                      className="bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold px-4 py-2 rounded-xl flex items-center gap-2 transition-colors shadow-lg shadow-purple-600/20"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Snip Screen Area</span>
                      <kbd className="text-[10px] bg-black/30 px-1.5 py-0.5 rounded font-mono text-purple-200">
                        Alt+P
                      </kbd>
                    </button>
                  </div>
                ) : (
                  chatMessages.map((msg, idx) => (
                    <div
                      key={idx}
                      className={`flex gap-2 ${
                        msg.role === "user" ? "justify-end" : "justify-start"
                      }`}
                    >
                      {msg.role !== "user" && (
                        <div className="w-5 h-5 rounded-full bg-purple-600/25 text-purple-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Sparkles className="w-3 h-3" />
                        </div>
                      )}

                      <div
                        className={`max-w-[88%] text-xs rounded-2xl px-3 py-2.5 leading-relaxed flex flex-col gap-1.5 group/msg relative ${
                          msg.role === "user"
                            ? "bg-purple-600 text-white rounded-br-sm"
                            : "bg-zinc-900 border border-white/10 text-zinc-200 rounded-bl-sm"
                        }`}
                      >
                        {msg.image && (
                          <div className="flex flex-col gap-1.5 mb-0.5">
                            <div className="relative overflow-hidden rounded-xl border border-white/15 bg-black/50">
                              <img
                                src={msg.image}
                                alt="Captured screen snippet"
                                className="w-full max-h-44 object-contain rounded-lg"
                              />
                            </div>
                            {(msg.meta || msg.dimensions) && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[9.5px] font-mono text-purple-100/80">
                                {msg.meta?.project && (
                                  <span className="inline-flex items-center gap-1 bg-black/25 px-1.5 py-0.5 rounded">
                                    <Folder className="w-2.5 h-2.5" />
                                    {msg.meta.project}
                                  </span>
                                )}
                                {msg.dimensions && (
                                  <span className="bg-black/25 px-1.5 py-0.5 rounded">
                                    {msg.dimensions.width}×{msg.dimensions.height}
                                  </span>
                                )}
                                {msg.meta?.diagrams > 0 && (
                                  <span className="bg-black/25 px-1.5 py-0.5 rounded">
                                    {msg.meta.diagrams} diagrams
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        <div className="whitespace-pre-wrap leading-relaxed">
                          {msg.role === "user" ? msg.text : renderFormattedMarkdown(msg.text)}
                        </div>

                        {msg.role !== "user" && msg.text && (
                          <div className="flex justify-end pt-0.5">
                            <button
                              onClick={() => handleCopyMessage(msg.text, idx)}
                              className="text-[10px] text-zinc-500 hover:text-zinc-200 flex items-center gap-1 transition-colors"
                              title="Copy response"
                            >
                              {copiedMsgIndex === idx ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  <span className="text-emerald-400">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}

                {isBusy && (
                  <div className="flex gap-2 justify-start">
                    <div className="w-5 h-5 rounded-full bg-purple-600/25 text-purple-400 flex items-center justify-center shrink-0 mt-1">
                      <Sparkles className="w-3 h-3 animate-spin" />
                    </div>
                    <div className="bg-zinc-900 border border-purple-500/30 text-zinc-300 text-[11px] rounded-2xl rounded-bl-sm px-3 py-2 flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-purple-400 animate-ping" />
                      <span className="font-medium text-purple-200">
                        {isLoading
                          ? "Analyzing screen & diagrams..."
                          : "Searching memory & replying..."}
                      </span>
                    </div>
                  </div>
                )}
                <div ref={chatBottomRef} />
              </div>
            )}

            {/* ------------------------------------------------------------- */}
            {/* TAB 2: OBSIDIAN KNOWLEDGE GRAPH VIEW                          */}
            {/* ------------------------------------------------------------- */}
            {activeTab === "graph" && (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="px-3 py-2 bg-zinc-900/70 border-b border-white/5 flex items-center justify-between gap-2 shrink-0">
                  <div className="flex bg-zinc-950 p-0.5 rounded-lg border border-white/10 text-[10px]">
                    {[
                      { id: "all", label: "All" },
                      { id: "project", label: "Proj" },
                      { id: "screen", label: "Screen" },
                      { id: "chat_message", label: "Chat" },
                    ].map((f) => (
                      <button
                        key={f.id}
                        onClick={() => setGraphFilterType(f.id)}
                        className={`px-2 py-0.5 rounded-md font-medium transition-all ${
                          graphFilterType === f.id
                            ? "bg-purple-600 text-white shadow-sm"
                            : "text-zinc-400 hover:text-white"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <button
                    onClick={fetchGraph}
                    title="Refresh graph"
                    className="p-1.5 rounded-lg bg-zinc-950 border border-white/10 text-zinc-400 hover:text-white transition-colors flex items-center gap-1 text-[10px]"
                  >
                    <RefreshCw className={`w-3 h-3 ${isGraphLoading ? "animate-spin" : ""}`} />
                  </button>
                </div>

                <div className="flex-1 min-h-0 relative flex">
                  <GraphCanvas
                    nodes={graphData.nodes}
                    links={graphData.links}
                    filterType={graphFilterType}
                    selectedNodeId={selectedGraphNode?.id || activeNodeId}
                    compact={true}
                    emptyHint="No graph memory recorded yet. Snip a screen (Alt+P or Space+P) to plant nodes!"
                    onNodeClick={(node) => {
                      setSelectedGraphNode(node);
                      setActiveNodeId(node.id);
                    }}
                  >
                    {selectedGraphNode && (
                      <div
                        onMouseDown={(e) => e.stopPropagation()}
                        className="absolute bottom-2.5 left-2.5 right-2.5 bg-zinc-900/95 border border-purple-500/30 rounded-2xl p-2.5 backdrop-blur-xl shadow-2xl flex items-center justify-between gap-2 z-20"
                      >
                        <div className="flex flex-col overflow-hidden min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${
                                getGraphNodeColor(selectedGraphNode.type).badge
                              }`}
                            >
                              {selectedGraphNode.type}
                            </span>
                            <span className="text-[11px] font-semibold text-white truncate">
                              {selectedGraphNode.name}
                            </span>
                          </div>
                          {selectedGraphNode.content && (
                            <span className="text-[10px] text-zinc-400 truncate mt-0.5">
                              {selectedGraphNode.content}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => handleSelectBranch(selectedGraphNode.id)}
                            className="bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-semibold px-2.5 py-1.5 rounded-xl flex items-center gap-1 transition-colors"
                          >
                            <span>Load</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => setSelectedGraphNode(null)}
                            title="Close preview"
                            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </GraphCanvas>
                </div>
              </div>
            )}

            {/* Bottom Follow-up Input Bar */}
            <div className="p-2.5 bg-zinc-900/90 border-t border-white/10 flex gap-2 shrink-0">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendChatMessage();
                  }
                }}
                placeholder="Ask Pixel a question..."
                className="flex-1 text-xs bg-zinc-950 border border-white/10 rounded-xl px-3 py-2 text-white outline-none focus:border-purple-500 transition-colors placeholder:text-zinc-600"
              />
              <button
                onClick={() => handleSendChatMessage()}
                disabled={isChatLoading || !chatInput.trim()}
                className="bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white px-3 py-2 rounded-xl transition-all flex items-center justify-center"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* --------------------------------------------------------------- */}
        {/* ACTIVE / MINIMIZED REOPEN PILL (Visible whenever minimized or   */}
        {/* busy in background while dialog is closed)                      */}
        {/* --------------------------------------------------------------- */}
        {((isOpen && isMinimized) || (!isOpen && isBusy)) && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => {
              setIsOpen(true);
              setIsMinimized(false);
            }}
            className="bg-zinc-900/95 hover:bg-zinc-800 border border-purple-500/40 rounded-2xl px-3 py-1.5 shadow-2xl backdrop-blur-xl flex items-center gap-2 cursor-pointer transition-all hover:scale-105"
          >
            <div className={`w-2 h-2 rounded-full ${isBusy ? "bg-purple-400 animate-ping" : "bg-emerald-400"}`} />
            <span className="text-[11px] font-semibold text-white">
              {isBusy ? "Analyzing... (Click to view)" : "Pixel Brain"}
            </span>
            <Maximize2 className="w-3 h-3 text-zinc-400" />
          </button>
        )}

        {/* --------------------------------------------------------------- */}
        {/* FLOATING AVATAR TRIGGER (Bottom-Left)                            */}
        {/* --------------------------------------------------------------- */}
        <div
          className="relative group cursor-pointer"
          onMouseDown={handleMouseDown}
          onClick={() => {
            if (dragRef.current.hasMoved) return;
            // Reopen dialog if a prompt is running or minimized; otherwise start snipping
            if (isBusy || isMinimized) {
              setIsOpen(true);
              setIsMinimized(false);
            } else {
              setShowOverlay(true);
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setIsOpen((prev) => !prev);
            setIsMinimized(false);
          }}
          title={
            isBusy || isMinimized
              ? "Click to reopen Pixel dialog"
              : "Click to Snip (Alt+P / Space+P) • Right-click to open Chat"
          }
        >
          {/* Ambient Glow (pulses purple while prompt is running) */}
          <div
            className={`absolute -inset-1 rounded-xl blur-md transition-opacity duration-300 ${
              isBusy
                ? "bg-gradient-to-r from-purple-500 via-indigo-500 to-purple-400 opacity-85 animate-pulse"
                : "bg-gradient-to-r from-amber-500 via-orange-500 to-amber-400 opacity-40 group-hover:opacity-80"
            }`}
          />

          {/* Main Avatar Box */}
          <div
            className={`
              relative w-10 h-10 rounded-xl
              bg-gradient-to-tr from-amber-400 via-orange-400 to-amber-500
              p-0.5 shadow-xl shadow-amber-500/25 flex items-center justify-center
              ${isDragging ? "cursor-grabbing scale-105" : "hover:scale-110 active:scale-95 cursor-pointer"}
              transition-all duration-200
            `}
          >
            <div className="w-full h-full bg-gradient-to-br from-amber-200 via-amber-300 to-amber-400 rounded-[10px] flex items-center justify-center relative overflow-hidden border border-amber-300/60 shadow-inner">
              <MascotAvatar state={mascotState} className="w-full h-full" />

              {/* Dedicated Snip Camera Badge */}
              {!isOpen && (
                <button
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowOverlay(true);
                  }}
                  title="Snip Screen Area (Alt+P or Space+P)"
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-gradient-to-tr from-purple-600 to-indigo-600 text-white shadow-md shadow-purple-600/50 flex items-center justify-center hover:scale-125 active:scale-95 transition-all z-20 border border-white/20"
                >
                  <Camera className="w-2.5 h-2.5" />
                </button>
              )}

              {/* Status Indicator Dot */}
              <div
                className={`absolute top-1 right-1 w-2.5 h-2.5 rounded-full border-2 border-amber-200 z-10 ${
                  backendState === "online"
                    ? "bg-emerald-500"
                    : backendState === "waking"
                    ? "bg-amber-400 animate-pulse"
                    : "bg-rose-500"
                }`}
                title={
                  backendState === "online"
                    ? `Backend Connected (${activeApiUrl})`
                    : backendState === "waking"
                    ? `Waking Backend (${activeApiUrl})`
                    : `Backend Offline (${activeApiUrl})`
                }
              />
            </div>
          </div>

          {/* Interactive Two-Action Hover Pill when Closed */}
          {!isOpen && (
            <div
              onMouseDown={(e) => e.stopPropagation()}
              className="absolute left-12 top-1/2 -translate-y-1/2 bg-zinc-900/95 border border-white/10 text-white text-[11px] font-medium p-1 rounded-xl shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity duration-150 flex items-center gap-1"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowOverlay(true);
                }}
                className="px-2 py-1 rounded-lg hover:bg-purple-600/30 text-purple-200 flex items-center gap-1.5 transition-colors"
              >
                <Camera className="w-3 h-3 text-purple-400" />
                <span>Snip</span>
                <span className="text-[9px] bg-white/10 px-1 rounded font-mono text-zinc-300">
                  Alt+P
                </span>
              </button>
              <div className="w-px h-4 bg-white/10" />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsOpen(true);
                  setIsMinimized(false);
                }}
                className="px-2 py-1 rounded-lg hover:bg-white/10 text-zinc-200 flex items-center gap-1.5 transition-colors"
              >
                <MessageSquare className="w-3 h-3 text-indigo-400" />
                <span>Chat</span>
                {chatMessages.length > 0 && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
