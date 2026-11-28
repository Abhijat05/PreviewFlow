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
