import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { handleChangeTier } from "../src/routes/accountTier.js";
import { prisma } from "../src/db.js";
import { withMockPrisma } from "./helpers/prismaMock.js";
import { isPortAllowedForTier } from "../src/middleware/subscription.js";

describe("POST /api/account/change-tier authorization & cleanup", () => {
  const originalEnv = process.env.NODE_ENV;
  const originalAdminSecret = process.env.ADMIN_SECRET;

  after(() => {
    process.env.NODE_ENV = originalEnv;
    process.env.ADMIN_SECRET = originalAdminSecret;
  });

  function mockRes() {
    return {
      statusCode: 200,
      data: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(obj) {
        this.data = obj;
        return this;
      }
    };
  }

  test("rejects unverified upgrade in production with 402 Payment Required", async () => {
    process.env.NODE_ENV = "production";
    process.env.ADMIN_SECRET = "supersecret123";

    const req = {
      body: { newTier: "PRO" },
      headers: {},
      auth: {
        user: { id: "user_test_1", tier: "FREE" },
        userId: "user_test_1"
      }
    };
    const res = mockRes();

    await handleChangeTier(req, res);

    assert.equal(res.statusCode, 402);
    assert.equal(res.data?.error, "payment_required");
  });

  test("rejects request if newTier is missing or invalid", async () => {
    const req1 = {
      body: {},
      headers: {},
      auth: { user: { id: "user_1", tier: "FREE" } }
    };
    const res1 = mockRes();
    await handleChangeTier(req1, res1);
    assert.equal(res1.statusCode, 400);

    const req2 = {
      body: { newTier: "SUPER_ULTRA_TIER" },
      headers: {},
      auth: { user: { id: "user_1", tier: "FREE" } }
    };
    const res2 = mockRes();
    await handleChangeTier(req2, res2);
    assert.equal(res2.statusCode, 400);
  });

  test("echoes back if target tier is identical to current tier", async () => {
    const req = {
      body: { newTier: "FREE" },
      headers: {},
      auth: {
        user: { id: "user_1", tier: "FREE" }
      }
    };
    const res = mockRes();
    await handleChangeTier(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.data?.changed, false);
    assert.equal(res.data?.currentTier, "FREE");
  });

  test("downgrading ENTERPRISE -> FREE without deletions tears down retained preview holding higher-tier cgroups/port", async () => {
    process.env.JWT_SECRET = "test_jwt_secret_at_least_32_characters_long";

    await withMockPrisma({}, async () => {
      let currentUserTier = "ENTERPRISE";
      const previewsState = new Map([
        ["prev_ent_1", {
          id: "prev_ent_1",
          projectId: "proj_1",
          prNumber: 7,
          status: "live",
          url: "http://localhost:4010",
          containerName: "pf-ent-c1",
          port: 4010,
          activeBuildId: "b_ent_1",
          healthStatus: "HEALTHY"
        }]
      ]);
      const releasedPreviewIds = [];

      prisma.project.findMany = async () => [{
        id: "proj_1",
        userId: "user_ent_1",
        repoOwner: "org",
        repoName: "app",
        previews: [previewsState.get("prev_ent_1")]
      }];
      prisma.portAllocation.updateMany = async ({ where, data }) => {
        if (where?.previewId && data?.isAllocated === false) {
          releasedPreviewIds.push(where.previewId);
        }
        return { count: 1 };
      };
      prisma.$transaction = async (fn) => fn(prisma);
      prisma.preview.updateMany = async ({ where, data }) => {
        for (const id of where?.id?.in || []) {
          const prev = previewsState.get(id);
          if (prev) previewsState.set(id, { ...prev, ...data });
        }
        return { count: (where?.id?.in || []).length };
      };
      prisma.user.update = async ({ data }) => {
        currentUserTier = data.tier;
        return { id: "user_ent_1", tier: currentUserTier, tokenVersion: 1 };
      };

      const req = {
        body: { newTier: "FREE" },
        headers: {},
        auth: { user: { id: "user_ent_1", tier: "ENTERPRISE", tokenVersion: 1 } }
      };
      const res = mockRes();

      await handleChangeTier(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.data?.changed, true);
      assert.equal(res.data?.needsCleanup, false);
      assert.equal(res.data?.reprovisionedPreviewsCount, 1);
      assert.equal(currentUserTier, "FREE");
      assert.deepEqual(releasedPreviewIds, ["prev_ent_1"]);

      const updatedPrev = previewsState.get("prev_ent_1");
      assert.equal(updatedPrev.status, "error");
      assert.equal(updatedPrev.port, null);
      assert.equal(updatedPrev.containerName, null);
      assert.equal(updatedPrev.healthStatus, "STOPPED");
    });
  });

  test("downgrading HOBBY -> FREE preserves in-pool 5550 port but tears down out-of-pool 5750 port", async () => {
    process.env.JWT_SECRET = "test_jwt_secret_at_least_32_characters_long";
    assert.equal(isPortAllowedForTier(5550, "FREE"), true);
    assert.equal(isPortAllowedForTier(5750, "FREE"), false);

    await withMockPrisma({}, async () => {
      const updatedIds = [];
      prisma.project.findMany = async () => [{
        id: "proj_hobby",
        userId: "user_hobby",
        repoOwner: "org",
        repoName: "app",
        previews: [
          { id: "prev_in_pool", projectId: "proj_hobby", prNumber: 1, status: "live", containerName: "c1", port: 5550 },
          { id: "prev_out_pool", projectId: "proj_hobby", prNumber: 2, status: "live", containerName: "c2", port: 5750 }
        ]
      }];
      prisma.$transaction = async (fn) => fn(prisma);
      prisma.preview.updateMany = async ({ where }) => {
        updatedIds.push(...(where?.id?.in || []));
        return { count: (where?.id?.in || []).length };
      };
      prisma.user.update = async ({ data }) => ({ id: "user_hobby", tier: data.tier, tokenVersion: 1 });

      // Downgrade HOBBY (maxPreviews=5) -> FREE (maxPreviews=1): prev_out_pool is deleted (index 1 >= 1), prev_in_pool is kept (5550)
      const req1 = {
        body: { newTier: "FREE", confirmCleanup: true },
        headers: {},
        auth: { user: { id: "user_hobby", tier: "HOBBY", tokenVersion: 1 } }
      };
      const res1 = mockRes();
      await handleChangeTier(req1, res1);
      assert.equal(res1.statusCode, 200);
      assert.equal(res1.data?.reprovisionedPreviewsCount, 0);
      assert.deepEqual(updatedIds, []);

      // Now put prev_out_pool first (retained) -> must be reprovisioned because 5750 > 5700
      prisma.project.findMany = async () => [{
        id: "proj_hobby",
        userId: "user_hobby",
        repoOwner: "org",
        repoName: "app",
        previews: [
          { id: "prev_out_pool", projectId: "proj_hobby", prNumber: 2, status: "live", containerName: "c2", port: 5750 }
        ]
      }];
      const res2 = mockRes();
      await handleChangeTier(req1, res2);
      assert.equal(res2.statusCode, 200);
      assert.equal(res2.data?.reprovisionedPreviewsCount, 1);
      assert.deepEqual(updatedIds, ["prev_out_pool"]);
    });
  });

  test("excludes archived projects and deleted previews and uses deterministic orderBy", async () => {
    process.env.JWT_SECRET = "test_jwt_secret_at_least_32_characters_long";

    await withMockPrisma({}, async () => {
      let seenFindManyArgs = null;
      let updatedTier = null;

      prisma.$transaction = async (fn) => fn(prisma);
      prisma.project.findMany = async (args) => {
        seenFindManyArgs = args;
        return [
          {
            id: "proj_archived",
            userId: "user_filter",
            isArchived: true,
            repoOwner: "org",
            repoName: "archived-repo",
            previews: [
              { id: "prev_arch", projectId: "proj_archived", prNumber: 1, status: "deleted" }
            ]
          },
          {
            id: "proj_active",
            userId: "user_filter",
            isArchived: false,
            repoOwner: "org",
            repoName: "active-repo",
            previews: [
              { id: "prev_deleted", projectId: "proj_active", prNumber: 2, status: "deleted" },
              { id: "prev_live", projectId: "proj_active", prNumber: 3, status: "live", containerName: "c-live", port: 5520 }
            ]
          }
        ];
      };
      prisma.user.update = async ({ data }) => {
        updatedTier = data.tier;
        return { id: "user_filter", tier: updatedTier, tokenVersion: 1 };
      };

      const req = {
        body: { newTier: "FREE" },
        headers: {},
        auth: { user: { id: "user_filter", tier: "HOBBY", tokenVersion: 1 } }
      };
      const res = mockRes();

      await handleChangeTier(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.data?.changed, true);
      assert.equal(res.data?.needsCleanup, false);
      assert.equal(res.data?.totalProjects, 1);
      assert.equal(res.data?.totalPreviews, 1);
      assert.equal(updatedTier, "FREE");

      assert.deepEqual(seenFindManyArgs?.where, {
        userId: "user_filter",
        isArchived: false
      });
      assert.deepEqual(seenFindManyArgs?.orderBy, { id: "asc" });
      assert.deepEqual(seenFindManyArgs?.include?.previews, {
        where: { status: { not: "deleted" } },
        orderBy: { id: "asc" }
      });
    });
  });

  test("locks user row, releases ports before preview deletion, and rejects stale concurrent tier conflicts", async () => {
    process.env.JWT_SECRET = "test_jwt_secret_at_least_32_characters_long";

    await withMockPrisma({}, async () => {
      const operations = [];

      prisma.$transaction = async (fn) => {
        operations.push("tx:start");
        const result = await fn(prisma);
        operations.push("tx:commit");
        return result;
      };
      prisma.$queryRaw = async () => {
        operations.push("tx:for-update");
        return [{ id: "user_lock", tier: "PRO" }];
      };
      prisma.project.findMany = async () => [
        {
          id: "proj_b",
          userId: "user_lock",
          isArchived: false,
          repoOwner: "org",
          repoName: "beta",
          previews: [
            { id: "prev_b1", projectId: "proj_b", prNumber: 1, status: "error" }
          ]
        },
        {
          id: "proj_a",
          userId: "user_lock",
          isArchived: false,
          repoOwner: "org",
          repoName: "alpha",
          previews: [
            { id: "prev_a_err", projectId: "proj_a", prNumber: 2, status: "error" },
            { id: "prev_a_live", projectId: "proj_a", prNumber: 3, status: "live", port: 5510 }
          ]
        }
      ];
      prisma.portAllocation.updateMany = async ({ where }) => {
        operations.push(`port:release:${where.previewId}`);
        return { count: 1 };
      };
      prisma.previewMetric.deleteMany = async () => {
        operations.push("metric:delete");
        return { count: 0 };
      };
      prisma.preview.deleteMany = async () => {
        operations.push("preview:delete");
        return { count: 2 };
      };
      prisma.project.deleteMany = async () => {
        operations.push("project:delete");
        return { count: 1 };
      };
      prisma.user.update = async ({ data }) => {
        operations.push(`user:update:${data.tier}`);
        return { id: "user_lock", tier: data.tier, tokenVersion: 1 };
      };

      // Dry-run matches deterministic selection: keeps proj_a & prev_a_live, deletes proj_b + excess prev_a_err
      const dryRunRes = mockRes();
      await handleChangeTier(
        {
          body: { newTier: "FREE", confirmCleanup: false },
          headers: {},
          auth: { user: { id: "user_lock", tier: "PRO", tokenVersion: 1 } }
        },
        dryRunRes
      );
      assert.equal(dryRunRes.statusCode, 200);
      assert.equal(dryRunRes.data?.needsCleanup, true);
      assert.deepEqual(
        dryRunRes.data?.willDeleteProjects.map((p) => p.id),
        ["proj_b"]
      );
      assert.deepEqual(
        dryRunRes.data?.willDeletePreviews.map((p) => p.id),
        ["prev_b1", "prev_a_err"]
      );
      assert.equal(operations.includes("user:update:FREE"), false);

      // Confirmed downgrade runs atomically in transaction and releases ports before preview deletion
      operations.length = 0;
      const confirmRes = mockRes();
      await handleChangeTier(
        {
          body: { newTier: "FREE", confirmCleanup: true },
          headers: {},
          auth: { user: { id: "user_lock", tier: "PRO", tokenVersion: 1 } }
        },
        confirmRes
      );
      assert.equal(confirmRes.statusCode, 200);
      assert.equal(confirmRes.data?.changed, true);
      assert.equal(operations[0], "tx:start");
      assert.equal(operations[1], "tx:for-update");
      const portReleaseIdx = operations.indexOf("port:release:prev_b1");
      const previewDeleteIdx = operations.indexOf("preview:delete");
      const userUpdateIdx = operations.indexOf("user:update:FREE");
      const commitIdx = operations.indexOf("tx:commit");
      assert.ok(portReleaseIdx !== -1 && portReleaseIdx < previewDeleteIdx);
      assert.ok(previewDeleteIdx < userUpdateIdx && userUpdateIdx < commitIdx);

      // If locked DB row reveals user already downgraded below targetTier, return 409 conflict
      prisma.$queryRaw = async () => [{ id: "user_lock", tier: "FREE" }];
      const conflictRes = mockRes();
      await handleChangeTier(
        {
          body: { newTier: "HOBBY", confirmCleanup: true },
          headers: {},
          auth: { user: { id: "user_lock", tier: "PRO", tokenVersion: 1 } }
        },
        conflictRes
      );
      assert.equal(conflictRes.statusCode, 409);
      assert.equal(conflictRes.data?.error, "tier_changed_concurrently");
    });
  });
});
