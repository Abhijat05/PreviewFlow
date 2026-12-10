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
});
