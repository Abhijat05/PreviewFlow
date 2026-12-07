import React from "react";
import { Activity, MemoryStick } from "lucide-react";
import { cn, formatBytesToMB } from "../lib/utils";

export function ResourceMonitor({ stats }) {
  // Skeleton state: Waiting for the first socket payload
  if (!stats) {
    return (
      <div className="mt-4 pt-4 border-t border-neutral-200 animate-pulse space-y-3">
        <div className="flex flex-col gap-1.5">
          <div className="h-4 bg-neutral-100 rounded w-12" />
          <div className="h-1.5 bg-neutral-100 rounded-full w-full" />
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="h-4 bg-neutral-100 rounded w-12" />
          <div className="h-1.5 bg-neutral-100 rounded-full w-3/4" />
        </div>
      </div>
    );
  }

  const { cpu, memory } = stats;
  const numericCpu = Number(cpu);
  const hasCpu =
    cpu !== null &&
    cpu !== undefined &&
    cpu !== "" &&
    typeof cpu !== "boolean" &&
    Number.isFinite(numericCpu);
  const safeCpu = hasCpu ? Math.max(0, numericCpu) : 0;
  const memoryMB = Math.max(0, Number(formatBytesToMB(memory)) || 0);

  // Define thresholds
  const isCpuHigh = safeCpu > 70;
  // Assuming a container limit of 512MB for calculation
  const isMemoryHigh = memoryMB > 400;

  return (
    <div className="mt-4 pt-4 border-t border-neutral-200 space-y-3">
      {/* CPU Monitor */}
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between items-center text-[11px] text-neutral-500 font-mono uppercase tracking-wider">
          <span className="flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 shrink-0" />
            CPU
          </span>
          <span className={cn("tabular-nums font-medium transition-colors", isCpuHigh ? "text-red-500" : "")}>
            {hasCpu ? `${safeCpu.toFixed(1)}%` : "—"}
          </span>
        </div>
        <div className="h-1.5 w-full bg-neutral-100 rounded-full overflow-hidden">
          <div
            className={cn(
              "h-full w-full origin-left transition-transform duration-200 [transition-timing-function:var(--ease-out)] motion-reduce:transition-none",
              isCpuHigh ? "bg-red-500" : "bg-neutral-800"
            )}
            style={{ transform: `scaleX(${Math.min(1, Math.max(0, safeCpu / 100))})` }}
          />
        </div>
      </div>

      {/* Memory Monitor */}
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between items-center text-[11px] text-neutral-500 font-mono uppercase tracking-wider">
          <span className="flex items-center gap-1.5">
            <MemoryStick className="w-3.5 h-3.5 shrink-0" />
            RAM
          </span>
          <span className={cn("tabular-nums font-medium transition-colors", isMemoryHigh ? "text-amber-500" : "")}>
            {new Intl.NumberFormat("en-US").format(memoryMB)} MB
          </span>
        </div>
        <div className="h-1.5 w-full bg-neutral-100 rounded-full overflow-hidden">
          <div
            className={cn(
              "h-full w-full origin-left transition-transform duration-200 [transition-timing-function:var(--ease-out)] motion-reduce:transition-none",
              isMemoryHigh ? "bg-amber-500" : "bg-neutral-800"
            )}
            style={{ transform: `scaleX(${Math.min(1, Math.max(0, memoryMB / 512))})` }}
          />
        </div>
      </div>
    </div>
  );
}

export default ResourceMonitor;
