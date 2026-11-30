import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/server.js";
import { prisma } from "../../src/db.js";
import { generateTestToken } from "../helpers/authHelper.js";
import { encryptSecret } from "../../src/services/cryptoService.js";
import {
  setPreviewHealthRunnerOverride,
  setPreviewContainerRestarterOverride,
  resetPreviewHealthOverrides
} from "../../src/routes/previews.js";
import {
  resetMetrics,
  formatPrometheusMetrics,
  refreshDatabaseGauges
} from "../../src/services/metricsService.js";

describe("Phase 5A Preview Health Routes, RBAC, Proxy & Metrics Integration Tests", () => {
  const ownerId = "user_health_owner";
  const viewerId = "user_health_viewer";
  const devId = "user_health_dev";
  const ownerToken = generateTestToken({ userId: ownerId, tier: "PRO" });
  const viewerToken = generateTestToken({ userId: viewerId, tier: "FREE" });
  const devToken = generateTestToken({ userId: devId, tier: "FREE" });

  let originals = {};

  beforeEach(() => {
    resetMetrics();
    originals = {
      userFindUnique: prisma.user.findUnique,
      projectFindUnique: prisma.project.findUnique,
      projectUpdate: prisma.project.update,
      previewFindUnique: prisma.preview.findUnique,
      previewFindMany: prisma.preview.findMany,
      previewUpdate: prisma.preview.update,
      previewCount: prisma.preview.count,
      buildFindMany: prisma.build.findMany,
      buildCount: prisma.build.count,
      memberFindFirst: prisma.projectMember?.findFirst,
      healthCheckFindMany: prisma.previewHealthCheck?.findMany,
      healthCheckCreate: prisma.previewHealthCheck?.create,
      auditCreate: prisma.auditLog?.create
    };

    prisma.user.findUnique = async ({ where }) => ({
      id: where.id,
      tier: where.id === ownerId ? "PRO" : "FREE",
      accessToken: encryptSecret("gho_health_tok")
    });

    if (prisma.auditLog) {
      prisma.auditLog.create = async () => ({ id: "aud_health" });
    }
    if (prisma.build) {
      prisma.build.findMany = async () => [];
    }
    if (prisma.projectMember) {
      prisma.projectMember.findFirst = async ({ where }) => {
        const uid = where?.userId;
        if (uid === viewerId) return { status: "ACTIVE", role: "VIEWER" };
        if (uid === devId) return { status: "ACTIVE", role: "DEVELOPER" };
        return null;
      };
    }
  });

  afterEach(() => {
    resetPreviewHealthOverrides();
    prisma.user.findUnique = originals.userFindUnique;
    prisma.project.findUnique = originals.projectFindUnique;
    prisma.project.update = originals.projectUpdate;
    prisma.preview.findUnique = originals.previewFindUnique;
    prisma.preview.findMany = originals.previewFindMany;
    prisma.preview.update = originals.previewUpdate;
    prisma.preview.count = originals.previewCount;
    prisma.build.findMany = originals.buildFindMany;
    prisma.build.count = originals.buildCount;
    if (prisma.projectMember) prisma.projectMember.findFirst = originals.memberFindFirst;
    if (prisma.previewHealthCheck) {
      prisma.previewHealthCheck.findMany = originals.healthCheckFindMany;
      prisma.previewHealthCheck.create = originals.healthCheckCreate;
    }
    if (prisma.auditLog && originals.auditCreate) {
      prisma.auditLog.create = originals.auditCreate;
    }
  });

  const makeMockPreview = (overrides = {}) => ({
    id: "prev_5a_1",
    projectId: "proj_5a_1",
    prNumber: 7,
    status: "live",
    url: "https://pr-7-b1-prev5a.preview.local",
    containerName: "preview-acme-pr7-b1",
    port: 4310,
    buildNumber: 1,
    healthStatus: "HEALTHY",
    lastHealthCheckAt: new Date("2026-11-30T08:00:00Z"),
    lastHealthyAt: new Date("2026-11-30T08:00:00Z"),
    healthLatencyMs: 22,
    healthError: null,
    consecutiveHealthFailures: 0,
    restartCount: 1,
    project: {
      id: "proj_5a_1",
      userId: ownerId,
      repoOwner: "acme",
      repoName: "app",
      name: "Acme App",
      defaultBranch: "main",
      healthCheckPath: "/healthz",
      autoRestartUnhealthy: true,
      webhookSecret: "enc_secret"
    },
    ...overrides
  });

  test("GET /api/previews/:id and /health return snapshot and check history with VIEWER RBAC", async () => {
    const sample = makeMockPreview();
    const checks = [
      {
        id: "chk_1",
        previewId: sample.id,
        status: "HEALTHY",
        containerRunning: true,
        containerState: "running",
        httpStatus: 200,
        latencyMs: 22,
        errorMessage: null,
        checkedAt: new Date("2026-11-30T08:00:00Z")
      }
    ];
    prisma.preview.findUnique = async () => sample;
    if (prisma.previewHealthCheck) {
      prisma.previewHealthCheck.findMany = async () => checks;
    }

    const detailsRes = await request(app)
      .get(`/api/previews/${sample.id}`)
      .set("Authorization", `Bearer ${viewerToken}`);
    assert.equal(detailsRes.status, 200);
    assert.equal(detailsRes.body.preview.healthStatus, "HEALTHY");
    assert.equal(detailsRes.body.preview.healthLatencyMs, 22);
    assert.equal(detailsRes.body.project.healthCheckPath, "/healthz");
    assert.equal(detailsRes.body.healthChecks.length, 1);

    const healthRes = await request(app)
      .get(`/api/previews/${sample.id}/health`)
      .set("Authorization", `Bearer ${viewerToken}`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.body.healthCheckPath, "/healthz");
    assert.equal(healthRes.body.autoRestartUnhealthy, true);
    assert.equal(healthRes.body.checks[0].httpStatus, 200);
  });

  test("POST /api/previews/:id/health-check and /restart enforce DEVELOPER+ RBAC", async () => {
    const sample = makeMockPreview({ healthStatus: "UNHEALTHY", consecutiveHealthFailures: 3 });
    prisma.preview.findUnique = async () => sample;
    prisma.preview.update = async ({ data }) => ({ ...sample, ...data });
    if (prisma.previewHealthCheck) {
      prisma.previewHealthCheck.create = async ({ data }) => ({ id: "chk_new", ...data });
    }

    const viewerCheck = await request(app)
      .post(`/api/previews/${sample.id}/health-check`)
      .set("Authorization", `Bearer ${viewerToken}`);
    assert.equal(viewerCheck.status, 403);

    const viewerRestart = await request(app)
      .post(`/api/previews/${sample.id}/restart`)
      .set("Authorization", `Bearer ${viewerToken}`);
    assert.equal(viewerRestart.status, 403);

    setPreviewHealthRunnerOverride(async () => ({
      previewId: sample.id,
      healthStatus: "HEALTHY",
      healthLatencyMs: 19,
      consecutiveHealthFailures: 0,
      restartCount: 1,
      restarted: false
    }));

    const devCheck = await request(app)
      .post(`/api/previews/${sample.id}/health-check`)
      .set("Authorization", `Bearer ${devToken}`);
    assert.equal(devCheck.status, 200);
    assert.equal(devCheck.body.ok, true);
    assert.equal(devCheck.body.result.healthStatus, "HEALTHY");

    setPreviewContainerRestarterOverride(async () => ({
      restarted: true,
      status: 200,
      elapsedMs: 95
    }));

    const devRestart = await request(app)
      .post(`/api/previews/${sample.id}/restart`)
      .set("Authorization", `Bearer ${devToken}`);
    assert.equal(devRestart.status, 200);
    assert.equal(devRestart.body.restarted, true);
    assert.equal(devRestart.body.preview.restartCount, 2);
    assert.equal(devRestart.body.preview.healthStatus, "HEALTHY");
  });

  test("PATCH /api/projects/:id validates healthCheckPath and autoRestartUnhealthy", async () => {
    const baseProject = {
      id: "proj_5a_1",
      userId: ownerId,
      repoOwner: "acme",
      repoName: "app",
      defaultBranch: "main",
      healthCheckPath: "/",
      autoRestartUnhealthy: true,
      webhookSecret: "enc"
    };
    prisma.project.findUnique = async () => baseProject;
    prisma.project.update = async ({ data }) => ({ ...baseProject, ...data });

    const invalidRes = await request(app)
      .patch("/api/projects/proj_5a_1")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ healthCheckPath: "../secret" });
    assert.equal(invalidRes.status, 400);
    assert.equal(invalidRes.body.error, "invalid_health_check_path");

    const validRes = await request(app)
      .patch("/api/projects/proj_5a_1")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ healthCheckPath: "/api/health/", autoRestartUnhealthy: false });
    assert.equal(validRes.status, 200);
    assert.equal(validRes.body.project.healthCheckPath, "/api/health");
    assert.equal(validRes.body.project.autoRestartUnhealthy, false);
  });

  test("GET /internal/resolve-preview exposes X-Preview-Health and returns 503 when STOPPED", async () => {
    prisma.preview.findMany = async () => [
      makeMockPreview({ status: "live", healthStatus: "STOPPED", port: 4310 })
    ];

    const stoppedRes = await request(app)
      .get("/internal/resolve-preview")
      .query({ host: "pr-7-b1-prev5a.preview.local" });
    assert.equal(stoppedRes.status, 503);
    assert.equal(stoppedRes.body.error, "preview_container_stopped");
    assert.equal(stoppedRes.headers["x-preview-health"], "STOPPED");

    prisma.preview.findMany = async () => [
      makeMockPreview({ status: "live", healthStatus: "HEALTHY", port: 4310 })
    ];
    const healthyRes = await request(app)
      .get("/internal/resolve-preview")
      .query({ host: "pr-7-b1-prev5a.preview.local" });
    assert.equal(healthyRes.status, 200);
    assert.equal(healthyRes.headers["x-preview-health"], "HEALTHY");
    assert.equal(healthyRes.body.healthStatus, "HEALTHY");
  });

  test("Prometheus registry exposes preview health gauges and counters", async () => {
    prisma.build.count = async () => 1;
    prisma.preview.count = async ({ where }) => (where?.healthStatus === "HEALTHY" ? 3 : 0);

    await refreshDatabaseGauges(prisma);
    const prom = formatPrometheusMetrics();
    assert.match(prom, /previewflow_previews_by_health\{health_status="HEALTHY"\} 3/);
  });
});
