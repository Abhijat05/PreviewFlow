import test from "node:test";
import assert from "node:assert/strict";
import {
  ROLE_RANK,
  hasMinimumRole,
  resolveProjectRole,
  claimPendingInvitesForUser,
  getAccessibleProjectsWhere
} from "../../src/services/projectAccessService.js";

test("ROLE_RANK and hasMinimumRole enforce strict hierarchy", () => {
  assert.equal(ROLE_RANK.VIEWER < ROLE_RANK.DEVELOPER, true);
  assert.equal(ROLE_RANK.DEVELOPER < ROLE_RANK.ADMIN, true);
  assert.equal(ROLE_RANK.ADMIN < ROLE_RANK.OWNER, true);

  assert.equal(hasMinimumRole("VIEWER", "VIEWER"), true);
  assert.equal(hasMinimumRole("VIEWER", "DEVELOPER"), false);
  assert.equal(hasMinimumRole("DEVELOPER", "VIEWER"), true);
  assert.equal(hasMinimumRole("ADMIN", "OWNER"), false);
  assert.equal(hasMinimumRole("OWNER", "ADMIN"), true);
});

test("resolveProjectRole returns OWNER immediately for project creator without querying members", async () => {
  let memberQueried = false;
  const mockClient = {
    projectMember: {
      findFirst: async () => {
        memberQueried = true;
        return null;
      }
    }
  };

  const role = await resolveProjectRole("owner_1", { id: "proj_1", userId: "owner_1" }, { client: mockClient });
  assert.equal(role, "OWNER");
  assert.equal(memberQueried, false);
});

test("resolveProjectRole resolves ACTIVE member role and returns null for non-members", async () => {
  const mockClient = {
    projectMember: {
      findFirst: async ({ where }) => {
        if (where.userId === "dev_1" && where.status === "ACTIVE") {
          return { role: "DEVELOPER", status: "ACTIVE" };
        }
        return null;
      }
    }
  };

  assert.equal(
    await resolveProjectRole("dev_1", { id: "proj_1", userId: "owner_1" }, { client: mockClient }),
    "DEVELOPER"
  );
  assert.equal(
    await resolveProjectRole("stranger", { id: "proj_1", userId: "owner_1" }, { client: mockClient }),
    null
  );

  const where = getAccessibleProjectsWhere("dev_1");
  assert.equal(where.OR[0].userId, "dev_1");
  assert.equal(where.OR[1].members.some.status, "ACTIVE");
});

test("claimPendingInvitesForUser converts matching PENDING handle/email invites into ACTIVE memberships", async () => {
  const updatedRows = [];
  const createdNotifications = [];
  const rows = [
    {
      id: "mem_pending_1",
      projectId: "proj_1",
      invitedHandle: "alicegh",
      invitedEmail: null,
      invitedByUserId: "owner_1",
      role: "DEVELOPER",
      status: "PENDING",
      project: { id: "proj_1", name: "Portal", repoName: "portal" }
    }
  ];

  const mockClient = {
    projectMember: {
      findMany: async () => rows,
      update: async ({ where, data }) => {
        updatedRows.push({ where, data });
        return { ...rows[0], ...data };
      }
    },
    notification: {
      create: async ({ data }) => {
        createdNotifications.push(data);
        return { id: "notif_1", ...data };
      }
    }
  };

  const result = await claimPendingInvitesForUser(
    { id: "user_alice", githubUsername: "AliceGH", email: "alice@example.com", name: "Alice" },
    { client: mockClient }
  );

  assert.equal(result.claimedCount, 1);
  assert.deepEqual(result.claimedProjectIds, ["proj_1"]);
  assert.equal(updatedRows[0].data.userId, "user_alice");
  assert.equal(updatedRows[0].data.status, "ACTIVE");
  assert.equal(createdNotifications[0].userId, "owner_1");
  assert.equal(createdNotifications[0].type, "MEMBER_JOINED");
});
