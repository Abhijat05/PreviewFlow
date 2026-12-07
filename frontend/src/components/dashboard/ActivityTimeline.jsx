import React, { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  CheckCircle2,
  Clock,
  GitCommit,
  History,
  Loader2,
  RefreshCw,
  Terminal,
  XCircle
} from "lucide-react";

import { formatCount, formatDecimal, formatRelativeTimeSmart } from "../../lib/formatters.js";

function formatRelativeTime(timestamp) {
  return formatRelativeTimeSmart(timestamp, "");
}

function getBuildBadge(status) {
  switch (status) {
    case "COMPLETED":
      return {
        label: "Success",
        cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
        icon: <CheckCircle2 className="w-3 h-3" />
      };
    case "FAILED":
      return {
        label: "Failed",
        cls: "bg-red-50 text-red-700 border-red-200",
        icon: <XCircle className="w-3 h-3" />
      };
    case "RUNNING":
      return {
        label: "Running",
        cls: "bg-amber-50 text-amber-700 border-amber-200",
        icon: <Loader2 className="w-3 h-3 animate-spin" />
      };
    case "SUPERSEDED":
    case "CANCELLED":
      return {
        label: status === "CANCELLED" ? "Cancelled" : "Superseded",
        cls: "bg-neutral-100 text-neutral-600 border-neutral-200",
        icon: <Clock className="w-3 h-3" />
      };
    default:
      return {
        label: "Queued",
        cls: "bg-neutral-100 text-neutral-600 border-neutral-200",
        icon: <Clock className="w-3 h-3" />
      };
  }
}

export default function ActivityTimeline({
  recentBuilds = [],
  activity = [],
  loading = false,
  onViewLogs,
  onQuickRebuild
}) {
  const shouldReduceMotion = useReducedMotion();
  const [tab, setTab] = useState("activity");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const filteredActivity =
    categoryFilter === "all"
      ? activity
      : activity.filter((item) => {
          if (item.category) return item.category === categoryFilter;
          return categoryFilter === "builds" ? item.kind === "build" : item.kind !== "build";
        });

  if (loading) {
    return (
      <aside className="bg-white border border-neutral-200 rounded-xl overflow-hidden shadow-xs" aria-busy="true">
        <div className="px-4 py-3.5 border-b border-neutral-200 bg-neutral-50/60 flex items-center justify-between">
          <div className="h-5 w-36 bg-neutral-200 rounded animate-pulse" />
          <div className="h-7 w-32 bg-neutral-200/80 rounded-lg animate-pulse" />
        </div>
        <div className="divide-y divide-neutral-100">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="px-4 py-3.5 space-y-2">
              <div className="h-4 w-3/4 bg-neutral-100 rounded animate-pulse" />
              <div className="h-3.5 w-1/2 bg-neutral-100 rounded animate-pulse" />
            </div>
          ))}
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Recent builds and activity timeline"
      className="bg-white border border-neutral-200 rounded-xl shadow-xs flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3.5 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <History className="w-4 h-4 text-neutral-600 shrink-0" />
          <h2 className="text-sm font-semibold text-neutral-950 truncate">Builds & Activity</h2>
        </div>

        <div className="inline-flex bg-neutral-200/70 p-0.5 rounded-lg text-xs shrink-0">
          <button
            type="button"
            onClick={() => setTab("activity")}
            className={`relative px-2.5 py-1 rounded-md font-medium transition-colors ${
              tab === "activity" ? "text-neutral-950" : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            {tab === "activity" && (
              <motion.span
                layoutId="timeline-tab-pill"
                transition={
                  shouldReduceMotion
                    ? { duration: 0 }
                    : { type: "spring", duration: 0.22, bounce: 0 }
                }
                className="absolute inset-0 rounded-md bg-white shadow-xs"
              />
            )}
            <span className="relative z-10">Activity</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("builds")}
            className={`relative px-2.5 py-1 rounded-md font-medium transition-colors ${
              tab === "builds" ? "text-neutral-950" : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            {tab === "builds" && (
              <motion.span
                layoutId="timeline-tab-pill"
                transition={
                  shouldReduceMotion
                    ? { duration: 0 }
                    : { type: "spring", duration: 0.22, bounce: 0 }
                }
                className="absolute inset-0 rounded-md bg-white shadow-xs"
              />
            )}
            <span className="relative z-10 whitespace-nowrap tabular-nums">
              Builds (<span className="inline-block min-w-[2ch] text-center">{formatCount(recentBuilds.length, "0")}</span>)
            </span>
          </button>
        </div>
      </div>

      {tab === "activity" && activity.length > 0 && (
        <div
          className="px-4 py-2 bg-neutral-50/40 border-b border-neutral-100 flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Activity categories"
        >
          {[
            { value: "all", label: "All Events" },
            { value: "builds", label: "Builds" },
            { value: "collaboration", label: "Collaboration" }
          ].map((cat) => (
            <button
              key={cat.value}
              type="button"
              onClick={() => setCategoryFilter(cat.value)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                categoryFilter === cat.value
                  ? "bg-neutral-900 text-white"
                  : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      )}

      <div className="divide-y divide-neutral-100 max-h-[420px] overflow-y-auto overscroll-contain">

        {tab === "activity" ? (
          filteredActivity.length === 0 ? (
            <div className="p-8 text-center">
              <Activity className="w-5 h-5 text-neutral-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-neutral-700">No activity recorded yet</p>
              <p className="text-xs text-neutral-500 mt-1">
                Repository connections, team collaboration, and build completions appear here in real time.
              </p>
            </div>
          ) : (
            filteredActivity.map((item, idx) => {
              const isFailure = item.status === "FAILURE" || item.status === "DENIED";
              return (
                <motion.div
                  key={item.id}
                  initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(4px)" }}
                  animate={{ opacity: 1, transform: "translateY(0px)" }}
                  transition={{
                    duration: 0.18,
                    delay: shouldReduceMotion ? 0 : Math.min(idx * 0.03, 0.15),
                    ease: [0.23, 1, 0.32, 1]
                  }}
                  className="relative px-4 py-3.5 hover:bg-neutral-50/80 transition-colors"
                >
                  {idx > 0 && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-[19.5px] top-0 h-[18px] w-px bg-neutral-200/75"
                    />
                  )}
                  {idx < filteredActivity.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-[19.5px] top-[30px] bottom-0 w-px bg-neutral-200/75"
                    />
                  )}
                  <div className="flex items-start gap-3">
                    <span
                      className={`relative z-10 mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                        isFailure ? "bg-red-500" : "bg-emerald-500"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-neutral-900 leading-snug">
                        {item.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-neutral-500 font-mono tabular-nums">
                        <span className="min-w-[6ch]">{formatRelativeTime(item.timestamp)}</span>
                        {item.commitSha && (
                          <span className="inline-flex items-center gap-0.5 text-neutral-600">
                            <GitCommit className="w-3 h-3" />
                            {String(item.commitSha).slice(0, 7)}
                          </span>
                        )}
                        {item.durationSec !== null && item.durationSec !== undefined && (
                          <span className="tabular-nums">{formatDecimal(item.durationSec, 1)}s</span>
                        )}
                      </div>
                    </div>
                    {item.previewId && (
                      <button
                        type="button"
                        onClick={() => onViewLogs(item.previewId)}
                        className="p-1.5 text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 rounded-md transition-colors shrink-0"
                        title="Open build logs"
                        aria-label="Open build logs"
                      >
                        <Terminal className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })
          )
        ) : recentBuilds.length === 0 ? (
          <div className="p-8 text-center">
            <Clock className="w-5 h-5 text-neutral-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-neutral-700">No recent builds yet</p>
            <p className="text-xs text-neutral-500 mt-1">
              Trigger a pull request build or click Redeploy on any preview to inspect build runs.
            </p>
          </div>
        ) : (
          recentBuilds.map((b, idx) => {
            const badge = getBuildBadge(b.status);
            const primaryTitle = b.repoName
              ? [b.repoName, b.prNumber != null ? `PR #${b.prNumber}` : null].filter(Boolean).join(" · ")
              : `Build #${b.buildNumber ?? "—"}`;
            const branchSha = [
              b.branch || null,
              String(b.commitSha || "head").slice(0, 7)
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <motion.div
                key={b.id}
                initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(4px)" }}
                animate={{ opacity: 1, transform: "translateY(0px)" }}
                transition={{
                  duration: 0.18,
                  delay: shouldReduceMotion ? 0 : Math.min(idx * 0.03, 0.15),
                  ease: [0.23, 1, 0.32, 1]
                }}
                className="px-4 py-3.5 hover:bg-neutral-50/80 transition-colors space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p title={primaryTitle} className="text-xs font-semibold text-neutral-900 truncate">
                      {primaryTitle}
                    </p>
                    <p title={branchSha} className="text-[11px] font-mono text-neutral-500 truncate mt-0.5">
                      {branchSha}
                    </p>
                  </div>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold shrink-0 whitespace-nowrap ${badge.cls}`}>
                    {badge.icon}
                    {badge.label}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
                  <span className="font-mono tabular-nums">
                    {b.durationSec !== null && b.durationSec !== undefined && Number.isFinite(Number(b.durationSec))
                      ? `${formatDecimal(b.durationSec, 1)}s · `
                      : ""}
                    {formatRelativeTime(b.completedAt || b.failedAt || b.queuedAt)}
                  </span>

                  {b.previewId && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onViewLogs(b.previewId)}
                        className="px-2 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100 rounded inline-flex items-center gap-1"
                      >
                        <Terminal className="w-3 h-3" /> Logs
                      </button>
                      {b.status !== "RUNNING" && onQuickRebuild && (
                        <button
                          type="button"
                          onClick={() => onQuickRebuild({ id: b.previewId, prNumber: b.prNumber, status: "live" })}
                          className="px-2 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100 rounded inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" /> Redeploy
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })
        )}
      </div>
    </aside>
  );
}
