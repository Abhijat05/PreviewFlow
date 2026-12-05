import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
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
import { SafeTextMorph } from "../components/ui/text-morph.jsx";

const RANGE_OPTIONS = [
  { value: 7, label: "7d" },
  { value: 14, label: "14d" },
  { value: 30, label: "30d" }
];

function AnalyticsTooltip({ active, payload, label, unitSuffix = "" }) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-white/95 backdrop-blur-md border border-neutral-200 rounded-lg shadow-lg px-3 py-2 text-xs space-y-1.5 min-w-[148px]">
      <p className="font-mono text-[11px] font-semibold text-neutral-900 border-b border-neutral-100 pb-1">
        {label}
      </p>
      <div className="space-y-1">
        {payload.map((entry) => {
          const val = entry.value;
          const isRate = String(entry.dataKey) === "successRate";
          const suffix = isRate ? "%" : unitSuffix;
          return (
            <div key={entry.dataKey || entry.name} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-neutral-600">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color || "#171717" }}
                />
                {entry.name}
              </span>
              <span className="font-mono font-semibold text-neutral-950 tabular-nums">
                {val !== null && val !== undefined ? `${val}${suffix}` : "—"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function QuotaMeter({ label, used, limit }) {
  const isUnlimited = limit === null || limit === undefined;
  const pct = isUnlimited ? 24 : limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  const isNearLimit = !isUnlimited && pct >= 90;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-neutral-700">{label}</span>
        <span className="font-mono text-neutral-900 tabular-nums text-[11px]">
          <SafeTextMorph numbers>{`${used} / ${isUnlimited ? "Unlimited" : limit}`}</SafeTextMorph>
        </span>
      </div>
      <div className="h-1.5 w-full bg-neutral-100 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            isNearLimit ? "bg-amber-500" : isUnlimited ? "bg-neutral-400" : "bg-neutral-900"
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
        <div className="max-w-7xl mx-auto px-6 md:px-10 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-lg inline-flex items-center gap-1.5 transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Dashboard
            </button>
            <div className="h-5 w-px bg-neutral-200 shrink-0 hidden sm:block" aria-hidden="true" />
            <div className="min-w-0">
              <h1 className="text-base font-semibold tracking-tight text-neutral-950 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-neutral-500 shrink-0" />
                Deployment Analytics &amp; Usage
              </h1>
              <p className="text-xs text-neutral-500 truncate">
                Build performance trends, success rates, plan quotas, and container resource consumption.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter analytics by project"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 rounded-lg text-neutral-800 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 transition-colors"
            >
              <option value="">All Projects</option>
              {byProject.map((p) => (
                <option key={p.projectId} value={p.projectId}>
                  {p.name} ({p.repoSlug})
                </option>
              ))}
            </select>

            <div className="inline-flex bg-neutral-200/70 p-0.5 rounded-lg text-xs">
              {RANGE_OPTIONS.map((opt) => {
                const isSelected = days === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setDays(opt.value)}
                    className={`relative z-10 px-2.5 py-1 rounded-md font-medium transition-colors ${
                      isSelected
                        ? "text-white"
                        : "text-neutral-600 hover:text-neutral-950"
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="analytics-range-pill"
                        transition={{ type: "spring", stiffness: 520, damping: 38 }}
                        className="absolute inset-0 bg-neutral-900 rounded-md -z-10"
                      />
                    )}
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <NotificationCenter
              showToast={(msg, type) => setToast({ message: msg, type })}
              fetchOnOpenOnly
            />

            <button
              type="button"
              onClick={loadAnalytics}
              disabled={loading}
              className="p-2 bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 rounded-lg text-neutral-700 disabled:opacity-50 transition-colors"
              title="Refresh analytics"
              aria-label="Refresh analytics"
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
          <div className="space-y-6">
            <div className="bg-white border border-neutral-200 rounded-xl shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200/80 overflow-hidden">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="p-5 space-y-2.5">
                  <div className="h-3 w-24 bg-neutral-100 rounded animate-pulse" />
                  <div className="h-7 w-16 bg-neutral-200/80 rounded animate-pulse" />
                  <div className="h-3 w-32 bg-neutral-100 rounded animate-pulse" />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {[1, 2].map((i) => (
                <div key={i} className="h-80 bg-white border border-neutral-200 rounded-xl animate-pulse" />
              ))}
            </div>
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6"
          >
            {/* Unified KPI Telemetry Strip */}
            <section
              aria-label="Analytics summary metrics"
              className="bg-white border border-neutral-200 rounded-xl shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200/80 overflow-hidden"
            >
              <div className="p-5 hover:bg-neutral-50/50 transition-colors space-y-1.5">
                <span className="text-xs font-medium text-neutral-500 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-neutral-400" />
                  Total Builds ({days}d)
                </span>
                <p className="text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                  <SafeTextMorph numbers>{String(summary.totalBuilds ?? 0)}</SafeTextMorph>
                </p>
                <p className="text-xs text-neutral-500 tabular-nums">
                  {summary.completedBuilds ?? 0} completed · {summary.failedBuilds ?? 0} failed
                </p>
              </div>

              <div className="p-5 hover:bg-neutral-50/50 transition-colors space-y-1.5">
                <span className="text-xs font-medium text-neutral-500 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Success Rate
                </span>
                <p className="text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                  <SafeTextMorph numbers>
                    {summary.successRate !== null && summary.successRate !== undefined
                      ? `${summary.successRate}%`
                      : "—"}
                  </SafeTextMorph>
                </p>
                <p className="text-xs text-neutral-500 tabular-nums">
                  {summary.cancelledBuilds ?? 0} cancelled or superseded
                </p>
              </div>

              <div className="p-5 hover:bg-neutral-50/50 transition-colors space-y-1.5">
                <span className="text-xs font-medium text-neutral-500 flex items-center gap-1.5">
                  <Timer className="w-3.5 h-3.5 text-blue-600" />
                  Avg Build Duration
                </span>
                <p className="text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                  <SafeTextMorph numbers>
                    {summary.avgDurationSec !== null && summary.avgDurationSec !== undefined
                      ? `${summary.avgDurationSec}s`
                      : "—"}
                  </SafeTextMorph>
                </p>
                <p className="text-xs text-neutral-500 tabular-nums">
                  P95:{" "}
                  <span className="font-mono text-neutral-700">
                    {summary.p95DurationSec !== null && summary.p95DurationSec !== undefined
                      ? `${summary.p95DurationSec}s`
                      : "—"}
                  </span>
                </p>
              </div>

              <div className="p-5 hover:bg-neutral-50/50 transition-colors space-y-1.5">
                <span className="text-xs font-medium text-neutral-500 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-indigo-600" />
                  Routing &amp; Domains
                </span>
                <p className="text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                  <SafeTextMorph numbers>{`${summary.livePreviews ?? 0} live`}</SafeTextMorph>
                </p>
                <p className="text-xs text-neutral-500 tabular-nums">
                  {summary.verifiedDomains ?? 0} domains · {summary.totalAliases ?? 0} aliases
                </p>
              </div>
            </section>

            {/* Charts Grid */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-neutral-200 rounded-xl p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-neutral-950">Build Duration Trend</h2>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      Daily average and p95 build duration in seconds.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-neutral-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-neutral-900" />
                      Avg
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-indigo-500" />
                      P95
                    </span>
                  </div>
                </div>
                <div className="h-64 w-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: "#737373" }}
                        dy={6}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: "#737373" }}
                        unit="s"
                      />
                      <Tooltip content={<AnalyticsTooltip unitSuffix="s" />} />
                      <Area
                        type="monotone"
                        dataKey="p95DurationSec"
                        name="P95 Duration"
                        stroke="#6366f1"
                        strokeWidth={1.75}
                        fill="#e0e7ff"
                        fillOpacity={0.45}
                        connectNulls
                      />
                      <Area
                        type="monotone"
                        dataKey="avgDurationSec"
                        name="Avg Duration"
                        stroke="#171717"
                        strokeWidth={2}
                        fill="#e5e5e5"
                        fillOpacity={0.55}
                        connectNulls
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                  {dailySeries.length === 0 && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <span className="text-xs text-neutral-400 bg-white/90 px-3 py-1.5 rounded-md border border-neutral-200/80">
                        No build timing data in the last {days}d
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white border border-neutral-200 rounded-xl p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-neutral-950">
                      Deployment Volume &amp; Success Rate
                    </h2>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      Daily completed vs failed builds and completion percentage.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-neutral-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      Pass
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-red-500" />
                      Fail
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-0.5 bg-neutral-900 rounded-full" />
                      Rate
                    </span>
                  </div>
                </div>
                <div className="h-64 w-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={dailySeries} margin={{ top: 8, right: -8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: "#737373" }}
                        dy={6}
                      />
                      <YAxis
                        yAxisId="left"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: "#737373" }}
                      />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        domain={[0, 100]}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: "#737373" }}
                        unit="%"
                      />
                      <Tooltip content={<AnalyticsTooltip />} />
                      <Bar
                        yAxisId="left"
                        dataKey="completed"
                        name="Completed"
                        fill="#10b981"
                        stackId="builds"
                        radius={[0, 0, 2, 2]}
                        barSize={18}
                      />
                      <Bar
                        yAxisId="left"
                        dataKey="failed"
                        name="Failed"
                        fill="#ef4444"
                        stackId="builds"
                        radius={[3, 3, 0, 0]}
                        barSize={18}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="successRate"
                        name="Success Rate"
                        stroke="#171717"
                        strokeWidth={2}
                        dot={{ r: 2.5, fill: "#171717", strokeWidth: 0 }}
                        activeDot={{ r: 4, fill: "#171717" }}
                        connectNulls
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                  {dailySeries.length === 0 && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <span className="text-xs text-neutral-400 bg-white/90 px-3 py-1.5 rounded-md border border-neutral-200/80">
                        No deployments in the last {days}d
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Usage & Resource Consumption Dashboard */}
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="bg-white border border-neutral-200 rounded-xl p-5 shadow-xs space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-neutral-950">Plan Quotas &amp; Usage</h2>
                    <p className="text-xs text-neutral-500 mt-0.5">Active workspace allocations</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-md border border-neutral-200 bg-neutral-50 text-[10px] font-semibold uppercase tracking-wider text-neutral-800">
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
                    <p className="text-xs text-neutral-500 mt-0.5">
                      Aggregated CPU, memory footprint, and network transfer across running previews.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl border border-neutral-200/90 bg-neutral-50/70 space-y-1">
                    <span className="text-xs font-medium text-neutral-600 flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-neutral-500" /> CPU Usage
                    </span>
                    <p className="text-lg font-semibold tracking-tight text-neutral-950 tabular-nums">
                      <SafeTextMorph numbers>{`${usage.cpuAvgPercent ?? 0}% avg`}</SafeTextMorph>
                    </p>
                    <p className="text-[11px] font-mono text-neutral-500 tabular-nums">
                      Peak {usage.cpuPeakPercent ?? 0}%
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl border border-neutral-200/90 bg-neutral-50/70 space-y-1">
                    <span className="text-xs font-medium text-neutral-600 flex items-center gap-1.5">
                      <MemoryStick className="w-3.5 h-3.5 text-blue-600" /> Memory Footprint
                    </span>
                    <p className="text-lg font-semibold tracking-tight text-neutral-950 tabular-nums">
                      <SafeTextMorph numbers>{`${usage.memoryTotalMb ?? 0} MB`}</SafeTextMorph>
                    </p>
                    <p className="text-[11px] font-mono text-neutral-500 tabular-nums">
                      Peak container {usage.memoryPeakMb ?? 0} MB
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl border border-neutral-200/90 bg-neutral-50/70 space-y-1">
                    <span className="text-xs font-medium text-neutral-600 flex items-center gap-1.5">
                      <ArrowDownUp className="w-3.5 h-3.5 text-emerald-600" /> Network I/O
                    </span>
                    <p className="text-lg font-semibold tracking-tight text-neutral-950 tabular-nums">
                      <SafeTextMorph numbers>{`${usage.networkRxMb ?? 0} MB in`}</SafeTextMorph>
                    </p>
                    <p className="text-[11px] font-mono text-neutral-500 tabular-nums">
                      {usage.networkTxMb ?? 0} MB out
                    </p>
                  </div>
                </div>

                {previewConsumption.length > 0 ? (
                  <div className="overflow-x-auto border border-neutral-200 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 font-medium text-[11px]">
                        <tr>
                          <th className="px-3.5 py-2.5">Preview</th>
                          <th className="px-3.5 py-2.5">Environment</th>
                          <th className="px-3.5 py-2.5">Avg CPU</th>
                          <th className="px-3.5 py-2.5">RAM</th>
                          <th className="px-3.5 py-2.5 text-right">Inspect</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {previewConsumption.map((row) => (
                          <tr key={row.previewId} className="hover:bg-neutral-50/80 transition-colors">
                            <td className="px-3.5 py-2.5 font-medium text-neutral-900">
                              {row.projectName} · PR #{row.prNumber}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700">
                                {row.environmentName || "default"}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-neutral-800 tabular-nums">{row.avgCpuPercent}%</td>
                            <td className="px-3.5 py-2.5 font-mono text-neutral-800 tabular-nums">{row.memoryMb} MB</td>
                            <td className="px-3.5 py-2.5 text-right">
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
                ) : (
                  <div className="px-4 py-3.5 rounded-lg border border-dashed border-neutral-200 bg-neutral-50/50 text-xs text-neutral-500 text-center">
                    No active container telemetry recorded in the last 24h.
                  </div>
                )}
              </div>
            </section>

            {/* Per-Project Breakdown Table */}
            {byProject.length > 0 && (
              <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 border-b border-neutral-200 bg-neutral-50/60 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-neutral-500" />
                    <h2 className="text-sm font-semibold text-neutral-950">Project Deployment Metrics</h2>
                  </div>
                  <span className="text-[11px] text-neutral-500 tabular-nums">
                    {byProject.length} {byProject.length === 1 ? "project" : "projects"}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 font-medium text-[11px]">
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
                        <tr key={proj.projectId} className="hover:bg-neutral-50/80 transition-colors">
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
                          <td className="px-4 py-3 font-mono text-neutral-800 tabular-nums">{proj.totalBuilds}</td>
                          <td className="px-4 py-3 font-mono text-neutral-800 tabular-nums">
                            {proj.successRate !== null ? (
                              <span className="inline-flex items-center gap-2">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    proj.successRate >= 80
                                      ? "bg-emerald-500"
                                      : proj.successRate >= 50
                                        ? "bg-amber-500"
                                        : "bg-red-500"
                                  }`}
                                />
                                <span>{proj.successRate}%</span>
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-neutral-800 tabular-nums">
                            {proj.avgDurationSec !== null ? `${proj.avgDurationSec}s` : "—"}
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-neutral-800 tabular-nums">
                            {proj.livePreviews}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </motion.div>
        )}
      </main>
    </div>
  );
}
