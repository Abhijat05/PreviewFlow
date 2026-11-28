// backend/src/services/projectEnvService.js
import fs from "fs";
import os from "os";
import path from "path";
import { prisma as defaultPrisma } from "../db.js";
import { decryptSecret } from "./cryptoService.js";
import { RESERVED_ENV_KEYS } from "../utils/validation.js";

const SECRET_MASK_DOTS = "\u2022".repeat(8);

/**
 * Returns the trailing 4 characters of a secret value for masked display,
 * or an empty string when the value is too short (<= 4 chars).
 */
export function computeValueLast4(value) {
  if (typeof value !== "string" || value.length <= 4) return "";
  return value.slice(-4);
}

/**
 * Serializes a ProjectEnvVar database row for API responses without exposing
 * `encryptedValue`. Secret values are masked; non-secret values are decrypted.
 */
export function serializeEnvVarSafe(row) {
  if (!row || typeof row !== "object") return row;

  const isSecret = row.isSecret !== false;
  let value = null;
  if (!isSecret && row.encryptedValue) {
    try {
      value = decryptSecret(row.encryptedValue);
    } catch {
      value = null;
    }
  }

  return {
    id: row.id,
    projectId: row.projectId,
    key: row.key,
    environment: row.environment || "ALL",
    maskedValue: isSecret ? (row.last4 ? `${SECRET_MASK_DOTS}${row.last4}` : SECRET_MASK_DOTS) : null,
    last4: row.last4 || "",
    value,
    isSecret,
    exposeAtBuild: Boolean(row.exposeAtBuild),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

/**
 * Loads and decrypts all non-reserved ProjectEnvVar rows for a project,
 * merging "ALL" variables first and overlaying matching `environmentName` variables cleanly.
 */
export async function getProjectRuntimeEnvConfig(
  projectId,
  { environmentName = null, client = defaultPrisma } = {}
) {
  const empty = { runtimeEnv: {}, buildArgs: {}, secretValues: [] };
  if (!projectId || typeof client?.projectEnvVar?.findMany !== "function") {
    return empty;
  }

  let rows = [];
  try {
    rows = (await client.projectEnvVar.findMany({ where: { projectId } })) || [];
  } catch {
    return empty;
  }

  const normalizedTargetEnv =
    typeof environmentName === "string" && environmentName.trim()
      ? environmentName.trim().toLowerCase()
      : null;

  const globalRows = rows.filter((row) => !row?.environment || row.environment === "ALL");
  const scopedRows = normalizedTargetEnv
    ? rows.filter((row) => String(row?.environment || "").toLowerCase() === normalizedTargetEnv)
    : [];

  const runtimeEnv = {};
  const buildArgs = {};
  const secretValues = [];

  for (const row of [...globalRows, ...scopedRows]) {
    const key = typeof row?.key === "string" ? row.key.trim() : "";
    if (!key || RESERVED_ENV_KEYS.has(key.toUpperCase())) continue;

    let plain = null;
    try {
      plain = decryptSecret(row.encryptedValue);
    } catch {
      continue;
    }
    if (plain === null || plain === undefined) continue;

    runtimeEnv[key] = plain;
    if (row.exposeAtBuild) {
      buildArgs[key] = plain;
    } else {
      delete buildArgs[key];
    }
    if (row.isSecret !== false && plain.length >= 4) {
      secretValues.push(plain);
    }
  }

  return { runtimeEnv, buildArgs, secretValues };
}

function sanitizeEnvLineValue(raw) {
  return String(raw ?? "").replace(/[\r\n\0]/g, "");
}

/**
 * Writes sanitized runtime environment variables into an isolated 0o600 `.env` file
 * inside a fresh OS temp directory outside `repoPath`, returning a cleanup handle.
 */
export function createTempEnvFile(runtimeEnv = {}) {
  const dirPath = fs.mkdtempSync(path.join(os.tmpdir(), "pf-env-"));
  const filePath = path.join(dirPath, ".env");
  const lines = Object.entries(runtimeEnv || {})
    .filter(([k]) => {
      if (typeof k !== "string" || !k.trim() || /[\r\n\0=]/.test(k)) return false;
      return !RESERVED_ENV_KEYS.has(k.trim().toUpperCase());
    })
    .map(([k, v]) => `${k.trim()}=${sanitizeEnvLineValue(v)}`);

  fs.writeFileSync(filePath, lines.join("\n") + (lines.length ? "\n" : ""), {
    encoding: "utf8",
    mode: 0o600
  });

  const cleanup = () => {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
    } catch {
      // ignore temp env file cleanup failures
    }
  };

  return { dirPath, filePath, cleanup };
}

/**
 * Redacts occurrences of secret values (>= 4 chars) from log/error text.
 * Replaces longer secrets before shorter substrings to avoid partial leakage.
 */
export function scrubSecretsFromText(text, secretValues = []) {
  if (!text || !Array.isArray(secretValues) || secretValues.length === 0) {
    return text;
  }

  const orderedSecrets = Array.from(
    new Set(secretValues.filter((s) => typeof s === "string" && s.length >= 4))
  ).sort((a, b) => b.length - a.length);

  let output = String(text);
  for (const secret of orderedSecrets) {
    output = output.split(secret).join("[REDACTED]");
  }
  return output;
}
