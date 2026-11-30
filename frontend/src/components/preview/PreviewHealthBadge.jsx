import React from "react";
import { Activity, AlertTriangle, CheckCircle2, HeartPulse, OctagonX } from "lucide-react";

const HEALTH_META = {
  HEALTHY: {
    label: "Healthy",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: HeartPulse
  },
  DEGRADED: {
    label: "Degraded",
    cls: "bg-amber-50 text-amber-700 border-amber-200",
    icon: AlertTriangle
  },
  UNHEALTHY: {
    label: "Unhealthy",
    cls: "bg-red-50 text-red-700 border-red-200",
    icon: AlertTriangle
  },
  STOPPED: {
    label: "Stopped",
    cls: "bg-red-50 text-red-800 border-red-300",
    icon: OctagonX
  },
  UNKNOWN: {
    label: "Pending",
    cls: "bg-neutral-100 text-neutral-600 border-neutral-200",
    icon: Activity
  }
};

export default function PreviewHealthBadge({
  healthStatus,
  latencyMs = null,
  showUnknown = false,
  compact = false
}) {
  const normalized = String(healthStatus || "UNKNOWN").toUpperCase();
  if (!showUnknown && normalized === "UNKNOWN") {
    return null;
  }

  const meta = HEALTH_META[normalized] || HEALTH_META.UNKNOWN;
  const Icon = meta.icon || CheckCircle2;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-medium ${
        compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-0.5 text-[11px]"
      } ${meta.cls}`}
      title={
        typeof latencyMs === "number"
          ? `Runtime health: ${meta.label} (${latencyMs}ms)`
          : `Runtime health: ${meta.label}`
      }
    >
      <Icon className={compact ? "w-2.5 h-2.5" : "w-3 h-3"} />
      <span>{meta.label}</span>
      {!compact && typeof latencyMs === "number" && (
        <span className="font-mono opacity-80">{latencyMs}ms</span>
      )}
    </span>
  );
}
