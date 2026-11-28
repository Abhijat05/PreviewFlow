import test from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_FRAMEWORK_PRESETS,
  BUILD_PRESETS,
  normalizeFrameworkPreset,
  normalizeRepoRelativePath,
  normalizeBuildCommand,
  normalizeAnnotationTag
} from "../../src/utils/validation.js";
import { serializeProjectSafe } from "../../src/services/cryptoService.js";

test("BUILD_PRESETS and ALLOWED_FRAMEWORK_PRESETS expose extended frameworks", () => {
  for (const fw of [
    "nextjs",
    "vite",
    "react-cra",
    "astro",
    "remix",
    "nuxt",
    "sveltekit",
    "node-backend",
    "static",
    "dockerfile"
  ]) {
    assert.equal(ALLOWED_FRAMEWORK_PRESETS.has(fw), true);
    assert.ok(BUILD_PRESETS[fw]);
  }
  assert.equal(normalizeFrameworkPreset(" Astro "), "astro");
  assert.equal(normalizeFrameworkPreset("unknown-fw"), null);
});

test("normalizeRepoRelativePath normalizes clean subpaths and blocks traversal", () => {
  assert.deepEqual(normalizeRepoRelativePath("./apps/web/"), { valid: true, value: "apps/web" });
  assert.deepEqual(normalizeRepoRelativePath("."), { valid: true, value: null });
  assert.deepEqual(normalizeRepoRelativePath(".", { allowDot: true }), { valid: true, value: "." });
  assert.equal(normalizeRepoRelativePath("../secrets").valid, false);
  assert.equal(normalizeRepoRelativePath("/etc/passwd").valid, false);
  assert.equal(normalizeRepoRelativePath("apps\\web").valid, false);
});

test("normalizeBuildCommand allows single-line commands and rejects newlines or control chars", () => {
  assert.deepEqual(normalizeBuildCommand("  pnpm --filter web build "), {
    valid: true,
    value: "pnpm --filter web build"
  });
  assert.deepEqual(normalizeBuildCommand("   "), { valid: true, value: null });
  assert.equal(normalizeBuildCommand("npm run build\nRUN rm -rf /").valid, false);
  assert.equal(normalizeBuildCommand("npm run build\0evil").valid, false);
  assert.equal(normalizeBuildCommand("x".repeat(245)).valid, false);
});

test("normalizeAnnotationTag and serializeProjectSafe handle defaults safely", () => {
  assert.equal(normalizeAnnotationTag("verified"), "VERIFIED");
  assert.equal(normalizeAnnotationTag("bad_tag"), "NOTE");
  const safe = serializeProjectSafe({
    id: "p1",
    repoOwner: "acme",
    repoName: "monorepo",
    webhookSecret: "secret",
    rootDirectory: "apps/web",
    buildPreset: "astro",
    installCommand: "pnpm install",
    buildCommand: "pnpm build",
    outputDirectory: "dist",
    startCommand: null
  });
  assert.equal(safe.webhookSecret, undefined);
  assert.equal(safe.rootDirectory, "apps/web");
  assert.equal(safe.buildPreset, "astro");
  assert.equal(safe.outputDirectory, "dist");
  assert.equal(safe.startCommand, null);
});
