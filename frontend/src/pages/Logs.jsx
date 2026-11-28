import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api from "../api.js";
import axios from "axios";
import { useSocket } from "../context/SocketContext.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import {
  X,
  Copy,
  Check,
  Download,
  Hash,
  Loader2,
  ArrowDownCircle,
  Lock,
  Search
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
      <mark key={i} className="bg-amber-400/30 text-amber-200 rounded px-0.5">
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
        <span key={i} className="text-yellow-400 font-bold">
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
          className="text-blue-400 underline decoration-blue-400/30 hover:text-blue-300"
        >
          {part}
        </a>
      );
    }

    if (part === "npm") {
      return (
        <span key={i} className="text-red-400 font-semibold">
          {part}
        </span>
      );
    }
    if (["install", "run", "build", "dev"].includes(part)) {
      return (
        <span key={i} className="text-cyan-400">
          {part}
        </span>
      );
    }
    if (part.startsWith("sha256:")) {
      return (
        <span key={i} className="text-purple-400">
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
    <span className="select-none text-[11px] text-neutral-600 w-9 text-right pr-3 shrink-0 tabular-nums">
      {lineNumber}
    </span>
  ) : null;

  if (cleanLine.startsWith("===") || cleanLine.includes("BUILD FINISHED")) {
    return (
      <div className="flex items-start py-4 mt-2 font-bold text-emerald-400 border-t border-white/10 tracking-wider">
        {lineGutter}
        <span className="break-all whitespace-pre-wrap">
          {renderWithQueryHighlight(cleanLine, searchQuery)}
        </span>
      </div>
    );
  }

  if (cleanLine.trim().startsWith("#")) {
    const stepMatch = cleanLine.match(/^(#\d+)\s+(.*)/);
    if (stepMatch) {
      return (
        <div className="flex items-start gap-3 py-0.5 group hover:bg-white/5 -mx-2 px-2 rounded transition-colors">
          {lineGutter}
          <span className="text-blue-500 font-bold min-w-[35px] shrink-0 select-none opacity-80 group-hover:opacity-100">
            {stepMatch[1]}
          </span>
          <span className="text-gray-300 break-all whitespace-pre-wrap">
            {highlightKeywords(stepMatch[2], searchQuery)}
          </span>
        </div>
      );
    }
  }

  if (cleanLine.toLowerCase().includes("error") || cleanLine.toLowerCase().includes("failed")) {
    return (
      <div className="flex items-start border-l-[3px] border-red-500 bg-red-500/5 pl-4 py-1">
        {lineGutter}
        <span className="text-red-400 break-all whitespace-pre-wrap leading-relaxed">
          {renderWithQueryHighlight(cleanLine, searchQuery)}
        </span>
      </div>
    );
  }

  if (cleanLine.toLowerCase().includes("warn")) {
    return (
      <div className="flex items-start border-l-[3px] border-amber-500/70 bg-amber-500/5 pl-4 py-1">
        {lineGutter}
        <span className="text-amber-300 break-all whitespace-pre-wrap leading-relaxed">
          {renderWithQueryHighlight(cleanLine, searchQuery)}
        </span>
      </div>
    );
  }

  if (cleanLine.includes("DONE") || cleanLine.includes("success")) {
    return (
      <div className="flex items-start gap-3 text-emerald-400 font-medium py-1">
        {lineGutter}
        <span className="text-blue-500 font-bold min-w-[35px] shrink-0 opacity-50">✓</span>
        <span className="break-all whitespace-pre-wrap">
          {renderWithQueryHighlight(cleanLine, searchQuery)}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`flex items-start text-gray-400 break-all whitespace-pre-wrap py-[1px] hover:text-gray-200 transition-colors ${
        showLineNumbers ? "" : "pl-[47px]"
      }`}
    >
      {lineGutter}
      <span>{highlightKeywords(cleanLine, searchQuery)}</span>
    </div>
  );
});

export default function Logs({ previewId, onClose, embeddedHeightClass = "" }) {
  const params = useParams();
  const id = previewId || params.id;
  const isEmbedded = !!previewId;

  const [logs, setLogs] = useState("");
  const [status, setStatus] = useState("loading");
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

  useEffect(() => {
    if (!token) {
      if (!isEmbedded) navigate("/");
      return;
    }

    const controller = new AbortController();

    setLogs("");
    setStatus("loading");

    api
      .get(`/api/preview/${id}/logs`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal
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
          setLogs((prev) => prev + "\n[Error fetching saved logs]");
          setStatus("ready");
        }
      });

    return () => controller.abort();
  }, [id, token, navigate, isEmbedded]);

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

  return (
    <div
      className={`flex flex-col bg-[#09090b] text-gray-300 font-mono text-[13px] ${containerHeightClass}`}
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-white/5 bg-[#09090b]/80 backdrop-blur-md sticky top-0 z-20">
        <div className="flex items-center gap-4">
          <div
            className={`w-2.5 h-2.5 rounded-full shadow-[0_0_10px_rgba(234,179,8,0.4)] ${
              status === "loading"
                ? "bg-amber-500 animate-pulse"
                : "bg-emerald-500 shadow-[0_0_10px_rgba(34,197,94,0.4)]"
            }`}
          />
          <div>
            <h2 className="text-white font-semibold tracking-tight text-sm">Build Logs</h2>
            <div className="flex items-center gap-2 text-[11px] text-gray-500 font-mono mt-0.5">
              <span>ID:</span>
              <span className="bg-white/10 px-1.5 py-0.5 rounded text-gray-300">
                {id?.slice(0, 8)}
              </span>
              {!ALLOW_SOCKET_TIERS.includes(userTier) && (
                <span className="flex items-center gap-1 text-amber-500 bg-amber-500/10 px-1.5 py-0.5 rounded ml-2 border border-amber-500/20">
                  <Lock size={10} /> Live logs locked
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {!autoScroll && (
            <button
              type="button"
              onClick={() => {
                setAutoScroll(true);
                scrollToBottom();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-500/10 text-blue-400 text-xs font-medium rounded-full hover:bg-blue-500/20 transition-all mr-1"
            >
              <ArrowDownCircle size={14} />
              <span>Resume</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowLineNumbers((prev) => !prev)}
            className={`p-2 rounded-lg transition-colors ${
              showLineNumbers
                ? "bg-white/15 text-white"
                : "text-gray-500 hover:bg-white/10 hover:text-white"
            }`}
            title="Toggle line numbers"
            aria-label="Toggle line numbers"
            aria-pressed={showLineNumbers}
          >
            <Hash size={16} />
          </button>
          <button
            type="button"
            onClick={downloadLogs}
            disabled={!logs}
            className="p-2 hover:bg-white/10 rounded-lg transition-colors text-gray-500 hover:text-white disabled:opacity-40"
            title="Download logs"
            aria-label="Download logs"
          >
            <Download size={16} />
          </button>
          <button
            type="button"
            onClick={copyLogs}
            className="p-2 hover:bg-white/10 rounded-lg transition-colors text-gray-500 hover:text-white inline-flex items-center gap-1"
            title="Copy"
            aria-label="Copy"
          >
            {copied ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 hover:bg-white/10 rounded-lg transition-colors text-gray-500 hover:text-white"
              title="Close"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="px-6 py-2.5 border-b border-white/10 bg-white/[0.02] flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter logs by keyword..."
            aria-label="Search build logs"
            className="w-full pl-8 pr-8 py-1.5 text-xs bg-white/5 border border-white/10 rounded-md text-gray-200 placeholder:text-gray-500 focus:outline-none focus:border-white/30"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear log search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(trimmedQuery || levelFilter !== "all") && (
            <span className="text-[11px] text-gray-400">
              {filteredEntries.length} {filteredEntries.length === 1 ? "match" : "matches"}
            </span>
          )}

          <div
            role="group"
            aria-label="Filter log level"
            className="inline-flex bg-white/5 border border-white/10 p-0.5 rounded-md text-[11px]"
          >
            {LEVEL_FILTERS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                aria-pressed={levelFilter === opt.key}
                onClick={() => setLevelFilter(opt.key)}
                className={`px-2 py-1 rounded transition-colors ${
                  levelFilter === opt.key
                    ? "bg-white/15 text-white font-medium"
                    : "text-gray-400 hover:text-gray-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Log Stream Body */}
      <div
        ref={logContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden p-6 custom-scrollbar scroll-smooth"
      >
        {status === "loading" && !logs ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-500 gap-3">
            <Loader2 className="w-6 h-6 animate-spin text-gray-600" />
            <span className="text-xs uppercase tracking-widest font-semibold">
              Initializing Environment...
            </span>
          </div>
        ) : hasRawLines && filteredEntries.length === 0 ? (
          <div className="py-10 text-center space-y-2.5 text-xs text-gray-400">
            <p>No log lines match the active search or severity filter.</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setLevelFilter("all");
              }}
              className="px-3 py-1 bg-white/10 hover:bg-white/15 text-gray-200 rounded-md"
            >
              Reset log filter
            </button>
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
            <div className="mt-2 ml-[47px] animate-pulse w-2 h-4 bg-gray-500 inline-block align-middle" />
          </div>
        )}
      </div>
      <style>{`.custom-scrollbar::-webkit-scrollbar { width: 6px; } .custom-scrollbar::-webkit-scrollbar-track { background: transparent; } .custom-scrollbar::-webkit-scrollbar-thumb { background-color: #333; border-radius: 20px; border: 1px solid #09090b; } .custom-scrollbar::-webkit-scrollbar-thumb:hover { background-color: #555; }`}</style>
    </div>
  );
}
