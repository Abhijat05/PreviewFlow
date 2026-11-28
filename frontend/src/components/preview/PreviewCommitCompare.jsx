import React, { useCallback, useEffect, useRef, useState } from "react";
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
      className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <GitCompare className="w-4 h-4 text-neutral-700" />
          <div>
            <h2 className="text-sm font-semibold text-neutral-950">Commit & Deployment Compare</h2>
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
            className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 text-neutral-700 rounded-md inline-flex items-center gap-1.5"
          >
            <span>GitHub Diff</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      {selectableBuilds.length === 0 && !loading ? (
        <p className="text-xs text-neutral-500 border border-dashed border-neutral-200 rounded-lg p-6 text-center">
          No build runs recorded yet to compare.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="compare-base-build"
                className="block text-[11px] font-mono uppercase tracking-wider text-neutral-500 mb-1"
              >
                Base deployment
              </label>
              <select
                id="compare-base-build"
                value={baseBuildId || data?.baseBuild?.id || ""}
                onChange={(e) => setBaseBuildId(e.target.value)}
                className="w-full text-xs bg-white border border-neutral-200 rounded-lg px-3 py-2 text-neutral-900 focus:outline-none focus:border-neutral-400"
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
                className="block text-[11px] font-mono uppercase tracking-wider text-neutral-500 mb-1"
              >
                Target deployment
              </label>
              <select
                id="compare-head-build"
                value={headBuildId || data?.headBuild?.id || ""}
                onChange={(e) => setHeadBuildId(e.target.value)}
                className="w-full text-xs bg-white border border-neutral-200 rounded-lg px-3 py-2 text-neutral-900 focus:outline-none focus:border-neutral-400"
              >
                {selectableBuilds.map((b) => (
                  <option key={b.id} value={b.id}>
                    {formatBuildOptionLabel(b)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {loading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-neutral-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading comparison...
            </div>
          ) : error ? (
            <div className="p-4 border border-red-200 bg-red-50 rounded-lg flex items-center justify-between gap-3 text-xs text-red-900">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => loadComparison(baseBuildId, headBuildId)}
                className="px-2.5 py-1 bg-white border border-red-200 rounded text-red-700 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Retry
              </button>
            </div>
          ) : comparison && (
            <div className="space-y-4">
              {/* Side-by-side summary */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 border border-neutral-200 rounded-lg bg-neutral-50/50 space-y-1">
                  <span className="text-[10px] font-mono uppercase text-neutral-500">Base Build</span>
                  <p className="font-mono font-semibold text-neutral-900 inline-flex items-center gap-1">
                    <GitCommit className="w-3.5 h-3.5 text-neutral-400" />
                    {String(data?.baseBuild?.commitSha || "").slice(0, 7)}
                  </p>
                  <p className="text-neutral-600 truncate">
                    #{data?.baseBuild?.buildNumber} · {data?.baseBuild?.status} ·{" "}
                    {data?.baseBuild?.durationSec !== null && data?.baseBuild?.durationSec !== undefined
                      ? `${data.baseBuild.durationSec}s`
                      : "—"}
                  </p>
                </div>

                <div className="p-3.5 border border-neutral-200 rounded-lg bg-neutral-50/50 space-y-1">
                  <span className="text-[10px] font-mono uppercase text-neutral-500">Target Build</span>
                  <p className="font-mono font-semibold text-neutral-900 inline-flex items-center gap-1">
                    <GitCommit className="w-3.5 h-3.5 text-neutral-400" />
                    {String(data?.headBuild?.commitSha || "").slice(0, 7)}
                  </p>
                  <p className="text-neutral-600 truncate">
                    #{data?.headBuild?.buildNumber} · {data?.headBuild?.status} ·{" "}
                    {data?.headBuild?.durationSec !== null && data?.headBuild?.durationSec !== undefined
                      ? `${data.headBuild.durationSec}s`
                      : "—"}
                  </p>
                </div>

                <div className="p-3.5 border border-neutral-200 rounded-lg bg-neutral-50/50 space-y-1">
                  <span className="text-[10px] font-mono uppercase text-neutral-500">Deltas</span>
                  <p className="font-mono font-semibold text-neutral-900">
                    Duration:{" "}
                    {comparison.durationDeltaSec === null || comparison.durationDeltaSec === undefined
                      ? "—"
                      : `${comparison.durationDeltaSec > 0 ? "+" : ""}${comparison.durationDeltaSec}s`}
                  </p>
                  <p className="text-neutral-600 font-mono">
                    Log lines: {comparison.logLineDelta > 0 ? `+${comparison.logLineDelta}` : comparison.logLineDelta}
                    {comparison.githubCompared ? ` · ${comparison.totalCommits} commits` : ""}
                  </p>
                </div>
              </div>

              {comparison.warning && (
                <div className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>{comparison.warning}</span>
                </div>
              )}

              {Array.isArray(comparison.files) && comparison.files.length > 0 && (
                <div className="border border-neutral-200 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2 bg-neutral-50 border-b border-neutral-200 text-xs font-medium text-neutral-700">
                    Changed Files ({comparison.files.length})
                  </div>
                  <ul className="divide-y divide-neutral-100 max-h-60 overflow-y-auto">
                    {comparison.files.map((file) => (
                      <li
                        key={file.filename}
                        className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileCode2 className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                          <span className="font-mono text-neutral-800 truncate">{file.filename}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono">
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[10px] uppercase ${formatFileStatusBadge(file.status)}`}
                          >
                            {file.status}
                          </span>
                          <span className="text-emerald-700">+{file.additions}</span>
                          <span className="text-red-700">-{file.deletions}</span>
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
    </section>
  );
}
