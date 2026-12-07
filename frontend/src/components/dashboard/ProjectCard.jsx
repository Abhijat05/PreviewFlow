import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  Archive,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  History,
  Loader2,
  MemoryStick,
  RefreshCw,
  Settings,
  Terminal,
  Trash2,
  Webhook,
  XCircle
} from "lucide-react";
import FrameworkBadge from "./FrameworkBadge.jsx";
import PreviewHealthBadge from "../preview/PreviewHealthBadge.jsx";
import { SafeTextMorph } from "../ui/text-morph.jsx";
import { formatBytesToMB } from "../../lib/utils.js";

function formatDuration(seconds) {
  if (!seconds && seconds !== 0) return "";
  const numSeconds = parseFloat(seconds);
  if (!Number.isFinite(numSeconds) || numSeconds < 0) return "";
  if (numSeconds < 60) return `${numSeconds.toFixed(0)}s`;
  const m = Math.floor(numSeconds / 60);
  const s = Math.floor(numSeconds % 60);
  return `${m}m ${s}s`;
}

function getStatusVisuals(status) {
  switch (status) {
    case "live":
    case "ready":
      return {
        badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
        icon: <CheckCircle2 className="w-3 h-3" />,
        label: "Ready",
        rowBorder: "border-neutral-200 hover:border-emerald-300"
      };
    case "building":
      return {
        badge: "bg-amber-50 text-amber-700 border-amber-200",
        icon: <Loader2 className="w-3 h-3 animate-spin text-amber-600" />,
        label: "Building",
        rowBorder: "border-amber-300 bg-amber-50/20"
      };
    case "error":
      return {
        badge: "bg-red-50 text-red-700 border-red-200",
        icon: <XCircle className="w-3 h-3" />,
        label: "Error",
        rowBorder: "border-red-200 hover:border-red-300"
      };
    case "deleted":
      return {
        badge: "bg-neutral-100 text-neutral-500 border-neutral-200",
        icon: <Archive className="w-3 h-3" />,
        label: "Archived",
        rowBorder: "border-neutral-200 border-dashed bg-neutral-50/60"
      };
    default:
      return {
        badge: "bg-neutral-100 text-neutral-600 border-neutral-200",
        icon: <Clock className="w-3 h-3" />,
        label: "Queued",
        rowBorder: "border-neutral-200"
      };
  }
}

function LiveBuildTimer({ startTime }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!startTime) return;
    const start = new Date(startTime).getTime();
    setElapsed(Math.max(0, (Date.now() - start) / 1000));
    const interval = setInterval(() => {
      setElapsed(Math.max(0, (Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [startTime]);

  return <span className="tabular-nums min-w-[6ch] inline-block">{formatDuration(elapsed) || "0s"}</span>;
}

function CompactResourceMonitor({ stats, onClick }) {
  if (!stats) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="mt-2.5 w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-neutral-50/70 hover:bg-neutral-100/80 border border-neutral-100 text-[11px] font-mono text-neutral-500 hover:text-neutral-800 transition-colors group/monitor"
        title="View live resource telemetry"
      >
        <span className="inline-flex items-center gap-1.5">
          <Activity className="w-3 h-3 text-neutral-400 group-hover/monitor:text-neutral-700 transition-colors" />
          <span>Telemetry idle</span>
        </span>
        <span className="text-[10px] text-neutral-400 group-hover/monitor:text-neutral-600 transition-colors">
          Inspect →
        </span>
      </button>
    );
  }

  const cpu = Number(stats.cpu) || 0;
  const memoryMB = formatBytesToMB(stats.memory || 0);
  const isCpuHigh = cpu > 70;
  const isMemoryHigh = memoryMB > 400;

  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-2.5 w-full text-left grid grid-cols-2 gap-3 bg-neutral-50/70 hover:bg-neutral-100/70 border border-neutral-100 rounded-lg px-2.5 py-2 transition-colors group/monitor"
      title="View live resource telemetry"
    >
      <div className="space-y-1">
        <div className="flex justify-between items-center text-[11px] font-mono">
          <span className="text-neutral-500 flex items-center gap-1 uppercase text-[10px]">
            <Activity className="w-3 h-3 text-neutral-400 group-hover/monitor:text-neutral-900" />
            CPU
          </span>
          <SafeTextMorph
            numbers
            className={`font-medium tabular-nums ${isCpuHigh ? "text-red-600" : "text-neutral-900"}`}
          >
            {`${cpu.toFixed(1)}%`}
          </SafeTextMorph>
        </div>
        <div className="h-1 w-full bg-neutral-200/70 rounded-full overflow-hidden">
          <div
            className={`h-full w-full origin-left rounded-full transition-transform duration-200 [transition-timing-function:var(--ease-out)] motion-reduce:transition-none ${isCpuHigh ? "bg-red-500" : "bg-neutral-900"}`}
            style={{ transform: `scaleX(${Math.min(1, Math.max(0, cpu / 100))})` }}
          />
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex justify-between items-center text-[11px] font-mono">
          <span className="text-neutral-500 flex items-center gap-1 uppercase text-[10px]">
            <MemoryStick className="w-3 h-3 text-neutral-400 group-hover/monitor:text-blue-600" />
            RAM
          </span>
          <SafeTextMorph
            numbers
            className={`font-medium tabular-nums ${isMemoryHigh ? "text-amber-600" : "text-neutral-900"}`}
          >
            {`${memoryMB} MB`}
          </SafeTextMorph>
        </div>
        <div className="h-1 w-full bg-neutral-200/70 rounded-full overflow-hidden">
          <div
            className={`h-full w-full origin-left rounded-full transition-transform duration-200 [transition-timing-function:var(--ease-out)] motion-reduce:transition-none ${isMemoryHigh ? "bg-amber-500" : "bg-blue-600"}`}
            style={{ transform: `scaleX(${Math.min(1, Math.max(0, memoryMB / 512))})` }}
          />
        </div>
      </div>
    </button>
  );
}

const DeploymentItem = React.memo(function DeploymentItem({
  pre,
  stats,
  isProcessing,
  onRebuild,
  onDeleteConfirm,
  onViewLogs,
  onOpenStats
}) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const statusStyle = getStatusVisuals(pre.status);
  const isDeleted = pre.status === "deleted";
  const isBuilding = pre.status === "building";
  const isLive = pre.status === "live" || pre.status === "ready";

  const handleCopyUrl = async () => {
    if (!pre.url) return;
    try {
      await navigator.clipboard.writeText(pre.url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  let timeDisplay = "Pending...";
  if (isBuilding && pre.buildStartedAt) {
    timeDisplay = (
      <span className="text-amber-700 font-medium">
        <LiveBuildTimer startTime={pre.buildStartedAt} />
      </span>
    );
  } else if (pre.buildCompletedAt && pre.buildStartedAt) {
    const diff = (new Date(pre.buildCompletedAt) - new Date(pre.buildStartedAt)) / 1000;
    timeDisplay = formatDuration(diff) || "Completed";
  }

  return (
    <div
      className={`border rounded-xl p-4 bg-white transition-[border-color,box-shadow] duration-200 flex flex-col justify-between relative overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:shadow-sm ${statusStyle.rowBorder}`}
    >
      {isBuilding && (
        <div
          aria-hidden="true"
          className="absolute top-0 left-0 right-0 h-0.5 bg-amber-100 overflow-hidden"
        >
          <div className="h-full w-1/3 bg-amber-500 animate-[loading_2s_ease-in-out_infinite] motion-reduce:animate-none" />
        </div>
      )}
      <div>
        <div className="flex items-start justify-between gap-2.5 mb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5">
                <GitPullRequest className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                <span className={`text-base font-semibold tracking-tight tabular-nums ${isDeleted ? "text-neutral-400" : "text-neutral-950"}`}>
                  #{pre.prNumber}
                </span>
              </span>
              {!isDeleted && (
                <span className="text-xs text-neutral-500 inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3 h-3 text-neutral-400 shrink-0" />
                  {timeDisplay}
                </span>
              )}
            </div>
            {(pre.branch || pre.commitSha) && (
              <p
                title={`${pre.branch || "pr-head"}${pre.commitSha ? ` · ${String(pre.commitSha).slice(0, 7)}` : ""}`}
                className="mt-0.5 text-[11px] font-mono text-neutral-500 truncate"
              >
                {pre.branch || "pr-head"}
                {pre.commitSha ? ` · ${String(pre.commitSha).slice(0, 7)}` : ""}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isLive && (
              <PreviewHealthBadge
                healthStatus={pre.healthStatus}
                latencyMs={pre.healthLatencyMs}
                compact
              />
            )}
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold uppercase tracking-wider shrink-0 ${statusStyle.badge}`}
            >
              {statusStyle.icon}
              <SafeTextMorph>{statusStyle.label}</SafeTextMorph>
            </span>
          </div>
        </div>

        {isLive && pre.url ? (
          <div className="flex items-center w-full rounded-lg border border-neutral-200/90 bg-neutral-50/80 hover:border-neutral-300 transition-colors overflow-hidden">
            <a
              href={pre.url}
              target="_blank"
              rel="noopener noreferrer"
              title={pre.url}
              className="flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-2 hover:bg-neutral-100/70 transition-colors group/url"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
                </span>
                <SafeTextMorph className="text-xs font-mono text-neutral-700 truncate group-hover/url:text-blue-600">
                  {copiedUrl ? "Copied to clipboard" : pre.url.replace(/^https?:\/\//, "")}
                </SafeTextMorph>
              </span>
              <ExternalLink className="w-3.5 h-3.5 text-neutral-400 group-hover/url:text-blue-600 shrink-0 transition-colors" />
            </a>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="px-2.5 py-2 border-l border-neutral-200/80 bg-white/90 hover:bg-white text-neutral-500 hover:text-neutral-900 transition-colors shrink-0"
              title="Copy preview URL"
              aria-label={`Copy URL for PR #${pre.prNumber}`}
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        ) : (
          <div className="w-full min-h-[34px] flex items-center px-2.5 py-1.5 bg-neutral-50/80 border border-neutral-200/70 border-dashed rounded-lg text-xs text-neutral-400 font-mono">
            {isBuilding ? (
              <span className="text-amber-700">Building environment...</span>
            ) : isDeleted ? (
              <span className="inline-flex items-center gap-1.5">
                <Ban className="w-3 h-3" /> Deployment archived
              </span>
            ) : (
              "Waiting for deployment..."
            )}
          </div>
        )}

        {isLive && <CompactResourceMonitor stats={stats} onClick={() => onOpenStats(pre)} />}
      </div>

      <div className="mt-3.5 pt-3 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            to={`/previews/${pre.id}`}
            className="text-xs font-medium text-neutral-900 bg-neutral-100/80 hover:bg-neutral-200/70 px-2.5 py-1.5 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            Details
          </Link>
          <button
            type="button"
            onClick={() => onViewLogs(pre.id)}
            className="text-xs font-medium text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100 px-2.5 py-1.5 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Terminal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
            View Logs
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onRebuild(pre)}
            disabled={isProcessing || isBuilding}
            className={`text-xs font-medium px-2.5 py-1.5 rounded-md border inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              isBuilding || isProcessing
                ? "text-neutral-300 border-neutral-100 bg-neutral-50 cursor-not-allowed"
                : "text-neutral-700 bg-white border-neutral-200 hover:text-blue-700 hover:border-blue-200 hover:bg-blue-50"
            }`}
            title="One-click redeploy"
            aria-label={`Redeploy PR #${pre.prNumber}`}
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isProcessing ? "animate-spin" : ""}`} />
            <span className="pf-reserve" data-reserve="Redeploying...">
              {isProcessing ? "Redeploying..." : "Redeploy"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onDeleteConfirm(pre)}
            disabled={isProcessing || isDeleted}
            className={`p-1.5 rounded-md border border-transparent shrink-0 transition-colors ${
              isDeleted || isProcessing
                ? "text-neutral-300 cursor-not-allowed"
                : "text-neutral-400 hover:text-red-600 hover:bg-red-50 hover:border-red-100"
            }`}
            title="Delete"
            aria-label={`Delete PR #${pre.prNumber}`}
          >
            <Trash2 className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
});

export default function ProjectCard({
  project,
  statsMap,
  processingPreview,
  onRebuild,
  onDeleteConfirm,
  onViewLogs,
  onOpenStats
}) {
  const previews = project.previews || [];
  const liveCount = previews.filter((p) => p.status === "live" || p.status === "ready").length;
  const buildingCount = previews.filter((p) => p.status === "building").length;
  const errorCount = previews.filter((p) => p.status === "error").length;

  const latestActivePreview =
    previews.find((p) => p.status !== "deleted") || previews[0] || null;

  let overallLabel = "Idle";
  let overallBadge = "bg-neutral-100 text-neutral-600 border-neutral-200";
  if (buildingCount > 0) {
    overallLabel = `${buildingCount} Building`;
    overallBadge = "bg-amber-50 text-amber-700 border-amber-200";
  } else if (liveCount > 0) {
    overallLabel = `${liveCount} Live`;
    overallBadge = "bg-emerald-50 text-emerald-700 border-emerald-200";
  } else if (errorCount > 0) {
    overallLabel = `${errorCount} Failing`;
    overallBadge = "bg-red-50 text-red-700 border-red-200";
  }

  return (
    <article className="bg-white border border-neutral-200 hover:border-neutral-300/90 rounded-xl shadow-xs hover:shadow-sm transition-[border-color,box-shadow] duration-200 overflow-hidden">
      {/* Project Header */}
      <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
          <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700 shrink-0">
            <GitBranch className="w-4 h-4" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <h2
                title={project.name || project.repoName}
                className="text-base font-semibold tracking-tight text-neutral-950 truncate max-w-full"
              >
                {project.name || project.repoName}
              </h2>
              <span
                title={project.name ? `${project.repoOwner}/${project.repoName}` : `/${project.repoOwner}`}
                className="text-sm text-neutral-500 font-mono truncate min-w-0 max-w-full"
              >
                {project.name ? `${project.repoOwner}/${project.repoName}` : `/${project.repoOwner}`}
              </span>
              {project.isArchived && (
                <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-medium">
                  <Archive className="w-3 h-3 shrink-0" />
                  Archived
                </span>
              )}
              <a
                href={`https://github.com/${project.repoOwner}/${project.repoName}`}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 text-neutral-400 hover:text-neutral-800 transition-colors"
                title={`Open ${project.repoOwner}/${project.repoName} on GitHub`}
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-2 mt-1">
              <FrameworkBadge framework={project.framework} />
              {project.currentUserRole && project.currentUserRole !== "OWNER" && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-medium shrink-0 whitespace-nowrap">
                  Shared · {project.currentUserRole.charAt(0) + project.currentUserRole.slice(1).toLowerCase()}
                </span>
              )}
              <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium shrink-0 whitespace-nowrap ${overallBadge}`}>
                <SafeTextMorph>{overallLabel}</SafeTextMorph>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-neutral-500 shrink-0 whitespace-nowrap">
                <Webhook className="w-3 h-3 text-neutral-400 shrink-0" />
                {project.hasWebhook ? "Webhook active" : "Manual sync"}
              </span>
            </div>
          </div>
        </div>

        {/* Project Quick Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to={`/projects/${project.id}?tab=builds`}
            className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <History className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
            Builds
          </Link>
          <Link
            to={`/projects/${project.id}?tab=settings`}
            className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
            Settings
          </Link>
          {latestActivePreview && (
            <>
              <button
                type="button"
                onClick={() => onViewLogs(latestActivePreview.id)}
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 text-neutral-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Terminal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                Latest Logs
              </button>
              <button
                type="button"
                onClick={() => onRebuild(latestActivePreview)}
                disabled={
                  processingPreview === latestActivePreview.id ||
                  latestActivePreview.status === "building" ||
                  Boolean(project.isArchived)
                }
                className="px-2.5 py-1.5 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-40 text-white rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${processingPreview === latestActivePreview.id ? "animate-spin" : ""}`} />
                Redeploy PR #{latestActivePreview.prNumber ?? "—"}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Deployments Body */}
      <div className="p-5">
        {previews.length === 0 ? (
          <div className="py-10 px-6 border border-dashed border-neutral-300 rounded-lg bg-neutral-50/60 text-center">
            <GitPullRequest className="w-5 h-5 text-neutral-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-neutral-700">Waiting for Pull Requests...</p>
            <p className="text-xs text-neutral-500 mt-1 max-w-md mx-auto">
              Open or push to a pull request in{" "}
              <span className="font-mono text-neutral-700">
                {project.repoOwner}/{project.repoName}
              </span>{" "}
              to spin up your first preview URL.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {previews.map((pre) => (
              <DeploymentItem
                key={pre.id}
                pre={pre}
                stats={statsMap?.[pre.id]}
                isProcessing={processingPreview === pre.id}
                onRebuild={onRebuild}
                onDeleteConfirm={onDeleteConfirm}
                onViewLogs={onViewLogs}
                onOpenStats={onOpenStats}
              />
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
