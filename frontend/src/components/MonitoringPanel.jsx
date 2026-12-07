import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Activity, MemoryStick, Loader2, ArrowDownUp, Clock, AlertCircle } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatBytes, formatBytesParts, formatPercent, formatUptime } from '../lib/metrics';
import { formatDecimal } from '../lib/formatters';
import { usePreviewStats } from '../hooks/usePreviewStats';
import { SafeTextMorph } from './ui/text-morph.jsx';

// Vercel-style minimalist tooltip
const CustomTooltip = ({ active, payload, label, unit }) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-white border border-neutral-200 px-3 py-2 rounded-lg shadow-lg flex flex-col gap-1.5 min-w-[120px]">
        <p className="text-[10px] text-neutral-400 font-mono uppercase tracking-widest">{label}</p>
        {payload.map((entry, index) => (
          <div key={index} className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: entry.stroke || entry.fill }} />
              <span className="text-xs text-neutral-600 uppercase font-medium tracking-wide">{entry.name}</span>
            </div>
            <span className="text-sm font-semibold text-neutral-900 font-mono tracking-tight tabular-nums">
              {entry.value}{unit}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

export default function MonitoringPanel({ previewId, status }) {
  const shouldReduceMotion = useReducedMotion();
  const { history, currentStats, isLoadingHistory, error, peakCpu, peakMemory, peakNetwork, timeRange, setTimeRange } = usePreviewStats(previewId, '1h', 100);

  if (status !== 'live' && status !== 'ready') {
    return (
      <div className="flex flex-col items-center justify-center p-8 border border-neutral-200 border-dashed rounded-2xl text-neutral-400 bg-neutral-50/50 min-h-[300px]">
        <Activity className="w-6 h-6 mb-3 opacity-40" />
        <p className="text-sm font-medium text-neutral-600">Telemetry Offline</p>
        <p className="text-xs mt-1">Container must be running to view metrics.</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center p-8 border border-red-100 bg-red-50/50 rounded-2xl text-red-600 min-h-[300px]">
        <AlertCircle className="w-6 h-6 mb-3 opacity-80" />
        <p className="text-sm font-medium">Failed to load telemetry</p>
        <p className="text-xs opacity-80 mt-1">{error}</p>
      </div>
    );
  }

  if (isLoadingHistory) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="flex justify-end mb-4">
          <div className="h-[34px] w-36 bg-neutral-100 rounded-lg border border-neutral-200 animate-pulse" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[1, 2].map((i) => (
            <div key={i} className="bg-white border border-neutral-200 rounded-xl p-6 shadow-xs space-y-6">
              <div className="flex justify-between items-start">
                <div className="space-y-2">
                  <div className="h-4 w-24 bg-neutral-100 rounded animate-pulse" />
                  <div className="h-10 w-28 bg-neutral-200/80 rounded animate-pulse" />
                </div>
                <div className="h-7 w-12 bg-neutral-100 rounded animate-pulse" />
              </div>
              <div className="h-[180px] bg-neutral-50 rounded-lg animate-pulse" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-xs space-y-6">
            <div className="h-10 w-40 bg-neutral-100 rounded animate-pulse" />
            <div className="h-[100px] bg-neutral-50 rounded-lg animate-pulse" />
          </div>
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-xs flex flex-col justify-center space-y-4">
            <div className="h-12 w-48 bg-neutral-100 rounded-xl animate-pulse" />
            <div className="h-9 w-32 bg-neutral-200/80 rounded animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      
      {/* Segmented Control Header */}
      <div className="flex justify-end mb-4">
        <div
          role="group"
          aria-label="Telemetry time range"
          className="inline-flex bg-neutral-100 p-0.5 rounded-lg border border-neutral-200 items-center"
        >
          {[
            { value: '1h', label: 'Last 1h' },
            { value: '24h', label: 'Last 24h' }
          ].map((opt) => {
            const isActive = timeRange === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => setTimeRange(opt.value)}
                className={`relative px-3 py-1.5 text-xs font-medium rounded-md transition-[transform,color] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20 ${
                  isActive
                    ? 'text-neutral-950'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="monitoring-range-pill"
                    transition={
                      shouldReduceMotion
                        ? { duration: 0 }
                        : { type: "spring", duration: 0.22, bounce: 0 }
                    }
                    className="absolute inset-0 bg-white rounded-md shadow-2xs border border-neutral-200/80"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* CPU Panel */}
        <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-xs flex flex-col hover:border-neutral-300 transition-colors duration-200">
          <div className="flex justify-between items-start mb-6">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-medium text-neutral-600">
                <Activity className="w-3.5 h-3.5 text-neutral-800" /> CPU Usage
              </div>
              <div className="flex items-baseline gap-1 tabular-nums">
                <span className="text-4xl font-semibold tracking-tighter text-neutral-900 font-mono">
                  <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                    {formatPercent(currentStats?.cpu).replace('%', '')}
                  </SafeTextMorph>
                </span>
                {formatPercent(currentStats?.cpu) !== '—' && (
                  <span className="text-xl text-neutral-400 font-medium">%</span>
                )}
              </div>
            </div>
            <div className="text-right tabular-nums">
              <span className="text-[11px] font-medium text-neutral-500 block mb-0.5">Peak</span>
              <span className="text-xs font-mono font-medium text-neutral-700">
                <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                  {`${formatDecimal(peakCpu, 1, '0')}%`}
                </SafeTextMorph>
              </span>
            </div>
          </div>
          
          <div className="h-[180px] w-full mt-auto -mx-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history}>
                <defs>
                  <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#000000" stopOpacity={0.06}/>
                    <stop offset="100%" stopColor="#000000" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f5f5f5" />
                <XAxis dataKey="time" hide />
                <YAxis hide domain={[0, 'dataMax + 10']} />
                <Tooltip content={<CustomTooltip unit="%" />} cursor={{ stroke: '#e5e5e5', strokeWidth: 1, strokeDasharray: '4 4' }} />
                <Area type="monotone" name="CPU" dataKey="cpu" stroke="#000000" strokeWidth={1.5} fillOpacity={1} fill="url(#cpuGrad)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Memory Panel */}
        <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-xs flex flex-col hover:border-neutral-300 transition-colors duration-200">
          <div className="flex justify-between items-start mb-6">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-medium text-neutral-600">
                <MemoryStick className="w-3.5 h-3.5 text-[#0070F3]" /> RAM Usage
              </div>
              <div className="flex items-baseline gap-1 tabular-nums">
                {(() => {
                  const ram = formatBytesParts(currentStats?.memory);
                  return (
                    <>
                      <span className="text-4xl font-semibold tracking-tighter text-neutral-900 font-mono">
                        <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                          {ram.value}
                        </SafeTextMorph>
                      </span>
                      {ram.unit && (
                        <span className="text-xl text-neutral-400 font-medium">{ram.unit}</span>
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="text-[11px] text-neutral-500 font-medium mt-1 tabular-nums">
                Limit: {formatBytes(currentStats?.memoryLimit)} ({formatPercent(currentStats?.memoryPercent)})
              </div>
            </div>
            <div className="text-right tabular-nums">
              <span className="text-[11px] font-medium text-neutral-500 block mb-0.5">Peak</span>
              <span className="text-xs font-mono font-medium text-neutral-700">
                <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                  {`${formatDecimal(peakMemory, 1, '0')} MB`}
                </SafeTextMorph>
              </span>
            </div>
          </div>

          <div className="h-[180px] w-full mt-auto -mx-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history}>
                <defs>
                  <linearGradient id="memGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0070F3" stopOpacity={0.1}/>
                    <stop offset="100%" stopColor="#0070F3" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f5f5f5" />
                <XAxis dataKey="time" hide />
                <YAxis hide domain={[0, 'dataMax + 20']} />
                <Tooltip content={<CustomTooltip unit=" MB" />} cursor={{ stroke: '#e5e5e5', strokeWidth: 1, strokeDasharray: '4 4' }} />
                <Area type="monotone" name="RAM" dataKey="memoryMB" stroke="#0070F3" strokeWidth={1.5} fillOpacity={1} fill="url(#memGrad)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        
        {/* Network Chart Panel */}
        <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-xs flex flex-col hover:border-neutral-300 transition-colors duration-200">
          <div className="flex justify-between items-start mb-6">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-medium text-neutral-600">
                <ArrowDownUp className="w-3.5 h-3.5 text-emerald-500" /> Network I/O
              </div>
              <div className="grid grid-cols-2 gap-4 mt-1 tabular-nums">
                <span className="text-sm font-mono font-medium text-neutral-900">
                  <span className="text-neutral-400 mr-1.5 text-[10px] font-sans font-semibold">RX</span>
                  <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                    {formatBytes(currentStats?.networkRx)}
                  </SafeTextMorph>
                </span>
                <span className="text-sm font-mono font-medium text-neutral-900">
                  <span className="text-neutral-400 mr-1.5 text-[10px] font-sans font-semibold">TX</span>
                  <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                    {formatBytes(currentStats?.networkTx)}
                  </SafeTextMorph>
                </span>
              </div>
            </div>
            <div className="text-right tabular-nums">
              <span className="text-[11px] font-medium text-neutral-500 block mb-0.5">Peak</span>
              <span className="text-xs font-mono font-medium text-neutral-700">
                <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                  {`${formatDecimal(peakNetwork, 1, '0')} MB`}
                </SafeTextMorph>
              </span>
            </div>
          </div>

          <div className="h-[100px] w-full mt-auto -mx-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f5f5f5" />
                <XAxis dataKey="time" hide />
                <YAxis hide domain={[0, 'dataMax + 2']} />
                <Tooltip content={<CustomTooltip unit=" MB" />} cursor={{ stroke: '#e5e5e5', strokeWidth: 1, strokeDasharray: '4 4' }} />
                <Area type="monotone" name="RX" dataKey="networkRxMB" stroke="#10b981" strokeWidth={1.5} fillOpacity={0.05} fill="#10b981" isAnimationActive={false} />
                <Area type="monotone" name="TX" dataKey="networkTxMB" stroke="#f59e0b" strokeWidth={1.5} fillOpacity={0.05} fill="#f59e0b" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Uptime Panel */}
        <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-xs flex flex-col justify-center hover:border-neutral-300 transition-colors duration-200">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-neutral-50/80 border border-neutral-200/80 rounded-xl">
              <Clock className="w-5 h-5 text-neutral-600" />
            </div>
            <div>
              <p className="text-[13px] font-semibold text-neutral-900 tracking-tight">Container Uptime</p>
              <p className="text-xs text-neutral-500 mt-0.5">Time since preview successfully booted</p>
            </div>
          </div>
          <div className="mt-6 text-3xl font-mono font-semibold tracking-tighter text-neutral-900 tabular-nums">
            <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
              {formatUptime(currentStats?.uptime)}
            </SafeTextMorph>
          </div>
        </div>
        
      </div>
    </div>
  );
}