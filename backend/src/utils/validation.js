// backend/src/utils/validation.js
const GITHUB_OWNER_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;
const GITHUB_REPO_REGEX = /^[a-zA-Z0-9._-]{1,100}$/;

/**
 * Validates GitHub owner (username or org) slug to prevent URL path injection.
 */
export function isValidGitHubOwner(owner) {
  return typeof owner === "string" && GITHUB_OWNER_REGEX.test(owner.trim());
}

/**
 * Validates GitHub repository name slug to prevent path traversal (`..`, `/`, query strings).
 */
export function isValidGitHubRepo(repo) {
  if (typeof repo !== "string") return false;
  const trimmed = repo.trim();
  if (!trimmed || trimmed === "." || trimmed === ".." || trimmed.includes("..")) {
    return false;
  }
  return GITHUB_REPO_REGEX.test(trimmed);
}

/**
 * Validates both repoOwner and repoName slugs.
 */
export function isValidRepoCoordinates(repoOwner, repoName) {
  return isValidGitHubOwner(repoOwner) && isValidGitHubRepo(repoName);
}

export const MAX_PREVIEW_TTL_HOURS = 720;

export function computeExpirationDate(ttlHours, now = new Date()) {
  if (ttlHours === null || ttlHours === undefined || ttlHours === "") {
    return null;
  }
  const hours = Number(ttlHours);
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_PREVIEW_TTL_HOURS) {
    return null;
  }
  return new Date(now.getTime() + hours * 3600_000);
}

export const ALLOWED_FRAMEWORK_PRESETS = new Set([
  "nextjs",
  "vite",
  "node-backend",
  "static",
  "dockerfile"
]);

export const RESERVED_ENV_KEYS = new Set([
  "PATH",
  "PORT",
  "HOST",
  "NODE_OPTIONS",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "DOCKER_HOST",
  "HOME",
  "PWD",
  "SHLVL"
]);

const ENV_KEY_REGEX = /^[A-Z_][A-Z0-9_]{0,63}$/;
const BRANCH_NAME_REGEX = /^[^\s\x00-\x1F~^:?*[\\]{1,120}$/;

/**
 * Normalizes and validates a framework preset against supported build presets.
 */
export function normalizeFrameworkPreset(raw) {
  if (typeof raw !== "string") return null;
  const clean = raw.trim().toLowerCase();
  return ALLOWED_FRAMEWORK_PRESETS.has(clean) ? clean : null;
}

/**
 * Trims a project display name (max 80 chars) and clears empty values to null.
 */
export function normalizeProjectDisplayName(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().slice(0, 80);
  return trimmed || null;
}

/**
 * Validates and normalizes an environment variable key against POSIX format and reserved runtime keys.
 */
export function validateEnvVarKey(raw) {
  if (typeof raw !== "string") {
    return { valid: false, error: "Environment variable key must be a string." };
  }
  const normalized = raw.trim().toUpperCase();
  if (!ENV_KEY_REGEX.test(normalized)) {
    return {
      valid: false,
      error: "Key must match ^[A-Z_][A-Z0-9_]{0,63}$ (letters, numbers, underscores)."
    };
  }
  if (RESERVED_ENV_KEYS.has(normalized)) {
    return {
      valid: false,
      error: `Key '${normalized}' is reserved for container runtime stability.`
    };
  }
  return { valid: true, key: normalized };
}

/**
 * Validates a git branch name against unsafe characters, traversal sequences, and trailing slashes.
 */
export function isValidBranchName(branch) {
  if (typeof branch !== "string") return false;
  const trimmed = branch.trim();
  return BRANCH_NAME_REGEX.test(trimmed) && !trimmed.includes("..") && !trimmed.endsWith("/");
}

/**
 * Trims, validates, deduplicates, and caps an array of allowed branch names.
 */
export function normalizeAllowedBranches(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const clean = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (!isValidBranchName(trimmed)) continue;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      clean.push(trimmed);
    }
    if (clean.length >= 50) break;
  }
  return clean;
}
