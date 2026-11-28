// backend/tests/integration/projectManagement.test.js
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import request from "supertest";
import app from "../../src/server.js";
import { prisma } from "../../src/db.js";
import { decryptSecret, encryptSecret, isEncryptedSecret } from "../../src/services/cryptoService.js";
import { assertRepoQuota } from "../../src/middleware/subscription.js";
import { handleGithubWebhook, setPRHandlers } from "../../src/routes/githubWebhook.js";
import { handleCreateWebhook } from "../../src/routes/createWebhook.js";
import { computeDeploymentStats } from "../../src/routes/projectDashboard.js";
import {
  fetchRepoBranches,
  registerProjectWebhook,
  unregisterProjectWebhook,
  setGithubApiClient,
  resetGithubApiClient
} from "../../src/services/githubRepoService.js";
import {
  handleGetProject,
  handlePatchProject,
  handleArchiveProject,
  handleUnarchiveProject,
  handleDeleteProject,
  handleListProjectEnv,
  handleUpsertProjectEnv,
  handleUpdateProjectEnv,
  handleDeleteProjectEnv,
  handleRevealProjectEnv,
  handleGetGithubBranches,
  handleSyncProjectWebhook,
  handleDeleteProjectWebhook,
  handleGetProjectBuilds,
  handleRedeployProjectBuild,
  setProjectBuildTrigger,
  resetProjectBuildTrigger,
  setProjectPreviewCloser,
  resetProjectPreviewCloser
} from "../../src/routes/projects.js";
import { generateTestToken } from "../helpers/authHelper.js";
import { mockPrisma } from "../helpers/prismaMock.js";

function signPayload(secret, bodyObj) {
  const raw = JSON.stringify(bodyObj);
  const sig = "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
  return { raw, sig };
}

function createMockWebhookReq({ event, deliveryId, signature, body, rawBody }) {
  const headers = {
    "x-github-event": event,
    "x-github-delivery": deliveryId,
    "x-hub-signature-256": signature
  };
  return {
    header(name) {
      return headers[String(name).toLowerCase()] ?? null;
    },
    body,
    rawBody
  };
}

function createMockWebhookRes() {
  return {
    statusCode: 200,
    text: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(body) {
      this.text = body;
      return this;
    }
  };
}

describe("Project Lifecycle Webhook & Quota Guards", () => {
  let prismaRestore;
  let deliveryUpdates;

  beforeEach(() => {
    deliveryUpdates = [];
    const { restore } = mockPrisma({
      webhookDelivery: {
        findUnique: async () => null,
        create: async () => ({ id: "wd_1" }),
        update: async (args) => {
          deliveryUpdates.push(args);
          return { id: "wd_1" };
        }
      }
    });
    prismaRestore = restore;
  });

  afterEach(() => {
    setPRHandlers({});
    if (prismaRestore) prismaRestore();
  });

  test("assertRepoQuota counts only active non-archived projects", async () => {
    let receivedWhere = null;
    prisma.project.count = async ({ where }) => {
      receivedWhere = where;
      return 0;
    };

    const allowed = await assertRepoQuota({ id: "user_1", tier: "FREE" });
    assert.equal(allowed, true);
    assert.deepEqual(receivedWhere, { userId: "user_1", isArchived: false });
  });

  test("handleGithubWebhook ignores PR webhook when project is archived", async () => {
    const secret = "webhook_secret_archived_unit";
    let handlerCalled = false;
    setPRHandlers({
      onOpenOrSync: async () => {
        handlerCalled = true;
      }
    });

    prisma.project.findMany = async () => [
      {
        id: "proj_arch",
        userId: "u1",
        repoOwner: "octocat",
        repoName: "arch-app",
        isArchived: true,
        allowedBranches: [],
        webhookSecret: encryptSecret(secret),
        user: { tier: "PRO" }
      }
    ];

    const body = {
      action: "opened",
      repository: { name: "arch-app", owner: { login: "octocat" } },
      pull_request: { number: 3, head: { ref: "feat/x", sha: "abc1234" }, base: { ref: "main" } }
    };
    const { raw, sig } = signPayload(secret, body);
    const req = createMockWebhookReq({
      event: "pull_request",
      deliveryId: "deliv_unit_arch_1",
      signature: sig,
      body,
      rawBody: raw
    });
    const res = createMockWebhookRes();

    await handleGithubWebhook(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.text, "project_archived");
    assert.equal(handlerCalled, false);
    assert.equal(deliveryUpdates[0]?.data?.status, "IGNORED");
    assert.equal(deliveryUpdates[0]?.data?.errorMessage, "project_archived");
  });

  test("handleGithubWebhook ignores PR webhook when base branch is filtered out", async () => {
    const secret = "webhook_secret_branch_unit";
    let handlerCalled = false;
    setPRHandlers({
      onOpenOrSync: async () => {
        handlerCalled = true;
      }
    });

    prisma.project.findMany = async () => [
      {
        id: "proj_branch",
        userId: "u1",
        repoOwner: "octocat",
        repoName: "branch-app",
        isArchived: false,
        allowedBranches: ["release"],
        webhookSecret: encryptSecret(secret),
        user: { tier: "PRO" }
      }
    ];

    const body = {
      action: "opened",
      repository: { name: "branch-app", owner: { login: "octocat" } },
      pull_request: {
        number: 4,
        head: { ref: "feat/y", sha: "def5678", repo: { full_name: "octocat/branch-app" } },
        base: { ref: "main", repo: { full_name: "octocat/branch-app" } }
      }
    };
    const { raw, sig } = signPayload(secret, body);
    const req = createMockWebhookReq({
      event: "pull_request",
      deliveryId: "deliv_unit_branch_1",
      signature: sig,
      body,
      rawBody: raw
    });
    const res = createMockWebhookRes();

    await handleGithubWebhook(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.text, "branch_filtered");
    assert.equal(handlerCalled, false);
    assert.equal(deliveryUpdates[0]?.data?.status, "IGNORED");
    assert.equal(deliveryUpdates[0]?.data?.errorMessage, "branch_filtered");
  });

  test("handleGithubWebhook allows PR webhook when base branch matches allowedBranches", async () => {
    const secret = "webhook_secret_branch_allow_unit";
    let handlerCalled = false;
    setPRHandlers({
      onOpenOrSync: async () => {
        handlerCalled = true;
      }
    });

    prisma.project.findMany = async () => [
      {
        id: "proj_branch_ok",
        userId: "u1",
        repoOwner: "octocat",
        repoName: "branch-app",
        isArchived: false,
        allowedBranches: ["release", "main"],
        webhookSecret: encryptSecret(secret),
        user: { tier: "PRO" }
      }
    ];

    const body = {
      action: "opened",
      repository: { name: "branch-app", owner: { login: "octocat" } },
      pull_request: {
        number: 5,
        head: { ref: "feat/ok", sha: "ghi9012", repo: { full_name: "octocat/branch-app" } },
        base: { ref: "release", repo: { full_name: "octocat/branch-app" } }
      }
    };
    const { raw, sig } = signPayload(secret, body);
    const req = createMockWebhookReq({
      event: "pull_request",
      deliveryId: "deliv_unit_branch_ok_1",
      signature: sig,
      body,
      rawBody: raw
    });
    const res = createMockWebhookRes();

    await handleGithubWebhook(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.text, "ok");
    assert.equal(handlerCalled, true);
    assert.equal(deliveryUpdates[0]?.data?.status, "PROCESSED");
  });

  test("POST /webhooks/github ignores PR webhook when project is archived", async () => {
    const secret = "webhook_secret_archived_test";
    let handlerCalled = false;
    setPRHandlers({
      onOpenOrSync: async () => {
        handlerCalled = true;
      }
    });

    prisma.project.findMany = async () => [
      {
        id: "proj_arch",
        userId: "u1",
        repoOwner: "octocat",
        repoName: "arch-app",
        isArchived: true,
        allowedBranches: [],
        webhookSecret: encryptSecret(secret),
        user: { tier: "PRO" }
      }
    ];

    const body = {
      action: "opened",
      repository: { name: "arch-app", owner: { login: "octocat" } },
      pull_request: { number: 3, head: { ref: "feat/x", sha: "abc1234" }, base: { ref: "main" } }
    };
    const { sig } = signPayload(secret, body);

    const res = await request(app)
      .post("/webhooks/github")
      .set("X-GitHub-Event", "pull_request")
      .set("X-GitHub-Delivery", "deliv_arch_1")
      .set("X-Hub-Signature-256", sig)
      .send(body);

    assert.equal(res.status, 200);
    assert.equal(res.text, "project_archived");
    assert.equal(handlerCalled, false);
  });

  test("POST /webhooks/github ignores PR webhook when base branch is filtered out", async () => {
    const secret = "webhook_secret_branch_test";
    let handlerCalled = false;
    setPRHandlers({
      onOpenOrSync: async () => {
        handlerCalled = true;
      }
    });

    prisma.project.findMany = async () => [
      {
        id: "proj_branch",
        userId: "u1",
        repoOwner: "octocat",
        repoName: "branch-app",
        isArchived: false,
        allowedBranches: ["release"],
        webhookSecret: encryptSecret(secret),
        user: { tier: "PRO" }
      }
    ];

    const body = {
      action: "opened",
      repository: { name: "branch-app", owner: { login: "octocat" } },
      pull_request: {
        number: 4,
        head: { ref: "feat/y", sha: "def5678", repo: { full_name: "octocat/branch-app" } },
        base: { ref: "main", repo: { full_name: "octocat/branch-app" } }
      }
    };
    const { sig } = signPayload(secret, body);

    const res = await request(app)
      .post("/webhooks/github")
      .set("X-GitHub-Event", "pull_request")
      .set("X-GitHub-Delivery", "deliv_branch_1")
      .set("X-Hub-Signature-256", sig)
      .send(body);

    assert.equal(res.status, 200);
    assert.equal(res.text, "branch_filtered");
    assert.equal(handlerCalled, false);
  });

  test("POST /webhooks/github allows PR webhook when base branch is in allowedBranches", async () => {
    const secret = "webhook_secret_branch_allow_test";
    let handlerCalled = false;
    setPRHandlers({
      onOpenOrSync: async () => {
        handlerCalled = true;
      }
    });

    prisma.project.findMany = async () => [
      {
        id: "proj_branch_allow",
        userId: "u1",
        repoOwner: "octocat",
        repoName: "branch-app",
        isArchived: false,
        allowedBranches: ["release", "main"],
        webhookSecret: encryptSecret(secret),
        user: { tier: "PRO" }
      }
    ];

    const body = {
      action: "opened",
      repository: { name: "branch-app", owner: { login: "octocat" } },
      pull_request: {
        number: 6,
        head: { ref: "feat/z", sha: "xyz9999", repo: { full_name: "octocat/branch-app" } },
        base: { ref: "release", repo: { full_name: "octocat/branch-app" } }
      }
    };
    const { sig } = signPayload(secret, body);

    const res = await request(app)
      .post("/webhooks/github")
      .set("X-GitHub-Event", "pull_request")
      .set("X-GitHub-Delivery", "deliv_branch_allow_1")
      .set("X-Hub-Signature-256", sig)
      .send(body);

    assert.equal(res.status, 200);
    assert.equal(res.text, "ok");
    assert.equal(handlerCalled, true);
  });
});

function createMockJsonRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
}

describe("Shared GitHub Repo Service, CreateWebhook & Dashboard Stats", () => {
  let prismaRestore;
  let origPublicWebhookUrl;
  let origAppBaseUrl;

  beforeEach(() => {
    origPublicWebhookUrl = process.env.PUBLIC_WEBHOOK_URL;
    origAppBaseUrl = process.env.APP_BASE_URL;
    const { restore } = mockPrisma();
    prismaRestore = restore;
  });

  afterEach(() => {
    resetGithubApiClient();
    if (prismaRestore) prismaRestore();
    if (origPublicWebhookUrl === undefined) delete process.env.PUBLIC_WEBHOOK_URL;
    else process.env.PUBLIC_WEBHOOK_URL = origPublicWebhookUrl;
    if (origAppBaseUrl === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = origAppBaseUrl;
  });

  test("computeDeploymentStats reports activeProjects and archivedProjects accurately", () => {
    const stats = computeDeploymentStats({
      projects: [
        { isArchived: false, previews: [{ status: "live" }, { status: "deleted" }] },
        { isArchived: true, previews: [{ status: "deleted" }] },
        { previews: [] }
      ],
      builds: [],
      totalBuilds: 2,
      completedBuilds: 2,
      failedBuilds: 0
    });

    assert.equal(stats.totalProjects, 3);
    assert.equal(stats.activeProjects, 2);
    assert.equal(stats.archivedProjects, 1);
    assert.equal(stats.livePreviews, 1);
    assert.equal(stats.archivedPreviews, 2);
  });

  test("fetchRepoBranches returns defaultBranch and branches using injected client", async () => {
    const requestedUrls = [];
    setGithubApiClient({
      async get(url, opts) {
        requestedUrls.push({ url, auth: opts?.headers?.Authorization });
        if (url.endsWith("/branches?per_page=100")) {
          return {
            data: [
              { name: "main", protected: true },
              { name: "release", protected: false }
            ]
          };
        }
        return { data: { default_branch: "main" } };
      }
    });

    const result = await fetchRepoBranches({
      repoOwner: "octocat",
      repoName: "hello-world",
      accessToken: "gho_branch_token"
    });

    assert.equal(result.defaultBranch, "main");
    assert.deepEqual(result.branches, [
      { name: "main", protected: true },
      { name: "release", protected: false }
    ]);
    assert.equal(requestedUrls.length, 2);
    assert.equal(requestedUrls[0].auth, "Bearer gho_branch_token");

    await assert.rejects(
      () => fetchRepoBranches({ repoOwner: "../bad", repoName: "repo", accessToken: "gho_x" }),
      /invalid repository coordinates/i
    );
    await assert.rejects(
      () => fetchRepoBranches({ repoOwner: "octocat", repoName: "repo", accessToken: "" }),
      /missing github access token/i
    );
  });

  test("registerProjectWebhook creates GitHub webhook, decrypts secret, and persists encrypted token", async () => {
    let postedPayload = null;
    let updatedCall = null;

    setGithubApiClient({
      async post(url, payload, opts) {
        postedPayload = { url, payload, opts };
        return { data: { id: 777 } };
      }
    });

    const fakeClient = {
      project: {
        update: async (args) => {
          updatedCall = args;
          return { id: args.where.id, ...args.data };
        }
      }
    };

    const result = await registerProjectWebhook({
      project: {
        id: "proj_reg_1",
        repoOwner: "octocat",
        repoName: "web-app",
        webhookSecret: encryptSecret("plain_hook_secret_123")
      },
      accessToken: "gho_plain_token",
      baseUrl: "https://hooks.previewflow.dev/",
      client: fakeClient
    });

    assert.deepEqual(result, { webhookId: "777" });
    assert.equal(postedPayload.url, "https://api.github.com/repos/octocat/web-app/hooks");
    assert.equal(postedPayload.payload.config.url, "https://hooks.previewflow.dev/webhooks/github");
    assert.equal(postedPayload.payload.config.secret, "plain_hook_secret_123");
    assert.equal(postedPayload.opts.headers.Authorization, "Bearer gho_plain_token");
    assert.equal(updatedCall.where.id, "proj_reg_1");
    assert.equal(updatedCall.data.webhookId, "777");
    assert.ok(isEncryptedSecret(updatedCall.data.accessToken));
    assert.equal(decryptSecret(updatedCall.data.accessToken), "gho_plain_token");
  });

  test("registerProjectWebhook syncs existing hook via PATCH when GitHub returns 422", async () => {
    let patchedUrl = null;
    let patchedPayload = null;

    setGithubApiClient({
      async post() {
        const err = new Error("Validation Failed");
        err.response = { status: 422, data: { message: "Hook already exists on this repository" } };
        throw err;
      },
      async get(url) {
        assert.equal(url, "https://api.github.com/repos/octocat/web-app/hooks");
        return {
          data: [
            { id: 555, config: { url: "https://hooks.previewflow.dev/webhooks/github" } }
          ]
        };
      },
      async patch(url, payload) {
        patchedUrl = url;
        patchedPayload = payload;
        return { data: { id: 555 } };
      }
    });

    const result = await registerProjectWebhook({
      project: {
        id: "proj_sync_1",
        repoOwner: "octocat",
        repoName: "web-app",
        webhookId: "555",
        webhookSecret: encryptSecret("synced_secret")
      },
      accessToken: "gho_sync_token",
      baseUrl: "https://hooks.previewflow.dev",
      client: { project: { update: async () => ({}) } }
    });

    assert.deepEqual(result, { webhookId: "555" });
    assert.equal(patchedUrl, "https://api.github.com/repos/octocat/web-app/hooks/555");
    assert.equal(patchedPayload.config.secret, "synced_secret");
  });

  test("unregisterProjectWebhook handles deletion, 404 already-gone, missing args, and API errors", async () => {
    assert.equal(
      await unregisterProjectWebhook({
        project: { id: "p1", repoOwner: "octocat", repoName: "app", webhookId: null },
        accessToken: "gho_tok"
      }),
      false
    );

    const deletedUrls = [];
    setGithubApiClient({
      async delete(url) {
        deletedUrls.push(url);
        if (url.endsWith("/hooks/404")) {
          const err = new Error("Not Found");
          err.response = { status: 404 };
          throw err;
        }
        if (url.endsWith("/hooks/500")) {
          const err = new Error("Server Error");
          err.response = { status: 500 };
          throw err;
        }
        return { status: 204 };
      }
    });

    assert.equal(
      await unregisterProjectWebhook({
        project: { id: "p1", repoOwner: "octocat", repoName: "app", webhookId: "101" },
        accessToken: "gho_tok"
      }),
      true
    );
    assert.equal(
      await unregisterProjectWebhook({
        project: { id: "p1", repoOwner: "octocat", repoName: "app", webhookId: "404" },
        accessToken: "gho_tok"
      }),
      true
    );
    assert.equal(
      await unregisterProjectWebhook({
        project: { id: "p1", repoOwner: "octocat", repoName: "app", webhookId: "500" },
        accessToken: "gho_tok"
      }),
      false
    );
    assert.equal(deletedUrls.length, 3);
  });

  test("handleCreateWebhook preserves error codes, token encryption, and audit events", async () => {
    const audits = [];
    prisma.auditLog.create = async ({ data }) => {
      audits.push(data);
      return { id: `aud_${audits.length}`, ...data };
    };

    // 400 missing_project_id
    const resMissingId = createMockJsonRes();
    await handleCreateWebhook(
      { body: {}, auth: { user: { id: "u1", tier: "PRO" }, accessToken: "gho_u1" } },
      resMissingId
    );
    assert.equal(resMissingId.statusCode, 400);
    assert.equal(resMissingId.body.error, "missing_project_id");

    // 404 project_not_found
    prisma.project.findUnique = async () => null;
    const resNotFound = createMockJsonRes();
    await handleCreateWebhook(
      { body: { projectId: "proj_missing" }, auth: { user: { id: "u1", tier: "PRO" }, accessToken: "gho_u1" } },
      resNotFound
    );
    assert.equal(resNotFound.statusCode, 404);
    assert.equal(resNotFound.body.error, "project_not_found");

    // 400 invalid_repo_identifier
    prisma.project.findUnique = async () => ({
      id: "proj_bad_repo",
      userId: "u1",
      repoOwner: "../evil",
      repoName: "app"
    });
    const resInvalidRepo = createMockJsonRes();
    await handleCreateWebhook(
      { body: { projectId: "proj_bad_repo" }, auth: { user: { id: "u1", tier: "PRO" }, accessToken: "gho_u1" } },
      resInvalidRepo
    );
    assert.equal(resInvalidRepo.statusCode, 400);
    assert.equal(resInvalidRepo.body.error, "invalid_repo_identifier");

    // 400 missing_github_token
    prisma.project.findUnique = async () => ({
      id: "proj_no_tok",
      userId: "u1",
      repoOwner: "octocat",
      repoName: "app",
      accessToken: null
    });
    const resNoToken = createMockJsonRes();
    await handleCreateWebhook(
      { body: { projectId: "proj_no_tok" }, auth: { user: { id: "u1", tier: "PRO" } } },
      resNoToken
    );
    assert.equal(resNoToken.statusCode, 400);
    assert.equal(resNoToken.body.error, "missing_github_token");

    // 500 missing_webhook_base_url
    delete process.env.PUBLIC_WEBHOOK_URL;
    delete process.env.APP_BASE_URL;
    const resNoBase = createMockJsonRes();
    await handleCreateWebhook(
      { body: { projectId: "proj_no_tok" }, auth: { user: { id: "u1", tier: "PRO" }, accessToken: "gho_u1" } },
      resNoBase
    );
    assert.equal(resNoBase.statusCode, 500);
    assert.equal(resNoBase.body.error, "missing_webhook_base_url");

    // 200 success with decrypted webhookSecret & encrypted accessToken + WEBHOOK_CREATED audit
    process.env.PUBLIC_WEBHOOK_URL = "https://preview.example.com";
    let updatedPayload = null;
    prisma.project.findUnique = async () => ({
      id: "proj_ok",
      userId: "u1",
      repoOwner: "octocat",
      repoName: "app",
      webhookSecret: encryptSecret("wh_sec_ok"),
      accessToken: encryptSecret("gho_project_secret")
    });
    prisma.project.update = async (args) => {
      updatedPayload = args;
      return { id: "proj_ok", ...args.data };
    };
    setGithubApiClient({
      async post(_url, payload, opts) {
        assert.equal(payload.config.secret, "wh_sec_ok");
        assert.equal(opts.headers.Authorization, "Bearer gho_project_secret");
        return { data: { id: 901 } };
      }
    });

    const resOk = createMockJsonRes();
    await handleCreateWebhook(
      { body: { projectId: "proj_ok" }, auth: { user: { id: "u1", tier: "PRO" }, accessToken: "gho_fallback" } },
      resOk
    );
    assert.equal(resOk.statusCode, 200);
    assert.deepEqual(resOk.body, { ok: true, webhookId: "901" });
    assert.equal(updatedPayload.data.webhookId, "901");
    assert.equal(decryptSecret(updatedPayload.data.accessToken), "gho_project_secret");
    assert.equal(audits[0].action, "WEBHOOK_CREATED");
    assert.equal(audits[0].status, "SUCCESS");

    // 500 webhook_creation_failed + WEBHOOK_CREATE_FAILED audit
    setGithubApiClient({
      async post() {
        const err = new Error("Bad credentials");
        err.response = { status: 401, data: { message: "Bad credentials" } };
        throw err;
      }
    });
    const resFail = createMockJsonRes();
    await handleCreateWebhook(
      { body: { projectId: "proj_ok" }, auth: { user: { id: "u1", tier: "PRO" } } },
      resFail
    );
    assert.equal(resFail.statusCode, 500);
    assert.equal(resFail.body.error, "webhook_creation_failed");
    assert.equal(audits[1].action, "WEBHOOK_CREATE_FAILED");
    assert.equal(audits[1].status, "FAILURE");
  });
});

function createMockApiReq({
  params = {},
  query = {},
  body = {},
  userId = "user_owner_1",
  tier = "PRO",
  accessToken = "gho_user_session_tok"
} = {}) {
  const user = { id: userId, tier };
  return {
    params,
    query,
    body,
    ip: "127.0.0.1",
    requestId: "req_test_1",
    auth: {
      user,
      userId,
      tier,
      accessToken
    }
  };
}

function makeSampleProject(overrides = {}) {
  return {
    id: "proj_pm_1",
    userId: "user_owner_1",
    repoOwner: "octocat",
    repoName: "hello-world",
    name: "Hello Portal",
    framework: "nextjs",
    defaultBranch: "main",
    allowedBranches: [],
    isArchived: false,
    archivedAt: null,
    webhookSecret: encryptSecret("wh_sec_super_secret"),
    accessToken: encryptSecret("gho_proj_secret_tok"),
    webhookId: "hook_42",
    allowForkBuilds: false,
    previews: [
      { id: "prev_live", projectId: "proj_pm_1", prNumber: 12, status: "live", url: "http://pr-12.local" },
      { id: "prev_del", projectId: "proj_pm_1", prNumber: 11, status: "deleted", url: null }
    ],
    ...overrides
  };
}

describe("Project Management Handler Verification (Non-Socket)", () => {
  let prismaRestore;
  let audits;
  let origPublicWebhookUrl;
  let origAppBaseUrl;

  beforeEach(() => {
    origPublicWebhookUrl = process.env.PUBLIC_WEBHOOK_URL;
    origAppBaseUrl = process.env.APP_BASE_URL;
    audits = [];
    const { restore } = mockPrisma({
      auditLog: {
        create: async ({ data }) => {
          audits.push(data);
          return { id: `aud_${audits.length}`, ...data };
        }
      }
    });
    prismaRestore = restore;
  });

  afterEach(() => {
    resetGithubApiClient();
    resetProjectBuildTrigger();
    resetProjectPreviewCloser();
    if (prismaRestore) prismaRestore();
    if (origPublicWebhookUrl === undefined) delete process.env.PUBLIC_WEBHOOK_URL;
    else process.env.PUBLIC_WEBHOOK_URL = origPublicWebhookUrl;
    if (origAppBaseUrl === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = origAppBaseUrl;
  });

  test("handleGetProject enforces ownership 403/404 and returns safe DTO without raw envVars", async () => {
    prisma.project.findUnique = async () => null;
    const resMissing = createMockJsonRes();
    await handleGetProject(createMockApiReq({ params: { id: "proj_missing" } }), resMissing);
    assert.equal(resMissing.statusCode, 404);

    const projectWithLeakTrap = makeSampleProject({
      envVars: [{ id: "ev_leak", key: "SECRET", encryptedValue: "enc:v1:leak" }]
    });
    prisma.project.findUnique = async ({ include }) => {
      assert.equal(include?.envVars, undefined);
      return projectWithLeakTrap;
    };

    const resForbidden = createMockJsonRes();
    await handleGetProject(
      createMockApiReq({ params: { id: "proj_pm_1" }, userId: "user_intruder" }),
      resForbidden
    );
    assert.equal(resForbidden.statusCode, 403);

    prisma.projectEnvVar.count = async ({ where }) => {
      assert.deepEqual(where, { projectId: "proj_pm_1" });
      return 3;
    };

    const resOk = createMockJsonRes();
    await handleGetProject(createMockApiReq({ params: { id: "proj_pm_1" } }), resOk);
    assert.equal(resOk.statusCode, 200);
    assert.equal(resOk.body.project.id, "proj_pm_1");
    assert.equal(resOk.body.project.webhookSecret, undefined);
    assert.equal(resOk.body.project.accessToken, undefined);
    assert.equal(resOk.body.project.envVars, undefined);
    assert.equal(resOk.body.previews.length, 2);
    assert.equal(resOk.body.envVarCount, 3);
  });

  test("handlePatchProject validates framework/branch and updates settings with PROJECT_UPDATED audit", async () => {
    const project = makeSampleProject();
    prisma.project.findUnique = async () => project;

    const resBadFw = createMockJsonRes();
    await handlePatchProject(
      createMockApiReq({ params: { id: project.id }, body: { framework: "rails" } }),
      resBadFw
    );
    assert.equal(resBadFw.statusCode, 400);
    assert.equal(resBadFw.body.error, "invalid_framework");

    const resBadBranch = createMockJsonRes();
    await handlePatchProject(
      createMockApiReq({ params: { id: project.id }, body: { defaultBranch: "feat/../bad" } }),
      resBadBranch
    );
    assert.equal(resBadBranch.statusCode, 400);
    assert.equal(resBadBranch.body.error, "invalid_branch_name");

    let capturedUpdate = null;
    prisma.project.update = async (args) => {
      capturedUpdate = args;
      return { ...project, ...args.data };
    };

    const resOk = createMockJsonRes();
    await handlePatchProject(
      createMockApiReq({
        params: { id: project.id },
        body: {
          name: "  Core Billing App  ",
          framework: "VITE",
          defaultBranch: "develop",
          allowedBranches: ["main", "develop", "main", "bad/../x"],
          allowForkBuilds: true
        }
      }),
      resOk
    );

    assert.equal(resOk.statusCode, 200);
    assert.equal(capturedUpdate.data.name, "Core Billing App");
    assert.equal(capturedUpdate.data.framework, "vite");
    assert.equal(capturedUpdate.data.defaultBranch, "develop");
    assert.deepEqual(capturedUpdate.data.allowedBranches, ["main", "develop"]);
    assert.equal(capturedUpdate.data.allowForkBuilds, true);
    assert.equal(resOk.body.project.name, "Core Billing App");
    assert.equal(resOk.body.project.webhookSecret, undefined);
    assert.equal(audits[0].action, "PROJECT_UPDATED");

    // Allows clearing framework with empty string / null
    const resClearFw = createMockJsonRes();
    await handlePatchProject(
      createMockApiReq({ params: { id: project.id }, body: { framework: "" } }),
      resClearFw
    );
    assert.equal(resClearFw.statusCode, 200);
    assert.equal(capturedUpdate.data.framework, null);
  });

  test("handleArchiveProject closes active previews and handleUnarchiveProject enforces repo quota", async () => {
    const project = makeSampleProject();
    prisma.project.findUnique = async () => project;

    const closedIds = [];
    setProjectPreviewCloser(async ({ previewId }) => {
      closedIds.push(previewId);
    });
    prisma.project.update = async ({ data }) => ({ ...project, ...data });

    const resArch = createMockJsonRes();
    await handleArchiveProject(createMockApiReq({ params: { id: project.id } }), resArch);
    assert.equal(resArch.statusCode, 200);
    assert.deepEqual(closedIds, ["prev_live"]);
    assert.equal(resArch.body.closedPreviewsCount, 1);
    assert.equal(resArch.body.project.isArchived, true);
    assert.ok(resArch.body.project.archivedAt);
    assert.equal(audits[0].action, "PROJECT_ARCHIVED");

    // Unarchive when already active returns immediately
    prisma.project.findUnique = async () => makeSampleProject({ isArchived: false });
    const resAlreadyActive = createMockJsonRes();
    await handleUnarchiveProject(
      createMockApiReq({ params: { id: project.id }, tier: "FREE" }),
      resAlreadyActive
    );
    assert.equal(resAlreadyActive.statusCode, 200);
    assert.equal(resAlreadyActive.body.project.isArchived, false);

    // Unarchive when archived & FREE user already has 1 active project -> 429
    prisma.project.findUnique = async () => makeSampleProject({ isArchived: true });
    prisma.project.count = async () => 1;
    const resQuota = createMockJsonRes();
    await handleUnarchiveProject(
      createMockApiReq({ params: { id: project.id }, tier: "FREE" }),
      resQuota
    );
    assert.equal(resQuota.statusCode, 429);
    assert.equal(resQuota.body.code, "REPO_QUOTA_EXCEEDED");

    // Unarchive when under quota -> 200 + PROJECT_UNARCHIVED
    prisma.project.count = async () => 0;
    const resUnarch = createMockJsonRes();
    await handleUnarchiveProject(
      createMockApiReq({ params: { id: project.id }, tier: "FREE" }),
      resUnarch
    );
    assert.equal(resUnarch.statusCode, 200);
    assert.equal(resUnarch.body.project.isArchived, false);
    assert.equal(resUnarch.body.project.archivedAt, null);
    assert.equal(audits.at(-1).action, "PROJECT_UNARCHIVED");
  });

  test("handleDeleteProject validates confirmation, closes previews, unregisters webhook, and deletes project", async () => {
    const project = makeSampleProject();
    prisma.project.findUnique = async () => project;

    const resMismatch = createMockJsonRes();
    await handleDeleteProject(
      createMockApiReq({ params: { id: project.id }, body: { confirmRepo: "wrong-repo" } }),
      resMismatch
    );
    assert.equal(resMismatch.statusCode, 400);
    assert.equal(resMismatch.body.error, "confirmation_mismatch");

    const closedIds = [];
    const deletedHooks = [];
    let deletedProjectId = null;

    setProjectPreviewCloser(async ({ previewId }) => closedIds.push(previewId));
    setGithubApiClient({
      async delete(url) {
        deletedHooks.push(url);
        return { status: 204 };
      }
    });
    prisma.project.delete = async ({ where }) => {
      deletedProjectId = where.id;
      return project;
    };

    const resOk = createMockJsonRes();
    await handleDeleteProject(
      createMockApiReq({ params: { id: project.id }, body: { confirmRepo: "octocat/hello-world" } }),
      resOk
    );
    assert.equal(resOk.statusCode, 200);
    assert.deepEqual(resOk.body, { ok: true });
    assert.deepEqual(closedIds, ["prev_live"]);
    assert.equal(deletedHooks.length, 1);
    assert.equal(deletedProjectId, project.id);
    assert.equal(audits[0].action, "PROJECT_DELETED");
  });

  test("env handlers validate keys/values, encrypt, mask, isolate projects, reveal, and delete without logging secrets", async () => {
    const project = makeSampleProject();
    prisma.project.findUnique = async () => project;

    // Reserved key PORT rejected
    const resReserved = createMockJsonRes();
    await handleUpsertProjectEnv(
      createMockApiReq({ params: { id: project.id }, body: { key: "PORT", value: "3000" } }),
      resReserved
    );
    assert.equal(resReserved.statusCode, 400);

    // Oversized value rejected
    const resOversized = createMockJsonRes();
    await handleUpsertProjectEnv(
      createMockApiReq({ params: { id: project.id }, body: { key: "BIG_VAR", value: "a".repeat(16385) } }),
      resOversized
    );
    assert.equal(resOversized.statusCode, 400);

    // Create new secret env var (201)
    let storedRow = null;
    prisma.projectEnvVar.findFirst = async () => null;
    prisma.projectEnvVar.create = async ({ data }) => {
      storedRow = { id: "env_1", createdAt: new Date(), updatedAt: new Date(), ...data };
      return storedRow;
    };

    const resCreate = createMockJsonRes();
    await handleUpsertProjectEnv(
      createMockApiReq({
        params: { id: project.id },
        body: { key: "stripe_key", value: "sk_live_secret_9876", isSecret: true, exposeAtBuild: false }
      }),
      resCreate
    );
    assert.equal(resCreate.statusCode, 201);
    assert.equal(resCreate.body.created, true);
    assert.equal(resCreate.body.envVar.key, "STRIPE_KEY");
    assert.equal(resCreate.body.envVar.value, null);
    assert.equal(resCreate.body.envVar.maskedValue, "••••••••9876");
    assert.ok(isEncryptedSecret(storedRow.encryptedValue));
    assert.equal(audits[0].action, "PROJECT_ENV_UPSERTED");
    assert.equal(JSON.stringify(audits[0]).includes("sk_live_secret_9876"), false);

    // Upsert existing env var (200)
    prisma.projectEnvVar.findFirst = async () => storedRow;
    prisma.projectEnvVar.update = async ({ data }) => {
      storedRow = { ...storedRow, ...data, updatedAt: new Date() };
      return storedRow;
    };
    const resUpsert = createMockJsonRes();
    await handleUpsertProjectEnv(
      createMockApiReq({
        params: { id: project.id },
        body: { key: "STRIPE_KEY", value: "sk_live_secret_4321", isSecret: true, exposeAtBuild: true }
      }),
      resUpsert
    );
    assert.equal(resUpsert.statusCode, 200);
    assert.equal(resUpsert.body.created, false);
    assert.equal(resUpsert.body.envVar.maskedValue, "••••••••4321");
    assert.equal(resUpsert.body.envVar.exposeAtBuild, true);

    // List ordered ASC & masked
    prisma.projectEnvVar.findMany = async () => [
      storedRow,
      {
        id: "env_2",
        projectId: project.id,
        key: "APP_URL",
        encryptedValue: encryptSecret("https://app.test"),
        last4: "test",
        isSecret: false,
        exposeAtBuild: true,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ];
    const resList = createMockJsonRes();
    await handleListProjectEnv(createMockApiReq({ params: { id: project.id } }), resList);
    assert.equal(resList.statusCode, 200);
    assert.deepEqual(resList.body.envVars.map((e) => e.key), ["APP_URL", "STRIPE_KEY"]);
    assert.equal(resList.body.envVars[0].value, "https://app.test");
    assert.equal(resList.body.envVars[1].value, null);

    // PATCH cross-project isolation -> 404
    prisma.projectEnvVar.findUnique = async () => ({ ...storedRow, projectId: "other_proj" });
    const resCrossPatch = createMockJsonRes();
    await handleUpdateProjectEnv(
      createMockApiReq({ params: { id: project.id, envId: "env_1" }, body: { isSecret: false } }),
      resCrossPatch
    );
    assert.equal(resCrossPatch.statusCode, 404);

    // PATCH with empty value leaves encryptedValue intact and updates flags
    prisma.projectEnvVar.findUnique = async () => storedRow;
    const prevCipher = storedRow.encryptedValue;
    const resPatchFlags = createMockJsonRes();
    await handleUpdateProjectEnv(
      createMockApiReq({
        params: { id: project.id, envId: "env_1" },
        body: { value: "", exposeAtBuild: false }
      }),
      resPatchFlags
    );
    assert.equal(resPatchFlags.statusCode, 200);
    assert.equal(storedRow.encryptedValue, prevCipher);
    assert.equal(resPatchFlags.body.envVar.exposeAtBuild, false);

    // POST reveal decrypts value and emits PROJECT_ENV_REVEALED without secret in audit
    const resReveal = createMockJsonRes();
    await handleRevealProjectEnv(
      createMockApiReq({ params: { id: project.id, envId: "env_1" } }),
      resReveal
    );
    assert.equal(resReveal.statusCode, 200);
    assert.deepEqual(resReveal.body, { id: "env_1", key: "STRIPE_KEY", value: "sk_live_secret_4321" });
    assert.equal(audits.at(-1).action, "PROJECT_ENV_REVEALED");
    assert.equal(JSON.stringify(audits.at(-1)).includes("sk_live_secret_4321"), false);

    // DELETE removes env var and emits PROJECT_ENV_DELETED
    let deletedEnvId = null;
    prisma.projectEnvVar.delete = async ({ where }) => {
      deletedEnvId = where.id;
      return storedRow;
    };
    const resDel = createMockJsonRes();
    await handleDeleteProjectEnv(
      createMockApiReq({ params: { id: project.id, envId: "env_1" } }),
      resDel
    );
    assert.equal(resDel.statusCode, 200);
    assert.deepEqual(resDel.body, { ok: true });
    assert.equal(deletedEnvId, "env_1");
    assert.equal(audits.at(-1).action, "PROJECT_ENV_DELETED");
  });

  test("GitHub branches & webhook sync/delete handlers handle graceful fallback, tier gating, and mocks", async () => {
    // Missing token -> graceful fallback
    prisma.project.findUnique = async () => makeSampleProject({ accessToken: null });
    const resNoTok = createMockJsonRes();
    await handleGetGithubBranches(
      createMockApiReq({ params: { id: "proj_pm_1" }, accessToken: null }),
      resNoTok
    );
    assert.equal(resNoTok.statusCode, 200);
    assert.equal(resNoTok.body.githubSynced, false);
    assert.deepEqual(resNoTok.body.branches, []);
    assert.ok(resNoTok.body.warning);

    // Synced GitHub branches
    prisma.project.findUnique = async () => makeSampleProject();
    setGithubApiClient({
      async get(url) {
        if (url.endsWith("/branches?per_page=100")) {
          return { data: [{ name: "main", protected: true }, { name: "staging", protected: false }] };
        }
        return { data: { default_branch: "main" } };
      }
    });
    const resBranches = createMockJsonRes();
    await handleGetGithubBranches(createMockApiReq({ params: { id: "proj_pm_1" } }), resBranches);
    assert.equal(resBranches.statusCode, 200);
    assert.equal(resBranches.body.githubSynced, true);
    assert.equal(resBranches.body.defaultBranch, "main");
    assert.equal(resBranches.body.branches.length, 2);

    // Sync webhook: FREE tier -> 403 webhook_not_allowed
    const resFreeSync = createMockJsonRes();
    await handleSyncProjectWebhook(
      createMockApiReq({ params: { id: "proj_pm_1" }, tier: "FREE" }),
      resFreeSync
    );
    assert.equal(resFreeSync.statusCode, 403);
    assert.equal(resFreeSync.body.error, "webhook_not_allowed");

    // Sync webhook: missing baseUrl -> 500 missing_webhook_base_url
    delete process.env.PUBLIC_WEBHOOK_URL;
    delete process.env.APP_BASE_URL;
    const resNoBase = createMockJsonRes();
    await handleSyncProjectWebhook(
      createMockApiReq({ params: { id: "proj_pm_1" }, tier: "PRO" }),
      resNoBase
    );
    assert.equal(resNoBase.statusCode, 500);
    assert.equal(resNoBase.body.error, "missing_webhook_base_url");

    // Sync webhook: PRO tier success
    process.env.PUBLIC_WEBHOOK_URL = "https://hooks.previewflow.dev";
    setGithubApiClient({
      async post() {
        return { data: { id: 888 } };
      },
      async delete() {
        return { status: 204 };
      }
    });
    prisma.project.update = async ({ data }) => makeSampleProject(data);
    const resSyncOk = createMockJsonRes();
    await handleSyncProjectWebhook(
      createMockApiReq({ params: { id: "proj_pm_1" }, tier: "PRO" }),
      resSyncOk
    );
    assert.equal(resSyncOk.statusCode, 200);
    assert.equal(resSyncOk.body.ok, true);
    assert.equal(resSyncOk.body.webhookId, "888");
    assert.equal(resSyncOk.body.project.hasWebhook, true);
    assert.equal(audits[0].action, "WEBHOOK_CREATED");

    // Delete webhook
    const resDelHook = createMockJsonRes();
    await handleDeleteProjectWebhook(createMockApiReq({ params: { id: "proj_pm_1" } }), resDelHook);
    assert.equal(resDelHook.statusCode, 200);
    assert.equal(resDelHook.body.ok, true);
    assert.equal(resDelHook.body.project.hasWebhook, false);
    assert.equal(audits.at(-1).action, "WEBHOOK_DELETED");
  });

  test("handleGetProjectBuilds filters/paginates and handleRedeployProjectBuild enforces archive/quota and pins commit", async () => {
    const activeProject = makeSampleProject({ isArchived: false });
    prisma.project.findUnique = async () => activeProject;

    const sampleBuilds = [
      {
        id: "bld_3",
        previewId: "prev_12",
        buildNumber: 3,
        commitSha: "aaa11112222",
        commitMessage: "Fix auth redirect",
        branch: "fix/auth",
        source: "WEBHOOK_SYNC",
        status: "FAILED",
        queuedAt: new Date("2026-11-28T10:00:00Z"),
        startedAt: new Date("2026-11-28T10:00:05Z"),
        failedAt: new Date("2026-11-28T10:00:20Z"),
        errorMessage: "Build exit 1",
        preview: { id: "prev_12", prNumber: 12, url: "http://pr-12.local", status: "error" }
      },
      {
        id: "bld_2",
        previewId: "prev_12",
        buildNumber: 2,
        commitSha: "bbb22223333",
        commitMessage: "Add billing banner",
        branch: "feat/billing",
        source: "WEBHOOK_OPEN",
        status: "COMPLETED",
        queuedAt: new Date("2026-11-28T09:00:00Z"),
        startedAt: new Date("2026-11-28T09:00:02Z"),
        completedAt: new Date("2026-11-28T09:00:12Z"),
        preview: { id: "prev_12", prNumber: 12, url: "http://pr-12.local", status: "live" }
      },
      {
        id: "bld_1",
        previewId: "prev_10",
        buildNumber: 1,
        commitSha: "ccc33334444",
        commitMessage: "Initial setup",
        branch: "feat/billing",
        source: "MANUAL_REBUILD",
        status: "COMPLETED",
        queuedAt: new Date("2026-11-28T08:00:00Z"),
        preview: { id: "prev_10", prNumber: 10, url: null, status: "deleted" }
      }
    ];
    prisma.build.findMany = async () => sampleBuilds;

    const resBuilds = createMockJsonRes();
    await handleGetProjectBuilds(
      createMockApiReq({
        params: { id: activeProject.id },
        query: { q: "billing", status: "COMPLETED", branch: "feat/billing", prNumber: "12", limit: "1", offset: "0" }
      }),
      resBuilds
    );
    assert.equal(resBuilds.statusCode, 200);
    assert.equal(resBuilds.body.total, 1);
    assert.equal(resBuilds.body.builds.length, 1);
    assert.equal(resBuilds.body.builds[0].id, "bld_2");
    assert.deepEqual(resBuilds.body.branches, ["feat/billing", "fix/auth"]);
    assert.equal(resBuilds.body.stats.total, 3);
    assert.equal(resBuilds.body.stats.completed, 2);
    assert.equal(resBuilds.body.stats.failed, 1);

    // Redeploy rejected 409 when archived
    prisma.project.findUnique = async () => makeSampleProject({ isArchived: true });
    const resArchived = createMockJsonRes();
    await handleRedeployProjectBuild(
      createMockApiReq({ params: { id: activeProject.id, buildId: "bld_2" } }),
      resArchived
    );
    assert.equal(resArchived.statusCode, 409);
    assert.equal(resArchived.body.error, "project_archived");

    // Redeploy rejected 404 when build belongs to another project
    prisma.project.findUnique = async () => activeProject;
    prisma.build.findUnique = async () => ({
      id: "bld_other",
      previewId: "prev_other",
      commitSha: "deadbeef",
      branch: "main",
      preview: { id: "prev_other", projectId: "other_project", prNumber: 9, status: "live" }
    });
    const resWrongProj = createMockJsonRes();
    await handleRedeployProjectBuild(
      createMockApiReq({ params: { id: activeProject.id, buildId: "bld_other" } }),
      resWrongProj
    );
    assert.equal(resWrongProj.statusCode, 404);

    // Redeploy rejected 429 on quota limit
    prisma.build.findUnique = async () => ({
      id: "bld_2",
      previewId: "prev_12",
      commitSha: "bbb22223333",
      branch: "feat/billing",
      preview: { id: "prev_12", projectId: activeProject.id, prNumber: 12, status: "live" }
    });
    prisma.preview.count = async () => 1;
    const resQuota = createMockJsonRes();
    await handleRedeployProjectBuild(
      createMockApiReq({ params: { id: activeProject.id, buildId: "bld_2" }, tier: "FREE" }),
      resQuota
    );
    assert.equal(resQuota.statusCode, 429);

    // Redeploy succeeds 202 and pins commitSha, branch, prNumber, source, commitMessage
    prisma.preview.count = async () => 0;
    prisma.build.findMany = async () => [];
    let triggerPayload = null;
    setProjectBuildTrigger(async (args) => {
      triggerPayload = args;
      return {
        preview: { id: "prev_12" },
        build: { id: "bld_new_9", buildNumber: 9 }
      };
    });

    const resRedeploy = createMockJsonRes();
    await handleRedeployProjectBuild(
      createMockApiReq({ params: { id: activeProject.id, buildId: "bld_2" }, tier: "PRO" }),
      resRedeploy
    );
    assert.equal(resRedeploy.statusCode, 202);
    assert.deepEqual(resRedeploy.body, {
      ok: true,
      previewId: "prev_12",
      buildId: "bld_new_9",
      buildNumber: 9,
      commitSha: "bbb22223333"
    });
    assert.equal(triggerPayload.commitSha, "bbb22223333");
    assert.equal(triggerPayload.branch, "feat/billing");
    assert.equal(triggerPayload.prNumber, 12);
    assert.equal(triggerPayload.source, "MANUAL_REBUILD");
    assert.equal(triggerPayload.commitMessage, "Redeploy bbb2222");
    assert.equal(audits.at(-1).action, "BUILD_COMMIT_REDEPLOYED");
  });
});

describe("Project Management REST APIs (Supertest HTTP)", () => {
  let prismaRestore;
  let origPublicWebhookUrl;
  let origAppBaseUrl;

  const ownerId = "user_pm_owner";
  const intruderId = "user_pm_intruder";
  const ownerProToken = generateTestToken({ userId: ownerId, tier: "PRO", accessToken: "gho_owner_jwt" });
  const ownerFreeToken = generateTestToken({ userId: ownerId, tier: "FREE", accessToken: "gho_owner_jwt" });
  const intruderToken = generateTestToken({ userId: intruderId, tier: "PRO", accessToken: "gho_other_jwt" });

  beforeEach(() => {
    origPublicWebhookUrl = process.env.PUBLIC_WEBHOOK_URL;
    origAppBaseUrl = process.env.APP_BASE_URL;
    const { restore } = mockPrisma({
      user: {
        findUnique: async ({ where }) => ({
          id: where.id,
          tier: where.id === ownerId ? "PRO" : "FREE",
          username: "pmtester"
        })
      },
      auditLog: {
        create: async ({ data }) => ({ id: "aud_http_1", ...data })
      }
    });
    prismaRestore = restore;
  });

  afterEach(() => {
    resetGithubApiClient();
    resetProjectBuildTrigger();
    resetProjectPreviewCloser();
    if (prismaRestore) prismaRestore();
    if (origPublicWebhookUrl === undefined) delete process.env.PUBLIC_WEBHOOK_URL;
    else process.env.PUBLIC_WEBHOOK_URL = origPublicWebhookUrl;
    if (origAppBaseUrl === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = origAppBaseUrl;
  });

  test("GET /api/projects continues working via projectDashboard and GET /api/projects/:id enforces auth/ownership", async () => {
    const unauth = await request(app).get("/api/projects/proj_http_1");
    assert.equal(unauth.status, 401);

    const project = makeSampleProject({ id: "proj_http_1", userId: ownerId });
    prisma.project.findMany = async () => [project];
    const listRes = await request(app)
      .get("/api/projects")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(listRes.status, 200);
    assert.ok(Array.isArray(listRes.body));
    assert.equal(listRes.body[0].id, "proj_http_1");
    assert.equal(listRes.body[0].webhookSecret, undefined);

    prisma.project.findUnique = async () => project;
    prisma.projectEnvVar.count = async () => 2;

    const forbidden = await request(app)
      .get("/api/projects/proj_http_1")
      .set("Authorization", `Bearer ${intruderToken}`);
    assert.equal(forbidden.status, 403);

    const ok = await request(app)
      .get("/api/projects/proj_http_1")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.project.id, "proj_http_1");
    assert.equal(ok.body.project.webhookSecret, undefined);
    assert.equal(ok.body.project.accessToken, undefined);
    assert.equal(ok.body.previews.length, 2);
    assert.equal(ok.body.envVarCount, 2);
  });

  test("PATCH /api/projects/:id updates name, framework, defaultBranch, allowedBranches, and allowForkBuilds", async () => {
    const project = makeSampleProject({ id: "proj_http_2", userId: ownerId });
    prisma.project.findUnique = async () => project;
    prisma.project.update = async ({ data }) => ({ ...project, ...data });

    const forbidden = await request(app)
      .patch("/api/projects/proj_http_2")
      .set("Authorization", `Bearer ${intruderToken}`)
      .send({ name: "Hacked" });
    assert.equal(forbidden.status, 403);

    const badFw = await request(app)
      .patch("/api/projects/proj_http_2")
      .set("Authorization", `Bearer ${ownerProToken}`)
      .send({ framework: "django" });
    assert.equal(badFw.status, 400);
    assert.equal(badFw.body.error, "invalid_framework");

    const ok = await request(app)
      .patch("/api/projects/proj_http_2")
      .set("Authorization", `Bearer ${ownerProToken}`)
      .send({
        name: "Renamed Portal",
        framework: "vite",
        defaultBranch: "release",
        allowedBranches: ["main", "release"],
        allowForkBuilds: true
      });

    assert.equal(ok.status, 200);
    assert.equal(ok.body.project.name, "Renamed Portal");
    assert.equal(ok.body.project.framework, "vite");
    assert.equal(ok.body.project.defaultBranch, "release");
    assert.deepEqual(ok.body.project.allowedBranches, ["main", "release"]);
    assert.equal(ok.body.project.allowForkBuilds, true);
  });

  test("POST /api/projects/:id/archive & /unarchive manage lifecycle and repo quota", async () => {
    const project = makeSampleProject({ id: "proj_http_3", userId: ownerId });
    prisma.project.findUnique = async () => project;
    prisma.project.update = async ({ data }) => ({ ...project, ...data });

    const closed = [];
    setProjectPreviewCloser(async ({ previewId }) => closed.push(previewId));

    const archRes = await request(app)
      .post("/api/projects/proj_http_3/archive")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(archRes.status, 200);
    assert.equal(archRes.body.closedPreviewsCount, 1);
    assert.deepEqual(closed, ["prev_live"]);
    assert.equal(archRes.body.project.isArchived, true);

    // Simulate FREE user at repo quota limit trying to unarchive
    prisma.user.findUnique = async ({ where }) => ({ id: where.id, tier: "FREE" });
    prisma.project.findUnique = async () => makeSampleProject({ id: "proj_http_3", userId: ownerId, isArchived: true });
    prisma.project.count = async () => 1;

    const quotaRes = await request(app)
      .post("/api/projects/proj_http_3/unarchive")
      .set("Authorization", `Bearer ${ownerFreeToken}`);
    assert.equal(quotaRes.status, 429);
    assert.equal(quotaRes.body.code, "REPO_QUOTA_EXCEEDED");

    prisma.project.count = async () => 0;
    const unarchRes = await request(app)
      .post("/api/projects/proj_http_3/unarchive")
      .set("Authorization", `Bearer ${ownerFreeToken}`);
    assert.equal(unarchRes.status, 200);
    assert.equal(unarchRes.body.project.isArchived, false);
  });

  test("DELETE /api/projects/:id validates confirmRepo, tears down previews, unregisters webhook, and deletes project", async () => {
    const project = makeSampleProject({ id: "proj_http_4", userId: ownerId });
    prisma.project.findUnique = async () => project;

    const mismatch = await request(app)
      .delete("/api/projects/proj_http_4")
      .set("Authorization", `Bearer ${ownerProToken}`)
      .send({ confirmRepo: "wrong" });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.body.error, "confirmation_mismatch");

    const closed = [];
    let deletedHook = false;
    let deletedId = null;
    setProjectPreviewCloser(async ({ previewId }) => closed.push(previewId));
    setGithubApiClient({
      async delete() {
        deletedHook = true;
        return { status: 204 };
      }
    });
    prisma.project.delete = async ({ where }) => {
      deletedId = where.id;
      return project;
    };

    const ok = await request(app)
      .delete("/api/projects/proj_http_4")
      .set("Authorization", `Bearer ${ownerProToken}`)
      .send({ confirmRepo: "hello-world" });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body, { ok: true });
    assert.deepEqual(closed, ["prev_live"]);
    assert.equal(deletedHook, true);
    assert.equal(deletedId, "proj_http_4");
  });

  test("Env var endpoints (/env, /env/:envId, /env/:envId/reveal) enforce validation, masking, reveal, and delete", async () => {
    const project = makeSampleProject({ id: "proj_http_5", userId: ownerId });
    prisma.project.findUnique = async () => project;

    const badKey = await request(app)
      .post("/api/projects/proj_http_5/env")
      .set("Authorization", `Bearer ${ownerProToken}`)
      .send({ key: "PORT", value: "8080" });
    assert.equal(badKey.status, 400);

    let envRow = null;
    prisma.projectEnvVar.findFirst = async () => null;
    prisma.projectEnvVar.create = async ({ data }) => {
      envRow = { id: "env_http_1", createdAt: new Date(), updatedAt: new Date(), ...data };
      return envRow;
    };

    const created = await request(app)
      .post("/api/projects/proj_http_5/env")
      .set("Authorization", `Bearer ${ownerProToken}`)
      .send({ key: "API_SECRET", value: "top_secret_1234", isSecret: true, exposeAtBuild: false });
    assert.equal(created.status, 201);
    assert.equal(created.body.created, true);
    assert.equal(created.body.envVar.value, null);
    assert.equal(created.body.envVar.maskedValue, "••••••••1234");

    prisma.projectEnvVar.findMany = async () => [envRow];
    const listed = await request(app)
      .get("/api/projects/proj_http_5/env")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(listed.status, 200);
    assert.equal(listed.body.envVars.length, 1);
    assert.equal(listed.body.envVars[0].value, null);

    prisma.projectEnvVar.findUnique = async () => envRow;
    prisma.projectEnvVar.update = async ({ data }) => {
      envRow = { ...envRow, ...data };
      return envRow;
    };
    const patched = await request(app)
      .patch("/api/projects/proj_http_5/env/env_http_1")
      .set("Authorization", `Bearer ${ownerProToken}`)
      .send({ exposeAtBuild: true });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.envVar.exposeAtBuild, true);

    const revealed = await request(app)
      .post("/api/projects/proj_http_5/env/env_http_1/reveal")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(revealed.status, 200);
    assert.deepEqual(revealed.body, { id: "env_http_1", key: "API_SECRET", value: "top_secret_1234" });

    prisma.projectEnvVar.delete = async () => envRow;
    const deleted = await request(app)
      .delete("/api/projects/proj_http_5/env/env_http_1")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body, { ok: true });
  });

  test("GitHub branches, webhook sync, and webhook delete endpoints use githubRepoService", async () => {
    const project = makeSampleProject({ id: "proj_http_6", userId: ownerId });
    prisma.project.findUnique = async () => project;
    prisma.project.update = async ({ data }) => ({ ...project, ...data });
    process.env.PUBLIC_WEBHOOK_URL = "https://hooks.previewflow.dev";

    setGithubApiClient({
      async get(url) {
        if (url.endsWith("/branches?per_page=100")) {
          return { data: [{ name: "main", protected: true }] };
        }
        return { data: { default_branch: "main" } };
      },
      async post() {
        return { data: { id: 999 } };
      },
      async delete() {
        return { status: 204 };
      }
    });

    const branchesRes = await request(app)
      .get("/api/projects/proj_http_6/github/branches")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(branchesRes.status, 200);
    assert.equal(branchesRes.body.githubSynced, true);
    assert.equal(branchesRes.body.branches[0].name, "main");

    const syncRes = await request(app)
      .post("/api/projects/proj_http_6/webhook/sync")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.body.webhookId, "999");

    const delRes = await request(app)
      .delete("/api/projects/proj_http_6/webhook")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.project.hasWebhook, false);
  });

  test("GET /api/projects/:id/builds & POST /api/projects/:id/builds/:buildId/redeploy work end-to-end", async () => {
    const project = makeSampleProject({ id: "proj_http_7", userId: ownerId });
    prisma.project.findUnique = async () => project;
    prisma.build.findMany = async () => [
      {
        id: "bld_hist_1",
        previewId: "prev_1",
        buildNumber: 4,
        commitSha: "abc123456789",
        commitMessage: "Deploy fix",
        branch: "feat/search",
        source: "WEBHOOK_SYNC",
        status: "COMPLETED",
        queuedAt: new Date("2026-11-28T11:00:00Z"),
        preview: { id: "prev_1", prNumber: 8, url: "http://pr-8.local", status: "live" }
      }
    ];

    const listRes = await request(app)
      .get("/api/projects/proj_http_7/builds?q=abc1234&status=COMPLETED&branch=feat/search")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.total, 1);
    assert.equal(listRes.body.builds[0].id, "bld_hist_1");

    // Archived project blocks redeploy with 409
    prisma.project.findUnique = async () => makeSampleProject({ id: "proj_http_7", userId: ownerId, isArchived: true });
    const archRedeploy = await request(app)
      .post("/api/projects/proj_http_7/builds/bld_hist_1/redeploy")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(archRedeploy.status, 409);
    assert.equal(archRedeploy.body.error, "project_archived");

    // Active project enforces build quota (429) and triggers redeploy pinned to historical commitSha & branch
    prisma.project.findUnique = async () => project;
    prisma.build.findUnique = async () => ({
      id: "bld_hist_1",
      previewId: "prev_1",
      commitSha: "abc123456789",
      branch: "feat/search",
      preview: { id: "prev_1", projectId: "proj_http_7", prNumber: 8, status: "live" }
    });

    prisma.user.findUnique = async ({ where }) => ({ id: where.id, tier: "FREE" });
    prisma.preview.count = async () => 1;
    const quotaRedeploy = await request(app)
      .post("/api/projects/proj_http_7/builds/bld_hist_1/redeploy")
      .set("Authorization", `Bearer ${ownerFreeToken}`);
    assert.equal(quotaRedeploy.status, 429);

    prisma.user.findUnique = async ({ where }) => ({
      id: where.id,
      tier: where.id === ownerId ? "PRO" : "FREE"
    });
    prisma.build.findMany = async () => [];
    prisma.preview.count = async () => 0;

    let capturedTrigger = null;
    setProjectBuildTrigger(async (args) => {
      capturedTrigger = args;
      return { preview: { id: "prev_1" }, build: { id: "bld_redeploy_5", buildNumber: 5 } };
    });

    const okRedeploy = await request(app)
      .post("/api/projects/proj_http_7/builds/bld_hist_1/redeploy")
      .set("Authorization", `Bearer ${ownerProToken}`);
    assert.equal(okRedeploy.status, 202);
    assert.equal(okRedeploy.body.buildId, "bld_redeploy_5");
    assert.equal(okRedeploy.body.commitSha, "abc123456789");
    assert.equal(capturedTrigger.commitSha, "abc123456789");
    assert.equal(capturedTrigger.branch, "feat/search");
    assert.equal(capturedTrigger.prNumber, 8);
    assert.equal(capturedTrigger.source, "MANUAL_REBUILD");
  });
});
