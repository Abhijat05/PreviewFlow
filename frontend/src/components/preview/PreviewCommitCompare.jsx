import React, { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  ExternalLink,
  FileCode2,
  GitCommit,
  GitCompare,
  Loader2,
  RefreshCw
} from "lucide-react";
import api from "../../api.js";
import { SafeTextMorph } from "../ui/text-morph.jsx";
import { formatCount, middleTruncate, pluralize } from "../../lib/formatters.js";

function formatFileStatusBadge(status) {
  switch (status) {
    case "added":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "removed":
      return "bg-red-50 text-red-700 border-red-200";
    case "renamed":
      return "bg-indigo-50 text-indigo-700 border-indigo-200";
    default:
      return "bg-neutral-100 text-neutral-700 border-neutral-200";
  }
}

function formatBuildOptionLabel(build) {
  if (!build) return "";
  const shortSha = String(build.commitSha || "head").slice(0, 7);
  return `#${build.buildNumber} · ${shortSha} · ${build.branch} (${build.status})`;
}

export default function PreviewCommitCompare({ previewId, builds = [] }) {
  const shouldReduceMotion = useReducedMotion();
  const [baseBuildId, setBaseBuildId] = useState("");
  const [headBuildId, setHeadBuildId] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const reqSeqRef = useRef(0);

  const loadComparison = useCallback(
    async (baseId, headId) => {
      if (!previewId) return;
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setError(null);

      try {
        const params = {};
        if (baseId) params.baseBuildId = baseId;
        if (headId) params.headBuildId = headId;
        const res = await api.get(`/api/previews/${previewId}/compare`, { params });
        if (seq !== reqSeqRef.current) return;

        const payload = res.data || null;
        setData(payload);
        if (!baseId && payload?.baseBuild?.id) {
          setBaseBuildId(payload.baseBuild.id);
        }
        if (!headId && payload?.headBuild?.id) {
          setHeadBuildId(payload.headBuild.id);
        }
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        setError(
          err?.response?.data?.message ||
            err?.response?.data?.error ||
            "Could not compare builds."
        );
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [previewId]
  );

  useEffect(() => {
    loadComparison(baseBuildId, headBuildId);
  }, [previewId, baseBuildId, headBuildId, loadComparison]);

  const selectableBuilds = (data?.builds?.length ? data.builds : builds) || [];
  const comparison = data?.comparison;

  return (
    <section
      aria-label="Deployment comparison between commits"
      className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700 shrink-0">
            <GitCompare className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
              Commit & Deployment Compare
            </h2>
            <p className="text-xs text-neutral-500">
              Compare build duration, status changes, and modified files between commits.
            </p>
          </div>
        </div>

        {comparison?.htmlUrl && (
          <a
            href={comparison.htmlUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-md inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-[transform,color,background-color,border-color] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20"
          >
            <span>GitHub Diff</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>
        )}
      </div>

      <div className="p-5 space-y-5">
      {selectableBuilds.length === 0 && !loading ? (
        <p className="text-xs text-neutral-500 border border-dashed border-neutral-200 rounded-lg p-6 text-center bg-neutral-50/40">
          No build runs recorded yet to compare.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="compare-base-build"
                className="block text-xs font-medium text-neutral-600 mb-1.5"
              >
                Base deployment
              </label>
              <select
                id="compare-base-build"
                value={baseBuildId || data?.baseBuild?.id || ""}
                onChange={(e) => setBaseBuildId(e.target.value)}
                className="w-full text-xs bg-white border border-neutral-200 rounded-lg px-3 py-2 text-neutral-900 transition-colors duration-150 focus:outline-none focus:border-neutral-400 focus-visible:ring-2 focus-visible:ring-neutral-900/15"
              >
                {selectableBuilds.map((b) => (
                  <option key={b.id} value={b.id}>
                    {formatBuildOptionLabel(b)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="compare-head-build"
                className="block text-xs font-medium text-neutral-600 mb-1.5"
              >
                Target deployment
              </label>
              <select
                id="compare-head-build"
                value={headBuildId || data?.headBuild?.id || ""}
                onChange={(e) => setHeadBuildId(e.target.value)}
                className="w-full text-xs bg-white border border-neutral-200 rounded-lg px-3 py-2 text-neutral-900 transition-colors duration-150 focus:outline-none focus:border-neutral-400 focus-visible:ring-2 focus-visible:ring-neutral-900/15"
              >
                {selectableBuilds.map((b) => (
                  <option key={b.id} value={b.id}>
                    {formatBuildOptionLabel(b)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {loading && !comparison ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 border border-neutral-200 rounded-lg bg-neutral-50/50 divide-y md:divide-y-0 md:divide-x divide-neutral-200/80 overflow-hidden">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="p-3.5 space-y-2">
                    <div className="h-3.5 w-20 bg-neutral-200 rounded animate-pulse" />
                    <div className="h-4 w-16 bg-neutral-200/80 rounded animate-pulse" />
                    <div className="h-3.5 w-28 bg-neutral-100 rounded animate-pulse" />
                  </div>
                ))}
              </div>
              <div className="border border-neutral-200 rounded-lg overflow-hidden">
                <div className="px-3.5 py-2 bg-neutral-50 border-b border-neutral-200 h-8 animate-pulse" />
                <div className="divide-y divide-neutral-100">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="px-3.5 py-2.5 flex justify-between">
                      <div className="h-4 w-48 bg-neutral-100 rounded animate-pulse" />
                      <div className="h-4 w-20 bg-neutral-100 rounded animate-pulse" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : error && !comparison ? (
            <div className="p-4 border border-red-200 bg-red-50 rounded-lg flex items-center justify-between gap-3 text-xs text-red-900">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => loadComparison(baseBuildId, headBuildId)}
                className="px-2.5 py-1 bg-white border border-red-200 hover:border-red-300 rounded text-red-700 inline-flex items-center gap-1 transition-[transform,border-color] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600/20"
              >
                <RefreshCw className="w-3 h-3" /> Retry
              </button>
            </div>
          ) : comparison && (
            <div className={`space-y-4 transition-opacity duration-150 ${loading ? "opacity-60 pointer-events-none" : ""}`}>
              {/* Side-by-side summary */}
              <div className="grid grid-cols-1 md:grid-cols-3 border border-neutral-200 rounded-lg bg-neutral-50/50 divide-y md:divide-y-0 md:divide-x divide-neutral-200/80 text-xs overflow-hidden">
                <div className="p-3.5 space-y-1">
                  <span className="text-[11px] font-medium text-neutral-500 block">
                    Base Build
                  </span>
                  <p className="font-mono font-semibold text-neutral-900 inline-flex items-center gap-1 tabular-nums">
                    <GitCommit className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    <SafeTextMorph disabled={Boolean(shouldReduceMotion)}>
                      {String(data?.baseBuild?.commitSha || "").slice(0, 7)}
                    </SafeTextMorph>
                  </p>
                  <p
                    title={`#${data?.baseBuild?.buildNumber ?? "—"} · ${data?.baseBuild?.status || "—"}`}
                    className="text-neutral-600 truncate tabular-nums"
                  >
                    #{data?.baseBuild?.buildNumber ?? "—"} · {data?.baseBuild?.status || "—"} ·{" "}
                    {data?.baseBuild?.durationSec !== null && data?.baseBuild?.durationSec !== undefined
                      ? `${data.baseBuild.durationSec}s`
                      : "—"}
                  </p>
                </div>

                <div className="p-3.5 space-y-1">
                  <span className="text-[11px] font-medium text-neutral-500 block">
                    Target Build
                  </span>
                  <p className="font-mono font-semibold text-neutral-900 inline-flex items-center gap-1 tabular-nums">
                    <GitCommit className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    <SafeTextMorph disabled={Boolean(shouldReduceMotion)}>
                      {String(data?.headBuild?.commitSha || "").slice(0, 7) || "—"}
                    </SafeTextMorph>
                  </p>
                  <p
                    title={`#${data?.headBuild?.buildNumber ?? "—"} · ${data?.headBuild?.status || "—"}`}
                    className="text-neutral-600 truncate tabular-nums"
                  >
                    #{data?.headBuild?.buildNumber ?? "—"} · {data?.headBuild?.status || "—"} ·{" "}
                    {data?.headBuild?.durationSec !== null && data?.headBuild?.durationSec !== undefined
                      ? `${data.headBuild.durationSec}s`
                      : "—"}
                  </p>
                </div>

                <div className="p-3.5 space-y-1">
                  <span className="text-[11px] font-medium text-neutral-500 block">
                    Deltas
                  </span>
                  <p
                    className={`font-mono font-semibold tabular-nums ${
                      comparison.durationDeltaSec > 0
                        ? "text-amber-700"
                        : comparison.durationDeltaSec < 0
                        ? "text-emerald-700"
                        : "text-neutral-900"
                    }`}
                  >
                    Duration:{" "}
                    <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                      {comparison.durationDeltaSec === null || comparison.durationDeltaSec === undefined
                        ? "—"
                        : `${comparison.durationDeltaSec > 0 ? "+" : ""}${comparison.durationDeltaSec}s`}
                    </SafeTextMorph>
                  </p>
                  <p className="text-neutral-600 font-mono tabular-nums">
                    Log lines:{" "}
                    {comparison.logLineDelta != null
                      ? `${comparison.logLineDelta > 0 ? "+" : ""}${formatCount(comparison.logLineDelta, "0")}`
                      : "—"}
                    {comparison.githubCompared
                      ? ` · ${formatCount(comparison.totalCommits ?? 0, "0")} ${pluralize(comparison.totalCommits ?? 0, "commit")}`
                      : ""}
                  </p>
                </div>
              </div>

              {comparison.warning && (
                <div className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{comparison.warning}</span>
                </div>
              )}

              {Array.isArray(comparison.files) && comparison.files.length > 0 && (
                <div className="border border-neutral-200 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2 bg-neutral-50 border-b border-neutral-200 text-xs font-medium text-neutral-700 tabular-nums">
                    Changed Files ({formatCount(comparison.files.length, "0")})
                  </div>
                  <ul className="divide-y divide-neutral-100 max-h-60 overflow-y-auto overscroll-contain">
                    {comparison.files.map((file) => (
                      <li
                        key={file.filename}
                        className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs bg-white hover:bg-neutral-50/70 transition-colors duration-150"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <FileCode2 className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                          <span title={file.filename} className="font-mono text-neutral-800 truncate">
                            {middleTruncate(file.filename, 56)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[10px] uppercase shrink-0 whitespace-nowrap ${formatFileStatusBadge(file.status)}`}
                          >
                            {file.status || "modified"}
                          </span>
                          <span className="text-emerald-700">+{formatCount(file.additions ?? 0, "0")}</span>
                          <span className="text-red-700">-{formatCount(file.deletions ?? 0, "0")}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      )}
      </div>
    </section>
  );
}
