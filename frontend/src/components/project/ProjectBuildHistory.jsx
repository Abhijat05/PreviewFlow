import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  GitBranch,
  GitCommit,
  GitPullRequest,
  History,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Terminal,
  X,
  XCircle
} from "lucide-react";
import api from "../../api.js";
import { SafeTextMorph } from "../ui/text-morph.jsx";
import { formatCount, formatRelativeTimeSmart } from "../../lib/formatters.js";

const STATUS_FILTERS = [
  { value: "ALL", label: "All" },
  { value: "COMPLETED", label: "Completed" },
  { value: "FAILED", label: "Failed" },
  { value: "RUNNING", label: "Running" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "SUPERSEDED", label: "Superseded" }
];

const IN_FLIGHT_STATUSES = new Set(["RUNNING", "QUEUED", "RETRYING"]);

const BUILD_STATUS_META = {
  COMPLETED: {
    label: "Completed",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: CheckCircle2,
    spin: false
  },
  FAILED: {
    label: "Failed",
    badge: "bg-red-50 text-red-700 border-red-200",
    icon: XCircle,
    spin: false
  },
  RUNNING: {
    label: "Running",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
    icon: Loader2,
    spin: true
  },
  QUEUED: {
    label: "Queued",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
    icon: Clock,
    spin: false
  },
  RETRYING: {
    label: "Retrying",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
    icon: Loader2,
    spin: true
  },
  CANCELLED: {
    label: "Cancelled",
    badge: "bg-neutral-100 text-neutral-600 border-neutral-200",
    icon: Ban,
    spin: false
  },
  SUPERSEDED: {
    label: "Superseded",
    badge: "bg-neutral-100 text-neutral-600 border-neutral-200",
    icon: Clock,
    spin: false
  }
};

function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return "";
  const num = Number(seconds);
  if (!Number.isFinite(num) || num < 0) return "";
  if (num < 60) return `${num < 10 ? num.toFixed(1).replace(/\.0$/, "") : Math.round(num)}s`;
  const mins = Math.floor(num / 60);
  const secs = Math.round(num % 60);
  return `${mins}m ${secs}s`;
}

function formatRelativeTime(timestamp) {
  return formatRelativeTimeSmart(timestamp, "");
}

function getStatusMeta(status) {
  const key = String(status || "").toUpperCase();
  return (
    BUILD_STATUS_META[key] || {
      label: key || "Unknown",
      badge: "bg-neutral-100 text-neutral-600 border-neutral-200",
      icon: Clock,
      spin: false
    }
  );
}

export default function ProjectBuildHistory({
  projectId,
  isArchived = false,
  onViewLogs,
  showToast,
  refreshTrigger
}) {
  const [builds, setBuilds] = useState([]);
  const [total, setTotal] = useState(0);
  const [branches, setBranches] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [branchFilter, setBranchFilter] = useState("ALL");
  const [redeployingId, setRedeployingId] = useState(null);

  const requestSeqRef = useRef(0);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (!trimmed) {
      setDebouncedSearch("");
      return undefined;
    }
    const timer = setTimeout(() => {
      setDebouncedSearch(trimmed);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchBuilds = useCallback(async () => {
    if (!projectId) {
      setLoading(false);
      return;
    }

    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);

    try {
      const params = {};
      if (debouncedSearch) params.q = debouncedSearch;
      if (statusFilter && statusFilter !== "ALL") params.status = statusFilter;
      if (branchFilter && branchFilter !== "ALL") params.branch = branchFilter;

      const res = await api.get(`/api/projects/${projectId}/builds`, { params });
      if (seq !== requestSeqRef.current) return;

      const data = res.data || {};
      const list = Array.isArray(data.builds) ? data.builds : [];
      setBuilds(list);
      setTotal(typeof data.total === "number" ? data.total : list.length);
      setBranches(Array.isArray(data.branches) ? data.branches : []);
      setStats(data.stats || null);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to load build history."
      );
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [projectId, debouncedSearch, statusFilter, branchFilter]);

  useEffect(() => {
    fetchBuilds();
  }, [fetchBuilds, refreshTrigger]);

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setStatusFilter("ALL");
    setBranchFilter("ALL");
  };

  const handleRedeployCommit = async (build) => {
    if (!projectId || !build?.id || isArchived) return;
    setRedeployingId(build.id);
    try {
      await api.post(`/api/projects/${projectId}/builds/${build.id}/redeploy`, {});
      const shortSha = String(build.commitSha || "").slice(0, 7);
      showToast?.(
        shortSha ? `Redeploy triggered for commit ${shortSha}.` : "Redeploy triggered.",
        "success"
      );
      await fetchBuilds();
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to redeploy commit.",
        "error"
      );
    } finally {
      setRedeployingId(null);
    }
  };

  const hasActiveFilters =
    Boolean(debouncedSearch) || statusFilter !== "ALL" || branchFilter !== "ALL";

  const branchOptions =
    branchFilter !== "ALL" && !branches.includes(branchFilter)
      ? [branchFilter, ...branches]
      : branches;

  return (
    <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
            <History className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
                Build History
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-neutral-200 bg-white text-[11px] font-mono text-neutral-600 tabular-nums">
                <SafeTextMorph numbers>{String(total)}</SafeTextMorph>
              </span>
            </div>
            <p className="text-xs text-neutral-500 mt-0.5">
              Inspect build outcomes, commit snapshots, logs, and trigger commit redeploys.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md border border-neutral-200 bg-white text-xs font-mono text-neutral-700 tabular-nums min-w-[12ch] ${
              stats && stats.successRate !== null && stats.successRate !== undefined
                ? ""
                : "text-neutral-400"
            }`}
          >
            {stats && stats.successRate !== null && stats.successRate !== undefined ? (
              <>
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    stats.successRate >= 80
                      ? "bg-emerald-500"
                      : stats.successRate >= 50
                        ? "bg-amber-500"
                        : "bg-red-500"
                  }`}
                />
                <SafeTextMorph numbers>{`${stats.successRate}% pass rate`}</SafeTextMorph>
              </>
            ) : (
              <span>—% pass rate</span>
            )}
          </span>
          <button
            type="button"
            onClick={fetchBuilds}
            disabled={loading}
            className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 disabled:opacity-50 text-neutral-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters toolbar */}
      <div className="px-5 py-3.5 border-b border-neutral-100 bg-white space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search builds"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search commit SHA, message, branch, build #, or PR #..."
              className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-700 rounded-md hover:bg-neutral-100 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="sm:w-52 shrink-0">
            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="w-full h-full px-3 py-2 text-xs sm:text-sm bg-white border border-neutral-200 rounded-lg text-neutral-800 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            >
              <option value="ALL">All branches</option>
              {branchOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="inline-flex flex-wrap items-center bg-neutral-200/70 p-0.5 rounded-lg gap-0.5" role="group" aria-label="Filter by build status">
          {STATUS_FILTERS.map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(opt.value)}
                className={`relative z-10 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  active ? "text-white" : "text-neutral-600 hover:text-neutral-950"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="project-build-status-pill"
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

      {/* Body */}
      {loading && builds.length === 0 ? (
        <div className="divide-y divide-neutral-100" aria-busy="true">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="px-5 py-4 flex items-center justify-between gap-4 min-h-[104px]">
              <div className="space-y-2 flex-1">
                <div className="flex items-center gap-2">
                  <div className="h-4 w-14 bg-neutral-200 rounded animate-pulse" />
                  <div className="h-4 w-20 bg-neutral-100 rounded-full animate-pulse" />
                  <div className="h-4 w-28 bg-neutral-100 rounded animate-pulse" />
                </div>
                <div className="h-4 w-2/3 bg-neutral-100 rounded animate-pulse" />
                <div className="h-3.5 w-1/3 bg-neutral-100 rounded animate-pulse" />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="h-8 w-16 bg-neutral-100 rounded-md animate-pulse" />
                <div className="h-8 w-28 bg-neutral-200 rounded-md animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : error && builds.length === 0 ? (
        <div className="p-8 text-center">
          <div className="max-w-md mx-auto p-5 border border-red-200 bg-red-50/60 rounded-xl space-y-3">
            <AlertCircle className="w-5 h-5 text-red-600 mx-auto" />
            <div>
              <p className="text-sm font-medium text-red-900">Unable to load build history</p>
              <p className="text-xs text-red-700 mt-1">{error}</p>
            </div>
            <button
              type="button"
              onClick={fetchBuilds}
              className="px-3.5 py-1.5 text-xs font-medium bg-white border border-red-200 text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        </div>
      ) : builds.length === 0 ? (
        hasActiveFilters ? (
          <div className="p-10 text-center space-y-3">
            <Search className="w-5 h-5 text-neutral-300 mx-auto" />
            <div>
              <p className="text-sm font-medium text-neutral-800">No builds match your filters</p>
              <p className="text-xs text-neutral-500 mt-1">
                Try adjusting your search query, status pill, or branch selection.
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 rounded-md text-neutral-700 transition-colors"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="p-10 text-center space-y-2">
            <History className="w-5 h-5 text-neutral-300 mx-auto" />
            <p className="text-sm font-medium text-neutral-800">No builds recorded yet</p>
            <p className="text-xs text-neutral-500 max-w-md mx-auto">
              Open or update a pull request on GitHub to trigger your first preview build.
            </p>
          </div>
        )
      ) : (
        <div className="divide-y divide-neutral-100">
          {builds.map((build, idx) => {
            const meta = getStatusMeta(build.status);
            const StatusIcon = meta.icon;
            const upperStatus = String(build.status || "").toUpperCase();
            const isInFlight = IN_FLIGHT_STATUSES.has(upperStatus);
            const isRedeploying = redeployingId === build.id;
            const redeployDisabled = isArchived || isInFlight || isRedeploying;
            const shortSha = String(build.commitSha || "").slice(0, 7);
            const duration = formatDuration(build.durationSec);
            const timestamp = formatRelativeTime(
              build.completedAt ||
                build.failedAt ||
                build.cancelledAt ||
                build.startedAt ||
                build.queuedAt
            );

            return (
              <motion.div
                key={build.id}
                initial={{ opacity: 0, transform: "translateY(4px)" }}
                animate={{ opacity: 1, transform: "translateY(0px)" }}
                transition={{
                  duration: 0.18,
                  delay: Math.min(idx * 0.025, 0.15),
                  ease: [0.23, 1, 0.32, 1]
                }}
                className="px-5 py-4 hover:bg-neutral-50/70 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-mono font-semibold text-neutral-950 tabular-nums">
                      #{formatCount(build.buildNumber, "—")}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium shrink-0 whitespace-nowrap ${meta.badge}`}
                    >
                      <StatusIcon className={`w-3 h-3 shrink-0 ${meta.spin ? "animate-spin" : ""}`} />
                      <span>{meta.label}</span>
                    </span>

                    {build.prNumber !== null && build.prNumber !== undefined && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-neutral-700 tabular-nums shrink-0 whitespace-nowrap">
                        <GitPullRequest className="w-3 h-3 text-neutral-400 shrink-0" />
                        PR #{build.prNumber}
                      </span>
                    )}

                    {build.branch && (
                      <span
                        title={build.branch}
                        className="inline-flex items-center gap-1 text-[11px] font-mono text-neutral-600 max-w-[200px] truncate"
                      >
                        <span aria-hidden="true" className="text-neutral-300 hidden sm:inline">·</span>
                        <GitBranch className="w-3 h-3 text-neutral-400 shrink-0" />
                        <span className="truncate">{build.branch}</span>
                      </span>
                    )}

                    {shortSha && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-neutral-500 shrink-0">
                        <span aria-hidden="true" className="text-neutral-300 hidden sm:inline">·</span>
                        <GitCommit className="w-3 h-3 text-neutral-400 shrink-0" />
                        {shortSha}
                      </span>
                    )}

                    {Number(build.annotationCount) > 0 && build.previewId && (
                      <Link
                        to={`/previews/${build.previewId}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-neutral-200 bg-white hover:bg-neutral-50 text-[11px] font-mono text-neutral-700 transition-colors shrink-0 tabular-nums whitespace-nowrap"
                        title="View deployment annotations"
                      >
                        <MessageSquare className="w-3 h-3 text-neutral-400 shrink-0" />
                        <span>
                          {formatCount(build.annotationCount, "0")} {build.annotationCount === 1 ? "note" : "notes"}
                        </span>
                      </Link>
                    )}
                  </div>

                  {build.commitMessage && (
                    <p title={build.commitMessage} className="text-sm font-medium text-neutral-900 truncate">
                      {build.commitMessage}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-neutral-500 tabular-nums min-w-0">
                    {duration && (
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3 text-neutral-400 shrink-0" />
                        {duration}
                      </span>
                    )}
                    {timestamp && <span className="shrink-0">{timestamp}</span>}
                    {build.previewUrl &&
                      (build.previewStatus === "live" || build.previewStatus === "ready") && (
                        <a
                          href={build.previewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={build.previewUrl}
                          className="inline-flex items-center gap-1 text-neutral-700 hover:text-blue-600 transition-colors min-w-0 max-w-full"
                        >
                          <span className="truncate">{build.previewUrl.replace(/^https?:\/\//, "")}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      )}
                  </div>

                  {upperStatus === "FAILED" && build.errorMessage && (
                    <p
                      title={build.errorMessage}
                      className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5 font-mono truncate"
                    >
                      {build.errorMessage}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {build.previewId && (
                    <>
                      <Link
                        to={`/previews/${build.previewId}`}
                        className="px-2.5 py-1.5 text-xs font-medium bg-neutral-100/80 hover:bg-neutral-200/70 text-neutral-900 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                        Details
                      </Link>
                      <button
                        type="button"
                        onClick={() => onViewLogs?.(build.previewId)}
                        className="px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <Terminal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                        Logs
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => handleRedeployCommit(build)}
                    disabled={redeployDisabled}
                    title={
                      isArchived
                        ? "Unarchive this project before redeploying commits"
                        : isInFlight
                          ? "Cannot redeploy while build is in flight"
                          : `Redeploy commit ${shortSha}`
                    }
                    className="px-2.5 py-1.5 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ml-0.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isRedeploying ? "animate-spin" : ""}`} />
                    Redeploy commit
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </section>
  );
}
