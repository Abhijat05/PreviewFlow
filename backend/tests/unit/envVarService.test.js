import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import {
  ALLOWED_FRAMEWORK_PRESETS,
  RESERVED_ENV_KEYS,
  validateEnvVarKey,
  normalizeFrameworkPreset,
  normalizeAllowedBranches,
  normalizeProjectDisplayName
} from "../../src/utils/validation.js";
import { serializeProjectSafe, encryptSecret, decryptSecret } from "../../src/services/cryptoService.js";
import {
  computeValueLast4,
  serializeEnvVarSafe,
  getProjectRuntimeEnvConfig,
  createTempEnvFile,
  scrubSecretsFromText
} from "../../src/services/projectEnvService.js";
import { rotateDatabaseSecrets } from "../../src/services/keyRotationService.js";

describe("Project Management Validation & Safe Serialization", () => {
  test("validateEnvVarKey accepts valid uppercase POSIX keys and rejects invalid/reserved keys", () => {
    assert.ok(RESERVED_ENV_KEYS instanceof Set);
    assert.ok(RESERVED_ENV_KEYS.has("PORT"));
    assert.ok(RESERVED_ENV_KEYS.has("NODE_OPTIONS"));

    assert.deepEqual(validateEnvVarKey("  database_url "), { valid: true, key: "DATABASE_URL" });
    assert.deepEqual(validateEnvVarKey("NEXT_PUBLIC_API"), { valid: true, key: "NEXT_PUBLIC_API" });

    assert.equal(validateEnvVarKey("").valid, false);
    assert.equal(validateEnvVarKey("1INVALID").valid, false);
    assert.equal(validateEnvVarKey("BAD-KEY").valid, false);
    assert.equal(validateEnvVarKey("PORT").valid, false);
    assert.equal(validateEnvVarKey("node_options").valid, false);
    assert.equal(validateEnvVarKey("A".repeat(65)).valid, false);
    assert.equal(validateEnvVarKey(null).valid, false);
  });

  test("normalizeAllowedBranches trims, deduplicates, and discards empty or unsafe values", () => {
    assert.deepEqual(
      normalizeAllowedBranches([" main ", "staging", "main", "", "  ", "feat/../bad", "bad/"]),
      ["main", "staging"]
    );
    assert.deepEqual(normalizeAllowedBranches("not-an-array"), []);
  });

  test("normalizeFrameworkPreset validates against known presets", () => {
    assert.ok(ALLOWED_FRAMEWORK_PRESETS instanceof Set);
    assert.equal(normalizeFrameworkPreset(" NextJS "), "nextjs");
    assert.equal(normalizeFrameworkPreset("VITE"), "vite");
    assert.equal(normalizeFrameworkPreset("unknown"), null);
    assert.equal(normalizeFrameworkPreset(null), null);
  });

  test("normalizeProjectDisplayName trims strings, caps at 80 chars, and clears empties to null", () => {
    assert.equal(normalizeProjectDisplayName("  Billing Service  "), "Billing Service");
    assert.equal(normalizeProjectDisplayName("   "), null);
    assert.equal(normalizeProjectDisplayName(null), null);
    assert.equal(normalizeProjectDisplayName("x".repeat(100)).length, 80);
  });

  test("serializeProjectSafe exposes new management fields while stripping secrets", () => {
    const archivedAt = new Date("2026-11-28T00:00:00Z");
    const safe = serializeProjectSafe({
      id: "proj_1",
      repoOwner: "octocat",
      repoName: "app",
      name: "Production App",
      framework: "nextjs",
      defaultBranch: "develop",
      allowedBranches: ["main", "develop"],
      isArchived: true,
      archivedAt,
      webhookSecret: "enc:v1:secret",
      accessToken: "enc:v1:token",
      webhookId: "hook_9",
      allowForkBuilds: true
    });

    assert.equal(safe.webhookSecret, undefined);
    assert.equal(safe.accessToken, undefined);
    assert.equal(safe.name, "Production App");
    assert.equal(safe.framework, "nextjs");
    assert.equal(safe.defaultBranch, "develop");
    assert.deepEqual(safe.allowedBranches, ["main", "develop"]);
    assert.equal(safe.isArchived, true);
    assert.equal(safe.archivedAt, archivedAt);
    assert.equal(safe.hasWebhook, true);
    assert.equal(safe.allowForkBuilds, true);
  });

  test("serializeEnvVarSafe masks secret values and reveals plaintext only when isSecret is false", () => {
    const secretRow = {
      id: "env_1",
      projectId: "proj_1",
      key: "STRIPE_KEY",
      encryptedValue: encryptSecret("sk_live_987654321"),
      last4: "4321",
      isSecret: true,
      exposeAtBuild: false,
      createdAt: new Date(),
      updatedAt: new Date()
    };

    const masked = serializeEnvVarSafe(secretRow);
    assert.equal(masked.encryptedValue, undefined);
    assert.equal(masked.value, null);
    assert.equal(masked.maskedValue, "••••••••4321");

    const shortSecret = serializeEnvVarSafe({
      ...secretRow,
      id: "env_short",
      encryptedValue: encryptSecret("abc"),
      last4: ""
    });
    assert.equal(shortSecret.value, null);
    assert.equal(shortSecret.maskedValue, "••••••••");

    const publicRow = {
      ...secretRow,
      id: "env_2",
      key: "VITE_APP_NAME",
      encryptedValue: encryptSecret("PreviewFlow"),
      last4: "Flow",
      isSecret: false,
      exposeAtBuild: true
    };
    const visible = serializeEnvVarSafe(publicRow);
    assert.equal(visible.value, "PreviewFlow");
    assert.equal(visible.maskedValue, null);
    assert.equal(computeValueLast4("abc"), "");
    assert.equal(computeValueLast4("abcd"), "");
    assert.equal(computeValueLast4("abcdef"), "cdef");
  });

  test("createTempEnvFile creates restrictive env file outside repo and cleans up cleanly", () => {
    const fakeRepoDir = path.join(process.cwd(), "repo-sandbox-check");
    const handle = createTempEnvFile({
      API_KEY: "super-secret-value",
      FLAG: "true\nignored",
      PORT: "9999"
    });
    assert.ok(fs.existsSync(handle.filePath));
    assert.equal(handle.filePath.startsWith(fakeRepoDir), false);
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(handle.filePath).mode & 0o777, 0o600);
    }
    const content = fs.readFileSync(handle.filePath, "utf8");
    assert.ok(content.includes("API_KEY=super-secret-value"));
    assert.ok(!content.includes("true\nignored"));
    assert.ok(content.includes("FLAG=trueignored"));
    assert.ok(!content.includes("PORT="));

    handle.cleanup();
    assert.equal(fs.existsSync(handle.filePath), false);
    assert.equal(fs.existsSync(handle.dirPath), false);
  });

  test("scrubSecretsFromText redacts secrets without mangling short values or overlapping secrets", () => {
    const clean = scrubSecretsFromText(
      "Error connecting with token=super_secret_token_99 and longer=super_secret_token_99_ext",
      ["super_secret_token_99", "super_secret_token_99_ext", "ok"]
    );
    assert.equal(clean, "Error connecting with token=[REDACTED] and longer=[REDACTED]");
  });

  test("getProjectRuntimeEnvConfig splits runtimeEnv, buildArgs, and secretValues safely", async () => {
    const mockClient = {
      projectEnvVar: {
        findMany: async () => [
          {
            key: "DB_PASS",
            encryptedValue: encryptSecret("very_secret_pw"),
            isSecret: true,
            exposeAtBuild: false
          },
          {
            key: "VITE_API_URL",
            encryptedValue: encryptSecret("https://api.example.com"),
            isSecret: false,
            exposeAtBuild: true
          },
          {
            key: "PORT",
            encryptedValue: encryptSecret("8080"),
            isSecret: false,
            exposeAtBuild: true
          }
        ]
      }
    };

    const cfg = await getProjectRuntimeEnvConfig("proj_1", { client: mockClient });
    assert.deepEqual(cfg.runtimeEnv, {
      DB_PASS: "very_secret_pw",
      VITE_API_URL: "https://api.example.com"
    });
    assert.deepEqual(cfg.buildArgs, {
      VITE_API_URL: "https://api.example.com"
    });
    assert.deepEqual(cfg.secretValues, ["very_secret_pw"]);
  });

  test("rotateDatabaseSecrets also re-encrypts ProjectEnvVar encryptedValue records", async () => {
    const oldKey = "old_key_32_characters_minimum_length_aa";
    const newKey = "new_key_32_characters_minimum_length_bb";
    const stored = [];

    const mockClient = {
      user: { findMany: async () => [] },
      project: { findMany: async () => [] },
      projectEnvVar: {
        findMany: async () => [{ id: "ev_1", encryptedValue: encryptSecret("s3cret", { keyOverride: oldKey }) }],
        update: async ({ where, data }) => stored.push({ where, data })
      },
      auditLog: { create: async () => ({ id: "aud_1" }) }
    };

    const dryReport = await rotateDatabaseSecrets({ oldKey, newKey, dryRun: true, client: mockClient });
    assert.equal(dryReport.envVarsScanned, 1);
    assert.equal(dryReport.envVarsRotated, 1);
    assert.equal(stored.length, 0);

    const report = await rotateDatabaseSecrets({ oldKey, newKey, dryRun: false, client: mockClient });
    assert.equal(report.envVarsScanned, 1);
    assert.equal(report.envVarsRotated, 1);
    assert.equal(stored.length, 1);
    assert.equal(decryptSecret(stored[0].data.encryptedValue, { keyOverride: newKey }), "s3cret");
  });
});
