import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  GitBranch,
  GitCommit,
  Loader2,
  XCircle
} from "lucide-react";

const STAGES = [
  { key: "queued", label: "Queued" },
  { key: "cloning", label: "Cloning" },
  { key: "building", label: "Building Image" },
  { key: "healthcheck", label: "Starting & Health" },
  { key: "live", label: "Live" }
];

function resolveActiveStepIndex(status, stage) {
  const s = String(status || "").toLowerCase();
  if (s === "live" || s === "ready" || stage === "live") return 4;
  if (stage === "healthcheck" || stage === "starting") return 3;
  if (stage === "building") return 2;
  if (stage === "cloning") return 1;
  if (s === "building" || stage === "queued") return 0;
  return -1;
}

function LiveDuration({ startTime }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!startTime) return;
    const startMs = new Date(startTime).getTime();
    if (!Number.isFinite(startMs)) return;

    const update = () => {
      setElapsed(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [startTime]);

  if (!startTime) return null;
  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  return <span>{mins > 0 ? `${mins}m ${secs}s` : `${secs}s`}</span>;
}

export default function PreviewBuildProgress({ preview, latestBuild, liveStage = null }) {
  const status = String(preview?.status || "").toLowerCase();
  const isError = status === "error" || status === "failed" || liveStage === "failed";
  const isLive = status === "live" || status === "ready";
  const isBuilding = status === "building";
  const isDeleted = status === "deleted";

  const activeIdx = resolveActiveStepIndex(status, liveStage);

  return (
    <section
      aria-label="Deployment status and build progress"
      className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-neutral-950">Deployment Progress</h2>
          <p className="text-xs text-neutral-500 mt-0.5">
            {isLive
              ? "Deployment passed readiness checks and is serving traffic."
              : isBuilding
                ? "Pipeline running isolated container build and startup verification."
                : isError
                  ? "Most recent build halted with an error. Inspect logs below."
                  : isDeleted
                    ? "Preview container removed and archived."
                    : "Waiting for build trigger."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-neutral-600">
          {(latestBuild?.branch || preview?.prNumber) && (
            <span className="inline-flex items-center gap-1 px-2 py-1 bg-neutral-50 border border-neutral-200 rounded-md">
              <GitBranch className="w-3.5 h-3.5 text-neutral-400" />
              {latestBuild?.branch || `pr-${preview.prNumber}`}
            </span>
          )}
          {(latestBuild?.commitSha || preview?.deployedCommitSha || preview?.desiredCommitSha) && (
            <span className="inline-flex items-center gap-1 px-2 py-1 bg-neutral-50 border border-neutral-200 rounded-md">
              <GitCommit className="w-3.5 h-3.5 text-neutral-400" />
              {String(
                latestBuild?.commitSha || preview?.deployedCommitSha || preview?.desiredCommitSha
              ).slice(0, 7)}
            </span>
          )}
          <span className="inline-flex items-center gap-1 px-2 py-1 bg-neutral-50 border border-neutral-200 rounded-md">
            <Clock className="w-3.5 h-3.5 text-neutral-400" />
            {isBuilding && (latestBuild?.startedAt || preview?.buildStartedAt) ? (
              <LiveDuration startTime={latestBuild?.startedAt || preview?.buildStartedAt} />
            ) : latestBuild?.durationSec !== null && latestBuild?.durationSec !== undefined ? (
              `${latestBuild.durationSec}s`
            ) : (
              "—"
            )}
          </span>
        </div>
      </div>

      {/* 5-Stage Pipeline Tracker */}
      <ol className="grid grid-cols-2 sm:grid-cols-5 gap-3" aria-label="Build pipeline stages">
        {STAGES.map((step, index) => {
          const isComplete = isLive || (activeIdx > index && !isDeleted);
          const isCurrent = !isLive && isBuilding && activeIdx === index;
          const isFailedStep = isError && (activeIdx === index || (activeIdx < 0 && index === 2));

          let boxStyle = "border-neutral-200 bg-neutral-50/70 text-neutral-500";
          let icon = <span className="w-2 h-2 rounded-full bg-neutral-300" />;

          if (isComplete) {
            boxStyle = "border-emerald-200 bg-emerald-50/70 text-emerald-800";
            icon = <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />;
          } else if (isFailedStep) {
            boxStyle = "border-red-200 bg-red-50/70 text-red-800";
            icon = <XCircle className="w-4 h-4 text-red-600 shrink-0" />;
          } else if (isCurrent) {
            boxStyle = "border-amber-200 bg-amber-50/70 text-amber-800";
            icon = <Loader2 className="w-4 h-4 text-amber-600 animate-spin shrink-0" />;
          }

          return (
            <li
              key={step.key}
              className={`border rounded-lg px-3 py-2.5 flex items-center gap-2.5 transition-colors ${boxStyle}`}
            >
              {icon}
              <div className="min-w-0">
                <span className="block text-[10px] font-mono uppercase tracking-wider opacity-75">
                  Step {index + 1}
                </span>
                <span className="block text-xs font-medium truncate">{step.label}</span>
              </div>
            </li>
          );
        })}
      </ol>

      {isError && latestBuild?.errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 rounded-lg border border-red-200 bg-red-50/80 text-xs text-red-900"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-semibold">Latest build error</p>
            <p className="font-mono text-red-700 break-words mt-0.5">{latestBuild.errorMessage}</p>
          </div>
        </div>
      )}
    </section>
  );
}
