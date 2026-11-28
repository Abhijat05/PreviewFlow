import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/server.js";
import { prisma } from "../../src/db.js";
import { verifyCustomDomainDns } from "../../src/services/domainService.js";
import {
  matchesBranchGlob,
  selectMatchingEnvironment,
  resolveEffectiveBuildProject
} from "../../src/services/environmentConfigService.js";
import { getProjectRuntimeEnvConfig } from "../../src/services/projectEnvService.js";
import { encryptSecret } from "../../src/services/cryptoService.js";

test("verifyCustomDomainDns verifies matching TXT record and supports dev fallback flag", async () => {
  const row = {
    id: "dom_1",
    domain: "preview.acme.dev",
    verificationToken: "pf-verify-abc123"
  };

  const passRes = await verifyCustomDomainDns(row, {
    baseDomain: "previewflow.dev",
    txtResolver: async () => [["pf-verify-abc123"]],
    cnameResolver: async () => ["edge.previewflow.dev"]
  });
  assert.equal(passRes.verified, true);

  const failRes = await verifyCustomDomainDns(row, {
    baseDomain: "previewflow.dev",
    txtResolver: async () => [["wrong-token"]],
    cnameResolver: async () => []
  });
  assert.equal(failRes.verified, false);
  assert.match(failRes.errorMessage, /TXT record/);
});

test("environmentConfigService matches branch globs cleanly and merges overrides + scoped env vars", async () => {
  assert.equal(matchesBranchGlob("release/v2.1", "release/*"), true);
  assert.equal(matchesBranchGlob("feat/ui", "release/*"), false);
  assert.equal(matchesBranchGlob("main", "main"), true);

  const envs = [
    { id: "e_wild", name: "preview", branchPattern: "*", buildCommand: "npm run build:default", defaultTtlHours: 24 },
    { id: "e_rel", name: "staging", branchPattern: "release/*", buildCommand: "npm run build:staging", outputDirectory: "dist-staging", defaultTtlHours: 168 },
    { id: "e_main", name: "production-preview", branchPattern: "main", installCommand: "npm ci --omit=dev", defaultTtlHours: 72 }
  ];

  const picked = selectMatchingEnvironment(envs, "release/2026-11");
  assert.equal(picked.name, "staging");

  const resolved = await resolveEffectiveBuildProject(
    { id: "proj_1", buildCommand: "npm run build", installCommand: "npm ci", defaultPreviewTtlHours: 48 },
    "release/2026-11",
    {
      projectEnvironment: {
        findMany: async () => envs
      }
    }
  );
  assert.equal(resolved.matchedEnvName, "staging");
  assert.equal(resolved.effectiveProject.buildCommand, "npm run build:staging");
  assert.equal(resolved.effectiveProject.outputDirectory, "dist-staging");
  assert.equal(resolved.effectiveProject.installCommand, "npm ci");
  assert.equal(resolved.effectiveTtlHours, 168);

  const envConfig = await getProjectRuntimeEnvConfig("proj_1", {
    environmentName: "staging",
    client: {
      projectEnvVar: {
        findMany: async () => [
          { key: "API_URL", environment: "ALL", encryptedValue: encryptSecret("https://default.dev"), isSecret: false, exposeAtBuild: true },
          { key: "API_URL", environment: "staging", encryptedValue: encryptSecret("https://staging.dev"), isSecret: false, exposeAtBuild: true },
          { key: "GLOBAL_FLAG", environment: "ALL", encryptedValue: encryptSecret("true"), isSecret: false, exposeAtBuild: false }
        ]
      }
    }
  });
  assert.equal(envConfig.runtimeEnv.API_URL, "https://staging.dev");
  assert.equal(envConfig.runtimeEnv.GLOBAL_FLAG, "true");
});

test("internalProxy resolves verified CustomDomain and DeploymentAlias hostnames cleanly", async () => {
  const origCustomDomain = prisma.customDomain;
  const origDeploymentAlias = prisma.deploymentAlias;
  const origPreviewFindMany = prisma.preview.findMany;

  prisma.customDomain = {
    findFirst: async ({ where }) =>
      where.domain === "preview.acme.dev" && where.status === "VERIFIED"
        ? {
            id: "dom_1",
            domain: "preview.acme.dev",
            status: "VERIFIED",
            targetPreview: { id: "prev_dom_1", prNumber: 9, port: 5111, status: "live" }
          }
        : null
  };
  prisma.deploymentAlias = {
    findFirst: async ({ where }) =>
      where.slug === "staging-web"
        ? {
            id: "al_1",
            slug: "staging-web",
            projectId: "proj_1",
            targetPreview: { id: "prev_alias_1", prNumber: 12, port: 5222, status: "live" }
          }
        : null
  };
  prisma.preview.findMany = async () => [];

  try {
    const domRes = await request(app).get("/internal/resolve-preview?host=preview.acme.dev");
    assert.equal(domRes.status, 200);
    assert.equal(domRes.headers["x-preview-port"], "5111");
    assert.equal(domRes.body.matchedBy, "custom_domain");

    const prevBase = process.env.PREVIEW_BASE_DOMAIN;
    process.env.PREVIEW_BASE_DOMAIN = "previewflow.dev";
    const aliasRes = await request(app).get("/internal/resolve-preview?host=staging-web.previewflow.dev");
    if (prevBase === undefined) delete process.env.PREVIEW_BASE_DOMAIN;
    else process.env.PREVIEW_BASE_DOMAIN = prevBase;

    assert.equal(aliasRes.status, 200);
    assert.equal(aliasRes.headers["x-preview-port"], "5222");
    assert.equal(aliasRes.body.matchedBy, "alias");
  } finally {
    prisma.customDomain = origCustomDomain;
    prisma.deploymentAlias = origDeploymentAlias;
    prisma.preview.findMany = origPreviewFindMany;
  }
});
