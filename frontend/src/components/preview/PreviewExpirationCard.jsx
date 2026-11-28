import React, { useState } from "react";
import { Clock, Loader2, Trash2 } from "lucide-react";
import api from "../../api.js";

const TTL_PRESETS = [
  { label: "24h", ttlHours: 24 },
  { label: "72h", ttlHours: 72 },
  { label: "7d", ttlHours: 168 },
  { label: "Never", ttlHours: null }
];

function formatExpiryCountdown(expiresAt) {
  if (!expiresAt) return "No automatic expiration configured";
  const targetMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(targetMs)) return "Invalid expiration";
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) return "Expired — scheduled for automatic teardown";
  const totalMins = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMins / 60);
  const days = Math.floor(hours / 24);
  if (days >= 1) {
    const remHours = hours % 24;
    return `Expires in ${days}d ${remHours}h`;
  }
  if (hours >= 1) {
    return `Expires in ${hours}h ${totalMins % 60}m`;
  }
  return `Expires in ${Math.max(1, totalMins)}m`;
}

export default function PreviewExpirationCard({
  preview,
  onUpdated,
  onCleanedUp,
  showToast
}) {
  const [updatingTtl, setUpdatingTtl] = useState(false);
  const [cleaningUp, setCleaningUp] = useState(false);
  const [confirmCleanup, setConfirmCleanup] = useState(false);

  const isDeleted = String(preview?.status || "").toLowerCase() === "deleted";

  const handleSetTtl = async (ttlHours) => {
    setUpdatingTtl(true);
    try {
      const res = await api.patch(`/api/previews/${preview.id}/expiration`, { ttlHours });
      if (onUpdated && res.data?.preview) {
        onUpdated(res.data.preview);
      }
      showToast?.(
        ttlHours === null
          ? "Preview auto-expiration disabled."
          : `Preview expiration set to ${ttlHours}h from now.`,
        "success"
      );
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to update expiration.",
        "error"
      );
    } finally {
      setUpdatingTtl(false);
    }
  };

  const handleCleanup = async () => {
    setCleaningUp(true);
    try {
      const res = await api.post(`/api/previews/${preview.id}/cleanup`, {
        reason: "Manual preview cleanup"
      });
      setConfirmCleanup(false);
      if (onCleanedUp) {
        onCleanedUp(res.data?.preview);
      } else if (onUpdated && res.data?.preview) {
        onUpdated(res.data.preview);
      }
      showToast?.("Preview container torn down cleanly.", "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to clean up preview.",
        "error"
      );
    } finally {
      setCleaningUp(false);
    }
  };

  return (
    <section
      aria-label="Preview expiration and cleanup controls"
      className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-neutral-100 border border-neutral-200 text-neutral-700 shrink-0">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-neutral-950">Expiration & Cleanup</h2>
            <p className="text-xs text-neutral-600 mt-0.5">
              {formatExpiryCountdown(preview?.expiresAt)}
            </p>
            {preview?.expiresAt && (
              <p className="text-[11px] font-mono text-neutral-400 mt-0.5">
                {new Date(preview.expiresAt).toLocaleString()}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Set preview expiration TTL"
            className="inline-flex bg-neutral-100 border border-neutral-200 p-0.5 rounded-lg text-xs"
          >
            {TTL_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={updatingTtl || isDeleted}
                onClick={() => handleSetTtl(preset.ttlHours)}
                className="px-2.5 py-1 rounded-md font-medium text-neutral-700 hover:bg-white hover:text-neutral-950 disabled:opacity-40 transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>

          {!isDeleted && (
            confirmCleanup ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={cleaningUp}
                  onClick={handleCleanup}
                  className="px-3 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1.5"
                >
                  {cleaningUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  Confirm Clean Up
                </button>
                <button
                  type="button"
                  disabled={cleaningUp}
                  onClick={() => setConfirmCleanup(false)}
                  className="px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-100 rounded-md"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={cleaningUp}
                onClick={() => setConfirmCleanup(true)}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-red-200 text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clean Up Now
              </button>
            )
          )}
        </div>
      </div>
    </section>
  );
}
