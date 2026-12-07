export function formatBytesParts(bytes, decimals = 1) {
  if (bytes === undefined || bytes === null || bytes === "") {
    return { value: "—", unit: "" };
  }
  const num = Number(bytes);
  if (!Number.isFinite(num) || num < 0) {
    return { value: "—", unit: "" };
  }
  if (num === 0) return { value: "0", unit: "MB" };
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(sizes.length - 1, Math.max(2, Math.floor(Math.log(num) / Math.log(k))));
  return {
    value: String(parseFloat((num / Math.pow(k, i)).toFixed(decimals))),
    unit: sizes[i]
  };
}

export function formatBytes(bytes, decimals = 1) {
  const { value, unit } = formatBytesParts(bytes, decimals);
  if (!unit) return value;
  return `${value} ${unit}`;
}

export function formatPercent(value, decimals = 1) {
  if (value === undefined || value === null || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  return `${Math.max(0, num).toFixed(decimals)}%`;
}

export function formatUptime(seconds) {
  if (seconds === undefined || seconds === null || seconds === "") return "—";
  const num = Number(seconds);
  if (!Number.isFinite(num) || num < 0) return "—";
  const h = Math.floor(num / 3600);
  const m = Math.floor((num % 3600) / 60);
  const s = Math.floor(num % 60);
  return [h, m, s].map(v => String(v).padStart(2, '0')).join(':');
}

// Chart specific helpers
export function bytesToMB(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Number((num / (1024 * 1024)).toFixed(1));
}

export function getChartTimestamp(date = new Date()) {
  return date.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}