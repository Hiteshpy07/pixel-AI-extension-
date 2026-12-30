import React from "react";
import { Terminal, Copy, Check } from "lucide-react";

/**
 * Render inline markdown tokens: **bold**, *italic*, and `inline code`.
 * Supports nested inline code inside bold/italic (e.g. **`code`**).
 */
function renderInline(text, keyPrefix = "inl") {
  if (!text) return null;

  const tokens = [];
  const pattern = /(\*\*[^*]+?\*\*|`[^`]+?`|\*(?!\s)[^*\n]+?(?<!\s)\*)/g;
  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith("**") && token.endsWith("**")) {
      tokens.push(
        <strong key={key} className="font-semibold text-white">
          {renderInline(token.slice(2, -2), `${key}-b`)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      tokens.push(
        <code
          key={key}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-zinc-800/90 border border-white/10 text-purple-200 font-mono text-[11px] break-all"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      tokens.push(
        <em key={key} className="italic text-zinc-300">
          {renderInline(token.slice(1, -1), `${key}-i`)}
        </em>
      );
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

/**
 * Render prose blocks (headings, bullets, numbered lists, paragraphs) cleanly.
 */
function renderProseBlock(blockText, blockKey) {
  const lines = blockText.split("\n");
  const elements = [];
  let listItems = [];
  let listType = null; // "ul" | "ol"

  const flushList = () => {
    if (listItems.length === 0) return;
    if (listType === "ol") {
      elements.push(
        <ol
          key={`${blockKey}-ol-${elements.length}`}
          className="flex flex-col gap-1.5 my-1.5 pl-4 list-decimal marker:text-purple-400 marker:font-semibold"
        >
          {listItems}
        </ol>
      );
    } else {
      elements.push(
        <ul
          key={`${blockKey}-ul-${elements.length}`}
          className="flex flex-col gap-1.5 my-1.5"
        >
          {listItems}
        </ul>
      );
    }
    listItems = [];
    listType = null;
  };

  lines.forEach((line, lineIdx) => {
    const key = `${blockKey}-l-${lineIdx}`;
    const trimmed = line.trim();

    if (!trimmed) {
      flushList();
      return;
    }

    // Headings: #, ##, ###, ####
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const sizeClass =
        level === 1
          ? "text-sm font-bold text-white mt-2 mb-1"
          : level === 2
          ? "text-[13px] font-bold text-white mt-2 mb-0.5"
          : "text-xs font-semibold text-purple-200 mt-1.5 mb-0.5";
      elements.push(
        <div key={key} className={sizeClass}>
          {renderInline(headingMatch[2], key)}
        </div>
      );
      return;
    }

    // Unordered bullet (* or -) with optional indentation
    const bulletMatch = line.match(/^(\s*)[*-]\s+(.+)$/);
    if (bulletMatch) {
      if (listType === "ol") flushList();
      listType = "ul";
      const isNested = bulletMatch[1].length >= 2;
      listItems.push(
        <li
          key={key}
          className={`flex items-start gap-2 leading-relaxed text-zinc-200 text-xs ${
            isNested ? "pl-4" : ""
          }`}
        >
          <span
            className={`shrink-0 mt-[7px] rounded-full ${
              isNested
                ? "w-1 h-1 border border-purple-400"
                : "w-1.5 h-1.5 bg-purple-400"
            }`}
          />
          <span className="min-w-0 flex-1">
            {renderInline(bulletMatch[2], key)}
          </span>
        </li>
      );
      return;
    }

    // Ordered list (1. 2. ...)
    const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (orderedMatch) {
      if (listType === "ul") flushList();
      listType = "ol";
      listItems.push(
        <li key={key} className="leading-relaxed text-zinc-200 text-xs pl-1">
          {renderInline(orderedMatch[1], key)}
        </li>
      );
      return;
    }

    // Plain paragraph line
    flushList();
    elements.push(
      <p key={key} className="leading-relaxed text-zinc-200 text-xs my-1">
        {renderInline(trimmed, key)}
      </p>
    );
  });

  flushList();
  return elements;
}

/**
 * Full markdown renderer supporting fenced code blocks, headings, lists, bold, italic, and inline code.
 */
export function renderMarkdown(content, { copiedCodeIndex, onCopyCode } = {}) {
  if (!content) return null;
  const parts = content.split(/(```[\s\S]*?```)/g);

  return parts.map((part, index) => {
    if (part.startsWith("```") && part.endsWith("```")) {
      const codeLines = part.slice(3, -3).trim().split("\n");
      const firstLine = (codeLines[0] || "").trim();
      const isLang = /^[a-zA-Z0-9_-]+$/.test(firstLine);
      const language = isLang ? firstLine : "code";
      const code = (isLang ? codeLines.slice(1) : codeLines).join("\n");

      return (
        <div
          key={`code-${index}`}
          className="my-2 rounded-xl overflow-hidden border border-white/10 bg-zinc-950 font-mono text-xs"
        >
          <div className="flex items-center justify-between px-3 py-1 bg-zinc-900 border-b border-white/5 text-[10.5px] text-zinc-400">
            <div className="flex items-center gap-1.5 font-sans">
              <Terminal className="w-3 h-3 text-purple-400" />
              <span>{language}</span>
            </div>
            {onCopyCode && (
              <button
                onClick={() => onCopyCode(code, index)}
                className="flex items-center gap-1 text-zinc-400 hover:text-white transition-colors py-0.5 px-1.5 rounded hover:bg-white/5"
              >
                {copiedCodeIndex === index ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedCodeIndex === index ? "Copied" : "Copy"}</span>
              </button>
            )}
          </div>
          <pre className="p-2.5 text-[11px] leading-relaxed text-purple-200/90 overflow-x-auto whitespace-pre font-mono">
            <code>{code}</code>
          </pre>
        </div>
      );
    }

    return (
      <div key={`prose-${index}`} className="font-sans">
        {renderProseBlock(part, `b-${index}`)}
      </div>
    );
  });
}
