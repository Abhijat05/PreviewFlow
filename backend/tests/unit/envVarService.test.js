import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_FRAMEWORK_PRESETS,
  RESERVED_ENV_KEYS,
  validateEnvVarKey,
  normalizeFrameworkPreset,
  normalizeAllowedBranches,
  normalizeProjectDisplayName
} from "../../src/utils/validation.js";
import { serializeProjectSafe } from "../../src/services/cryptoService.js";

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
});
