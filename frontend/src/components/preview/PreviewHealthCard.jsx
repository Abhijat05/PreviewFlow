import React, { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  HeartPulse,
  Loader2,
  RefreshCw,
  RotateCw
} from "lucide-react";
import api from "../../api.js";
import PreviewHealthBadge from "./PreviewHealthBadge.jsx";
import { SafeTextMorph } from "../ui/text-morph.jsx";
import { formatCount, formatRelativeTimeSmart } from "../../lib/formatters.js";

function formatRelativeTime(value) {
  return formatRelativeTimeSmart(value, "Never");
}

export default function PreviewHealthCard({
  preview,
  project,
  initialChecks = [],
  onUpdated,
  showToast
}) {
  const shouldReduceMotion = useReducedMotion();
  const [checks, setChecks] = useState(Array.isArray(initialChecks) ? initialChecks : []);
  const [checking, setChecking] = useState(false);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    setChecks(Array.isArray(initialChecks) ? initialChecks : []);
  }, [initialChecks]);

  if (!preview) return null;

  const isLive = preview.status === "live" || preview.status === "ready";
  const healthStatus = preview.healthStatus || "UNKNOWN";
  const healthPath = project?.healthCheckPath || "/";

  const handleRunHealthCheck = async () => {
    if (!preview.id || !isLive || checking) return;
    setChecking(true);
    try {
      const res = await api.post(`/api/previews/${preview.id}/health-check`, {});
      const data = res.data || {};
      const updatedPreview = data.preview || data.result || null;
      const newCheck = data.result?.check || null;
      if (newCheck) {
        setChecks((prev) => [newCheck, ...prev].slice(0, 20));
      }
      if (updatedPreview) {
        onUpdated?.(updatedPreview, newCheck);
      }
      showToast?.(
        `Health check completed: ${updatedPreview?.healthStatus || data.result?.healthStatus || "checked"}`,
        updatedPreview?.healthStatus === "HEALTHY" ? "success" : "warning"
      );
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Unable to run preview health check.",
        "error"
      );
    } finally {
      setChecking(false);
    }
  };

  const handleRestartContainer = async () => {
    if (!preview.id || !isLive || restarting) return;
    setRestarting(true);
    try {
      const res = await api.post(`/api/previews/${preview.id}/restart`, {});
      const data = res.data || {};
      if (data.preview) {
        onUpdated?.(data.preview);
      }
      showToast?.("Preview container restarted cleanly.", "success");
    } catch (err) {
      if (err?.response?.data?.preview) {
        onUpdated?.(err.response.data.preview);
      }
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Container restart failed.",
        "error"
      );
    } finally {
      setRestarting(false);
    }
  };

  return (
    <section
      aria-label="Runtime health monitoring"
      className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700 shrink-0">
            <HeartPulse className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
                Runtime Health
              </h2>
              <PreviewHealthBadge
                healthStatus={healthStatus}
                latencyMs={preview.healthLatencyMs}
                showUnknown
              />
            </div>
            <p className="text-xs text-neutral-500 mt-0.5">
              Continuous container state inspection and HTTP probe on{" "}
              <span className="font-mono text-neutral-700">{healthPath}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isLive || checking || restarting}
            onClick={handleRunHealthCheck}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 disabled:opacity-40 text-neutral-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-[transform,color,background-color,border-color] duration-150 enabled:active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20"
          >
            {checking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            )}
            Run Health Check
          </button>

          <button
            type="button"
            disabled={!isLive || restarting || checking}
            onClick={handleRestartContainer}
            className="px-3 py-1.5 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-40 text-white rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-[transform,background-color] duration-150 enabled:active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/30"
          >
            {restarting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <RotateCw className="w-3.5 h-3.5 shrink-0" />
            )}
            Restart Container
          </button>
        </div>
      </div>

      <div className="p-5 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 border border-neutral-200 rounded-lg bg-neutral-200/80 gap-px text-xs overflow-hidden">
          <div className="p-3.5 bg-neutral-50">
            <span className="text-[11px] font-medium text-neutral-500 block">
              Last Checked
            </span>
            <span className="font-mono font-semibold text-neutral-900 mt-1 block tabular-nums">
              <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                {formatRelativeTime(preview.lastHealthCheckAt)}
              </SafeTextMorph>
            </span>
          </div>

          <div className="p-3.5 bg-neutral-50">
            <span className="text-[11px] font-medium text-neutral-500 block">
              Response Latency
            </span>
            <span className="font-mono font-semibold text-neutral-900 mt-1 block tabular-nums">
              <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                {typeof preview.healthLatencyMs === "number"
                  ? `${formatCount(preview.healthLatencyMs)} ms`
                  : "—"}
              </SafeTextMorph>
            </span>
          </div>

          <div className="p-3.5 bg-neutral-50">
            <span className="text-[11px] font-medium text-neutral-500 block">
              Failure Streak
            </span>
            <span className="font-mono font-semibold text-neutral-900 mt-1 block tabular-nums">
              <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                {formatCount(preview.consecutiveHealthFailures ?? 0, "0")}
              </SafeTextMorph>
            </span>
          </div>

          <div className="p-3.5 bg-neutral-50">
            <span className="text-[11px] font-medium text-neutral-500 block">
              Container Restarts
            </span>
            <span className="font-mono font-semibold text-neutral-900 mt-1 block tabular-nums">
              <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                {formatCount(preview.restartCount ?? 0, "0")}
              </SafeTextMorph>
            </span>
          </div>
        </div>

        {checks.length > 0 ? (
          <div className="space-y-2">
            <div className="text-xs font-medium text-neutral-600">
              Recent Probe Checks
            </div>
            <div className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg overflow-hidden">
              {checks.slice(0, 6).map((chk, idx) => (
                <div
                  key={chk.id || `${chk.checkedAt}-${idx}`}
                  className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs bg-white hover:bg-neutral-50/70 transition-colors duration-150"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <PreviewHealthBadge healthStatus={chk.status} showUnknown compact />
                    {chk.httpStatus && (
                      <span className="font-mono text-neutral-600 shrink-0 tabular-nums">HTTP {chk.httpStatus}</span>
                    )}
                    {chk.errorMessage && (
                      <span title={chk.errorMessage} className="text-red-700 font-mono truncate">
                        {chk.errorMessage}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-mono text-neutral-500 shrink-0 tabular-nums">
                    {typeof chk.latencyMs === "number" && (
                      <span className="min-w-[6ch] text-right">{formatCount(chk.latencyMs)}ms</span>
                    )}
                    <span className="min-w-[8ch] text-right">{formatRelativeTime(chk.checkedAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-neutral-500">
            <Activity className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            <span>No periodic health probes recorded yet for this preview.</span>
          </div>
        )}

        {preview.healthError && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg border border-red-200 bg-red-50/70 text-xs text-red-900">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span className="font-mono [overflow-wrap:anywhere] min-w-0">{preview.healthError}</span>
          </div>
        )}
      </div>
    </section>
  );
}
