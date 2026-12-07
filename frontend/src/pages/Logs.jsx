import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import api from "../api.js";
import axios from "axios";
import { useSocket } from "../context/SocketContext.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import {
  ArrowDownCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Hash,
  Loader2,
  Lock,
  Search,
  Terminal,
  X
} from "lucide-react";

const ALLOW_SOCKET_TIERS = ["PRO", "ENTERPRISE"];
const MAX_LOG_CHARS = 500_000;

const LEVEL_FILTERS = [
  { key: "all", label: "All" },
  { key: "command", label: "Commands" },
  { key: "warning", label: "Warnings" },
  { key: "error", label: "Errors" }
];

function trimLogTail(text) {
  if (!text || text.length <= MAX_LOG_CHARS) return text;
  return "... [earlier logs truncated] ...\n" + text.slice(-MAX_LOG_CHARS);
}

function classifyLogLine(line) {
  const lower = String(line || "").toLowerCase();
  const trimmed = lower.trim();
  if (
    lower.includes("error") ||
    lower.includes("err!") ||
    lower.includes("failed") ||
    trimmed.startsWith("=== build error")
  ) {
    return "error";
  }
  if (lower.includes("warn") || trimmed.startsWith("[warn")) {
    return "warning";
  }
  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("> ") ||
    trimmed.startsWith("[detector]") ||
    trimmed.startsWith("[health check]") ||
    trimmed.startsWith("step ") ||
    trimmed.startsWith("===")
  ) {
    return "command";
  }
  return "info";
}

function renderWithQueryHighlight(text, searchQuery) {
  if (!searchQuery) return text;
  const escaped = searchQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!escaped) return text;
  const regex = new RegExp(`(${escaped})`, "gi");
  const segments = String(text).split(regex);
  return segments.map((seg, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="bg-amber-200/75 text-amber-950 rounded px-0.5">
        {seg}
      </mark>
    ) : (
      seg
    )
  );
}

const highlightKeywords = (text, searchQuery) => {
  if (!text) return "";
  if (searchQuery) {
    return renderWithQueryHighlight(text, searchQuery);
  }
  const parts = text.split(/(\s+)/);
  return parts.map((part, i) => {
    if (part.match(/^[0-9.]+s$/)) {
      return (
        <span key={i} className="text-amber-700 font-semibold">
          {part}
        </span>
      );
    }

    if (part.startsWith("http://") || part.startsWith("https://")) {
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-600 underline decoration-blue-600/30 hover:text-blue-800"
        >
          {part}
        </a>
      );
    }

    if (part === "npm") {
      return (
        <span key={i} className="text-red-600 font-semibold">
          {part}
        </span>
      );
    }
    if (["install", "run", "build", "dev"].includes(part)) {
      return (
        <span key={i} className="text-cyan-700 font-medium">
          {part}
        </span>
      );
    }
    if (part.startsWith("sha256:")) {
      return (
        <span key={i} className="text-indigo-600">
          {part.substring(0, 12)}...
        </span>
      );
    }
    return part;
  });
};

const LogLine = React.memo(function LogLine({
  line,
  lineNumber,
  showLineNumbers,
  searchQuery
}) {
  const cleanLine = line ? line.replace(/\r/g, "").trimEnd() : "";
  if (!cleanLine) return null;

  const lineGutter = showLineNumbers ? (
    <span className="select-none text-[11px] text-neutral-400 w-[5.5ch] min-w-[5.5ch] text-right pr-3 shrink-0 tabular-nums">
      {lineNumber}
    </span>
  ) : null;

  if (cleanLine.startsWith("===") || cleanLine.includes("BUILD FINISHED")) {
    return (
      <div className="flex items-start py-3.5 mt-2 font-semibold text-emerald-700 border-t border-neutral-200 tracking-wide">
        {lineGutter}
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">
          {renderWithQueryHighlight(cleanLine, searchQuery)}
        </span>
      </div>
    );
  }

  if (cleanLine.trim().startsWith("#")) {
    const stepMatch = cleanLine.match(/^(#\d+)\s+(.*)/);
    if (stepMatch) {
      return (
        <div className="flex items-start gap-3 py-0.5 group hover:bg-neutral-100/80 -mx-2 px-2 rounded">
          {lineGutter}
          <span className="text-blue-600 font-semibold min-w-[35px] shrink-0 select-none opacity-85 group-hover:opacity-100">
            {stepMatch[1]}
          </span>
          <span className="text-neutral-900 min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">
            {highlightKeywords(stepMatch[2], searchQuery)}
          </span>
        </div>
      );
    }
  }

  if (cleanLine.toLowerCase().includes("error") || cleanLine.toLowerCase().includes("failed")) {
    return (
      <div className="flex items-start border-l-[3px] border-red-500 bg-red-50/80 pl-3.5 pr-2 py-1 rounded-r my-0.5">
        {lineGutter}
        <span className="text-red-700 min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap leading-relaxed">
          {renderWithQueryHighlight(cleanLine, searchQuery)}
        </span>
      </div>
    );
  }

  if (cleanLine.toLowerCase().includes("warn")) {
    return (
      <div className="flex items-start border-l-[3px] border-amber-500 bg-amber-50/80 pl-3.5 pr-2 py-1 rounded-r my-0.5">
        {lineGutter}
        <span className="text-amber-800 min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap leading-relaxed">
          {renderWithQueryHighlight(cleanLine, searchQuery)}
        </span>
      </div>
    );
  }

  if (cleanLine.includes("DONE") || cleanLine.includes("success")) {
    return (
      <div className="flex items-start gap-3 text-emerald-700 font-medium py-1">
        {lineGutter}
        <span className="text-emerald-600 font-bold min-w-[35px] shrink-0">✓</span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">
          {renderWithQueryHighlight(cleanLine, searchQuery)}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`flex items-start text-neutral-700 py-[2px] hover:bg-neutral-100/70 hover:text-neutral-950 -mx-2 px-2 rounded ${
        showLineNumbers ? "" : "pl-[47px]"
      }`}
    >
      {lineGutter}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">
        {highlightKeywords(cleanLine, searchQuery)}
      </span>
    </div>
  );
});

export default function Logs({ previewId, onClose, embeddedHeightClass = "" }) {
  const params = useParams();
  const id = previewId || params.id;
  const isEmbedded = !!previewId;

  const [logs, setLogs] = useState("");
  const [status, setStatus] = useState("loading");
  const [fetchError, setFetchError] = useState(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [levelFilter, setLevelFilter] = useState("all");
  const [showLineNumbers, setShowLineNumbers] = useState(false);
  const [copied, setCopied] = useState(false);

  const { socket, joinPreview, leavePreview } = useSocket();
  const { tier: userTier } = useAuth();
  const isMounted = useRef(true);
  const token = localStorage.getItem("token");
  const navigate = useNavigate();
  const logContainerRef = useRef(null);
  const bufferRef = useRef("");
  const rafIdRef = useRef(null);

  const scrollToBottom = useCallback(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, []);

  const appendToLogBuffer = useCallback((chunk) => {
    if (!chunk) return;
    bufferRef.current += chunk.replace(/\r/g, "");
    if (!rafIdRef.current) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (!isMounted.current) return;
        const toAppend = bufferRef.current;
        bufferRef.current = "";
        if (toAppend) {
          setLogs((prev) => trimLogTail(prev + toAppend));
        }
      });
    }
  }, []);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const loadSavedLogs = React.useCallback(
    (signal) => {
      if (!token) {
        if (!isEmbedded) navigate("/");
        return;
      }

      setLogs("");
      setFetchError(null);
      setStatus("loading");

      api
        .get(`/api/preview/${id}/logs`, {
          headers: { Authorization: `Bearer ${token}` },
          signal
        })
        .then((res) => {
          if (isMounted.current) {
            setLogs(trimLogTail((res.data.logs || "").replace(/\r/g, "")));
            setStatus("ready");
          }
        })
        .catch((err) => {
          if (axios.isCancel(err)) return;
          console.error(err);
          if (isMounted.current) {
            setFetchError(
              err?.response?.data?.message ||
                err?.response?.data?.error ||
                "Unable to load saved build logs."
            );
            setStatus("ready");
          }
        });
    },
    [id, token, navigate, isEmbedded]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadSavedLogs(controller.signal);
    return () => controller.abort();
  }, [loadSavedLogs]);

  useEffect(() => {
    if (!token || !socket) return;

    if (!ALLOW_SOCKET_TIERS.includes(userTier)) return;

    joinPreview(id);

    const handleLog = ({ chunk }) => {
      if (!isMounted.current) return;
      appendToLogBuffer(chunk);
    };

    const handleLogFinish = ({ url }) => {
      if (isMounted.current) appendToLogBuffer(`\n\n=== BUILD FINISHED: ${url || ""} ===\n`);
    };

    const handleLogError = ({ message }) => {
      if (isMounted.current) appendToLogBuffer(`\n\n=== BUILD ERROR: ${message || ""} ===\n`);
    };

    socket.on("log", handleLog);
    socket.on("log-finish", handleLogFinish);
    socket.on("log-error", handleLogError);

    return () => {
      socket.off("log", handleLog);
      socket.off("log-finish", handleLogFinish);
      socket.off("log-error", handleLogError);
      leavePreview(id);
    };
  }, [id, token, userTier, socket, joinPreview, leavePreview, appendToLogBuffer]);

  useEffect(() => {
    if (autoScroll && !searchQuery && levelFilter === "all") {
      scrollToBottom();
    }
  }, [logs, autoScroll, searchQuery, levelFilter, scrollToBottom]);

  const handleScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.target;
    const isAtBottom = scrollHeight - scrollTop <= clientHeight + 50;
    setAutoScroll(isAtBottom);
  };

  const trimmedQuery = searchQuery.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();

  const { filteredEntries, hasRawLines } = useMemo(() => {
    const splitLines = logs.split("\n");
    const nonEmptyCount = splitLines.filter((l) => l.replace(/\r/g, "").trim()).length;
    const entries = [];
    splitLines.forEach((rawLine, idx) => {
      const clean = rawLine.replace(/\r/g, "").trimEnd();
      if (!clean) return;
      if (levelFilter !== "all" && classifyLogLine(clean) !== levelFilter) return;
      if (normalizedQuery && !clean.toLowerCase().includes(normalizedQuery)) return;
      entries.push({ line: clean, lineNumber: idx + 1 });
    });
    return { filteredEntries: entries, hasRawLines: nonEmptyCount > 0 };
  }, [logs, levelFilter, normalizedQuery]);

  const copyLogs = async () => {
    try {
      await navigator.clipboard.writeText(logs);
      setCopied(true);
      setTimeout(() => {
        if (isMounted.current) setCopied(false);
      }, 2000);
    } catch {
      // ignore clipboard permissions error in unsupported envs
    }
  };

  const downloadLogs = () => {
    if (!logs) return;
    const blob = new Blob([logs], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `preview-${id || "build"}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const containerHeightClass = embeddedHeightClass
    ? embeddedHeightClass
    : isEmbedded
      ? "h-full"
      : "min-h-screen";

  const consolePanel = (
    <div
      className={`flex flex-col bg-white text-neutral-900 font-sans ${
        isEmbedded ? containerHeightClass : "flex-1 min-h-[540px] border border-neutral-200 rounded-xl shadow-xs overflow-hidden"
      }`}
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-neutral-200 bg-white">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 bg-neutral-50 border border-neutral-200 rounded-lg text-neutral-700 shrink-0 relative">
            <Terminal className="w-4 h-4" />
            <span
              aria-hidden="true"
              className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                status === "loading" ? "bg-amber-500 animate-pulse" : "bg-emerald-500"
              }`}
            />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-neutral-950 font-semibold tracking-tight text-sm">Build Logs</h2>
              <span
                title={id || ""}
                className="font-mono text-[11px] bg-neutral-100 border border-neutral-200 px-1.5 py-0.5 rounded text-neutral-700 shrink-0"
              >
                {id ? id.slice(0, 8) : "—"}
              </span>
              {!ALLOW_SOCKET_TIERS.includes(userTier) && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 shrink-0 whitespace-nowrap">
                  <Lock size={10} className="shrink-0" /> Live logs locked
                </span>
              )}
            </div>
            <p className="text-[11px] text-neutral-500 mt-0.5">
              {status === "loading"
                ? "Fetching saved build stream..."
                : ALLOW_SOCKET_TIERS.includes(userTier)
                  ? "Real-time build stream connected"
                  : "Saved build output"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowLineNumbers((prev) => !prev)}
            className={`p-2 rounded-md border transition-[transform,background-color,border-color,color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] ${
              showLineNumbers
                ? "bg-neutral-900 border-neutral-900 text-white"
                : "bg-white border-neutral-200 text-neutral-600 hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-950"
            }`}
            title="Toggle line numbers"
            aria-label="Toggle line numbers"
            aria-pressed={showLineNumbers}
          >
            <Hash size={15} />
          </button>
          <button
            type="button"
            onClick={downloadLogs}
            disabled={!logs}
            className="p-2 bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 rounded-md transition-[transform,background-color,border-color,color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] text-neutral-600 hover:text-neutral-950 disabled:opacity-40 disabled:cursor-not-allowed"
            title="Download logs"
            aria-label="Download logs"
          >
            <Download size={15} />
          </button>
          <button
            type="button"
            onClick={copyLogs}
            className="p-2 bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 rounded-md transition-[transform,background-color,border-color,color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] text-neutral-600 hover:text-neutral-950 inline-flex items-center gap-1"
            title="Copy"
            aria-label="Copy"
          >
            {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 rounded-md transition-[transform,background-color,border-color,color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] text-neutral-600 hover:text-neutral-950 ml-0.5"
              title="Close"
              aria-label="Close"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="px-5 py-2.5 border-b border-neutral-200 bg-neutral-50/70 flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter logs by keyword..."
            aria-label="Search build logs"
            className="w-full pl-8 pr-8 py-1.5 text-xs bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear log search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            aria-hidden={!(trimmedQuery || levelFilter !== "all")}
            className={`text-[11px] text-neutral-600 font-medium tabular-nums min-w-[10ch] text-right ${
              trimmedQuery || levelFilter !== "all" ? "" : "invisible"
            }`}
          >
            {new Intl.NumberFormat("en-US").format(filteredEntries.length)}{" "}
            {filteredEntries.length === 1 ? "match" : "matches"}
          </span>

          <div
            role="group"
            aria-label="Filter log level"
            className="flex flex-wrap max-w-full bg-neutral-200/70 p-0.5 rounded-lg text-xs"
          >
            {LEVEL_FILTERS.map((opt) => {
              const isSelected = levelFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setLevelFilter(opt.key)}
                  className={`relative z-10 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                    isSelected ? "text-white" : "text-neutral-600 hover:text-neutral-950"
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId={`logs-level-pill-${id || "panel"}`}
                      transition={{ type: "spring", duration: 0.22, bounce: 0 }}
                      className="absolute inset-0 bg-neutral-900 rounded-md -z-10"
                    />
                  )}
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Log Stream Body */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={logContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto overscroll-contain overflow-x-hidden p-5 bg-[#fafafa] text-neutral-700 font-mono text-[13px] custom-scrollbar scroll-smooth"
        >
        {status === "loading" && !logs ? (
          <div className="flex flex-col items-center justify-center h-full min-h-[220px] text-neutral-500 gap-3 font-sans">
            <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
            <span className="text-xs font-medium tracking-wide text-neutral-500">
              Loading build logs...
            </span>
          </div>
        ) : fetchError && !hasRawLines ? (
          <div className="py-12 px-4 text-center space-y-3 text-xs font-sans">
            <p className="text-red-700 font-medium [overflow-wrap:anywhere]">{fetchError}</p>
            <button
              type="button"
              onClick={() => loadSavedLogs()}
              className="px-3.5 py-1.5 bg-white hover:bg-red-50 border border-red-200 text-red-700 rounded-md font-medium transition-colors"
            >
              Retry loading logs
            </button>
          </div>
        ) : hasRawLines && filteredEntries.length === 0 ? (
          <div className="py-12 text-center space-y-3 text-xs text-neutral-600 font-sans">
            <p>No log lines match the active search or severity filter.</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setLevelFilter("all");
              }}
              className="px-3 py-1.5 bg-white hover:bg-neutral-50 border border-neutral-200 hover:border-neutral-300 text-neutral-800 rounded-md font-medium transition-colors"
            >
              Reset log filter
            </button>
          </div>
        ) : !hasRawLines ? (
          <div className="py-14 text-center space-y-2 text-xs text-neutral-500 font-sans">
            <Terminal className="w-5 h-5 text-neutral-400 mx-auto" />
            <p className="text-neutral-900 font-medium">No build logs recorded yet</p>
            <p className="text-neutral-500">Logs will stream here once a build starts running.</p>
          </div>
        ) : (
          <div className="font-mono leading-relaxed tracking-wide text-[12px] md:text-[13px]">
            {filteredEntries.map((entry) => (
              <LogLine
                key={entry.lineNumber}
                line={entry.line}
                lineNumber={entry.lineNumber}
                showLineNumbers={showLineNumbers}
                searchQuery={trimmedQuery}
              />
            ))}
            <div className="mt-2 ml-[47px] animate-pulse w-2 h-4 bg-neutral-400 inline-block align-middle" />
          </div>
        )}
        </div>
        {!autoScroll && (
          <button
            type="button"
            onClick={() => {
              setAutoScroll(true);
              scrollToBottom();
            }}
            className="absolute bottom-3 right-4 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/95 backdrop-blur-sm text-blue-700 border border-blue-200 text-xs font-medium rounded-full shadow-sm hover:bg-blue-50 transition-colors"
          >
            <ArrowDownCircle size={14} />
            <span>Resume</span>
          </button>
        )}
      </div>

      {/* Subtle Footer Bar */}
      <div className="px-5 py-2 border-t border-neutral-200 bg-white flex items-center justify-between text-[11px] text-neutral-500">
        <span className="font-mono tabular-nums">
          {new Intl.NumberFormat("en-US").format(filteredEntries.length)}{" "}
          {filteredEntries.length === 1 ? "line" : "lines"}
          {showLineNumbers ? " · line numbers on" : ""}
        </span>
        <span>{autoScroll ? "Following stream" : "Scroll paused"}</span>
      </div>

      <style>{`.custom-scrollbar::-webkit-scrollbar { width: 6px; } .custom-scrollbar::-webkit-scrollbar-track { background: transparent; } .custom-scrollbar::-webkit-scrollbar-thumb { background-color: #d4d4d8; border-radius: 20px; } .custom-scrollbar::-webkit-scrollbar-thumb:hover { background-color: #a1a1aa; }`}</style>
    </div>
  );

  if (isEmbedded) {
    return consolePanel;
  }

  return (
    <div className="min-h-svh bg-[#fafafa] text-neutral-900 font-sans flex flex-col">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 md:px-10 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-lg inline-flex items-center gap-1.5 transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Dashboard
            </button>
            <div className="h-4 w-px bg-neutral-200 shrink-0 hidden sm:block" aria-hidden="true" />
            <div className="min-w-0 hidden sm:block">
              <p className="text-xs text-neutral-500">
                Preview <span className="font-mono text-neutral-800">{id}</span>
              </p>
            </div>
          </div>

          {id && (
            <Link
              to={`/previews/${id}`}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <span>Preview Details</span>
              <ExternalLink className="w-3.5 h-3.5 text-neutral-400" />
            </Link>
          )}
        </div>
      </header>

      <main className="max-w-6xl mx-auto w-full px-6 md:px-10 py-6 flex-1 flex flex-col">
        {consolePanel}
      </main>
    </div>
  );
}
