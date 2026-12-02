import React, { useState, useEffect } from "react";
import { apiFetch } from "../utils/api";
import GraphCanvas, { getGraphNodeColor } from "./GraphCanvas";
import {
  GitBranch,
  RefreshCw,
  Sparkles,
  Send,
  X,
  RotateCcw,
  Clock
} from "lucide-react";

export default function KnowledgeGraphExplorer({ onSelectBranch }) {
  // Graph Data
  const [graphData, setGraphData] = useState({ nodes: [], links: [] });
  const [isLoading, setIsLoading] = useState(false);
  const [filterType, setFilterType] = useState("all"); // "all" | "project" | "screen" | "chat_message"
  const [resetSignal, setResetSignal] = useState(0);

  // Selected Node & Lineage Context State
  const [selectedNode, setSelectedNode] = useState(null);
  const [branchChain, setBranchChain] = useState([]);
  const [isChainLoading, setIsChainLoading] = useState(false);
  const [branchInput, setBranchInput] = useState("");
  const [isBranchChatLoading, setIsBranchChatLoading] = useState(false);

  // Fetch graph from backend
  const fetchGraph = async () => {
    setIsLoading(true);
    try {
      const data = await apiFetch("http://localhost:5001/graph");
      if (data && data.nodes) {
        setGraphData(data);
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
            onClick={() => setResetSignal((s) => s + 1)}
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
        <GraphCanvas
          nodes={graphData.nodes}
          links={graphData.links}
          filterType={filterType}
          selectedNodeId={selectedNode?.id}
          onNodeClick={handleNodeClick}
          resetSignal={resetSignal}
        />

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
                    getGraphNodeColor(selectedNode.type).text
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
