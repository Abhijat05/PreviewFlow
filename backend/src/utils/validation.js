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

export const BUILD_PRESETS = {
  nextjs: {
    id: "nextjs",
    label: "Next.js",
    runtime: "node",
    defaultBuildCommand: "npm run build",
    defaultOutputDirectory: ".next",
    defaultStartCommand: "npm start",
    containerPort: 3000
  },
  vite: {
    id: "vite",
    label: "Vite",
    runtime: "static",
    defaultBuildCommand: "npm run build",
    defaultOutputDirectory: "dist",
    defaultStartCommand: null,
    containerPort: 80
  },
  "react-cra": {
    id: "react-cra",
    label: "Create React App",
    runtime: "static",
    defaultBuildCommand: "npm run build",
    defaultOutputDirectory: "build",
    defaultStartCommand: null,
    containerPort: 80
  },
  astro: {
    id: "astro",
    label: "Astro",
    runtime: "static",
    defaultBuildCommand: "npm run build",
    defaultOutputDirectory: "dist",
    defaultStartCommand: null,
    containerPort: 80
  },
  remix: {
    id: "remix",
    label: "Remix",
    runtime: "node",
    defaultBuildCommand: "npm run build",
    defaultOutputDirectory: "build",
    defaultStartCommand: "npm start",
    containerPort: 3000
  },
  nuxt: {
    id: "nuxt",
    label: "Nuxt",
    runtime: "node",
    defaultBuildCommand: "npm run build",
    defaultOutputDirectory: ".output",
    defaultStartCommand: "node .output/server/index.mjs",
    containerPort: 3000
  },
  sveltekit: {
    id: "sveltekit",
    label: "SvelteKit",
    runtime: "node",
    defaultBuildCommand: "npm run build",
    defaultOutputDirectory: "build",
    defaultStartCommand: "npm start",
    containerPort: 3000
  },
  "node-backend": {
    id: "node-backend",
    label: "Node.js",
    runtime: "node",
    defaultBuildCommand: "npm run build || true",
    defaultOutputDirectory: ".",
    defaultStartCommand: "npm start",
    containerPort: 3000
  },
  static: {
    id: "static",
    label: "Static HTML",
    runtime: "static",
    defaultBuildCommand: null,
    defaultOutputDirectory: ".",
    defaultStartCommand: null,
    containerPort: 80
  },
  dockerfile: {
    id: "dockerfile",
    label: "Dockerfile",
    runtime: "dockerfile",
    defaultBuildCommand: null,
    defaultOutputDirectory: ".",
    defaultStartCommand: null,
    containerPort: 80
  }
};

export const ALLOWED_FRAMEWORK_PRESETS = new Set(Object.keys(BUILD_PRESETS));

export const ALLOWED_ANNOTATION_TAGS = new Set(["NOTE", "VERIFIED", "ISSUE", "ROLLBACK"]);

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

const MAX_REPO_RELATIVE_PATH = 180;
const MAX_BUILD_COMMAND_LENGTH = 240;

/**
 * Normalizes and validates a relative POSIX subpath (for monorepo rootDirectory or outputDirectory).
 * Rejects backslashes, null bytes, leading slashes, and `..` traversal segments.
 */
export function normalizeRepoRelativePath(raw, { allowDot = false } = {}) {
  if (raw === null || raw === undefined) {
    return { valid: true, value: null };
  }
  if (typeof raw !== "string") {
    return { valid: false, error: "Path must be a string." };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, value: null };
  }
  if (trimmed.includes("\0") || trimmed.includes("\\")) {
    return { valid: false, error: "Path cannot contain backslashes or null bytes." };
  }
  if (trimmed.startsWith("/")) {
    return { valid: false, error: "Path must be relative to the repository root." };
  }

  let normalized = trimmed.replace(/\/+/g, "/").replace(/\/+$/, "");
  while (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  normalized = normalized.replace(/\/+$/, "");

  if (!normalized || normalized === ".") {
    return { valid: true, value: allowDot ? "." : null };
  }
  if (normalized.length > MAX_REPO_RELATIVE_PATH) {
    return { valid: false, error: `Path cannot exceed ${MAX_REPO_RELATIVE_PATH} characters.` };
  }

  const segments = normalized.split("/");
  if (segments.some((seg) => !seg || seg === "." || seg === "..")) {
    return { valid: false, error: "Path cannot contain directory traversal segments." };
  }

  return { valid: true, value: normalized };
}

/**
 * Sanitizes a single-line shell build/install/start command and blocks control/newline injection.
 */
export function normalizeBuildCommand(raw) {
  if (raw === null || raw === undefined) {
    return { valid: true, value: null };
  }
  if (typeof raw !== "string") {
    return { valid: false, error: "Command must be a string." };
  }
  if (/[\r\n\0\x01-\x08\x0B-\x1F\x7F]/.test(raw)) {
    return { valid: false, error: "Command cannot contain newlines or control characters." };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, value: null };
  }
  if (trimmed.length > MAX_BUILD_COMMAND_LENGTH) {
    return { valid: false, error: `Command cannot exceed ${MAX_BUILD_COMMAND_LENGTH} characters.` };
  }
  return { valid: true, value: trimmed };
}

/**
 * Normalizes an annotation tag to NOTE | VERIFIED | ISSUE | ROLLBACK.
 */
export function normalizeAnnotationTag(raw) {
  if (typeof raw !== "string") return "NOTE";
  const upper = raw.trim().toUpperCase();
  return ALLOWED_ANNOTATION_TAGS.has(upper) ? upper : "NOTE";
}

const DOMAIN_FQDN_REGEX =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const ALIAS_SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/;
const ENV_NAME_REGEX = /^[a-z0-9][a-z0-9-]{1,31}$/;
const RESERVED_ALIAS_SLUGS = new Set(["api", "www", "admin", "internal", "metrics", "auth"]);

function isPrivateOrLocalHost(host) {
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "0.0.0.0"
  ) {
    return true;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const parts = host.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    return true; // disallow raw IPv4 addresses for custom domains
  }
  return false;
}

/**
 * Normalizes and validates an FQDN custom domain hostname.
 */
export function normalizeCustomDomain(raw, baseDomain = process.env.PREVIEW_BASE_DOMAIN || "") {
  if (typeof raw !== "string") {
    return { valid: false, error: "Custom domain must be a string." };
  }
  let candidate = raw.trim().toLowerCase();
  if (!candidate) {
    return { valid: false, error: "Custom domain is required." };
  }
  candidate = candidate.replace(/^https?:\/\//i, "").split("/")[0].split(":")[0].replace(/\.+$/, "");
  if (!candidate || candidate.length > 253 || isPrivateOrLocalHost(candidate) || !DOMAIN_FQDN_REGEX.test(candidate)) {
    return { valid: false, error: "Enter a valid public domain hostname (e.g. preview.acme.dev)." };
  }
  const cleanBase = String(baseDomain || "").trim().toLowerCase().replace(/^\.+/, "");
  if (cleanBase && candidate === cleanBase) {
    return { valid: false, error: "Custom domain cannot equal platform base domain." };
  }
  return { valid: true, value: candidate };
}

/**
 * Validates and normalizes a DNS-safe deployment alias slug (3-48 lowercase alphanumeric/hyphen).
 */
export function normalizeAliasSlug(raw) {
  if (typeof raw !== "string") {
    return { valid: false, error: "Alias slug must be a string." };
  }
  const clean = raw.trim().toLowerCase();
  if (!ALIAS_SLUG_REGEX.test(clean) || clean.includes("--")) {
    return {
      valid: false,
      error: "Alias slug must be 3-48 lowercase alphanumeric characters or hyphens."
    };
  }
  if (RESERVED_ALIAS_SLUGS.has(clean)) {
    return { valid: false, error: `Alias slug '${clean}' is reserved.` };
  }
  return { valid: true, value: clean };
}

/**
 * Validates and normalizes an environment profile name (or "ALL" when allowAll=true).
 */
export function normalizeEnvironmentName(raw, { allowAll = false } = {}) {
  if (typeof raw !== "string" || !raw.trim()) {
    return allowAll
      ? { valid: true, value: "ALL" }
      : { valid: false, error: "Environment name is required." };
  }
  const trimmed = raw.trim();
  if (trimmed.toUpperCase() === "ALL") {
    return allowAll
      ? { valid: true, value: "ALL" }
      : { valid: false, error: "'ALL' is reserved and cannot be used as an environment profile name." };
  }
  const lower = trimmed.toLowerCase();
  if (!ENV_NAME_REGEX.test(lower)) {
    return { valid: false, error: "Environment name must match ^[a-z0-9][a-z0-9-]{1,31}$." };
  }
  return { valid: true, value: lower };
}

/**
 * Validates a branch pattern supporting single `*` globs safely.
 */
export function normalizeBranchPattern(raw) {
  if (typeof raw !== "string" || !raw.trim()) {
    return { valid: false, error: "Branch pattern is required." };
  }
  const trimmed = raw.trim();
  if (
    trimmed.length > 120 ||
    trimmed.includes("..") ||
    /[\s\x00-\x1F\\]/.test(trimmed) ||
    trimmed.endsWith("/")
  ) {
    return { valid: false, error: "Invalid branch pattern." };
  }
  return { valid: true, value: trimmed };
}

/**
 * Normalizes and validates an HTTP readiness/liveness path for preview containers.
 * Defaults empty/null inputs to "/". Rejects whitespace, backslashes, null bytes, and traversal.
 */
export function normalizeHealthCheckPath(raw) {
  if (raw === null || raw === undefined) {
    return { valid: true, value: "/" };
  }
  if (typeof raw !== "string") {
    return { valid: false, error: "Health check path must be a string." };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, value: "/" };
  }
  if (!trimmed.startsWith("/")) {
    return { valid: false, error: "Health check path must start with '/'." };
  }
  if (trimmed.length > 180 || /[\s\x00-\x1F\\]/.test(trimmed) || trimmed.includes("..")) {
    return {
      valid: false,
      error: "Health check path contains invalid characters or exceeds 180 chars."
    };
  }
  const normalized = trimmed.replace(/\/+/g, "/");
  return { valid: true, value: normalized === "/" ? "/" : normalized.replace(/\/+$/, "") || "/" };
}
