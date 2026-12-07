import React from "react";
import { FolderGit2, Globe, Loader2, CheckCircle2 } from "lucide-react";
import { SafeTextMorph } from "../ui/text-morph.jsx";
import { formatCount, formatDecimal, pluralize } from "../../lib/formatters.js";

function StatCell({
  label,
  value,
  subtext,
  icon: Icon,
  highlight = false,
  loading = false,
  progress = null,
}) {
  if (loading) {
    return (
      <div className="px-5 py-4 flex flex-col justify-between gap-1.5 bg-white">
        <div className="flex items-center justify-between gap-2">
          <div className="h-4 w-24 bg-neutral-100 rounded animate-pulse" />
          <div className="h-5.5 w-5.5 bg-neutral-100 rounded-md animate-pulse" />
        </div>
        <div className="h-8 w-16 bg-neutral-200 rounded animate-pulse" />
        <div className="space-y-1.5">
          {progress !== null && <div className="h-1 w-full bg-neutral-100 rounded-full animate-pulse" />}
          <div className="h-4 w-28 bg-neutral-100 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="px-5 py-4 flex flex-col justify-between gap-1.5 bg-white min-w-0">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-neutral-500">
        <span className="truncate">{label}</span>
        {Icon && (
          <span className="p-1 rounded-md bg-neutral-100/80 text-neutral-500 shrink-0">
            <Icon className="w-3.5 h-3.5" />
          </span>
        )}
      </div>
      <div className="flex items-baseline gap-2">
        <SafeTextMorph
          numbers
          className="text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums"
        >
          {String(value)}
        </SafeTextMorph>
        {highlight && (
          <span
            className="inline-flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0"
            aria-hidden="true"
          />
        )}
      </div>
      <div className="space-y-1.5 min-w-0">
        {progress !== null && (
          <div className="h-1 w-full bg-neutral-100 rounded-full overflow-hidden">
            <div
              className={`h-full w-full origin-left rounded-full transition-transform duration-200 [transition-timing-function:var(--ease-out)] motion-reduce:transition-none ${
                progress >= 1 ? "bg-amber-500" : "bg-neutral-900"
              }`}
              style={{ transform: `scaleX(${Math.min(1, Math.max(0, progress))})` }}
            />
          </div>
        )}
        <span title={subtext} className="block text-xs text-neutral-500 font-mono truncate tabular-nums">
          {subtext}
        </span>
      </div>
    </div>
  );
}

export default function DashboardStatsStrip({
  stats,
  tierConfig,
  activeBuildsCount,
  loading = false,
}) {
  const maxConcurrent = tierConfig?.concurrentBuilds ?? 1;
  const maxConcurrentLabel =
    maxConcurrent === Infinity ? "Unlimited" : formatCount(maxConcurrent, "1");
  const slotRatio =
    maxConcurrent === Infinity
      ? activeBuildsCount > 0
        ? 0.35
        : 0
      : Math.min(1, activeBuildsCount / Math.max(1, maxConcurrent));

  const successLabel =
    stats?.successRate !== null && stats?.successRate !== undefined && Number.isFinite(Number(stats.successRate))
      ? `${formatDecimal(stats.successRate, 1)}%`
      : "—";

  const totalBuilds = stats?.totalBuilds ?? 0;
  const durationSubtext =
    stats?.avgBuildDurationSec !== null && stats?.avgBuildDurationSec !== undefined && Number.isFinite(Number(stats.avgBuildDurationSec))
      ? `Avg duration ${formatDecimal(stats.avgBuildDurationSec, 1)}s`
      : `${formatCount(totalBuilds, "0")} total ${pluralize(totalBuilds, "build")}`;

  const webhookProjects = stats?.webhookProjects ?? null;
  const totalPreviews = stats?.totalPreviews ?? 0;
  const projectSubtext =
    webhookProjects !== null
      ? `${formatCount(webhookProjects, "0")} webhook enabled`
      : `${formatCount(totalPreviews, "0")} total ${pluralize(totalPreviews, "preview")}`;

  return (
    <section
      aria-label="Deployment overview statistics"
      className="bg-neutral-200 border border-neutral-200 rounded-xl shadow-xs grid grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden"
    >
      <StatCell
        label="Projects"
        value={formatCount(stats?.totalProjects ?? 0, "0")}
        subtext={projectSubtext}
        icon={FolderGit2}
        loading={loading}
      />
      <StatCell
        label="Live Previews"
        value={formatCount(stats?.livePreviews ?? 0, "0")}
        subtext={`${formatCount(stats?.errorPreviews || 0, "0")} failing · ${formatCount(stats?.archivedPreviews || 0, "0")} archived${
          (stats?.unhealthyPreviews || 0) > 0
            ? ` · ${formatCount(stats.unhealthyPreviews, "0")} unhealthy`
            : ""
        }`}
        icon={Globe}
        highlight={(stats?.livePreviews ?? 0) > 0}
        loading={loading}
      />
      <StatCell
        label="Active Builds"
        value={formatCount(activeBuildsCount, "0")}
        subtext={`Limit: ${formatCount(activeBuildsCount, "0")} / ${maxConcurrentLabel} ${pluralize(maxConcurrent === Infinity ? 2 : maxConcurrent, "slot")}`}
        icon={Loader2}
        progress={slotRatio}
        loading={loading}
      />
      <StatCell
        label="Build Success Rate"
        value={successLabel}
        subtext={durationSubtext}
        icon={CheckCircle2}
        loading={loading}
      />
    </section>
  );
}
