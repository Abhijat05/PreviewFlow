const INTL_INT = new Intl.NumberFormat();
const INTL_PLURAL = new Intl.PluralRules("en-US");
const INTL_REL =
  typeof Intl.RelativeTimeFormat === "function"
    ? new Intl.RelativeTimeFormat("en-US", { numeric: "auto" })
    : null;
const INTL_DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric"
});

const NAME_SUFFIXES = new Set(["jr", "jr.", "sr", "sr.", "ii", "iii", "iv", "v"]);

export function formatCount(value, fallback = "—") {
  if (value === null || value === undefined || value === "") return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return INTL_INT.format(Math.trunc(num));
}

export function formatDecimal(value, maxDecimals = 1, fallback = "—") {
  if (value === null || value === undefined || value === "") return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: maxDecimals
  }).format(num);
}

export function pluralize(count, singular, plural = `${singular}s`) {
  const num = Number(count);
  const safeCount = Number.isFinite(num) ? Math.abs(num) : 0;
  return INTL_PLURAL.select(safeCount) === "one" ? singular : plural;
}

export function formatPlural(count, singular, plural = `${singular}s`) {
  return `${formatCount(count, "0")} ${pluralize(count, singular, plural)}`;
}

function splitGraphemes(str) {
  if (!str) return [];
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
    return Array.from(segmenter.segment(str), (s) => s.segment);
  }
  return Array.from(str);
}

export function getInitials(value, fallback = "?") {
  const clean = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!clean) return fallback;

  const isEmail = clean.includes("@") && !clean.includes(" ");
  if (isEmail) {
    const local = clean.split("@")[0].trim();
    const graphemes = splitGraphemes(local);
    return (graphemes[0] || fallback).toUpperCase();
  }

  const words = clean.split(" ").filter(Boolean);
  const filteredWords = words.filter((w) => !NAME_SUFFIXES.has(w.toLowerCase()));
  const targetWords = filteredWords.length > 0 ? filteredWords : words;

  if (targetWords.length === 1) {
    const graphemes = splitGraphemes(targetWords[0]);
    const first = graphemes[0] || fallback;
    return /\p{L}|\p{N}/u.test(first) ? first.toUpperCase() : first;
  }

  const firstG = splitGraphemes(targetWords[0])[0] || "";
  const lastG = splitGraphemes(targetWords[targetWords.length - 1])[0] || "";
  const combined = `${firstG}${lastG}`.trim();
  if (!combined) return fallback;
  return combined.toUpperCase();
}

export function middleTruncate(value, maxLength = 44) {
  const str = typeof value === "string" ? value : String(value ?? "");
  if (!str || str.length <= maxLength) return str;
  const keepEnd = Math.max(12, Math.floor((maxLength - 1) * 0.55));
  const keepStart = Math.max(8, maxLength - 1 - keepEnd);
  return `${str.slice(0, keepStart)}…${str.slice(-keepEnd)}`;
}

export function formatRelativeTimeSmart(value, fallback = "—") {
  if (value === null || value === undefined || value === "") return fallback;
  const date = value instanceof Date ? value : new Date(value);
  const ts = date.getTime();
  if (!Number.isFinite(ts) || ts <= 0) return fallback;

  const diffMs = ts - Date.now();
  const absSec = Math.floor(Math.abs(diffMs) / 1000);
  if (absSec < 60) return "just now";

  const diffDays = Math.abs(diffMs) / (1000 * 60 * 60 * 24);
  if (diffDays > 7) {
    return INTL_DATE.format(date);
  }

  const mins = Math.round(diffMs / 60000);
  if (Math.abs(mins) < 60) {
    return INTL_REL ? INTL_REL.format(mins, "minute") : `${Math.abs(mins)}m ago`;
  }

  const hours = Math.round(diffMs / 3600000);
  if (Math.abs(hours) < 24) {
    return INTL_REL ? INTL_REL.format(hours, "hour") : `${Math.abs(hours)}h ago`;
  }

  const days = Math.round(diffMs / 86400000);
  return INTL_REL ? INTL_REL.format(days, "day") : `${Math.abs(days)}d ago`;
}
