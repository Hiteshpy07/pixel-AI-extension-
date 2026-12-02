import React, { useState, useEffect, useRef, useMemo } from "react";
import { ZoomIn, ZoomOut, Maximize2, Layers } from "lucide-react";

/**
 * Shared node color palette by node type.
 */
export function getGraphNodeColor(type) {
  switch (type) {
    case "project":
      return {
        fill: "#f59e0b",
        stroke: "#fbbf24",
        glow: "rgba(245, 158, 11, 0.4)",
        text: "text-amber-300",
        badge: "bg-amber-500/20 text-amber-300 border-amber-500/30",
      };
    case "screen":
      return {
        fill: "#8b5cf6",
        stroke: "#a78bfa",
        glow: "rgba(139, 92, 246, 0.4)",
        text: "text-purple-300",
        badge: "bg-purple-500/20 text-purple-300 border-purple-500/30",
      };
    case "chat_message":
    default:
      return {
        fill: "#10b981",
        stroke: "#34d399",
        glow: "rgba(16, 185, 129, 0.4)",
        text: "text-emerald-300",
        badge: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
      };
  }
}

/**
 * Compute bounded, force-relaxed node coordinates inside the SVG viewBox.
 */
function computeGraphLayout(nodes = [], links = [], viewW, viewH) {
  const padX = viewW < 650 ? 75 : 95;
  const padTop = 55;
  const padBottom = 75;
  const cx = viewW / 2;
  const cy = viewH / 2;
  const pos = {};

  nodes.forEach((n, idx) => {
    const angle = (idx / Math.max(1, nodes.length)) * 2 * Math.PI;
    const scale = viewW < 650 ? 0.72 : 1;
    const radius =
      (n.type === "project" ? 50 : n.type === "screen" ? 135 : 210) * scale;
    pos[n.id] = {
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius * 0.75,
    };
  });

  const iterations = 160;
  const kRepel = viewW < 650 ? 4200 : 5600;
  const springLen = viewW < 650 ? 78 : 105;
  const kAttract = 0.06;
  const kCenter = 0.014;

  for (let iter = 0; iter < iterations; iter++) {
    const disp = {};
    nodes.forEach((n) => {
      disp[n.id] = { dx: 0, dy: 0 };
    });

    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i].id;
        const b = nodes[j].id;
        const dx = pos[a].x - pos[b].x;
        const dy = pos[a].y - pos[b].y;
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

    links.forEach((l) => {
      const s = pos[l.source];
      const t = pos[l.target];
      if (!s || !t) return;
      const dx = t.x - s.x;
      const dy = t.y - s.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const targetLen =
        l.relation === "belongs_to_project" ? springLen * 1.15 : springLen;
      const force = (dist - targetLen) * kAttract;
      const ux = dx / dist;
      const uy = dy / dist;
      disp[l.source].dx += ux * force;
      disp[l.source].dy += uy * force;
      disp[l.target].dx -= ux * force;
      disp[l.target].dy -= uy * force;
    });

    nodes.forEach((n) => {
      const p = pos[n.id];
      const d = disp[n.id];
      d.dx += (cx - p.x) * kCenter;
      d.dy += (cy - p.y) * kCenter;
      p.x = Math.max(
        padX,
        Math.min(viewW - padX, p.x + Math.max(-12, Math.min(12, d.dx)))
      );
      p.y = Math.max(
        padTop,
        Math.min(viewH - padBottom, p.y + Math.max(-12, Math.min(12, d.dy)))
      );
    });
  }

  return pos;
}

/**
 * Interactive SVG Obsidian-style node-and-link graph canvas with pan, zoom, and hover highlights.
 */
export default function GraphCanvas({
  nodes = [],
  links = [],
  filterType = "all",
  selectedNodeId = null,
  onNodeClick,
  compact = false,
  resetSignal = 0,
  emptyHint = "Snip a screen with the floating avatar or Space + P. Pixel will automatically bisect tabs, extract diagrams, and plant nodes here in SQLite!",
  children,
}) {
  const viewW = compact ? 540 : 900;
  const viewH = compact ? 420 : 560;

  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState(null);

  const panStartRef = useRef({ x: 0, y: 0, origPanX: 0, origPanY: 0 });
  const canvasRef = useRef(null);
  const containerRef = useRef(null);

  const nodePositions = useMemo(
    () => computeGraphLayout(nodes, links, viewW, viewH),
    [nodes, links, viewW, viewH]
  );

  const filteredNodes = useMemo(
    () => nodes.filter((n) => filterType === "all" || n.type === filterType),
    [nodes, filterType]
  );

  const filteredLinks = useMemo(() => {
    const visibleIds = new Set(filteredNodes.map((n) => n.id));
    return links.filter(
      (l) => visibleIds.has(l.source) && visibleIds.has(l.target)
    );
  }, [filteredNodes, links]);

  useEffect(() => {
    setPan({ x: 0, y: 0 });
    setZoom(1);
  }, [resetSignal]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      setZoom((z) =>
        Math.max(0.4, Math.min(2.5, Number((z + delta).toFixed(2))))
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    };
  };

  const handleMouseMove = (e) => {
    if (!isPanning) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    const scaleX = rect && rect.width > 0 ? viewW / rect.width : 1;
    const scaleY = rect && rect.height > 0 ? viewH / rect.height : 1;
    const scale = Math.max(scaleX, scaleY);
    setPan({
      x: panStartRef.current.origPanX + (e.clientX - panStartRef.current.x) * scale,
      y: panStartRef.current.origPanY + (e.clientY - panStartRef.current.y) * scale,
    });
  };

  const handleMouseUp = () => {
    setIsPanning(false);
  };

  const maxLabelLen = compact ? 15 : 20;

  return (
    <div
      ref={containerRef}
      className="flex-1 min-w-0 h-full relative cursor-grab active:cursor-grabbing select-none overflow-hidden bg-zinc-950"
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
          backgroundSize: compact ? "18px 18px" : "24px 24px",
        }}
      />

      {filteredNodes.length === 0 ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 text-zinc-500 gap-2.5">
          <Layers className={`${compact ? "w-7 h-7" : "w-10 h-10"} text-zinc-600 animate-pulse`} />
          <p className={`${compact ? "text-xs" : "text-sm"} font-semibold text-zinc-400`}>
            No Graph Memory Detected
          </p>
          <p className={`${compact ? "text-[11px]" : "text-xs"} max-w-sm text-zinc-500`}>
            {emptyHint}
          </p>
        </div>
      ) : (
        <svg
          ref={canvasRef}
          viewBox={`0 0 ${viewW} ${viewH}`}
          preserveAspectRatio="xMidYMid meet"
          className="w-full h-full block"
        >
          <g
            transform={`translate(${viewW / 2 + pan.x}, ${viewH / 2 + pan.y}) scale(${zoom}) translate(${-viewW / 2}, ${-viewH / 2})`}
          >
            {/* Edges / Connections */}
            <g className="links">
              {filteredLinks.map((link) => {
                const src = nodePositions[link.source];
                const tgt = nodePositions[link.target];
                if (!src || !tgt) return null;

                const isConnectedToFocus =
                  selectedNodeId === link.source ||
                  selectedNodeId === link.target ||
                  hoveredNodeId === link.source ||
                  hoveredNodeId === link.target;

                return (
                  <line
                    key={link.id}
                    x1={src.x}
                    y1={src.y}
                    x2={tgt.x}
                    y2={tgt.y}
                    stroke={
                      isConnectedToFocus
                        ? "rgba(192, 132, 252, 0.75)"
                        : "rgba(168, 85, 247, 0.28)"
                    }
                    strokeWidth={link.relation === "belongs_to_project" ? 2.4 : 1.5}
                    strokeDasharray={
                      link.relation === "branch_from" ? "4 4" : "none"
                    }
                  />
                );
              })}
            </g>

            {/* Nodes / Floating Bubbles */}
            <g className="nodes">
              {filteredNodes.map((n) => {
                const pos = nodePositions[n.id] || { x: viewW / 2, y: viewH / 2 };
                const color = getGraphNodeColor(n.type);
                const isSelected = selectedNodeId === n.id;
                const isHovered = hoveredNodeId === n.id;
                const baseRadius =
                  n.type === "project"
                    ? compact ? 19 : 24
                    : n.type === "screen"
                    ? compact ? 14 : 18
                    : compact ? 10 : 13;
                const radius = isHovered ? baseRadius + 3 : baseRadius;

                return (
                  <g
                    key={n.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    className="cursor-pointer"
                    onMouseDown={(e) => e.stopPropagation()}
                    onMouseEnter={() => setHoveredNodeId(n.id)}
                    onMouseLeave={() =>
                      setHoveredNodeId((prev) => (prev === n.id ? null : prev))
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onNodeClick?.(n);
                    }}
                  >
                    {/* Stable Hit Target (prevents hover edge flicker) */}
                    <circle r={baseRadius + 11} fill="transparent" />

                    {/* Outer Glow */}
                    <circle
                      r={radius + (isSelected ? 8 : isHovered ? 6 : 4)}
                      fill={color.glow}
                      className={isSelected ? "animate-pulse" : ""}
                    />

                    {/* Main Node Circle */}
                    <circle
                      r={radius}
                      fill={color.fill}
                      stroke={isSelected || isHovered ? "#ffffff" : color.stroke}
                      strokeWidth={isSelected ? 2.8 : isHovered ? 2 : 1.5}
                    />

                    {/* Node Label Text */}
                    <text
                      y={baseRadius + (compact ? 13 : 16)}
                      textAnchor="middle"
                      fill={isHovered || isSelected ? "#ffffff" : "#e4e4e7"}
                      fontSize={
                        compact
                          ? isHovered || isSelected ? "10.5" : "9.5"
                          : isHovered || isSelected ? "11" : "10"
                      }
                      fontWeight="600"
                      className="pointer-events-none select-none font-sans"
                    >
                      {n.name?.length > maxLabelLen
                        ? `${n.name.slice(0, maxLabelLen)}...`
                        : n.name}
                    </text>
                  </g>
                );
              })}
            </g>
          </g>
        </svg>
      )}

      {/* Floating Canvas Controls (Zoom In/Out & Fit to View) */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={`absolute ${
          compact ? "top-2.5 right-2.5 p-1 rounded-xl" : "bottom-4 left-4 p-1.5 rounded-2xl"
        } flex gap-1 bg-zinc-900/90 border border-white/10 backdrop-blur-md shadow-xl z-10`}
      >
        <button
          onClick={() =>
            setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))
          }
          className={`${compact ? "p-1" : "p-1.5"} rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white transition-colors`}
          title="Zoom In"
        >
          <ZoomIn className={compact ? "w-3.5 h-3.5" : "w-4 h-4"} />
        </button>
        <button
          onClick={() =>
            setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))
          }
          className={`${compact ? "p-1" : "p-1.5"} rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white transition-colors`}
          title="Zoom Out"
        >
          <ZoomOut className={compact ? "w-3.5 h-3.5" : "w-4 h-4"} />
        </button>
        <div
          className={`${
            compact ? "px-1.5 text-[9.5px]" : "px-2 text-[10px]"
          } py-1 font-mono text-zinc-400 flex items-center`}
        >
          {Math.round(zoom * 100)}%
        </div>
        <button
          onClick={() => {
            setPan({ x: 0, y: 0 });
            setZoom(1);
          }}
          className={`${compact ? "p-1" : "p-1.5"} rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white transition-colors`}
          title="Fit to View"
        >
          <Maximize2 className={compact ? "w-3 h-3" : "w-3.5 h-3.5"} />
        </button>
      </div>

      {children}
    </div>
  );
}
