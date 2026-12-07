import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { MotionConfig, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  GitPullRequest,
  Loader2,
  RefreshCw
} from "lucide-react";
import api from "../api.js";
import { useSocket } from "../context/SocketContext.jsx";
import Toast from "../components/Toast.jsx";
import FrameworkBadge from "../components/dashboard/FrameworkBadge.jsx";
import PreviewBuildProgress from "../components/preview/PreviewBuildProgress.jsx";
import PreviewExpirationCard from "../components/preview/PreviewExpirationCard.jsx";
import PreviewHealthBadge from "../components/preview/PreviewHealthBadge.jsx";
import PreviewHealthCard from "../components/preview/PreviewHealthCard.jsx";
import PreviewCommitCompare from "../components/preview/PreviewCommitCompare.jsx";
import PreviewAnnotationsCard from "../components/preview/PreviewAnnotationsCard.jsx";
import NotificationCenter from "../components/notifications/NotificationCenter.jsx";
import MonitoringPanel from "../components/MonitoringPanel.jsx";
import { SafeTextMorph } from "../components/ui/text-morph.jsx";
import Logs from "./Logs.jsx";

function getStatusPill(status) {
  const s = String(status || "").toLowerCase();
  if (s === "live" || s === "ready") {
    return {
      label: "Live",
      cls: "bg-emerald-50 text-emerald-700 border-emerald-200"
    };
  }
  if (s === "building" || s === "queued") {
    return {
      label: "Building",
      cls: "bg-amber-50 text-amber-700 border-amber-200"
    };
  }
  if (s === "error" || s === "failed") {
    return {
      label: "Error",
      cls: "bg-red-50 text-red-700 border-red-200"
    };
  }
  if (s === "deleted") {
    return {
      label: "Cleaned Up",
      cls: "bg-neutral-100 text-neutral-600 border-neutral-200"
    };
  }
  return {
    label: status || "Unknown",
    cls: "bg-neutral-100 text-neutral-600 border-neutral-200"
  };
}

function PreviewDetailsSkeleton() {
  return (
    <div className="min-h-svh bg-[#fafafa] text-neutral-900 font-sans" aria-busy="true">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 md:px-10 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="h-6 w-20 bg-neutral-200 rounded animate-pulse" />
              <div className="h-6 w-28 bg-neutral-200 rounded animate-pulse" />
              <div className="h-5 w-16 bg-neutral-100 rounded-full animate-pulse" />
            </div>
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 bg-neutral-100 rounded-lg animate-pulse" />
              <div className="h-8 w-24 bg-neutral-200 rounded-md animate-pulse" />
            </div>
          </div>
          <div className="h-[42px] bg-neutral-50 border border-neutral-200 rounded-lg animate-pulse" />
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-6 md:px-10 py-8 space-y-6">
        <div className="h-[280px] bg-white border border-neutral-200 rounded-2xl animate-pulse" />
        <div className="h-[88px] bg-white border border-neutral-200 rounded-xl animate-pulse" />
        <div className="h-[240px] bg-white border border-neutral-200 rounded-xl animate-pulse" />
      </main>
    </div>
  );
}

export default function PreviewDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { socket, joinPreview, leavePreview } = useSocket();

  const [preview, setPreview] = useState(null);
  const [project, setProject] = useState(null);
  const [latestBuild, setLatestBuild] = useState(null);
  const [builds, setBuilds] = useState([]);
  const [annotations, setAnnotations] = useState([]);
  const [domains, setDomains] = useState([]);
  const [aliases, setAliases] = useState([]);
  const [healthChecks, setHealthChecks] = useState([]);
  const [liveStage, setLiveStage] = useState(null);
  const [recentLogLines, setRecentLogLines] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [redeploying, setRedeploying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [toast, setToast] = useState(null);

  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const showToast = useCallback((message, type = "info") => {
    setToast({ message, type });
  }, []);

  const fetchPreview = useCallback(async () => {
    if (!id) {
      setLoading(false);
      setError("Preview ID is missing.");
      return;
    }

    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);

    try {
      const res = await api.get(`/api/previews/${id}`);
      if (!mountedRef.current || seq !== reqSeqRef.current) return;

      const data = res.data || {};
      if (!data.preview) {
        setError("Preview deployment could not be found.");
        return;
      }

      setPreview(data.preview);
      setProject(data.project || null);
      setLatestBuild(data.latestBuild || data.activeBuild || null);
      setBuilds(Array.isArray(data.builds) ? data.builds : []);
      setAnnotations(Array.isArray(data.annotations) ? data.annotations : []);
      setDomains(Array.isArray(data.domains) ? data.domains : []);
      setAliases(Array.isArray(data.aliases) ? data.aliases : []);
      setHealthChecks(Array.isArray(data.healthChecks) ? data.healthChecks : []);
    } catch (err) {
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          err?.message ||
          "Unable to load preview deployment."
      );
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [id]);

  useEffect(() => {
    setLiveStage(null);
    setRecentLogLines([]);
    fetchPreview();
  }, [fetchPreview]);

  useEffect(() => {
    if (!id || !socket) return;
    joinPreview?.(id);

    const handleLogChunk = ({ chunk } = {}) => {
      if (!chunk) return;
      const lines = String(chunk)
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) return;
      setRecentLogLines((prev) => [...prev, ...lines].slice(-30));
    };

    const handleStatusUpdate = (payload) => {
      if (!payload || payload.previewId !== id) return;
      if (payload.stage) {
        setLiveStage(payload.stage);
      }
      setPreview((prev) => (prev ? { ...prev, ...payload } : prev));
      if (payload.status === "live" || payload.status === "error" || payload.status === "deleted") {
        fetchPreview();
      }
    };

    const handleHealthUpdate = (payload) => {
      if (!payload || payload.previewId !== id) return;
      setPreview((prev) =>
        prev
          ? {
              ...prev,
              healthStatus: payload.healthStatus ?? prev.healthStatus,
              lastHealthCheckAt: payload.lastHealthCheckAt ?? prev.lastHealthCheckAt,
              lastHealthyAt: payload.lastHealthyAt ?? prev.lastHealthyAt,
              healthLatencyMs:
                payload.healthLatencyMs !== undefined ? payload.healthLatencyMs : prev.healthLatencyMs,
              healthError: payload.healthError !== undefined ? payload.healthError : prev.healthError,
              consecutiveHealthFailures:
                payload.consecutiveHealthFailures ?? prev.consecutiveHealthFailures,
              restartCount: payload.restartCount ?? prev.restartCount
            }
          : prev
      );
      if (payload.check) {
        setHealthChecks((prev) => [payload.check, ...prev].slice(0, 20));
      }
    };

    socket.on?.("log", handleLogChunk);
    socket.on?.("preview-status-update", handleStatusUpdate);
    socket.on?.("preview-health-update", handleHealthUpdate);
    return () => {
      socket.off?.("log", handleLogChunk);
      socket.off?.("preview-status-update", handleStatusUpdate);
      socket.off?.("preview-health-update", handleHealthUpdate);
      leavePreview?.(id);
    };
  }, [id, socket, joinPreview, leavePreview, fetchPreview]);

  const handleCopyUrl = async () => {
    if (!preview?.url) return;
    try {
      await navigator.clipboard.writeText(preview.url);
      setCopiedUrl(true);
      showToast("Preview URL copied to clipboard.", "success");
      setTimeout(() => {
        if (mountedRef.current) setCopiedUrl(false);
      }, 2000);
    } catch {
      showToast("Could not copy URL cleanly.", "warning");
    }
  };

  const handleRedeploy = async () => {
    if (!preview?.id || redeploying) return;
    setRedeploying(true);
    try {
      await api.post(`/api/preview/${preview.id}/rebuild`, {});
      setRecentLogLines([]);
      setLiveStage("queued");
      setPreview((prev) => (prev ? { ...prev, status: "building" } : prev));
      showToast("Redeploy queued cleanly.", "success");
      await fetchPreview();
    } catch (err) {
      showToast(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to redeploy preview.",
        "error"
      );
    } finally {
      if (mountedRef.current) setRedeploying(false);
    }
  };

  const handleCancelBuild = async () => {
    if (!preview?.id || cancelling) return;
    setCancelling(true);
    try {
      await api.post(`/api/preview/${preview.id}/cancel`, { reason: "Cancelled from preview details" });
      showToast("Active build cancelled.", "info");
      await fetchPreview();
    } catch (err) {
      showToast(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to cancel active build.",
        "error"
      );
    } finally {
      if (mountedRef.current) setCancelling(false);
    }
  };

  if (loading && !preview) {
    return <PreviewDetailsSkeleton />;
  }

  if (error && !preview) {
    return (
      <div className="min-h-svh bg-[#fafafa] text-neutral-900 font-sans">
        <header className="bg-white border-b border-neutral-200 px-6 md:px-10 py-4">
          <div className="max-w-6xl mx-auto">
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:bg-neutral-50 text-neutral-700 rounded-lg inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
            </button>
          </div>
        </header>
        <main className="max-w-6xl mx-auto px-6 md:px-10 py-14">
          <div
            role="alert"
            className="bg-white border border-red-200 rounded-xl p-10 text-center max-w-xl mx-auto shadow-sm space-y-4"
          >
            <AlertCircle className="w-6 h-6 text-red-600 mx-auto" />
            <div>
              <h1 className="text-base font-semibold text-neutral-950">
                Could not load preview deployment
              </h1>
              <p className="text-sm text-neutral-600 mt-1">{error}</p>
            </div>
            <button
              type="button"
              onClick={fetchPreview}
              className="px-4 py-2 text-sm font-medium bg-neutral-950 hover:bg-black text-white rounded-lg inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" /> Retry
            </button>
          </div>
        </main>
      </div>
    );
  }

  const pill = getStatusPill(preview?.status);
  const isBuilding = String(preview?.status || "").toLowerCase() === "building";
  const isLive = ["live", "ready"].includes(String(preview?.status || "").toLowerCase());
  const projectLabel = project?.name || project?.repoName || "Project";

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#fafafa] text-neutral-900 font-sans relative overflow-x-clip scroll-pt-28">
        {toast && (
          <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
        )}

        {/* Header & URL Action Bar */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200">
          <div className="max-w-6xl mx-auto px-6 md:px-10 py-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2 text-sm min-w-0">
                <button
                  type="button"
                  onClick={() => navigate("/dashboard")}
                  className="text-neutral-500 hover:text-neutral-950 font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20 rounded"
                >
                  Dashboard
                </button>
                <ChevronRight className="w-4 h-4 text-neutral-300 shrink-0" />
                {project?.id && (
                  <>
                    <Link
                      to={`/projects/${project.id}`}
                      title={projectLabel}
                      className="text-neutral-600 hover:text-neutral-950 font-medium truncate max-w-[200px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20 rounded"
                    >
                      {projectLabel}
                    </Link>
                    <ChevronRight className="w-4 h-4 text-neutral-300 shrink-0" />
                  </>
                )}
                <h1 className="text-base font-semibold text-neutral-950 inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap shrink-0">
                  <GitPullRequest className="w-4 h-4 text-neutral-500 shrink-0" />
                  PR #{preview?.prNumber ?? "—"}
                </h1>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold uppercase tracking-wider shrink-0 whitespace-nowrap ${pill.cls}`}
                >
                  <SafeTextMorph>{pill.label}</SafeTextMorph>
                </span>
                {isLive && (
                  <PreviewHealthBadge
                    healthStatus={preview?.healthStatus}
                    latencyMs={preview?.healthLatencyMs}
                  />
                )}
                {project?.framework && <FrameworkBadge framework={project.framework} />}
                {preview?.environmentName && (
                  <span
                    title={`Env: ${preview.environmentName}`}
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-mono font-medium max-w-[200px] truncate"
                  >
                    Env: {preview.environmentName}
                  </span>
                )}
                {domains.slice(0, 4).map((dom) => (
                  <a
                    key={dom.id}
                    href={`https://${dom.domain}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={dom.domain}
                    className="inline-block px-2.5 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-mono hover:bg-emerald-100 max-w-[220px] truncate transition-colors duration-150"
                  >
                    {dom.domain}
                  </a>
                ))}
                {domains.length > 4 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-emerald-200 bg-emerald-50/70 text-emerald-700 text-[11px] font-mono shrink-0 tabular-nums">
                    +{domains.length - 4} more
                  </span>
                )}
                {aliases.slice(0, 4).map((alias) => (
                  <a
                    key={alias.id}
                    href={alias.url || "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Alias: ${alias.slug}`}
                    className="inline-block px-2.5 py-0.5 rounded-full border border-neutral-200 bg-neutral-100 text-neutral-700 text-[11px] font-mono hover:bg-neutral-200 max-w-[200px] truncate transition-colors duration-150"
                  >
                    Alias: {alias.slug}
                  </a>
                ))}
                {aliases.length > 4 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-neutral-200 bg-neutral-100 text-neutral-600 text-[11px] font-mono shrink-0 tabular-nums">
                    +{aliases.length - 4} aliases
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <NotificationCenter showToast={showToast} fetchOnOpenOnly />

                <button
                  type="button"
                  disabled={redeploying || isBuilding || project?.isArchived}
                  onClick={handleRedeploy}
                  className="px-3.5 py-1.5 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-40 text-white rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-[transform,background-color] duration-150 active:scale-[0.97] disabled:active:scale-100"
                >
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${redeploying ? "animate-spin" : ""}`} />
                  Redeploy
                </button>

                {isBuilding && (
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={handleCancelBuild}
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-40 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-[transform,background-color,border-color] duration-150 active:scale-[0.97] disabled:active:scale-100"
                  >
                    {cancelling ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Ban className="w-3.5 h-3.5 shrink-0" />}
                    Cancel Build
                  </button>
                )}
              </div>
            </div>

            {/* Copy / Open URL Strip (fixed-height slot prevents vertical jump on live transition) */}
            {isLive && preview?.url ? (
              <div className="min-h-[42px] flex flex-wrap items-center justify-between gap-3 px-3.5 py-1.5 bg-neutral-50 border border-neutral-200 rounded-lg">
                <span className="flex items-center gap-2 min-w-[160px] flex-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                  <span title={preview.url} className="text-xs font-mono text-neutral-800 truncate">
                    {preview.url}
                  </span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="px-2.5 py-1 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-[transform,background-color,border-color] duration-150 active:scale-[0.97]"
                  >
                    {copiedUrl ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                    )}
                    <span className="pf-reserve" data-reserve="Copy URL">
                      <SafeTextMorph>{copiedUrl ? "Copied" : "Copy URL"}</SafeTextMorph>
                    </span>
                  </button>
                  <a
                    href={preview.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1 text-xs font-medium bg-neutral-900 hover:bg-black text-white rounded-md inline-flex items-center gap-1.5 transition-[transform,background-color] duration-150 active:scale-[0.97]"
                  >
                    Open Preview
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                </div>
              </div>
            ) : (
              <div className="min-h-[42px] flex items-center gap-2 px-3.5 py-1.5 bg-neutral-50/70 border border-dashed border-neutral-200 rounded-lg text-xs font-mono text-neutral-400">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isBuilding ? "bg-amber-500" : "bg-neutral-300"
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">
                  {isBuilding
                    ? "Preview URL will appear once deployment is live..."
                    : "Preview URL unavailable for inactive deployment"}
                </span>
              </div>
            )}
          </div>
        </header>

        <main className="max-w-6xl mx-auto px-6 md:px-10 py-8 space-y-6">
        <PreviewBuildProgress
          preview={preview}
          project={project}
          latestBuild={latestBuild}
          liveStage={liveStage}
          recentLogLines={recentLogLines}
        />

        <PreviewExpirationCard
          preview={preview}
          onUpdated={(updated) => setPreview((prev) => ({ ...(prev || {}), ...updated }))}
          onCleanedUp={(updated) => setPreview((prev) => ({ ...(prev || {}), ...(updated || { status: "deleted", url: null }) }))}
          showToast={showToast}
        />

        <PreviewHealthCard
          preview={preview}
          project={project}
          initialChecks={healthChecks}
          onUpdated={(updated, newCheck) => {
            setPreview((prev) => ({ ...(prev || {}), ...updated }));
            if (newCheck) {
              setHealthChecks((prev) => [newCheck, ...prev].slice(0, 20));
            }
          }}
          showToast={showToast}
        />

        <Logs
          previewId={preview.id}
          embeddedHeightClass="h-[460px] rounded-xl border border-neutral-200 overflow-hidden shadow-xs"
        />

        <PreviewCommitCompare previewId={preview.id} builds={builds} />

        <PreviewAnnotationsCard
          previewId={preview.id}
          builds={builds}
          initialAnnotations={annotations}
          showToast={showToast}
        />

          <section aria-label="Live telemetry">
            <MonitoringPanel previewId={preview.id} status={preview.status} />
          </section>
        </main>
      </div>
    </MotionConfig>
  );
}
