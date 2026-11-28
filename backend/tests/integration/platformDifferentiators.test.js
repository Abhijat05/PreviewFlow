// backend/tests/integration/platformDifferentiators.test.js
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/server.js";
import { prisma } from "../../src/db.js";
import { generateTestToken } from "../helpers/authHelper.js";
import { encryptSecret } from "../../src/services/cryptoService.js";

describe("Phase 4F Analytics, Usage, Custom Domains, Aliases & Environments Integration Tests", () => {
  const ownerId = "user_4f_owner";
  const ownerToken = generateTestToken({ userId: ownerId, tier: "PRO" });

  let origUserFindUnique;
  let origProjectFindUnique;
  let origProjectFindMany;
  let origProjectMemberFindMany;
  let origPreviewFindUnique;
  let origPreviewFindFirst;
  let origBuildFindMany;
  let origBuildCount;
  let origMetricFindMany;
  let origDomainFindMany;
  let origDomainFindFirst;
  let origDomainFindUnique;
  let origDomainCreate;
  let origDomainUpdate;
  let origDomainDelete;
  let origDomainCount;
  let origAliasFindMany;
  let origAliasFindFirst;
  let origAliasFindUnique;
  let origAliasCreate;
  let origAliasUpdate;
  let origAliasDelete;
  let origAliasCount;
  let origEnvProfileFindMany;
  let origEnvProfileFindFirst;
  let origEnvProfileFindUnique;
  let origEnvProfileCreate;
  let origEnvProfileUpdate;
  let origEnvProfileDelete;
  let origEnvVarFindFirst;
  let origEnvVarCreate;
  let origAuditCreate;

  beforeEach(() => {
    origUserFindUnique = prisma.user.findUnique;
    origProjectFindUnique = prisma.project.findUnique;
    origProjectFindMany = prisma.project.findMany;
    origProjectMemberFindMany = prisma.projectMember?.findMany;
    origPreviewFindUnique = prisma.preview.findUnique;
    origPreviewFindFirst = prisma.preview.findFirst;
    origBuildFindMany = prisma.build.findMany;
    origBuildCount = prisma.build.count;
    origMetricFindMany = prisma.previewMetric.findMany;
    origDomainFindMany = prisma.customDomain?.findMany;
    origDomainFindFirst = prisma.customDomain?.findFirst;
    origDomainFindUnique = prisma.customDomain?.findUnique;
    origDomainCreate = prisma.customDomain?.create;
    origDomainUpdate = prisma.customDomain?.update;
    origDomainDelete = prisma.customDomain?.delete;
    origDomainCount = prisma.customDomain?.count;
    origAliasFindMany = prisma.deploymentAlias?.findMany;
    origAliasFindFirst = prisma.deploymentAlias?.findFirst;
    origAliasFindUnique = prisma.deploymentAlias?.findUnique;
    origAliasCreate = prisma.deploymentAlias?.create;
    origAliasUpdate = prisma.deploymentAlias?.update;
    origAliasDelete = prisma.deploymentAlias?.delete;
    origAliasCount = prisma.deploymentAlias?.count;
    origEnvProfileFindMany = prisma.projectEnvironment?.findMany;
    origEnvProfileFindFirst = prisma.projectEnvironment?.findFirst;
    origEnvProfileFindUnique = prisma.projectEnvironment?.findUnique;
    origEnvProfileCreate = prisma.projectEnvironment?.create;
    origEnvProfileUpdate = prisma.projectEnvironment?.update;
    origEnvProfileDelete = prisma.projectEnvironment?.delete;
    origEnvVarFindFirst = prisma.projectEnvVar.findFirst;
    origEnvVarCreate = prisma.projectEnvVar.create;
    origAuditCreate = prisma.auditLog?.create;

    prisma.user.findUnique = async ({ where }) => ({
      id: where.id,
      name: "Platform Owner",
      tier: "PRO",
      accessToken: encryptSecret("gho_4f_owner")
    });
    if (prisma.auditLog) {
      prisma.auditLog.create = async () => ({ id: "aud_4f" });
    }
    if (prisma.projectMember) {
      prisma.projectMember.findMany = async () => [];
    }
  });

  afterEach(() => {
    delete process.env.ALLOW_DEV_DOMAIN_VERIFY;
    prisma.user.findUnique = origUserFindUnique;
    prisma.project.findUnique = origProjectFindUnique;
    prisma.project.findMany = origProjectFindMany;
    if (prisma.projectMember) prisma.projectMember.findMany = origProjectMemberFindMany;
    prisma.preview.findUnique = origPreviewFindUnique;
    prisma.preview.findFirst = origPreviewFindFirst;
    prisma.build.findMany = origBuildFindMany;
    prisma.build.count = origBuildCount;
    prisma.previewMetric.findMany = origMetricFindMany;
    if (prisma.customDomain) {
      prisma.customDomain.findMany = origDomainFindMany;
      prisma.customDomain.findFirst = origDomainFindFirst;
      prisma.customDomain.findUnique = origDomainFindUnique;
      prisma.customDomain.create = origDomainCreate;
      prisma.customDomain.update = origDomainUpdate;
      prisma.customDomain.delete = origDomainDelete;
      prisma.customDomain.count = origDomainCount;
    }
    if (prisma.deploymentAlias) {
      prisma.deploymentAlias.findMany = origAliasFindMany;
      prisma.deploymentAlias.findFirst = origAliasFindFirst;
      prisma.deploymentAlias.findUnique = origAliasFindUnique;
      prisma.deploymentAlias.create = origAliasCreate;
      prisma.deploymentAlias.update = origAliasUpdate;
      prisma.deploymentAlias.delete = origAliasDelete;
      prisma.deploymentAlias.count = origAliasCount;
    }
    if (prisma.projectEnvironment) {
      prisma.projectEnvironment.findMany = origEnvProfileFindMany;
      prisma.projectEnvironment.findFirst = origEnvProfileFindFirst;
      prisma.projectEnvironment.findUnique = origEnvProfileFindUnique;
      prisma.projectEnvironment.create = origEnvProfileCreate;
      prisma.projectEnvironment.update = origEnvProfileUpdate;
      prisma.projectEnvironment.delete = origEnvProfileDelete;
    }
    prisma.projectEnvVar.findFirst = origEnvVarFindFirst;
    prisma.projectEnvVar.create = origEnvVarCreate;
    if (prisma.auditLog && origAuditCreate) prisma.auditLog.create = origAuditCreate;
  });

  const mockProject = {
    id: "proj_4f_1",
    userId: ownerId,
    repoOwner: "acme",
    repoName: "platform",
    name: "Acme Portal",
    framework: "nextjs",
    defaultBranch: "main",
    allowedBranches: [],
    isArchived: false,
    webhookSecret: "enc_sec",
    previews: [
      { id: "prev_live_1", projectId: "proj_4f_1", prNumber: 8, status: "live", port: 5088, environmentName: "staging" }
    ]
  };

  test("GET /api/analytics/overview returns daily duration/success series, per-project stats, and quota/resource usage", async () => {
    const today = new Date();
    const yesterday = new Date(today.getTime() - 24 * 3600_000);

    prisma.project.findMany = async () => [mockProject];
    prisma.build.findMany = async () => [
      {
        id: "b1",
        previewId: "prev_live_1",
        status: "COMPLETED",
        queuedAt: yesterday,
        startedAt: yesterday,
        completedAt: new Date(yesterday.getTime() + 12000),
        preview: { projectId: mockProject.id }
      },
      {
        id: "b2",
        previewId: "prev_live_1",
        status: "FAILED",
        queuedAt: today,
        startedAt: today,
        failedAt: new Date(today.getTime() + 6000),
        preview: { projectId: mockProject.id }
      },
      {
        id: "b3",
        previewId: "prev_live_1",
        status: "COMPLETED",
        queuedAt: today,
        startedAt: today,
        completedAt: new Date(today.getTime() + 18000),
        preview: { projectId: mockProject.id }
      }
    ];
    prisma.build.count = async () => 0;
    prisma.previewMetric.findMany = async () => [
      {
        previewId: "prev_live_1",
        cpu: 32.5,
        memory: BigInt(128 * 1024 * 1024),
        networkRx: BigInt(2 * 1024 * 1024),
        networkTx: BigInt(1 * 1024 * 1024),
        createdAt: today
      }
    ];
    prisma.customDomain.count = async () => 1;
    prisma.deploymentAlias.count = async () => 2;

    const res = await request(app)
      .get("/api/analytics/overview?days=7")
      .set("Authorization", `Bearer ${ownerToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.summary.totalBuilds, 3);
    assert.equal(res.body.summary.completedBuilds, 2);
    assert.equal(res.body.summary.failedBuilds, 1);
    assert.equal(res.body.summary.successRate, 67);
    assert.equal(res.body.dailySeries.length, 7);
    assert.equal(res.body.byProject.length, 1);
    assert.equal(res.body.usage.livePreviews, 1);
    assert.equal(res.body.usage.cpuAvgPercent, 32.5);
    assert.equal(res.body.usage.memoryTotalMb, 128);
  });

  test("CustomDomain, DeploymentAlias, ProjectEnvironment, and env-scoped ProjectEnvVar APIs work end-to-end", async () => {
    const domains = [];
    const aliases = [];
    const envProfiles = [];

    prisma.project.findUnique = async () => mockProject;
    prisma.preview.findFirst = async ({ where }) =>
      where.id === "prev_live_1" ? { id: "prev_live_1", projectId: mockProject.id, prNumber: 8, status: "live" } : null;

    prisma.customDomain.findFirst = async () => null;
    prisma.customDomain.findMany = async () => domains;
    prisma.customDomain.create = async ({ data }) => {
      const row = {
        id: "dom_4f_1",
        ...data,
        status: "PENDING",
        createdAt: new Date(),
        targetPreview: data.targetPreviewId ? { id: data.targetPreviewId, prNumber: 8, status: "live" } : null
      };
      domains.push(row);
      return row;
    };
    prisma.customDomain.findUnique = async ({ where }) => domains.find((d) => d.id === where.id) || null;
    prisma.customDomain.update = async ({ where, data }) => {
      const row = domains.find((d) => d.id === where.id);
      Object.assign(row, data);
      return row;
    };
    prisma.customDomain.delete = async ({ where }) => {
      const idx = domains.findIndex((d) => d.id === where.id);
      if (idx >= 0) domains.splice(idx, 1);
      return { id: where.id };
    };

    prisma.deploymentAlias.findFirst = async () => null;
    prisma.deploymentAlias.findMany = async () => aliases;
    prisma.deploymentAlias.create = async ({ data }) => {
      const row = {
        id: "alias_4f_1",
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
        targetPreview: data.targetPreviewId ? { id: data.targetPreviewId, prNumber: 8, status: "live" } : null
      };
      aliases.push(row);
      return row;
    };
    prisma.deploymentAlias.findUnique = async ({ where }) => aliases.find((a) => a.id === where.id) || null;
    prisma.deploymentAlias.update = async ({ where, data }) => {
      const row = aliases.find((a) => a.id === where.id);
      Object.assign(row, data);
      return row;
    };
    prisma.deploymentAlias.delete = async ({ where }) => {
      const idx = aliases.findIndex((a) => a.id === where.id);
      if (idx >= 0) aliases.splice(idx, 1);
      return { id: where.id };
    };

    prisma.projectEnvironment.findFirst = async () => null;
    prisma.projectEnvironment.findMany = async () => envProfiles;
    prisma.projectEnvironment.create = async ({ data }) => {
      const row = { id: "envprof_1", ...data, createdAt: new Date(), updatedAt: new Date() };
      envProfiles.push(row);
      return row;
    };
    prisma.projectEnvironment.findUnique = async ({ where }) => envProfiles.find((e) => e.id === where.id) || null;
    prisma.projectEnvironment.delete = async ({ where }) => {
      const idx = envProfiles.findIndex((e) => e.id === where.id);
      if (idx >= 0) envProfiles.splice(idx, 1);
      return { id: where.id };
    };

    prisma.projectEnvVar.findFirst = async () => null;
    prisma.projectEnvVar.create = async ({ data }) => ({
      id: "ev_scoped_1",
      ...data,
      createdAt: new Date(),
      updatedAt: new Date()
    });

    // 1. Add and verify Custom Domain
    const addDomRes = await request(app)
      .post(`/api/projects/${mockProject.id}/domains`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ domain: "staging.acme.dev", targetPreviewId: "prev_live_1" });
    assert.equal(addDomRes.status, 201);
    assert.equal(addDomRes.body.domain.status, "PENDING");
    assert.ok(addDomRes.body.domain.setup.txtRecordValue.startsWith("pf-verify-"));

    process.env.ALLOW_DEV_DOMAIN_VERIFY = "true";
    const verifyDomRes = await request(app)
      .post(`/api/projects/${mockProject.id}/domains/dom_4f_1/verify`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({});
    assert.equal(verifyDomRes.status, 200);
    assert.equal(verifyDomRes.body.domain.status, "VERIFIED");

    // 2. Create and promote Deployment Alias
    const addAliasRes = await request(app)
      .post(`/api/projects/${mockProject.id}/aliases`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ slug: "staging-acme", targetPreviewId: "prev_live_1" });
    assert.equal(addAliasRes.status, 201);
    assert.equal(addAliasRes.body.alias.slug, "staging-acme");

    const promoteRes = await request(app)
      .patch(`/api/projects/${mockProject.id}/aliases/alias_4f_1`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ branch: "release/v2" });
    assert.equal(promoteRes.status, 200);
    assert.equal(promoteRes.body.alias.branch, "release/v2");

    // 3. Create ProjectEnvironment & scoped env var
    const addEnvRes = await request(app)
      .post(`/api/projects/${mockProject.id}/environments`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        name: "staging",
        branchPattern: "release/*",
        buildCommand: "npm run build:staging",
        defaultTtlHours: 72
      });
    assert.equal(addEnvRes.status, 201);
    assert.equal(addEnvRes.body.environment.name, "staging");

    const addVarRes = await request(app)
      .post(`/api/projects/${mockProject.id}/env`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        key: "STAGING_API",
        value: "https://api.staging.acme.dev",
        isSecret: false,
        environment: "staging"
      });
    assert.equal(addVarRes.status, 201);
    assert.equal(addVarRes.body.envVar.environment, "staging");
  });
});
