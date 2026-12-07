import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  AlertCircle,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  GitBranch,
  GitPullRequest,
  ShieldCheck,
  X
} from "lucide-react";
import { SafeTextMorph } from "../ui/text-morph.jsx";
import { formatDecimal } from "../../lib/formatters.js";

const STAGES = [
  { key: "queued", label: "Queued", phase: "Verifying", icon: ShieldCheck },
  { key: "cloning", label: "Cloning", phase: "Fetching", icon: GitBranch },
  { key: "building", label: "Building Image", phase: "Building", icon: Box },
  { key: "healthcheck", label: "Starting & Health", phase: "Probing", icon: Activity },
  { key: "live", label: "Live", phase: "Opening", icon: GitPullRequest }
];

const EASE_OUT_EXPO = [0.23, 1, 0.32, 1];

function resolveActiveStepIndex(status, stage) {
  const s = String(status || "").toLowerCase();
  if (s === "live" || s === "ready" || stage === "live") return 4;
  if (stage === "healthcheck" || stage === "starting") return 3;
  if (stage === "building") return 2;
  if (stage === "cloning") return 1;
  if (s === "building" || stage === "queued") return 0;
  return -1;
}

function formatElapsed(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "<1s";
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

function LiveDuration({ startTime, fallbackLessThanOne = false }) {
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

  if (!startTime) return fallbackLessThanOne ? <span className="tabular-nums min-w-[6ch] text-right inline-block">&lt;1s</span> : null;
  return <span className="tabular-nums min-w-[6ch] text-right inline-block">{formatElapsed(elapsed)}</span>;
}

function buildStageSubSteps({
  stageKey,
  preview,
  project,
  latestBuild,
  isStageComplete,
  isStageCurrent,
  isFailedStage,
  recentLogLines = []
}) {
  const branch = latestBuild?.branch || (preview?.prNumber ? `pr-${preview.prNumber}` : "main");
  const sha = String(
    latestBuild?.commitSha || preview?.deployedCommitSha || preview?.desiredCommitSha || ""
  ).slice(0, 7);
  const prTag = preview?.prNumber ? `PR #${preview.prNumber}` : "Preview";
  const framework = project?.framework || "auto-detect";
  const rootDir = project?.rootDirectory || "repo root";
  const healthPath = project?.healthCheckPath || "/";
  const latencyText =
    preview?.healthLatencyMs !== null && preview?.healthLatencyMs !== undefined
      ? `${preview.healthLatencyMs}ms`
      : isStageComplete
        ? "200 OK"
        : "probing";

  const hasInstallLog = recentLogLines.some((l) => /npm\s+(ci|install)|pnpm|yarn/i.test(l));
  const hasBuildLog = recentLogLines.some((l) => /build|vite|next|docker/i.test(l));

  switch (stageKey) {
    case "queued":
      return [
        {
          id: "q-1",
          text: project?.hasWebhook === false ? "Manual deploy triggered" : "Verified webhook signature",
          artifact: project?.hasWebhook === false ? prTag : "HMAC-SHA256"
        },
        {
          id: "q-2",
          text: isStageComplete ? "Assigned isolated runner" : "Waiting for sandbox runner",
          artifact: prTag
        }
      ];
    case "cloning":
      return [
        {
          id: "c-1",
          text: "Checked out pull request head",
          artifact: branch
        },
        {
          id: "c-2",
          text: `Detected runtime (${framework})`,
          artifact: sha || rootDir
        }
      ];
    case "building": {
      const steps = [
        {
          id: "b-1",
          text: "Prepared container build context",
          artifact: rootDir
        },
        {
          id: "b-2",
          text: isFailedStage
            ? "Build step exited with error"
            : hasInstallLog
              ? "Installed dependencies"
              : "Installed packages & built bundle",
          artifact: latestBuild?.buildNumber ? `#${latestBuild.buildNumber}` : framework
        }
      ];
      if (!isStageCurrent || hasBuildLog || !recentLogLines.length) {
        steps.push({
          id: "b-3",
          text: isStageCurrent ? "Packaging non-root container image" : "Built isolated Docker image",
          artifact: "512MB · 1 vCPU"
        });
      }
      return steps;
    }
    case "healthcheck":
      return [
        {
          id: "h-1",
          text: "Started non-root preview sandbox",
          artifact: preview?.environmentName || "isolated"
        },
        {
          id: "h-2",
          text: isStageComplete ? "Readiness probe passed" : "Running readiness HTTP check",
          artifact: `${healthPath} · ${latencyText}`
        }
      ];
    case "live":
      return [
        {
          id: "l-1",
          text: isStageComplete ? "Routed HTTPS preview URL" : "Registering reverse proxy route",
          artifact: preview?.url ? preview.url.replace(/^https?:\/\//, "") : prTag
        },
        {
          id: "l-2",
          text: isStageComplete ? "Posted preview link on GitHub PR" : "Syncing PR status check",
          artifact: prTag
        }
      ];
    default:
      return [];
  }
}

export default function PreviewBuildProgress({
  preview,
  project = null,
  latestBuild,
  liveStage = null,
  recentLogLines = [],
  approvalGate = null,
  onApprove,
  onDecline
}) {
  const status = String(preview?.status || "").toLowerCase();
  const isError = status === "error" || status === "failed" || liveStage === "failed";
  const isLive = status === "live" || status === "ready";
  const isBuilding = status === "building";
  const isDeleted = status === "deleted";

  const activeIdx = resolveActiveStepIndex(status, liveStage);
  const completedCount = useMemo(() => {
    if (isLive) return STAGES.length;
    if (isDeleted) return 0;
    if (activeIdx >= 0) return Math.min(STAGES.length, activeIdx);
    return 0;
  }, [isLive, isDeleted, activeIdx]);

  const approvalStageKey = approvalGate?.stageKey || null;
  const activeStageKey =
    !isLive && !isDeleted && activeIdx >= 0 && STAGES[activeIdx]
      ? STAGES[activeIdx].key
      : isError
        ? STAGES[activeIdx >= 0 ? activeIdx : 2].key
        : null;

  const [expandedMap, setExpandedMap] = useState(() =>
    activeStageKey ? { [activeStageKey]: true } : {}
  );
  const [approvalOpen, setApprovalOpen] = useState(false);

  // Sync open stage automatically as pipeline progresses
  useEffect(() => {
    if (approvalStageKey) {
      setExpandedMap({ [approvalStageKey]: true });
      return;
    }
    if (activeStageKey) {
      setExpandedMap({ [activeStageKey]: true });
    } else if (isLive) {
      setExpandedMap({});
    }
  }, [activeStageKey, approvalStageKey, isLive]);

  const toggleExpand = (key) => {
    setExpandedMap((prev) => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  // SVG Spine & Curved Active Branch Measurement
  const listRef = useRef(null);
  const stepNodeRefs = useRef({});
  const subDotRefs = useRef({});
  const [railGeometry, setRailGeometry] = useState(null);

  const measureGeometry = useCallback(() => {
    const listEl = listRef.current;
    if (!listEl) return;
    const listRect = listEl.getBoundingClientRect();
    if (!listRect || listRect.height <= 0) {
      setRailGeometry(null);
      return;
    }

    const stepPoints = [];
    for (let i = 0; i < STAGES.length; i += 1) {
      const nodeEl = stepNodeRefs.current[STAGES[i].key];
      if (!nodeEl) continue;
      const r = nodeEl.getBoundingClientRect();
      stepPoints.push({
        key: STAGES[i].key,
        index: i,
        x: r.left - listRect.left + r.width / 2,
        y: r.top - listRect.top + r.height / 2,
        radius: Math.max(8, r.width / 2)
      });
    }

    if (stepPoints.length < 2) {
      setRailGeometry(null);
      return;
    }

    const first = stepPoints[0];
    const last = stepPoints[stepPoints.length - 1];

    // End of solid blue vertical progress along main spine
    const progressIndex = isLive
      ? stepPoints.length - 1
      : activeIdx >= 0
        ? Math.min(stepPoints.length - 1, activeIdx)
        : isError
          ? Math.min(stepPoints.length - 1, 2)
          : -1;
    const progressPoint = progressIndex >= 0 ? stepPoints[progressIndex] : null;

    // Curved blue branch connecting active parent circle to active sub-step dot
    let branchPath = null;
    if (activeStageKey && expandedMap[activeStageKey] && !approvalStageKey) {
      const parentPt = stepPoints.find((p) => p.key === activeStageKey);
      const matchingDots = Object.entries(subDotRefs.current)
        .filter(([k, el]) => el && k.startsWith(`${activeStageKey}:`))
        .map(([, el]) => {
          const r = el.getBoundingClientRect();
          return {
            x: r.left - listRect.left + r.width / 2,
            y: r.top - listRect.top + r.height / 2
          };
        })
        .sort((a, b) => a.y - b.y);

      if (parentPt && matchingDots.length > 0) {
        const firstDot = matchingDots[0];
        const lastDot = matchingDots[matchingDots.length - 1];
        const startY = parentPt.y + parentPt.radius;
        const curveEndY = firstDot.y;
        const midY = startY + (curveEndY - startY) * 0.55;
        branchPath = `M ${parentPt.x.toFixed(1)} ${startY.toFixed(1)} C ${parentPt.x.toFixed(1)} ${midY.toFixed(1)}, ${firstDot.x.toFixed(1)} ${(curveEndY - 8).toFixed(1)}, ${firstDot.x.toFixed(1)} ${curveEndY.toFixed(1)} L ${lastDot.x.toFixed(1)} ${lastDot.y.toFixed(1)}`;
      }
    }

    setRailGeometry({
      spineX: first.x,
      startY: first.y,
      endY: last.y,
      progressY: progressPoint ? progressPoint.y : first.y,
      hasProgress: Boolean(progressPoint && progressIndex > 0),
      branchPath
    });
  }, [activeIdx, activeStageKey, approvalStageKey, expandedMap, isError, isLive]);

  // Measure immediately + track collapse/expand smoothly across animation frames
  useLayoutEffect(() => {
    measureGeometry();

    if (typeof window === "undefined") return undefined;
    let rafId = null;
    const deadline = Date.now() + 340;
    const tick = () => {
      measureGeometry();
      if (Date.now() < deadline) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);

    let observer;
    if (typeof ResizeObserver !== "undefined" && listRef.current) {
      observer = new ResizeObserver(() => measureGeometry());
      observer.observe(listRef.current);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [measureGeometry, expandedMap, approvalOpen, activeStageKey, recentLogLines.length]);

  const shouldReduceMotion = useReducedMotion();

  const totalDuration =
    latestBuild?.durationSec !== null && latestBuild?.durationSec !== undefined && Number.isFinite(Number(latestBuild.durationSec))
      ? `${formatDecimal(latestBuild.durationSec, 1)}s`
      : null;

  const branchShaLabel = `${latestBuild?.branch || `pr-${preview?.prNumber ?? "—"}`}${
    latestBuild?.commitSha || preview?.deployedCommitSha
      ? ` · ${String(latestBuild?.commitSha || preview?.deployedCommitSha).slice(0, 7)}`
      : ""
  }`;

  return (
    <section
      aria-label="Deployment status and build progress"
      className="bg-white border border-neutral-200/90 rounded-2xl shadow-xs overflow-hidden"
    >
      {/* Card Header */}
      <div className="px-5 py-3.5 border-b border-neutral-100 flex items-center justify-between gap-4">
        <div className="min-w-0 flex items-center gap-2.5">
          <h2
            title="Deployment Progress"
            className="text-[14px] font-semibold tracking-tight text-neutral-950 truncate"
          >
            Deployment Progress
          </h2>
          {(latestBuild?.branch || preview?.prNumber) && (
            <span
              title={branchShaLabel}
              className="text-xs font-mono text-neutral-400 truncate hidden sm:inline-block max-w-[260px]"
            >
              {branchShaLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5 text-xs shrink-0">
          <span className="inline-flex items-center gap-1.5 text-neutral-600 font-medium">
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full ${
                approvalGate
                  ? "bg-amber-500"
                  : isError
                    ? "bg-red-500"
                    : isLive
                      ? "bg-blue-500"
                      : isBuilding
                        ? "bg-blue-500 animate-pulse"
                        : "bg-neutral-300"
              }`}
            />
            <span>Docker Runner</span>
          </span>

          <span className="font-mono text-neutral-400 tabular-nums">
            <SafeTextMorph numbers>{`${completedCount}/${STAGES.length}`}</SafeTextMorph>
          </span>
        </div>
      </div>

      {/* Continuous Vertical Agent-Trail Pipeline */}
      <div className="px-3 py-2.5">
        <ol ref={listRef} className="relative space-y-0.5" aria-label="Build pipeline stages">
          {/* Continuous Measured SVG Spine & Curved Active Branch */}
          {railGeometry && (
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full overflow-visible z-0"
            >
              {/* Base neutral spine */}
              <line
                x1={railGeometry.spineX}
                y1={railGeometry.startY}
                x2={railGeometry.spineX}
                y2={railGeometry.endY}
                stroke="#e5e5e5"
                strokeWidth="1.5"
                strokeLinecap="round"
              />

              {/* Active/completed blue spine */}
              {railGeometry.hasProgress && (
                <line
                  x1={railGeometry.spineX}
                  y1={railGeometry.startY}
                  x2={railGeometry.spineX}
                  y2={railGeometry.progressY}
                  stroke={isError ? "#ef4444" : "#3b82f6"}
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              )}

              {/* Smooth curved branch into active sub-steps */}
              {railGeometry.branchPath && (
                <motion.path
                  key={`branch-${activeStageKey}`}
                  d={railGeometry.branchPath}
                  fill="none"
                  stroke={isError ? "#ef4444" : "#3b82f6"}
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={shouldReduceMotion ? false : { pathLength: 0, opacity: 0.4 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: shouldReduceMotion ? 0 : 0.28, ease: EASE_OUT_EXPO }}
                />
              )}
            </svg>
          )}

          {STAGES.map((step, index) => {
            const isGate = approvalGate && approvalGate.stageKey === step.key;
            const isComplete = !isGate && (isLive || (activeIdx > index && !isDeleted));
            const isCurrent = !isGate && !isLive && isBuilding && activeIdx === index;
            const isFailedStep =
              !isGate && isError && (activeIdx === index || (activeIdx < 0 && index === 2));
            const isPending = !isComplete && !isCurrent && !isFailedStep && !isGate;
            const isExpanded = Boolean(expandedMap[step.key]);
            const StepGlyph = step.icon;

            const subSteps = buildStageSubSteps({
              stageKey: step.key,
              preview,
              project,
              latestBuild,
              isStageComplete: isComplete,
              isStageCurrent: isCurrent,
              isFailedStage: isFailedStep,
              recentLogLines
            });

            const activeSubIdx = isCurrent ? subSteps.length - 1 : -1;

            return (
              <li key={step.key} className="relative z-10">
                {/* Step Row */}
                <div className="group/step flex items-center justify-between gap-3 px-2 py-1.5 rounded-lg hover:bg-neutral-100/75 transition-colors duration-150">
                  <button
                    type="button"
                    onClick={() => toggleExpand(step.key)}
                    aria-expanded={isExpanded}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 rounded-md cursor-pointer transition-transform duration-150 [transition-timing-function:var(--ease-out)] active:scale-[0.98] motion-reduce:active:scale-100"
                  >
                    {/* Timeline Node */}
                    <span
                      ref={(el) => {
                        stepNodeRefs.current[step.key] = el;
                      }}
                      className="w-[18px] h-[18px] flex items-center justify-center shrink-0 bg-white rounded-full relative z-10"
                    >
                      {isComplete ? (
                        <motion.span
                          initial={shouldReduceMotion ? { opacity: 0 } : { transform: "scale(0.92)", opacity: 0 }}
                          animate={{ transform: "scale(1)", opacity: 1 }}
                          transition={{ type: "spring", duration: shouldReduceMotion ? 0.12 : 0.24, bounce: 0 }}
                          className="w-[18px] h-[18px] rounded-full bg-blue-500 text-white flex items-center justify-center"
                        >
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </motion.span>
                      ) : isFailedStep ? (
                        <span className="w-[18px] h-[18px] rounded-full bg-red-500 text-white flex items-center justify-center">
                          <X className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      ) : isGate ? (
                        <span className="w-[18px] h-[18px] rounded-full bg-amber-500/15 border border-amber-400/70 text-amber-600 flex items-center justify-center gap-[2px]">
                          <span className="w-[2px] h-[7px] rounded-full bg-amber-600" />
                          <span className="w-[2px] h-[7px] rounded-full bg-amber-600" />
                        </span>
                      ) : isCurrent ? (
                        <span
                          aria-hidden="true"
                          className="w-[18px] h-[18px] rounded-full border-2 border-neutral-200 border-t-blue-500 animate-spin"
                        />
                      ) : step.key === "live" && !isLive ? (
                        <span className="w-[18px] h-[18px] rounded-full border-[1.5px] border-dashed border-amber-400 bg-white" />
                      ) : (
                        <span className="w-[18px] h-[18px] rounded-full border-[1.5px] border-neutral-300 bg-white" />
                      )}
                    </span>

                    {/* Category Icon */}
                    <StepGlyph
                      className={`w-[15px] h-[15px] shrink-0 transition-colors ${
                        isPending ? "text-neutral-400" : "text-neutral-700"
                      }`}
                    />

                    {/* Step Title */}
                    <span
                      title={step.label}
                      className={`text-[13.5px] font-medium tracking-[-0.01em] truncate transition-colors ${
                        isPending
                          ? "text-neutral-400"
                          : isFailedStep
                            ? "text-red-700"
                            : "text-neutral-900"
                      }`}
                    >
                      {step.label}
                    </span>

                    {/* Disclosure Chevron */}
                    <span
                      aria-hidden="true"
                      className={`text-neutral-400 shrink-0 transition-opacity duration-150 ${
                        isExpanded
                          ? "opacity-90 group-hover/step:opacity-100 group-focus-visible/step:opacity-100"
                          : "opacity-60 group-hover/step:opacity-100 group-focus-visible/step:opacity-100"
                      }`}
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>

                  {/* Right Status / Phase / Duration / Approval Button */}
                  <div className="flex items-center gap-2 text-xs shrink-0">
                    {isGate ? (
                      <button
                        type="button"
                        onClick={() => setApprovalOpen((prev) => !prev)}
                        aria-expanded={approvalOpen}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 text-[12px] font-medium transition-colors"
                      >
                        <span>Needs you</span>
                        <ChevronDown
                          className={`w-3 h-3 transition-transform duration-200 ${
                            approvalOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>
                    ) : isCurrent ? (
                      <div className="inline-flex items-center gap-2 font-mono text-[12px]">
                        <SafeTextMorph className="text-blue-600 font-medium">
                          {step.phase}
                        </SafeTextMorph>
                        <span className="text-neutral-400 tabular-nums">
                          <LiveDuration
                            startTime={latestBuild?.startedAt || preview?.buildStartedAt}
                            fallbackLessThanOne
                          />
                        </span>
                      </div>
                    ) : isFailedStep ? (
                      <span className="text-red-600 font-medium text-[12px]">Failed</span>
                    ) : isComplete ? (
                      index === 4 && totalDuration ? (
                        <span className="text-neutral-400 font-mono text-[12px] tabular-nums">
                          {totalDuration}
                        </span>
                      ) : null
                    ) : step.key === "live" ? (
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 text-[11px] font-medium shrink-0 whitespace-nowrap">
                        Approval
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Inline Human-in-the-Loop Approval Confirmation */}
                <AnimatePresence initial={false}>
                  {isGate && approvalOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{
                        opacity: 1,
                        height: "auto",
                        transition: { duration: shouldReduceMotion ? 0 : 0.22, ease: EASE_OUT_EXPO }
                      }}
                      exit={{
                        opacity: 0,
                        height: 0,
                        transition: { duration: shouldReduceMotion ? 0 : 0.15, ease: EASE_OUT_EXPO }
                      }}
                      className="overflow-hidden pl-9 pr-2"
                    >
                      <div className="my-1.5 p-3.5 rounded-xl border border-neutral-200 bg-neutral-50/70 space-y-3">
                        <p className="text-[13px] text-neutral-700 leading-relaxed">
                          {approvalGate.message}
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setApprovalOpen(false);
                              onDecline?.(approvalGate);
                            }}
                            className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-lg transition-colors"
                          >
                            Decline
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setApprovalOpen(false);
                              onApprove?.(approvalGate);
                            }}
                            className="px-3 py-1.5 text-xs font-medium bg-neutral-950 hover:bg-black text-white rounded-lg transition-colors"
                          >
                            {approvalGate.approveLabel || "Approve"}
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Expandable Sub-Steps */}
                <AnimatePresence initial={false}>
                  {isExpanded && subSteps.length > 0 && !isGate && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{
                        opacity: 1,
                        height: "auto",
                        transition: { duration: shouldReduceMotion ? 0 : 0.24, ease: EASE_OUT_EXPO }
                      }}
                      exit={{
                        opacity: 0,
                        height: 0,
                        transition: { duration: shouldReduceMotion ? 0 : 0.16, ease: EASE_OUT_EXPO }
                      }}
                      className="overflow-hidden"
                    >
                      <ul className="pl-[26px] pr-2 py-0.5 space-y-0.5">
                        {subSteps.map((sub, subIdx) => {
                          const isActiveSub = isCurrent && subIdx === activeSubIdx;
                          return (
                            <motion.li
                              key={sub.id}
                              initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(3px)" }}
                              animate={{ opacity: 1, transform: "translateY(0px)" }}
                              transition={{
                                duration: 0.18,
                                delay: shouldReduceMotion ? 0 : Math.min(subIdx * 0.04, 0.12),
                                ease: EASE_OUT_EXPO
                              }}
                              className="flex items-center justify-between gap-3 py-1 min-h-[26px]"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  ref={(el) => {
                                    subDotRefs.current[`${step.key}:${sub.id}`] = el;
                                  }}
                                  aria-hidden="true"
                                  className={`shrink-0 rounded-full transition-[transform,background-color,box-shadow] duration-200 [transition-timing-function:var(--ease-out)] relative z-10 w-[7px] h-[7px] ${
                                    isActiveSub
                                      ? "bg-blue-500 shadow-[0_0_0_3.5px_rgba(59,130,246,0.2)] scale-100"
                                      : isFailedStep && subIdx === subSteps.length - 1
                                        ? "bg-red-500 scale-[0.86]"
                                        : "bg-neutral-400/75 scale-[0.71]"
                                  }`}
                                />
                                <span
                                  title={sub.text}
                                  className={`text-[13px] truncate ${
                                    isActiveSub
                                      ? "text-neutral-900 font-normal"
                                      : "text-neutral-500 font-normal"
                                  }`}
                                >
                                  {sub.text}
                                </span>
                              </div>

                              <span
                                title={sub.artifact}
                                className="font-mono text-[12px] text-neutral-400 shrink-0 max-w-[45%] truncate tabular-nums"
                              >
                                {sub.artifact}
                              </span>
                            </motion.li>
                          );
                        })}
                      </ul>
                    </motion.div>
                  )}
                </AnimatePresence>
              </li>
            );
          })}
        </ol>
      </div>

      {isError && latestBuild?.errorMessage && (
        <div
          role="alert"
          className="mx-4 mb-4 flex items-start gap-2.5 p-3.5 rounded-lg border border-red-200 bg-red-50/80 text-xs text-red-900"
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
