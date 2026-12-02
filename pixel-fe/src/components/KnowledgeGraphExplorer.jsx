import React, { useState, useEffect, useRef } from "react";
import { apiFetch } from "../utils/api";
import {
  GitBranch,
  RefreshCw,
  Sparkles,
  MessageSquare,
  Folder,
  Camera,
  Layers,
  Send,
  X,
  Maximize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Terminal,
  Clock,
  ChevronRight
} from "lucide-react";

export default function KnowledgeGraphExplorer({ onSelectBranch }) {
  // Graph Data
  const [graphData, setGraphData] = useState({ nodes: [], links: [] });
  const [isLoading, setIsLoading] = useState(false);
  const [filterType, setFilterType] = useState("all"); // "all" | "project" | "screen" | "chat_message"

  // Selected Node & Lineage Context State
  const [selectedNode, setSelectedNode] = useState(null);
  const [branchChain, setBranchChain] = useState([]);
  const [isChainLoading, setIsChainLoading] = useState(false);
  const [branchInput, setBranchInput] = useState("");
  const [isBranchChatLoading, setIsBranchChatLoading] = useState(false);

  // Canvas Viewport Pan & Zoom
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0 });

  // Physics Simulation Coordinates
  const VIEWBOX_W = 900;
  const VIEWBOX_H = 560;
  const [nodePositions, setNodePositions] = useState({});
  const [hoveredNodeId, setHoveredNodeId] = useState(null);
  const canvasRef = useRef(null);
  const canvasContainerRef = useRef(null);

  // Fetch graph from backend
  const fetchGraph = async () => {
    setIsLoading(true);
    try {
      const data = await apiFetch("http://localhost:5001/graph");
      if (data && data.nodes) {
        setGraphData(data);
        initializePhysics(data.nodes, data.links);
      }
    } catch (err) {
      console.error("Failed to fetch graph:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchGraph();
  }, []);

  // Compute clean, bounded force-directed coordinates inside the SVG viewBox
  const initializePhysics = (nodes = [], links = []) => {
    const padX = 95;
    const padTop = 65;
    const padBottom = 85;
    const cx = VIEWBOX_W / 2;
    const cy = VIEWBOX_H / 2;
    const pos = {};

    nodes.forEach((n, idx) => {
      const angle = (idx / Math.max(1, nodes.length)) * 2 * Math.PI;
      const radius = n.type === "project" ? 55 : n.type === "screen" ? 135 : 210;
      pos[n.id] = {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius * 0.72,
      };
    });

    // Run deterministic synchronous force relaxation so connected branches cluster & don't overlap
    const iterations = 140;
    const kRepel = 3800;
    const springLen = 95;
    const kAttract = 0.06;
    const kCenter = 0.015;

    for (let iter = 0; iter < iterations; iter++) {
      const disp = {};
      nodes.forEach((n) => {
        disp[n.id] = { dx: 0, dy: 0 };
      });

      // Repulsion between all node pairs
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i].id;
          const b = nodes[j].id;
          let dx = pos[a].x - pos[b].x;
          let dy = pos[a].y - pos[b].y;
          const distSq = dx * dx + dy * dy + 0.01;
          const dist = Math.sqrt(distSq);
          const force = Math.min(kRepel / distSq, 18);
          const ux = dx / dist;
          const uy = dy / dist;
          disp[a].dx += ux * force;
          disp[a].dy += uy * force;
          disp[b].dx -= ux * force;
          disp[b].dy -= uy * force;
        }
      }

      // Spring attraction along edges
      links.forEach((l) => {
        const s = pos[l.source];
        const t = pos[l.target];
        if (!s || !t) return;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const targetLen = l.relation === "belongs_to_project" ? 110 : springLen;
        const force = (dist - targetLen) * kAttract;
        const ux = dx / dist;
        const uy = dy / dist;
        disp[l.source].dx += ux * force;
        disp[l.source].dy += uy * force;
        disp[l.target].dx -= ux * force;
        disp[l.target].dy -= uy * force;
      });

      // Gentle pull toward center & clamp within padded viewBox bounds
      nodes.forEach((n) => {
        const p = pos[n.id];
        const d = disp[n.id];
        d.dx += (cx - p.x) * kCenter;
        d.dy += (cy - p.y) * kCenter;
        p.x = Math.max(padX, Math.min(VIEWBOX_W - padX, p.x + Math.max(-12, Math.min(12, d.dx))));
        p.y = Math.max(padTop, Math.min(VIEWBOX_H - padBottom, p.y + Math.max(-12, Math.min(12, d.dy))));
      });
    }

    setNodePositions(pos);
  };

  // Fetch branch history when a node is clicked
  const handleNodeClick = async (node) => {
    setSelectedNode(node);
    setIsChainLoading(true);

    try {
      const data = await apiFetch(`http://localhost:5001/graph/branch/${node.id}`);
      if (data && data.chain) {
        setBranchChain(data.chain || []);
      }
    } catch (err) {
      console.error("Failed to fetch branch history:", err);
    } finally {
      setIsChainLoading(false);
    }
  };

  // Send a new chat message branching directly from this node
  const handleSendBranchChat = async () => {
    if (!branchInput.trim() || !selectedNode || isBranchChatLoading) return;

    const userPrompt = branchInput.trim();
    setBranchInput("");
    setIsBranchChatLoading(true);

    try {
      const data = await apiFetch("http://localhost:5001/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userPrompt,
          parent_node_id: selectedNode.id,
        }),
      });

      if (data && data.ai_node_id) {
        // Refresh graph to show the newly sprouted branch node
        await fetchGraph();
        // Update current chain with consistent node shape
        handleNodeClick({
          id: data.ai_node_id,
          name: `AI: ${data.reply.slice(0, 30)}...`,
          type: "chat_message",
          content: data.reply,
        });
      }
    } catch (err) {
      console.error("Error creating branch chat:", err);
    } finally {
      setIsBranchChatLoading(false);
    }
  };

  // Dragging / Panning on SVG canvas (convert screen pixels to SVG viewBox units)
  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    setIsPanning(true);
    panStartRef.current = { x: e.clientX, y: e.clientY, origPanX: pan.x, origPanY: pan.y };
  };

  const handleMouseMove = (e) => {
    if (!isPanning) return;
    const svgEl = canvasRef.current;
    const rect = svgEl?.getBoundingClientRect();
    const scaleX = rect && rect.width > 0 ? VIEWBOX_W / rect.width : 1;
    const scaleY = rect && rect.height > 0 ? VIEWBOX_H / rect.height : 1;
    const scale = Math.max(scaleX, scaleY);
    setPan({
      x: panStartRef.current.origPanX + (e.clientX - panStartRef.current.x) * scale,
      y: panStartRef.current.origPanY + (e.clientY - panStartRef.current.y) * scale,
    });
  };

  const handleMouseUp = () => {
    setIsPanning(false);
  };

  useEffect(() => {
    const el = canvasContainerRef.current;
    if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      setZoom((z) => Math.max(0.4, Math.min(2.5, Number((z + delta).toFixed(2)))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Node Color Schemes
  const getNodeColor = (type) => {
    switch (type) {
      case "project":
        return { fill: "#f59e0b", stroke: "#fbbf24", glow: "rgba(245, 158, 11, 0.4)", text: "text-amber-300" };
      case "screen":
        return { fill: "#8b5cf6", stroke: "#a78bfa", glow: "rgba(139, 92, 246, 0.4)", text: "text-purple-300" };
      case "chat_message":
      default:
        return { fill: "#10b981", stroke: "#34d399", glow: "rgba(16, 185, 129, 0.4)", text: "text-emerald-300" };
    }
  };

  const filteredNodes = graphData.nodes.filter(
    (n) => filterType === "all" || n.type === filterType
  );
  const visibleNodeIds = new Set(filteredNodes.map((n) => n.id));
  const filteredLinks = graphData.links.filter(
    (l) => visibleNodeIds.has(l.source) && visibleNodeIds.has(l.target)
  );

  return (
    <div className="w-full h-[calc(100vh-7.5rem)] min-h-[600px] flex flex-col bg-zinc-950 border border-white/10 rounded-3xl overflow-hidden shadow-2xl relative font-sans">
      {/* ------------------------------------------------------------- */}
      {/* TOP HEADER CONTROLS                                           */}
      {/* ------------------------------------------------------------- */}
      <div className="px-6 py-4 bg-zinc-900/80 border-b border-white/5 flex flex-wrap items-center justify-between gap-4 backdrop-blur-md z-10">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-purple-600/30">
            <GitBranch className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <span>Obsidian Knowledge Graph & Contexts</span>
              <span className="text-[10px] bg-purple-500/20 text-purple-300 border border-purple-500/30 px-2 py-0.5 rounded-full font-mono">
                {graphData.nodes.length} Nodes • {graphData.links.length} Links
              </span>
            </h2>
            <p className="text-xs text-zinc-400">
              Interactive memory map of your recorded screens, projects, and branching discussions.
            </p>
          </div>
        </div>

        {/* Filter Chips & View Controls */}
        <div className="flex items-center gap-2">
          <div className="flex bg-zinc-950 p-1 rounded-xl border border-white/10 text-xs">
            {[
              { id: "all", label: "All" },
              { id: "project", label: "Projects" },
              { id: "screen", label: "Screens" },
              { id: "chat_message", label: "Chats" },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFilterType(f.id)}
                className={`px-3 py-1 rounded-lg font-medium transition-all text-[11px] ${
                  filterType === f.id
                    ? "bg-purple-600 text-white shadow-sm"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => {
              setPan({ x: 0, y: 0 });
              setZoom(1);
            }}
            title="Reset View"
            className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-300 hover:text-white transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={fetchGraph}
            title="Refresh Graph"
            className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-300 hover:text-white transition-colors flex items-center gap-1.5 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* MAIN GRAPH CANVAS & SIDEBAR                                   */}
      {/* ------------------------------------------------------------- */}
      <div className="flex-1 flex relative overflow-hidden min-h-0">
        {/* SVG Interactive Canvas */}
        <div
          ref={canvasContainerRef}
          className="flex-1 min-w-0 h-full relative cursor-grab active:cursor-grabbing select-none overflow-hidden"
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          id="canvas-bg"
        >
          {/* Subtle Dot Matrix Background */}
          <div
            className="absolute inset-0 opacity-15 pointer-events-none"
            style={{
              backgroundImage: `radial-gradient(circle, #a855f7 1px, transparent 1px)`,
              backgroundSize: "24px 24px",
            }}
          />

          {filteredNodes.length === 0 ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 text-zinc-500 gap-3">
              <Layers className="w-10 h-10 text-zinc-600 animate-pulse" />
              <p className="text-sm font-semibold text-zinc-400">No Graph Memory Detected</p>
              <p className="text-xs max-w-sm text-zinc-500">
                Snip a screen with the floating avatar or Space + P. Pixel will automatically bisect tabs, extract diagrams, and plant nodes here in SQLite!
              </p>
            </div>
          ) : (
            <svg
              ref={canvasRef}
              viewBox={`0 0 ${VIEWBOX_W} ${VIEWBOX_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="w-full h-full block"
            >
              <g
                transform={`translate(${VIEWBOX_W / 2 + pan.x}, ${VIEWBOX_H / 2 + pan.y}) scale(${zoom}) translate(${-VIEWBOX_W / 2}, ${-VIEWBOX_H / 2})`}
              >
                {/* Edges / Connections */}
                <g className="links">
                  {filteredLinks.map((link) => {
                    const src = nodePositions[link.source];
                    const tgt = nodePositions[link.target];
                    if (!src || !tgt) return null;

                    const isConnectedToFocus =
                      selectedNode?.id === link.source ||
                      selectedNode?.id === link.target ||
                      hoveredNodeId === link.source ||
                      hoveredNodeId === link.target;

                    return (
                      <line
                        key={link.id}
                        x1={src.x}
                        y1={src.y}
                        x2={tgt.x}
                        y2={tgt.y}
                        stroke={isConnectedToFocus ? "rgba(192, 132, 252, 0.7)" : "rgba(168, 85, 247, 0.28)"}
                        strokeWidth={link.relation === "belongs_to_project" ? 2.5 : 1.5}
                        strokeDasharray={link.relation === "branch_from" ? "4 4" : "none"}
                      />
                    );
                  })}
                </g>

                {/* Nodes / Floating Bubbles */}
                <g className="nodes">
                  {filteredNodes.map((n) => {
                    const pos = nodePositions[n.id] || { x: VIEWBOX_W / 2, y: VIEWBOX_H / 2 };
                    const color = getNodeColor(n.type);
                    const isSelected = selectedNode?.id === n.id;
                    const isHovered = hoveredNodeId === n.id;
                    const baseRadius = n.type === "project" ? 24 : n.type === "screen" ? 18 : 13;
                    const radius = isHovered ? baseRadius + 3 : baseRadius;

                    return (
                      <g
                        key={n.id}
                        transform={`translate(${pos.x}, ${pos.y})`}
                        className="cursor-pointer"
                        onMouseDown={(e) => e.stopPropagation()}
                        onMouseEnter={() => setHoveredNodeId(n.id)}
                        onMouseLeave={() => setHoveredNodeId((prev) => (prev === n.id ? null : prev))}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleNodeClick(n);
                        }}
                      >
                        {/* Stable Hit Target (prevents hover edge flicker) */}
                        <circle r={baseRadius + 12} fill="transparent" />

                        {/* Outer Glow */}
                        <circle
                          r={radius + (isSelected ? 9 : isHovered ? 7 : 4)}
                          fill={color.glow}
                          className={isSelected ? "animate-pulse" : ""}
                        />

                        {/* Main Node Circle */}
                        <circle
                          r={radius}
                          fill={color.fill}
                          stroke={isSelected || isHovered ? "#ffffff" : color.stroke}
                          strokeWidth={isSelected ? 3 : isHovered ? 2.2 : 1.5}
                        />

                        {/* Node Label Text */}
                        <text
                          y={baseRadius + 16}
                          textAnchor="middle"
                          fill={isHovered || isSelected ? "#ffffff" : "#e4e4e7"}
                          fontSize={isHovered || isSelected ? "11" : "10"}
                          fontWeight="600"
                          className="pointer-events-none select-none font-sans"
                        >
                          {n.name?.length > 20 ? `${n.name.slice(0, 20)}...` : n.name}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </g>
            </svg>
          )}

          {/* Floating Canvas Controls (Zoom In/Out & Reset) */}
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute bottom-4 left-4 flex gap-1 bg-zinc-900/90 border border-white/10 rounded-2xl p-1.5 backdrop-blur-md shadow-xl z-10"
          >
            <button
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white transition-colors"
              title="Zoom In"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white transition-colors"
              title="Zoom Out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <div className="px-2 py-1 text-[10px] font-mono text-zinc-400 flex items-center">
              {Math.round(zoom * 100)}%
            </div>
            <button
              onClick={() => {
                setPan({ x: 0, y: 0 });
                setZoom(1);
              }}
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white transition-colors"
              title="Fit to View"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* ----------------------------------------------------------- */}
        {/* RIGHT DRAWER: CONTEXT & BRANCH INSPECTOR                   */}
        {/* ----------------------------------------------------------- */}
        {selectedNode && (
          <div className="w-[360px] shrink-0 h-full min-h-0 bg-zinc-900/95 border-l border-white/10 backdrop-blur-2xl flex flex-col z-20 shadow-[-10px_0_30px_rgba(0,0,0,0.5)]">
            {/* Drawer Header */}
            <div className="p-4 border-b border-white/10 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 overflow-hidden">
                <span
                  className={`text-[9px] uppercase font-mono font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                    getNodeColor(selectedNode.type).text
                  } bg-white/5`}
                >
                  {selectedNode.type}
                </span>
                <h3 className="text-xs font-bold text-white truncate max-w-[200px]">
                  {selectedNode.name || selectedNode.title}
                </h3>
              </div>
              <button
                onClick={() => setSelectedNode(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Node Metadata & Ancestor Lineage Thread */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4 text-xs">
              {/* Node Overview Card */}
              <div className="p-3 rounded-2xl bg-zinc-950/80 border border-white/5 flex flex-col gap-2">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                  Node Details
                </span>
                <div className="text-[11px] font-mono text-purple-300 truncate">
                  ID: {selectedNode.id}
                </div>
                {selectedNode.content && (
                  <div className="text-zinc-300 leading-relaxed max-h-28 overflow-y-auto whitespace-pre-wrap bg-zinc-900/60 p-2 rounded-xl text-[11px] font-mono">
                    {selectedNode.content}
                  </div>
                )}
              </div>

              {/* Ancestor Branch Chain */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-1">
                    <Clock className="w-3 h-3 text-indigo-400" />
                    Conversation Lineage ({branchChain.length} steps)
                  </span>
                </div>

                {isChainLoading ? (
                  <div className="py-8 flex flex-col items-center justify-center gap-2 text-zinc-500">
                    <div className="w-5 h-5 rounded-full border-2 border-purple-500 border-t-transparent animate-spin" />
                    <span className="text-[11px]">Traversing ancestors in SQLite...</span>
                  </div>
                ) : branchChain.length === 0 ? (
                  <p className="text-[11px] text-zinc-500 italic p-2">
                    Root node. No parent ancestors above this point.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2 relative before:absolute before:left-3.5 before:top-2 before:bottom-2 before:w-[2px] before:bg-white/10">
                    {branchChain.map((step, idx) => {
                      const isTarget = step.id === selectedNode.id;
                      return (
                        <div
                          key={step.id || idx}
                          onClick={() =>
                            handleNodeClick({
                              id: step.id,
                              name: step.title,
                              type: step.type,
                              content: step.content,
                            })
                          }
                          className={`relative pl-8 flex flex-col gap-1 text-[11px] p-2 rounded-xl transition-all cursor-pointer ${
                            isTarget
                              ? "bg-purple-950/40 border border-purple-500/30 text-white"
                              : "text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
                          }`}
                        >
                          {/* Dot on Timeline */}
                          <div
                            className={`absolute left-2.5 top-3 w-2.5 h-2.5 rounded-full border-2 border-zinc-900 ${
                              isTarget ? "bg-purple-400" : "bg-zinc-600"
                            }`}
                          />
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-zinc-200 text-[10.5px]">
                              {step.title}
                            </span>
                          </div>
                          {step.content && (
                            <p className="text-[10px] text-zinc-400 line-clamp-2">
                              {step.content}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Quick Branch Chat Input (Sprout new branch directly from this node) */}
            <div className="p-3 bg-zinc-950 border-t border-white/10 flex flex-col gap-2 shrink-0">
              <span className="text-[10px] font-semibold text-zinc-400 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-purple-400" />
                Branch off a new question from this node:
              </span>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={branchInput}
                  onChange={(e) => setBranchInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSendBranchChat()}
                  placeholder="Ask a question from this point..."
                  className="flex-1 text-xs bg-zinc-900 border border-white/10 rounded-xl px-3 py-2 text-white outline-none focus:border-purple-500 transition-colors placeholder:text-zinc-600"
                />
                <button
                  onClick={handleSendBranchChat}
                  disabled={isBranchChatLoading || !branchInput.trim()}
                  className="bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white px-3 py-2 rounded-xl transition-all shadow-md shadow-purple-600/30 flex items-center justify-center"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
