import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  AlertCircle,
  ArrowDownUp,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Clock,
  Cpu,
  ExternalLink,
  Globe,
  MemoryStick,
  RefreshCw,
  Timer
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import api from "../api.js";
import Toast from "../components/Toast.jsx";
import NotificationCenter from "../components/notifications/NotificationCenter.jsx";
import FrameworkBadge from "../components/dashboard/FrameworkBadge.jsx";

const RANGE_OPTIONS = [
  { value: 7, label: "7d" },
  { value: 14, label: "14d" },
  { value: 30, label: "30d" }
];

function QuotaMeter({ label, used, limit }) {
  const isUnlimited = limit === null || limit === undefined;
  const pct = isUnlimited ? 20 : limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-neutral-700">{label}</span>
        <span className="font-mono text-neutral-900 tabular-nums">
          {used} / {isUnlimited ? "Unlimited" : limit}
        </span>
      </div>
      <div className="h-2 w-full bg-neutral-100 rounded-full overflow-hidden border border-neutral-200/70">
        <div
          className={`h-full transition-all duration-300 ${
            !isUnlimited && pct >= 90 ? "bg-amber-500" : "bg-neutral-900"
          }`}
          style={{ width: `${Math.max(pct, used > 0 ? 6 : 0)}%` }}
        />
      </div>
    </div>
  );
}

export default function Analytics() {
  const navigate = useNavigate();
  const [days, setDays] = useState(14);
  const [projectId, setProjectId] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { days };
      if (projectId) params.projectId = projectId;
      const res = await api.get("/api/analytics/overview", { params });
      setData(res.data || null);
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to load deployment analytics."
      );
    } finally {
      setLoading(false);
    }
  }, [days, projectId]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const summary = data?.summary || {};
  const dailySeries = Array.isArray(data?.dailySeries) ? data.dailySeries : [];
  const byProject = Array.isArray(data?.byProject) ? data.byProject : [];
  const usage = data?.usage || {};
  const limits = usage.limits || {};
  const previewConsumption = Array.isArray(usage.previewConsumption)
    ? usage.previewConsumption
    : [];

  return (
    <div className="min-h-screen bg-[#fafafa] text-neutral-900 font-sans relative overflow-x-hidden">
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200">
        <div className="max-w-7xl mx-auto px-6 md:px-10 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Dashboard
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-neutral-950 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-neutral-600" />
                Deployment Analytics &amp; Usage
              </h1>
              <p className="text-xs text-neutral-500">
                Build performance trends, success rates, plan quotas, and container resource consumption.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter analytics by project"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-neutral-200 rounded-lg text-neutral-800 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
            >
              <option value="">All Projects</option>
              {byProject.map((p) => (
                <option key={p.projectId} value={p.projectId}>
                  {p.name} ({p.repoSlug})
                </option>
              ))}
            </select>

            <div className="inline-flex bg-neutral-100 border border-neutral-200 p-0.5 rounded-lg text-xs">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDays(opt.value)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    days === opt.value
                      ? "bg-white text-neutral-950 shadow-xs"
                      : "text-neutral-600 hover:text-neutral-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <NotificationCenter
              showToast={(msg, type) => setToast({ message: msg, type })}
              fetchOnOpenOnly
            />

            <button
              type="button"
              onClick={loadAnalytics}
              disabled={loading}
              className="p-2 bg-white border border-neutral-200 hover:border-neutral-300 rounded-lg text-neutral-700 disabled:opacity-50"
              title="Refresh analytics"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 md:px-10 py-8 space-y-6">
        {error ? (
          <div
            role="alert"
            className="bg-white border border-red-200 rounded-xl p-8 text-center space-y-3"
          >
            <AlertCircle className="w-6 h-6 text-red-600 mx-auto" />
            <p className="text-sm font-medium text-neutral-950">{error}</p>
            <button
              type="button"
              onClick={loadAnalytics}
              className="px-4 py-2 text-xs font-medium bg-neutral-900 text-white rounded-lg"
            >
              Retry
            </button>
          </div>
        ) : loading && !data ? (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 bg-white border border-neutral-200 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            {/* KPI Summary Row */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-xs space-y-1">
                <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" /> Total Builds ({days}d)
                </span>
                <p className="text-2xl font-semibold text-neutral-950 font-mono tabular-nums">
                  {summary.totalBuilds ?? 0}
                </p>
                <p className="text-xs text-neutral-500">
                  {summary.completedBuilds ?? 0} completed · {summary.failedBuilds ?? 0} failed
                </p>
              </div>

              <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-xs space-y-1">
                <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Success Rate
                </span>
                <p className="text-2xl font-semibold text-neutral-950 font-mono tabular-nums">
                  {summary.successRate !== null && summary.successRate !== undefined
                    ? `${summary.successRate}%`
                    : "—"}
                </p>
                <p className="text-xs text-neutral-500">
                  {summary.cancelledBuilds ?? 0} cancelled or superseded
                </p>
              </div>

              <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-xs space-y-1">
                <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                  <Timer className="w-3.5 h-3.5 text-blue-600" /> Avg Build Duration
                </span>
                <p className="text-2xl font-semibold text-neutral-950 font-mono tabular-nums">
                  {summary.avgDurationSec !== null && summary.avgDurationSec !== undefined
                    ? `${summary.avgDurationSec}s`
                    : "—"}
                </p>
                <p className="text-xs text-neutral-500">
                  P95:{" "}
                  {summary.p95DurationSec !== null && summary.p95DurationSec !== undefined
                    ? `${summary.p95DurationSec}s`
                    : "—"}
                </p>
              </div>

              <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-xs space-y-1">
                <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-indigo-600" /> Routing &amp; Domains
                </span>
                <p className="text-2xl font-semibold text-neutral-950 font-mono tabular-nums">
                  {summary.livePreviews ?? 0} live
                </p>
                <p className="text-xs text-neutral-500">
                  {summary.verifiedDomains ?? 0} domains · {summary.totalAliases ?? 0} aliases
                </p>
              </div>
            </section>

            {/* Charts Grid */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-neutral-200 rounded-xl p-5 shadow-xs space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-neutral-950">Build Duration Trend</h2>
                  <p className="text-xs text-neutral-500">
                    Daily average and p95 build duration in seconds.
                  </p>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dailySeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#737373" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#737373" }} unit="s" />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="p95DurationSec"
                        name="P95 Duration (s)"
                        stroke="#6366f1"
                        fill="#e0e7ff"
                        connectNulls
                      />
                      <Area
                        type="monotone"
                        dataKey="avgDurationSec"
                        name="Avg Duration (s)"
                        stroke="#171717"
                        fill="#e5e5e5"
                        connectNulls
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-neutral-200 rounded-xl p-5 shadow-xs space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-neutral-950">
                    Deployment Volume &amp; Success Rate
                  </h2>
                  <p className="text-xs text-neutral-500">
                    Daily completed vs failed builds and completion percentage.
                  </p>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={dailySeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#737373" }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 11, fill: "#737373" }} />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        domain={[0, 100]}
                        tick={{ fontSize: 11, fill: "#737373" }}
                        unit="%"
                      />
                      <Tooltip />
                      <Bar yAxisId="left" dataKey="completed" name="Completed" fill="#10b981" stackId="builds" />
                      <Bar yAxisId="left" dataKey="failed" name="Failed" fill="#ef4444" stackId="builds" />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="successRate"
                        name="Success Rate (%)"
                        stroke="#171717"
                        strokeWidth={2}
                        connectNulls
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>

            {/* Usage & Resource Consumption Dashboard */}
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="bg-white border border-neutral-200 rounded-xl p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-neutral-950">Plan Quotas &amp; Usage</h2>
                  <span className="px-2 py-0.5 rounded border border-neutral-200 bg-neutral-50 text-[10px] font-bold uppercase tracking-wider text-neutral-700">
                    {usage.tier || "FREE"}
                  </span>
                </div>
                <div className="space-y-4">
                  <QuotaMeter
                    label="Active Projects"
                    used={usage.projectsUsed ?? 0}
                    limit={limits.maxProjects}
                  />
                  <QuotaMeter
                    label="Live Previews"
                    used={usage.livePreviews ?? 0}
                    limit={limits.maxPreviews}
                  />
                  <QuotaMeter
                    label="Concurrent Builds"
                    used={usage.concurrentBuildsActive ?? 0}
                    limit={limits.maxConcurrentBuilds}
                  />
                </div>
              </div>

              <div className="lg:col-span-2 bg-white border border-neutral-200 rounded-xl p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-neutral-950">
                      Resource Consumption (Last 24h)
                    </h2>
                    <p className="text-xs text-neutral-500">
                      Aggregated CPU, memory footprint, and network transfer across running previews.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50/50 space-y-1">
                    <span className="text-[11px] font-mono uppercase text-neutral-500 flex items-center gap-1">
                      <Cpu className="w-3.5 h-3.5" /> CPU Usage
                    </span>
                    <p className="text-lg font-semibold font-mono text-neutral-950">
                      {usage.cpuAvgPercent ?? 0}% avg
                    </p>
                    <p className="text-[11px] font-mono text-neutral-500">
                      Peak {usage.cpuPeakPercent ?? 0}%
                    </p>
                  </div>

                  <div className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50/50 space-y-1">
                    <span className="text-[11px] font-mono uppercase text-neutral-500 flex items-center gap-1">
                      <MemoryStick className="w-3.5 h-3.5 text-blue-600" /> Memory Footprint
                    </span>
                    <p className="text-lg font-semibold font-mono text-neutral-950">
                      {usage.memoryTotalMb ?? 0} MB
                    </p>
                    <p className="text-[11px] font-mono text-neutral-500">
                      Peak container {usage.memoryPeakMb ?? 0} MB
                    </p>
                  </div>

                  <div className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50/50 space-y-1">
                    <span className="text-[11px] font-mono uppercase text-neutral-500 flex items-center gap-1">
                      <ArrowDownUp className="w-3.5 h-3.5 text-emerald-600" /> Network I/O
                    </span>
                    <p className="text-lg font-semibold font-mono text-neutral-950">
                      {usage.networkRxMb ?? 0} MB in
                    </p>
                    <p className="text-[11px] font-mono text-neutral-500">
                      {usage.networkTxMb ?? 0} MB out
                    </p>
                  </div>
                </div>

                {previewConsumption.length > 0 && (
                  <div className="overflow-x-auto border border-neutral-200 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 font-mono uppercase text-[10px]">
                        <tr>
                          <th className="px-3 py-2">Preview</th>
                          <th className="px-3 py-2">Env</th>
                          <th className="px-3 py-2">Avg CPU</th>
                          <th className="px-3 py-2">RAM</th>
                          <th className="px-3 py-2 text-right">Inspect</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {previewConsumption.map((row) => (
                          <tr key={row.previewId} className="hover:bg-neutral-50/60">
                            <td className="px-3 py-2 font-medium text-neutral-900">
                              {row.projectName} · PR #{row.prNumber}
                            </td>
                            <td className="px-3 py-2 font-mono text-neutral-600">
                              {row.environmentName || "default"}
                            </td>
                            <td className="px-3 py-2 font-mono text-neutral-800">{row.avgCpuPercent}%</td>
                            <td className="px-3 py-2 font-mono text-neutral-800">{row.memoryMb} MB</td>
                            <td className="px-3 py-2 text-right">
                              <Link
                                to={`/previews/${row.previewId}`}
                                className="inline-flex items-center gap-1 text-neutral-700 hover:text-neutral-950 font-medium"
                              >
                                Details <ExternalLink className="w-3 h-3" />
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>

            {/* Per-Project Breakdown Table */}
            {byProject.length > 0 && (
              <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 border-b border-neutral-200 bg-neutral-50/60 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-neutral-600" />
                  <h2 className="text-sm font-semibold text-neutral-950">Project Deployment Metrics</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 font-mono uppercase text-[10px]">
                      <tr>
                        <th className="px-5 py-2.5">Project</th>
                        <th className="px-4 py-2.5">Framework</th>
                        <th className="px-4 py-2.5">Builds</th>
                        <th className="px-4 py-2.5">Success Rate</th>
                        <th className="px-4 py-2.5">Avg Duration</th>
                        <th className="px-5 py-2.5 text-right">Live Previews</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {byProject.map((proj) => (
                        <tr key={proj.projectId} className="hover:bg-neutral-50/70">
                          <td className="px-5 py-3">
                            <Link
                              to={`/projects/${proj.projectId}`}
                              className="font-semibold text-neutral-950 hover:underline block"
                            >
                              {proj.name}
                            </Link>
                            <span className="font-mono text-[11px] text-neutral-500">{proj.repoSlug}</span>
                          </td>
                          <td className="px-4 py-3">
                            <FrameworkBadge framework={proj.framework} />
                          </td>
                          <td className="px-4 py-3 font-mono text-neutral-800">{proj.totalBuilds}</td>
                          <td className="px-4 py-3 font-mono text-neutral-800">
                            {proj.successRate !== null ? `${proj.successRate}%` : "—"}
                          </td>
                          <td className="px-4 py-3 font-mono text-neutral-800">
                            {proj.avgDurationSec !== null ? `${proj.avgDurationSec}s` : "—"}
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-neutral-800">
                            {proj.livePreviews}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
