// backend/tests/integration/developerExperience.test.js
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/server.js";
import { prisma } from "../../src/db.js";
import { generateTestToken } from "../helpers/authHelper.js";
import { encryptSecret } from "../../src/services/cryptoService.js";
import { setGithubApiClient, resetGithubApiClient } from "../../src/services/githubRepoService.js";

describe("Phase 4D Developer Experience API Integration Tests", () => {
  const ownerId = "user_4d_owner";
  const otherId = "user_4d_other";
  const ownerToken = generateTestToken({ userId: ownerId, tier: "PRO" });
  const otherToken = generateTestToken({ userId: otherId, tier: "FREE" });

  let origUserFindUnique;
  let origProjectFindUnique;
  let origProjectUpdate;
  let origPreviewFindUnique;
  let origBuildFindMany;
  let origBuildFindUnique;
  let origAnnotationFindMany;
  let origAnnotationFindUnique;
  let origAnnotationCreate;
  let origAnnotationDelete;
  let origAuditCreate;

  beforeEach(() => {
    origUserFindUnique = prisma.user.findUnique;
    origProjectFindUnique = prisma.project.findUnique;
    origProjectUpdate = prisma.project.update;
    origPreviewFindUnique = prisma.preview.findUnique;
    origBuildFindMany = prisma.build.findMany;
    origBuildFindUnique = prisma.build.findUnique;
    origAnnotationFindMany = prisma.deploymentAnnotation?.findMany;
    origAnnotationFindUnique = prisma.deploymentAnnotation?.findUnique;
    origAnnotationCreate = prisma.deploymentAnnotation?.create;
    origAnnotationDelete = prisma.deploymentAnnotation?.delete;
    origAuditCreate = prisma.auditLog?.create;

    prisma.user.findUnique = async ({ where }) => ({
      id: where.id,
      name: where.id === ownerId ? "Alice Dev" : "Other User",
      tier: where.id === ownerId ? "PRO" : "FREE",
      accessToken: where.id === ownerId ? encryptSecret("gho_4d_owner") : null
    });

    if (prisma.auditLog) {
      prisma.auditLog.create = async () => ({ id: "aud_4d" });
    }
  });

  afterEach(() => {
    resetGithubApiClient();
    prisma.user.findUnique = origUserFindUnique;
    prisma.project.findUnique = origProjectFindUnique;
    prisma.project.update = origProjectUpdate;
    prisma.preview.findUnique = origPreviewFindUnique;
    prisma.build.findMany = origBuildFindMany;
    prisma.build.findUnique = origBuildFindUnique;
    if (prisma.deploymentAnnotation) {
      prisma.deploymentAnnotation.findMany = origAnnotationFindMany;
      prisma.deploymentAnnotation.findUnique = origAnnotationFindUnique;
      prisma.deploymentAnnotation.create = origAnnotationCreate;
      prisma.deploymentAnnotation.delete = origAnnotationDelete;
    }
    if (prisma.auditLog && origAuditCreate) {
      prisma.auditLog.create = origAuditCreate;
    }
  });

  const makeMockProject = () => ({
    id: "proj_4d_1",
    userId: ownerId,
    repoOwner: "acme",
    repoName: "monorepo",
    name: "Acme Mono",
    framework: "astro",
    defaultBranch: "main",
    allowedBranches: [],
    isArchived: false,
    defaultPreviewTtlHours: null,
    rootDirectory: null,
    buildPreset: null,
    installCommand: null,
    buildCommand: null,
    outputDirectory: null,
    startCommand: null,
    webhookId: "wh_1",
    webhookSecret: "enc_secret_hidden",
    accessToken: encryptSecret("gho_proj_4d")
  });

  test("GET /api/projects/presets returns all supported build presets with defaults", async () => {
    const res = await request(app)
      .get("/api/projects/presets")
      .set("Authorization", `Bearer ${ownerToken}`);

    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.presets));
    const ids = res.body.presets.map((p) => p.id);
    assert.ok(ids.includes("astro"));
    assert.ok(ids.includes("remix"));
    assert.ok(ids.includes("nuxt"));
    assert.ok(ids.includes("sveltekit"));
    assert.ok(ids.includes("react-cra"));
  });

  test("PATCH /api/projects/:id persists monorepo rootDirectory & custom commands while blocking traversal/injection", async () => {
    const project = makeMockProject();
    let updatedData = null;

    prisma.project.findUnique = async () => project;
    prisma.project.update = async ({ data }) => {
      updatedData = data;
      return { ...project, ...data };
    };

    const badPathRes = await request(app)
      .patch(`/api/projects/${project.id}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ rootDirectory: "../escape" });
    assert.equal(badPathRes.status, 400);
    assert.equal(badPathRes.body.error, "invalid_path");

    const badCmdRes = await request(app)
      .patch(`/api/projects/${project.id}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ buildCommand: "pnpm build\nRUN evil" });
    assert.equal(badCmdRes.status, 400);
    assert.equal(badCmdRes.body.error, "invalid_command");

    const okRes = await request(app)
      .patch(`/api/projects/${project.id}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        rootDirectory: "./apps/web/",
        buildPreset: "astro",
        installCommand: "pnpm install --frozen-lockfile",
        buildCommand: "pnpm --filter web build",
        outputDirectory: "./dist/"
      });

    assert.equal(okRes.status, 200);
    assert.equal(updatedData.rootDirectory, "apps/web");
    assert.equal(updatedData.buildPreset, "astro");
    assert.equal(updatedData.framework, "astro");
    assert.equal(updatedData.outputDirectory, "dist");
    assert.equal(okRes.body.project.rootDirectory, "apps/web");
  });

  test("GET /api/projects/:id/detect inspects GitHub repo tree for monorepo workspaces & package manager", async () => {
    const project = makeMockProject();
    prisma.project.findUnique = async () => project;

    setGithubApiClient({
      get: async (url) => {
        if (url.includes("/git/trees/")) {
          return {
            data: {
              tree: [
                { path: "pnpm-lock.yaml", type: "blob" },
                { path: "pnpm-workspace.yaml", type: "blob" },
                { path: "package.json", type: "blob" },
                { path: "apps/web/package.json", type: "blob" },
                { path: "apps/web/astro.config.mjs", type: "blob" },
                { path: "packages/api/package.json", type: "blob" }
              ]
            }
          };
        }
        return { data: {} };
      }
    });

    const res = await request(app)
      .get(`/api/projects/${project.id}/detect`)
      .set("Authorization", `Bearer ${ownerToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.available, true);
    assert.equal(res.body.isMonorepo, true);
    assert.equal(res.body.packageManager, "pnpm");
    assert.ok(res.body.workspaceCandidates.includes("apps/web"));
    assert.ok(res.body.workspaceCandidates.includes("packages/api"));
  });

  test("Deployment annotations CRUD enforces ownership and supports tags & build association", async () => {
    const project = makeMockProject();
    const preview = { id: "prev_4d_1", projectId: project.id, prNumber: 9, status: "live", project };
    const annotations = [];

    prisma.preview.findUnique = async () => preview;
    prisma.build.findUnique = async ({ where }) =>
      where.id === "bld_4d_1" ? { id: "bld_4d_1", previewId: preview.id, buildNumber: 4 } : null;

    prisma.deploymentAnnotation.findMany = async () => annotations;
    prisma.deploymentAnnotation.create = async ({ data }) => {
      const created = {
        id: `ann_${annotations.length + 1}`,
        ...data,
        createdAt: new Date("2026-11-28T12:00:00Z"),
        build: data.buildId ? { id: data.buildId, buildNumber: 4 } : null
      };
      annotations.unshift(created);
      return created;
    };
    prisma.deploymentAnnotation.findUnique = async ({ where }) =>
      annotations.find((a) => a.id === where.id) || null;
    prisma.deploymentAnnotation.delete = async ({ where }) => {
      const idx = annotations.findIndex((a) => a.id === where.id);
      if (idx >= 0) annotations.splice(idx, 1);
      return { id: where.id };
    };

    const forbiddenRes = await request(app)
      .post(`/api/previews/${preview.id}/annotations`)
      .set("Authorization", `Bearer ${otherToken}`)
      .send({ body: "Hacked", tag: "ISSUE" });
    assert.equal(forbiddenRes.status, 403);

    const createRes = await request(app)
      .post(`/api/previews/${preview.id}/annotations`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ body: "QA verified on staging build", tag: "verified", buildId: "bld_4d_1" });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.annotation.tag, "VERIFIED");
    assert.equal(createRes.body.annotation.authorName, "Alice Dev");

    const listRes = await request(app)
      .get(`/api/previews/${preview.id}/annotations`)
      .set("Authorization", `Bearer ${ownerToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.annotations.length, 1);

    const delRes = await request(app)
      .delete(`/api/previews/${preview.id}/annotations/ann_1`)
      .set("Authorization", `Bearer ${ownerToken}`);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.deleted, true);
  });
});
