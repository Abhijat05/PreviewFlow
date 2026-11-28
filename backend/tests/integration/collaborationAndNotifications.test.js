// backend/tests/integration/collaborationAndNotifications.test.js
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/server.js";
import { prisma } from "../../src/db.js";
import { generateTestToken } from "../helpers/authHelper.js";
import { encryptSecret } from "../../src/services/cryptoService.js";

describe("Phase 4E Collaboration, RBAC, Activity Feed & Notifications Integration Tests", () => {
  const ownerId = "user_4e_owner";
  const viewerId = "user_4e_viewer";
  const devId = "user_4e_dev";
  const outsiderId = "user_4e_stranger";

  const ownerToken = generateTestToken({ userId: ownerId, tier: "PRO" });
  const viewerToken = generateTestToken({ userId: viewerId, tier: "FREE" });
  const devToken = generateTestToken({ userId: devId, tier: "FREE" });
  const outsiderToken = generateTestToken({ userId: outsiderId, tier: "FREE" });

  let origUserFindUnique;
  let origUserFindFirst;
  let origProjectFindUnique;
  let origProjectFindMany;
  let origProjectUpdate;
  let origPreviewFindUnique;
  let origPreviewFindFirst;
  let origMemberFindFirst;
  let origMemberFindMany;
  let origMemberFindUnique;
  let origMemberCreate;
  let origMemberUpdate;
  let origMemberDelete;
  let origNotifFindMany;
  let origNotifCount;
  let origNotifFindUnique;
  let origNotifUpdate;
  let origNotifUpdateMany;
  let origNotifCreate;
  let origBuildFindMany;
  let origBuildCount;
  let origAuditFindMany;
  let origAuditCreate;

  beforeEach(() => {
    origUserFindUnique = prisma.user.findUnique;
    origUserFindFirst = prisma.user.findFirst;
    origProjectFindUnique = prisma.project.findUnique;
    origProjectFindMany = prisma.project.findMany;
    origProjectUpdate = prisma.project.update;
    origPreviewFindUnique = prisma.preview.findUnique;
    origPreviewFindFirst = prisma.preview.findFirst;
    origMemberFindFirst = prisma.projectMember?.findFirst;
    origMemberFindMany = prisma.projectMember?.findMany;
    origMemberFindUnique = prisma.projectMember?.findUnique;
    origMemberCreate = prisma.projectMember?.create;
    origMemberUpdate = prisma.projectMember?.update;
    origMemberDelete = prisma.projectMember?.delete;
    origNotifFindMany = prisma.notification?.findMany;
    origNotifCount = prisma.notification?.count;
    origNotifFindUnique = prisma.notification?.findUnique;
    origNotifUpdate = prisma.notification?.update;
    origNotifUpdateMany = prisma.notification?.updateMany;
    origNotifCreate = prisma.notification?.create;
    origBuildFindMany = prisma.build.findMany;
    origBuildCount = prisma.build.count;
    origAuditFindMany = prisma.auditLog?.findMany;
    origAuditCreate = prisma.auditLog?.create;

    prisma.user.findUnique = async ({ where }) => ({
      id: where.id,
      name:
        where.id === ownerId
          ? "Owner User"
          : where.id === viewerId
            ? "Viewer User"
            : where.id === devId
              ? "Dev User"
              : "Outsider",
      githubUsername: where.id === viewerId ? "viewergh" : where.id === devId ? "devgh" : "ownergh",
      tier: where.id === ownerId ? "PRO" : "FREE",
      accessToken: where.id === ownerId ? encryptSecret("gho_4e_owner") : null
    });

    if (prisma.auditLog) {
      prisma.auditLog.create = async () => ({ id: "aud_4e" });
    }
  });

  afterEach(() => {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.findFirst = origUserFindFirst;
    prisma.project.findUnique = origProjectFindUnique;
    prisma.project.findMany = origProjectFindMany;
    prisma.project.update = origProjectUpdate;
    prisma.preview.findUnique = origPreviewFindUnique;
    prisma.preview.findFirst = origPreviewFindFirst;
    if (prisma.projectMember) {
      prisma.projectMember.findFirst = origMemberFindFirst;
      prisma.projectMember.findMany = origMemberFindMany;
      prisma.projectMember.findUnique = origMemberFindUnique;
      prisma.projectMember.create = origMemberCreate;
      prisma.projectMember.update = origMemberUpdate;
      prisma.projectMember.delete = origMemberDelete;
    }
    if (prisma.notification) {
      prisma.notification.findMany = origNotifFindMany;
      prisma.notification.count = origNotifCount;
      prisma.notification.findUnique = origNotifFindUnique;
      prisma.notification.update = origNotifUpdate;
      prisma.notification.updateMany = origNotifUpdateMany;
      prisma.notification.create = origNotifCreate;
    }
    prisma.build.findMany = origBuildFindMany;
    prisma.build.count = origBuildCount;
    if (prisma.auditLog) {
      prisma.auditLog.findMany = origAuditFindMany;
      prisma.auditLog.create = origAuditCreate;
    }
  });

  const mockProject = {
    id: "proj_4e_1",
    userId: ownerId,
    repoOwner: "acme",
    repoName: "platform",
    name: "Acme Platform",
    framework: "nextjs",
    defaultBranch: "main",
    allowedBranches: [],
    isArchived: false,
    enableGithubStatusSync: true,
    enableGithubPrComments: true,
    webhookSecret: "enc_secret",
    webhookId: "wh_4e"
  };

  test("Team member CRUD supports active lookup and pending invite, and enforces RBAC on project/preview routes", async () => {
    const members = [
      {
        id: "mem_viewer",
        projectId: mockProject.id,
        userId: viewerId,
        invitedHandle: "viewergh",
        role: "VIEWER",
        status: "ACTIVE",
        createdAt: new Date("2026-11-28T10:00:00Z"),
        acceptedAt: new Date("2026-11-28T10:00:00Z"),
        user: { id: viewerId, name: "Viewer User", githubUsername: "viewergh", email: "viewer@acme.dev" }
      }
    ];

    prisma.project.findUnique = async () => ({
      ...mockProject,
      user: { id: ownerId, name: "Owner User", githubUsername: "ownergh", email: "owner@acme.dev" },
      previews: []
    });
    prisma.projectMember.findFirst = async ({ where }) =>
      members.find((m) => {
        if (m.projectId !== where.projectId) return false;
        if (where.userId !== undefined && m.userId !== where.userId) return false;
        if (where.invitedEmail !== undefined && m.invitedEmail !== where.invitedEmail) return false;
        if (where.invitedHandle !== undefined && m.invitedHandle !== where.invitedHandle) return false;
        if (where.status !== undefined && m.status !== where.status) return false;
        return true;
      }) || null;
    prisma.projectMember.findMany = async () => members;
    prisma.projectMember.findUnique = async ({ where }) =>
      members.find((m) => m.id === where.id) || null;
    prisma.projectMember.create = async ({ data }) => {
      const row = {
        id: `mem_${members.length + 1}`,
        ...data,
        createdAt: new Date(),
        user: data.userId
          ? { id: data.userId, name: "Dev User", githubUsername: "devgh", email: "dev@acme.dev" }
          : null
      };
      members.push(row);
      return row;
    };
    prisma.projectMember.update = async ({ where, data }) => {
      const target = members.find((m) => m.id === where.id);
      Object.assign(target, data);
      return target;
    };
    prisma.projectMember.delete = async ({ where }) => {
      const idx = members.findIndex((m) => m.id === where.id);
      if (idx >= 0) members.splice(idx, 1);
      return { id: where.id };
    };
    prisma.user.findFirst = async ({ where }) => {
      const check = JSON.stringify(where);
      if (check.includes("devgh")) {
        return { id: devId, name: "Dev User", githubUsername: "devgh", email: "dev@acme.dev" };
      }
      return null;
    };
    prisma.notification.create = async ({ data }) => ({ id: "notif_invite", ...data });

    prisma.preview.findUnique = async () => ({
      id: "prev_4e_1",
      projectId: mockProject.id,
      prNumber: 5,
      status: "live",
      buildLogs: "Server ready",
      project: mockProject
    });

    // Viewer can read logs and members list
    const viewerLogsRes = await request(app)
      .get("/api/preview/prev_4e_1/logs")
      .set("Authorization", `Bearer ${viewerToken}`);
    assert.equal(viewerLogsRes.status, 200);

    // Viewer cannot mutate settings or invite members
    const viewerPatchRes = await request(app)
      .patch(`/api/projects/${mockProject.id}`)
      .set("Authorization", `Bearer ${viewerToken}`)
      .send({ enableGithubPrComments: false });
    assert.equal(viewerPatchRes.status, 403);

    // Outsider cannot read project
    const outsiderRes = await request(app)
      .get(`/api/projects/${mockProject.id}`)
      .set("Authorization", `Bearer ${outsiderToken}`);
    assert.equal(outsiderRes.status, 403);

    // Owner invites known user -> ACTIVE developer
    const inviteActiveRes = await request(app)
      .post(`/api/projects/${mockProject.id}/members`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ identifier: "@devgh", role: "DEVELOPER" });
    assert.equal(inviteActiveRes.status, 201);
    assert.equal(inviteActiveRes.body.member.status, "ACTIVE");
    assert.equal(inviteActiveRes.body.member.role, "DEVELOPER");

    // Developer can post preview annotation, while Viewer gets 403
    const viewerAnnotateRes = await request(app)
      .post("/api/previews/prev_4e_1/annotations")
      .set("Authorization", `Bearer ${viewerToken}`)
      .send({ body: "Look here" });
    assert.equal(viewerAnnotateRes.status, 403);

    // Owner invites unknown external email -> PENDING
    const invitePendingRes = await request(app)
      .post(`/api/projects/${mockProject.id}/members`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ identifier: "future@acme.dev", role: "VIEWER" });
    assert.equal(invitePendingRes.status, 201);
    assert.equal(invitePendingRes.body.member.status, "PENDING");
    assert.equal(invitePendingRes.body.member.invitedEmail, "future@acme.dev");

    // Owner updates viewer role to DEVELOPER and removes pending invite
    const patchRoleRes = await request(app)
      .patch(`/api/projects/${mockProject.id}/members/mem_viewer`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ role: "DEVELOPER" });
    assert.equal(patchRoleRes.status, 200);
    assert.equal(patchRoleRes.body.member.role, "DEVELOPER");

    const delRes = await request(app)
      .delete(`/api/projects/${mockProject.id}/members/${invitePendingRes.body.member.id}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.removed, true);
  });

  test("Notification center endpoints support unread listing, single read, ownership check, and mark-all-read", async () => {
    const notifications = [
      {
        id: "n1",
        userId: ownerId,
        type: "BUILD_SUCCEEDED",
        title: "Preview ready",
        message: "PR #5 live",
        link: "/previews/prev_4e_1",
        isRead: false,
        createdAt: new Date("2026-11-28T11:00:00Z")
      },
      {
        id: "n2",
        userId: ownerId,
        type: "BUILD_FAILED",
        title: "Build failed",
        message: "PR #6 failed",
        link: "/previews/prev_6",
        isRead: true,
        createdAt: new Date("2026-11-28T10:00:00Z")
      }
    ];

    prisma.notification.findMany = async ({ where }) =>
      notifications.filter((n) => (where.isRead === false ? !n.isRead : true));
    prisma.notification.count = async () => notifications.filter((n) => !n.isRead).length;
    prisma.notification.findUnique = async ({ where }) =>
      notifications.find((n) => n.id === where.id) || null;
    prisma.notification.update = async ({ where, data }) => {
      const target = notifications.find((n) => n.id === where.id);
      Object.assign(target, data);
      return target;
    };
    prisma.notification.updateMany = async () => {
      let count = 0;
      for (const n of notifications) {
        if (!n.isRead) {
          n.isRead = true;
          count++;
        }
      }
      return { count };
    };

    const listRes = await request(app)
      .get("/api/notifications")
      .set("Authorization", `Bearer ${ownerToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.unreadCount, 1);
    assert.equal(listRes.body.notifications.length, 2);

    const forbiddenRead = await request(app)
      .patch("/api/notifications/n1/read")
      .set("Authorization", `Bearer ${viewerToken}`);
    assert.equal(forbiddenRead.status, 403);

    const readRes = await request(app)
      .patch("/api/notifications/n1/read")
      .set("Authorization", `Bearer ${ownerToken}`);
    assert.equal(readRes.status, 200);
    assert.equal(readRes.body.notification.isRead, true);
    assert.equal(readRes.body.unreadCount, 0);

    notifications[0].isRead = false;
    const readAllRes = await request(app)
      .post("/api/notifications/read-all")
      .set("Authorization", `Bearer ${ownerToken}`);
    assert.equal(readAllRes.status, 200);
    assert.equal(readAllRes.body.updatedCount, 1);
    assert.equal(readAllRes.body.unreadCount, 0);
  });

  test("GET /api/dashboard/activity filters collaboration and build events across accessible projects", async () => {
    prisma.project.findMany = async () => [mockProject];
    prisma.build.findMany = async () => [
      {
        id: "bld_act_1",
        previewId: "prev_1",
        buildNumber: 2,
        commitSha: "abcdef12",
        branch: "main",
        status: "COMPLETED",
        queuedAt: new Date("2026-11-28T11:30:00Z"),
        completedAt: new Date("2026-11-28T11:30:15Z"),
        preview: { id: "prev_1", prNumber: 5, url: "https://pr-5.dev", project: mockProject }
      }
    ];
    prisma.auditLog.findMany = async () => [
      {
        id: "aud_collab_1",
        actorUserId: ownerId,
        action: "PROJECT_MEMBER_ADDED",
        resourceType: "ProjectMember",
        resourceId: "mem_1",
        status: "SUCCESS",
        metadata: { projectId: mockProject.id, target: "@devgh", role: "DEVELOPER" },
        createdAt: new Date("2026-11-28T11:35:00Z")
      }
    ];

    const collabRes = await request(app)
      .get("/api/dashboard/activity?category=collaboration")
      .set("Authorization", `Bearer ${ownerToken}`);
    assert.equal(collabRes.status, 200);
    assert.equal(collabRes.body.activity.length, 1);
    assert.equal(collabRes.body.activity[0].category, "collaboration");
  });
});
