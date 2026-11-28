import test from "node:test";
import assert from "node:assert/strict";
import {
  createNotification,
  notifyProjectStakeholders
} from "../../src/services/notificationService.js";
import {
  buildStickyCommentBody,
  syncGithubPrDeploymentStatus
} from "../../src/services/githubPrSyncService.js";

test("notifyProjectStakeholders creates deduplicated notifications for owner and active members", async () => {
  const created = [];
  const emittedRooms = [];

  const mockClient = {
    projectMember: {
      findMany: async () => [
        { userId: "owner_1", status: "ACTIVE" },
        { userId: "dev_2", status: "ACTIVE" }
      ]
    },
    notification: {
      create: async ({ data }) => {
        const row = { id: `notif_${created.length + 1}`, ...data, createdAt: new Date() };
        created.push(row);
        return row;
      }
    }
  };

  const mockIo = {
    to: (room) => ({
      emit: (event, payload) => {
        emittedRooms.push({ room, event, payload });
      }
    })
  };

  const list = await notifyProjectStakeholders({
    project: { id: "proj_1", userId: "owner_1", name: "Web App", repoName: "web-app" },
    previewId: "prev_1",
    buildId: "bld_1",
    type: "BUILD_SUCCEEDED",
    title: "Preview ready for Web App PR #7",
    message: "Commit abc1234 deployed cleanly.",
    link: "/previews/prev_1",
    ioEmitter: () => mockIo,
    client: mockClient
  });

  assert.equal(list.length, 2);
  assert.deepEqual(
    created.map((c) => c.userId),
    ["owner_1", "dev_2"]
  );
  assert.equal(emittedRooms.length, 2);
  assert.equal(emittedRooms[0].room, "user:owner_1");
  assert.equal(emittedRooms[0].event, "notification:created");
});

test("createNotification gracefully survives DB errors without throwing", async () => {
  const failingClient = {
    notification: {
      create: async () => {
        throw new Error("DB temporary glitch");
      }
    }
  };
  const res = await createNotification({
    userId: "u1",
    type: "BUILD_FAILED",
    title: "Build failed",
    message: "Exit 1",
    client: failingClient
  });
  assert.equal(res, null);
});

test("syncGithubPrDeploymentStatus syncs Commit Status, Deployments API, and sticky PR comment cleanly", async () => {
  const calls = [];
  let previewUpdatedData = null;

  const mockApi = {
    post: async (url, body) => {
      calls.push({ method: "POST", url, body });
      if (url.endsWith("/deployments")) return { data: { id: 9001 } };
      if (url.endsWith("/comments")) return { data: { id: 7001 } };
      return { data: { ok: true } };
    },
    patch: async (url, body) => {
      calls.push({ method: "PATCH", url, body });
      return { data: { id: 7001 } };
    },
    get: async () => ({ data: [] })
  };

  const mockClient = {
    preview: {
      update: async ({ data }) => {
        previewUpdatedData = data;
        return data;
      }
    }
  };

  const result = await syncGithubPrDeploymentStatus({
    project: {
      id: "proj_1",
      repoOwner: "octocat",
      repoName: "portal",
      enableGithubStatusSync: true,
      enableGithubPrComments: true
    },
    preview: {
      id: "prev_1",
      prNumber: 14,
      githubDeploymentId: null,
      githubCommentId: null
    },
    build: {
      id: "bld_9",
      buildNumber: 9,
      commitSha: "abcdef1234567890"
    },
    state: "success",
    url: "https://pr-14.previewflow.dev",
    durationSeconds: 18.4,
    accessToken: "gho_test_token",
    apiClient: mockApi,
    client: mockClient
  });

  assert.equal(result.synced, true);
  assert.equal(previewUpdatedData.githubDeploymentId, "9001");
  assert.equal(previewUpdatedData.githubCommentId, "7001");
  assert.ok(calls.some((c) => c.url.includes("/statuses/abcdef1234567890") && c.body.state === "success"));
  assert.ok(calls.some((c) => c.url.includes("/deployments/9001/statuses") && c.body.environment_url === "https://pr-14.previewflow.dev"));
  assert.ok(calls.some((c) => c.url.includes("/issues/14/comments") && c.body.body.includes("<!-- previewflow:pr-14 -->")));
});

test("buildStickyCommentBody formats deterministic marker and sync respects disabled toggles without throwing", async () => {
  const body = buildStickyCommentBody({
    repoOwner: "octocat",
    repoName: "portal",
    prNumber: 7,
    state: "failure",
    commitSha: "11223344",
    buildNumber: 3,
    previewId: "prev_7",
    errorMessage: "TypeScript exited 1"
  });
  assert.match(body, /<!-- previewflow:pr-7 -->/);
  assert.match(body, /Build Failed/);

  const skipped = await syncGithubPrDeploymentStatus({
    project: {
      id: "proj_1",
      repoOwner: "octocat",
      repoName: "portal",
      enableGithubStatusSync: false,
      enableGithubPrComments: false
    },
    preview: { id: "prev_7", prNumber: 7 },
    build: { commitSha: "11223344" },
    state: "pending",
    accessToken: "gho_test",
    apiClient: {
      post: async () => {
        throw new Error("Should not call GitHub when toggles disabled");
      }
    }
  });
  assert.equal(skipped.synced, false);
});
