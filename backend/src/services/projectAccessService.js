// backend/src/services/projectAccessService.js
import { prisma as defaultPrisma } from "../db.js";
import { logger } from "../utils/logger.js";

export const ROLE_RANK = {
  VIEWER: 1,
  DEVELOPER: 2,
  ADMIN: 3,
  OWNER: 4
};

export const ASSIGNABLE_PROJECT_ROLES = new Set(["VIEWER", "DEVELOPER", "ADMIN"]);

export function normalizeProjectRole(raw, { allowOwner = false } = {}) {
  if (typeof raw !== "string") return null;
  const upper = raw.trim().toUpperCase();
  if (upper === "OWNER") return allowOwner ? "OWNER" : null;
  return ASSIGNABLE_PROJECT_ROLES.has(upper) ? upper : null;
}

export function hasMinimumRole(role, minRole = "VIEWER") {
  const actualRank = ROLE_RANK[role] || 0;
  const requiredRank = ROLE_RANK[minRole] || 0;
  return actualRank > 0 && actualRank >= requiredRank;
}

export function getAccessibleProjectsWhere(userId) {
  return {
    OR: [
      { userId },
      { members: { some: { userId, status: "ACTIVE" } } }
    ]
  };
}

/**
 * Resolves a user's effective role on a project.
 * Implicit `project.userId === userId` always returns "OWNER" without querying ProjectMember.
 */
export async function resolveProjectRole(
  userId,
  projectOrId,
  { client = defaultPrisma } = {}
) {
  if (!userId || !projectOrId) return null;

  const projectId = typeof projectOrId === "string" ? projectOrId : projectOrId.id;
  if (typeof projectOrId === "object" && projectOrId.userId === userId) {
    return "OWNER";
  }

  if (typeof projectOrId === "string" && typeof client?.project?.findUnique === "function") {
    const project = await client.project.findUnique({ where: { id: projectId } });
    if (!project) return null;
    if (project.userId === userId) return "OWNER";
  }

  if (typeof client?.projectMember?.findFirst !== "function") {
    return null;
  }

  try {
    const member = await client.projectMember.findFirst({
      where: {
        projectId,
        userId,
        status: "ACTIVE"
      }
    });
    return member?.role || null;
  } catch {
    return null;
  }
}

/**
 * Express helper: loads a Project and enforces minimum RBAC role.
 * Writes 400 / 404 / 403 and returns null if unauthorized.
 */
export async function loadAuthorizedProject(
  req,
  res,
  { minRole = "VIEWER", include = undefined, idParam = "id", client = defaultPrisma } = {}
) {
  const projectId = req.params?.[idParam] || req.body?.projectId;
  if (!projectId || typeof projectId !== "string") {
    res.status(400).json({ error: "missing_project_id" });
    return null;
  }

  const project = await client.project.findUnique({
    where: { id: projectId },
    ...(include ? { include } : {})
  });

  if (!project) {
    res.status(404).json({ error: "project_not_found" });
    return null;
  }

  const userId = req.auth?.userId || req.user?.userId;
  const role = await resolveProjectRole(userId, project, { client });
  if (!role || !hasMinimumRole(role, minRole)) {
    res.status(403).json({
      error: "forbidden",
      message: role ? `Requires ${minRole} access on this project.` : "Not authorized."
    });
    return null;
  }

  return { project, role };
}

/**
 * Express helper: loads a Preview with parent Project and enforces minimum RBAC role.
 */
export async function loadAuthorizedPreview(
  req,
  res,
  { minRole = "VIEWER", idParam = "id", notFoundBody = { error: "preview_not_found" }, client = defaultPrisma } = {}
) {
  const previewId = req.params?.[idParam];
  if (!previewId || typeof previewId !== "string") {
    res.status(400).json({ error: "missing_preview_id" });
    return null;
  }

  const preview = await client.preview.findUnique({
    where: { id: previewId },
    include: { project: true }
  });

  if (!preview || !preview.project) {
    res.status(404).json(notFoundBody);
    return null;
  }

  const userId = req.auth?.userId || req.user?.userId;
  const role = await resolveProjectRole(userId, preview.project, { client });
  if (!role || !hasMinimumRole(role, minRole)) {
    res.status(403).json({
      error: "forbidden",
      message: role ? `Requires ${minRole} access on this project.` : "Not authorized."
    });
    return null;
  }

  return { preview, role };
}

/**
 * Claims any PENDING project invitations matching user's GitHub handle or verified email on login.
 */
export async function claimPendingInvitesForUser(user, { client = defaultPrisma } = {}) {
  if (!user?.id || typeof client?.projectMember?.findMany !== "function") {
    return { claimedCount: 0, claimedProjectIds: [] };
  }

  const normalizedHandle =
    typeof user.githubUsername === "string" && user.githubUsername.trim()
      ? user.githubUsername.trim().toLowerCase()
      : null;
  const normalizedEmail =
    typeof user.email === "string" && user.email.trim()
      ? user.email.trim().toLowerCase()
      : null;

  if (!normalizedHandle && !normalizedEmail) {
    return { claimedCount: 0, claimedProjectIds: [] };
  }

  const matchOr = [];
  if (normalizedHandle) matchOr.push({ invitedHandle: normalizedHandle });
  if (normalizedEmail) matchOr.push({ invitedEmail: normalizedEmail });

  let pendingRows = [];
  try {
    pendingRows =
      (await client.projectMember.findMany({
        where: {
          status: "PENDING",
          OR: matchOr
        },
        include: {
          project: {
            select: { id: true, name: true, repoName: true }
          }
        }
      })) || [];
  } catch (err) {
    logger.warn("Pending invite lookup skipped", { err });
    return { claimedCount: 0, claimedProjectIds: [] };
  }

  const claimedProjectIds = [];
  for (const row of pendingRows) {
    try {
      await client.projectMember.update({
        where: { id: row.id },
        data: {
          userId: user.id,
          status: "ACTIVE",
          acceptedAt: new Date()
        }
      });
      claimedProjectIds.push(row.projectId);

      if (row.invitedByUserId && typeof client?.notification?.create === "function") {
        const projectLabel = row.project?.name || row.project?.repoName || "project";
        const joinerLabel = user.githubUsername
          ? `@${user.githubUsername}`
          : user.name || user.email || "A teammate";
        await client.notification
          .create({
            data: {
              userId: row.invitedByUserId,
              projectId: row.projectId,
              type: "MEMBER_JOINED",
              title: "Collaborator joined project",
              message: `${joinerLabel} accepted your invite to ${projectLabel} (${row.role}).`,
              link: `/projects/${row.projectId}?tab=team`
            }
          })
          .catch(() => {});
      }
    } catch (err) {
      logger.warn("Pending invite claim skipped", { memberId: row.id, err });
    }
  }

  return {
    claimedCount: claimedProjectIds.length,
    claimedProjectIds
  };
}
