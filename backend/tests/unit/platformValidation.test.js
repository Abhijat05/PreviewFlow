import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCustomDomain,
  normalizeAliasSlug,
  normalizeEnvironmentName,
  normalizeBranchPattern
} from "../../src/utils/validation.js";

test("normalizeCustomDomain validates FQDNs and blocks localhost/private hosts", () => {
  assert.deepEqual(normalizeCustomDomain("https://Preview.Acme.DEV/path"), {
    valid: true,
    value: "preview.acme.dev"
  });
  assert.equal(normalizeCustomDomain("localhost").valid, false);
  assert.equal(normalizeCustomDomain("127.0.0.1").valid, false);
  assert.equal(normalizeCustomDomain("169.254.169.254").valid, false);
  assert.equal(normalizeCustomDomain("invalid domain").valid, false);
});

test("normalizeAliasSlug validates DNS-safe slugs and blocks reserved prefixes", () => {
  assert.deepEqual(normalizeAliasSlug("  Staging-Web "), { valid: true, value: "staging-web" });
  assert.equal(normalizeAliasSlug("ab").valid, false);
  assert.equal(normalizeAliasSlug("api").valid, false);
  assert.equal(normalizeAliasSlug("-bad-slug").valid, false);
});

test("normalizeEnvironmentName and normalizeBranchPattern validate environment profiles", () => {
  assert.deepEqual(normalizeEnvironmentName(" Staging_1 "), { valid: false, error: "Environment name must match ^[a-z0-9][a-z0-9-]{1,31}$." });
  assert.deepEqual(normalizeEnvironmentName(" Staging-QA "), { valid: true, value: "staging-qa" });
  assert.deepEqual(normalizeEnvironmentName("ALL", { allowAll: true }), { valid: true, value: "ALL" });
  assert.equal(normalizeEnvironmentName("all").valid, false);

  assert.deepEqual(normalizeBranchPattern(" release/* "), { valid: true, value: "release/*" });
  assert.equal(normalizeBranchPattern("../oops").valid, false);
  assert.equal(normalizeBranchPattern("").valid, false);
});
