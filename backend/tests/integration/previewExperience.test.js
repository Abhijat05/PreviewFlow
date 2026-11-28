// backend/tests/integration/previewExperience.test.js
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/server.js";
import { prisma } from "../../src/db.js";
import { generateTestToken } from "../helpers/authHelper.js";
import { encryptSecret } from "../../src/services/cryptoService.js";
import { setGithubApiClient, resetGithubApiClient } from "../../src/services/githubRepoService.js";
import { setPreviewDetailsCloser, resetPreviewDetailsCloser } from "../../src/routes/previews.js";

describe("Phase 4C Preview Details, Expiration, Cleanup & Commit Compare Integration Tests", () => {
  const ownerId = "user_preview_owner";
  const otherId = "user_preview_other";
  const ownerToken = generateTestToken({ userId: ownerId, tier: "PRO" });
  const otherToken = generateTestToken({ userId: otherId, tier: "FREE" });

  let origUserFindUnique;
  let origPreviewFindUnique;
  let origPreviewUpdate;
  let origBuildFindMany;
  let origAuditCreate;

  beforeEach(() => {
    origUserFindUnique = prisma.user.findUnique;
    origPreviewFindUnique = prisma.preview.findUnique;
    origPreviewUpdate = prisma.preview.update;
    origBuildFindMany = prisma.build.findMany;
    origAuditCreate = prisma.auditLog?.create;

    prisma.user.findUnique = async ({ where }) => ({
      id: where.id,
      tier: where.id === ownerId ? "PRO" : "FREE",
      accessToken: where.id === ownerId ? encryptSecret("gho_owner_token") : null
    });

    if (prisma.auditLog) {
      prisma.auditLog.create = async () => ({ id: "aud_mock" });
    }
  });

  afterEach(() => {
    resetGithubApiClient();
    resetPreviewDetailsCloser();
    prisma.user.findUnique = origUserFindUnique;
    prisma.preview.findUnique = origPreviewFindUnique;
    prisma.preview.update = origPreviewUpdate;
    prisma.build.findMany = origBuildFindMany;
    if (prisma.auditLog && origAuditCreate) {
      prisma.auditLog.create = origAuditCreate;
    }
  });

  const makeMockPreview = (overrides = {}) => ({
    id: "prev_4c_1",
    projectId: "proj_4c_1",
    prNumber: 21,
    status: "live",
    url: "https://pr-21.previewflow.dev",
    containerName: "preview-pproj4c-pr21-b2",
    port: 5112,
    buildNumber: 2,
    buildStartedAt: new Date("2026-11-28T10:00:00Z"),
    buildCompletedAt: new Date("2026-11-28T10:00:20Z"),
    expiresAt: null,
    activeBuildId: "bld_2",
    latestBuildId: "bld_2",
    desiredCommitSha: "bbbbbbb2222222",
    deployedCommitSha: "bbbbbbb2222222",
    buildLogs: "raw preview blob",
    project: {
      id: "proj_4c_1",
      userId: ownerId,
      repoOwner: "octocat",
      repoName: "portal",
      name: "Customer Portal",
      framework: "nextjs",
      defaultBranch: "main",
      allowedBranches: [],
      isArchived: false,
      defaultPreviewTtlHours: 72,
      webhookId: "hook_9",
      webhookSecret: "enc_secret_should_never_leak",
      accessToken: encryptSecret("gho_proj_token")
    },
    ...overrides
  });

  const makeMockBuilds = () => [
    {
      id: "bld_2",
      previewId: "prev_4c_1",
      buildNumber: 2,
      commitSha: "bbbbbbb2222222",
      commitMessage: "feat: add checkout banner",
      branch: "feat/banner",
      source: "WEBHOOK_SYNC",
      status: "COMPLETED",
      attempt: 1,
      maxAttempts: 3,
      queuedAt: new Date("2026-11-28T09:59:55Z"),
      startedAt: new Date("2026-11-28T10:00:00Z"),
      completedAt: new Date("2026-11-28T10:00:20Z"),
      buildLogs: "step 1\nstep 2\nstep 3\nready"
    },
    {
      id: "bld_1",
      previewId: "prev_4c_1",
      buildNumber: 1,
      commitSha: "aaaaaaa1111111",
      commitMessage: "feat: init page",
      branch: "feat/banner",
      source: "WEBHOOK_OPEN",
      status: "FAILED",
      attempt: 1,
      maxAttempts: 3,
      queuedAt: new Date("2026-11-28T09:00:00Z"),
      startedAt: new Date("2026-11-28T09:00:05Z"),
      failedAt: new Date("2026-11-28T09:00:15Z"),
      errorMessage: "Type error",
      exitCode: 1,
      buildLogs: "step 1\nerror"
    }
  ];

  test("GET /api/previews/:id enforces ownership (403) and returns secret-masked preview & builds", async () => {
    prisma.preview.findUnique = async () => makeMockPreview();
    prisma.build.findMany = async () => makeMockBuilds();

    const forbidden = await request(app)
      .get("/api/previews/prev_4c_1")
      .set("Authorization", `Bearer ${otherToken}`);
    assert.equal(forbidden.status, 403);

    const res = await request(app)
      .get("/api/previews/prev_4c_1")
      .set("Authorization", `Bearer ${ownerToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.preview.id, "prev_4c_1");
    assert.equal(res.body.preview.buildLogs, undefined);
    assert.equal(res.body.project.webhookSecret, undefined);
    assert.equal(res.body.project.accessToken, undefined);
    assert.equal(res.body.project.defaultPreviewTtlHours, 72);
    assert.equal(res.body.activeBuild.id, "bld_2");
    assert.equal(res.body.builds.length, 2);
    assert.equal(res.body.builds[0].durationSec, 20);
    assert.equal(res.body.builds[0].logLineCount, 4);
  });

  test("PATCH /api/previews/:id/expiration validates TTL and updates expiresAt", async () => {
    prisma.preview.findUnique = async () => makeMockPreview();
    let capturedData = null;
    prisma.preview.update = async ({ data }) => {
      capturedData = data;
      return makeMockPreview({ expiresAt: data.expiresAt });
    };

    const badRes = await request(app)
      .patch("/api/previews/prev_4c_1/expiration")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ ttlHours: 9999 });
    assert.equal(badRes.status, 400);
    assert.equal(badRes.body.error, "invalid_expiration");

    const okRes = await request(app)
      .patch("/api/previews/prev_4c_1/expiration")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ ttlHours: 24 });
    assert.equal(okRes.status, 200);
    assert.ok(capturedData.expiresAt instanceof Date);
    assert.ok(okRes.body.preview.expiresAt);

    const clearRes = await request(app)
      .patch("/api/previews/prev_4c_1/expiration")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ ttlHours: null });
    assert.equal(clearRes.status, 200);
    assert.equal(clearRes.body.preview.expiresAt, null);
  });

  test("POST /api/previews/:id/cleanup tears down preview and clears expiresAt", async () => {
    prisma.preview.findUnique = async () =>
      makeMockPreview({ expiresAt: new Date("2026-11-29T10:00:00Z") });

    let closerArgs = null;
    setPreviewDetailsCloser(async (args) => {
      closerArgs = args;
      return { id: args.previewId, status: "deleted", url: null };
    });

    let updatedData = null;
    prisma.preview.update = async ({ data }) => {
      updatedData = data;
      return makeMockPreview({ status: "deleted", url: null, expiresAt: null });
    };

    const res = await request(app)
      .post("/api/previews/prev_4c_1/cleanup")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ reason: "Done testing PR" });

    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(closerArgs.previewId, "prev_4c_1");
    assert.equal(closerArgs.reason, "Done testing PR");
    assert.deepEqual(updatedData, { expiresAt: null });
    assert.equal(res.body.preview.status, "deleted");
  });

  test("GET /api/previews/:id/compare returns build deltas and GitHub changed files with safe fallback", async () => {
    prisma.preview.findUnique = async () => makeMockPreview();
    prisma.build.findMany = async () => makeMockBuilds();

    setGithubApiClient({
      get: async (url) => {
        assert.ok(url.includes("/repos/octocat/portal/compare/aaaaaaa1111111...bbbbbbb2222222"));
        return {
          data: {
            status: "ahead",
            ahead_by: 1,
            behind_by: 0,
            total_commits: 1,
            html_url: "https://github.com/octocat/portal/compare/aaaaaaa1111111...bbbbbbb2222222",
            files: [
              { filename: "src/Banner.jsx", status: "added", additions: 42, deletions: 0, changes: 42 }
            ]
          }
        };
      }
    });

    const res = await request(app)
      .get("/api/previews/prev_4c_1/compare")
      .set("Authorization", `Bearer ${ownerToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.baseBuild.id, "bld_1");
    assert.equal(res.body.headBuild.id, "bld_2");
    assert.equal(res.body.comparison.statusChanged, true);
    assert.equal(res.body.comparison.durationDeltaSec, 10);
    assert.equal(res.body.comparison.logLineDelta, 2);
    assert.equal(res.body.comparison.githubCompared, true);
    assert.equal(res.body.comparison.files.length, 1);
    assert.equal(res.body.comparison.files[0].filename, "src/Banner.jsx");

    // Fallback gracefully if GitHub API errors
    setGithubApiClient({
      get: async () => {
        throw new Error("GitHub API rate limit");
      }
    });

    const fallbackRes = await request(app)
      .get("/api/previews/prev_4c_1/compare")
      .set("Authorization", `Bearer ${ownerToken}`);
    assert.equal(fallbackRes.status, 200);
    assert.equal(fallbackRes.body.comparison.githubCompared, false);
    assert.ok(fallbackRes.body.comparison.warning.includes("GitHub API rate limit"));
  });
});
