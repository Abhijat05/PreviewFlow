// backend/src/routes/projectDashboard.js
import express from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { serializeProjectSafe } from "../services/cryptoService.js";
import { getAccessibleProjectsWhere } from "../services/projectAccessService.js";
import { logger } from "../utils/logger.js";

const router = express.Router();

const AUDIT_ACTION_LABELS = {
  AUTH_LOGIN: "Signed in via GitHub",
  PROJECT_CONNECTED: "Connected repository",
  PROJECT_UPDATED: "Updated project configuration",
  WEBHOOK_CREATED: "Registered GitHub webhook",
  WEBHOOK_CREATE_FAILED: "Webhook registration failed",
  PREVIEW_REBUILD_TRIGGERED: "Triggered manual redeploy",
  BUILD_COMMIT_REDEPLOYED: "Redeployed commit snapshot",
  PREVIEW_CANCELLED: "Cancelled active build",
  PREVIEW_DELETED: "Deleted preview deployment",
  PREVIEW_CLEANED_UP: "Cleaned up preview resources",
  PREVIEW_EXPIRATION_UPDATED: "Updated preview expiration TTL",
  PREVIEW_ANNOTATION_CREATED: "Added deployment annotation",
  PREVIEW_ANNOTATION_DELETED: "Removed deployment annotation",
  PREVIEW_UNHEALTHY: "Preview container became unhealthy",
  PREVIEW_HEALTH_RECOVERED: "Preview container recovered",
  PREVIEW_HEALTH_CHECK_TRIGGERED: "Triggered manual health check",
  PREVIEW_CONTAINER_RESTARTED: "Restarted preview container",
  PROJECT_MEMBER_ADDED: "Invited collaborator to project",
  PROJECT_MEMBER_ROLE_UPDATED: "Updated collaborator role",
  PROJECT_MEMBER_REMOVED: "Removed project collaborator",
  GITHUB_PR_STATUS_SYNCED: "Synced GitHub PR deployment status",
  TIER_UPGRADED: "Upgraded plan tier",
  TIER_DOWNGRADED: "Downgraded plan tier",
  FORK_PR_BLOCKED: "Blocked external fork PR build"
};

const COLLABORATION_AUDIT_ACTIONS = new Set([
  "PROJECT_MEMBER_ADDED",
  "PROJECT_MEMBER_ROLE_UPDATED",
  "PROJECT_MEMBER_REMOVED",
  "PREVIEW_ANNOTATION_CREATED",
  "PREVIEW_ANNOTATION_DELETED",
  "GITHUB_PR_STATUS_SYNCED",
  "PROJECT_UPDATED",
  "WEBHOOK_CREATED"
]);

export function computeDeploymentStats({ projects, builds, totalBuilds, completedBuilds, failedBuilds }) {
  let livePreviews = 0;
  let buildingPreviews = 0;
  let errorPreviews = 0;
  let archivedPreviews = 0;
  let activePreviews = 0;
  let unhealthyPreviews = 0;

  for (const proj of projects) {
    for (const pre of proj.previews || []) {
      const s = String(pre.status || "").toLowerCase();
      if (s === "deleted") {
        archivedPreviews++;
      } else {
        activePreviews++;
        if (s === "live" || s === "ready") {
          livePreviews++;
          if (pre.healthStatus === "UNHEALTHY" || pre.healthStatus === "STOPPED") {
            unhealthyPreviews++;
          }
        }
        else if (s === "building") buildingPreviews++;
        else if (s === "error") errorPreviews++;
      }
    }
  }

  const activeProjects = projects.filter((p) => !p.isArchived).length;
  const archivedProjects = projects.filter((p) => Boolean(p.isArchived)).length;

  const finishedCount = completedBuilds + failedBuilds;
  const successRate =
    finishedCount > 0 ? Math.round((completedBuilds / finishedCount) * 100) : null;

  const durations = builds
    .filter((b) => b.status === "COMPLETED" && b.startedAt && b.completedAt)
    .map((b) => (new Date(b.completedAt).getTime() - new Date(b.startedAt).getTime()) / 1000)
    .filter((sec) => Number.isFinite(sec) && sec >= 0);

  const avgBuildDurationSec =
    durations.length > 0
      ? Math.round((durations.reduce((sum, sec) => sum + sec, 0) / durations.length) * 10) / 10
      : null;

  return {
    totalProjects: projects.length,
    activeProjects,
    archivedProjects,
    totalPreviews: activePreviews,
    livePreviews,
    unhealthyPreviews,
    buildingPreviews,
    errorPreviews,
    archivedPreviews,
    totalBuilds,
    completedBuilds,
    failedBuilds,
    successRate,
    avgBuildDurationSec
  };
}

function formatRecentBuild(build) {
  const startMs = build.startedAt ? new Date(build.startedAt).getTime() : null;
  const endMs = build.completedAt
    ? new Date(build.completedAt).getTime()
    : build.failedAt
      ? new Date(build.failedAt).getTime()
      : null;
  const durationSec =
    startMs !== null && endMs !== null && endMs >= startMs
      ? Math.round(((endMs - startMs) / 1000) * 10) / 10
      : null;

  const proj = build.preview?.project;
  return {
    id: build.id,
    previewId: build.previewId,
    buildNumber: build.buildNumber,
    commitSha: build.commitSha,
    commitMessage: build.commitMessage || null,
    branch: build.branch,
    source: build.source,
    status: build.status,
    queuedAt: build.queuedAt,
    startedAt: build.startedAt,
    completedAt: build.completedAt,
    failedAt: build.failedAt,
    durationSec,
    errorMessage: build.errorMessage || null,
    prNumber: build.preview?.prNumber ?? null,
    previewUrl: build.preview?.url || null,
    projectId: proj?.id || null,
    repoOwner: proj?.repoOwner || null,
    repoName: proj?.repoName || null,
    framework: proj?.framework || null
  };
}

function formatAuditTitle(audit) {
  const baseLabel =
    AUDIT_ACTION_LABELS[audit.action] || audit.action.replace(/_/g, " ").toLowerCase();
  const meta = audit.metadata || {};
  if (audit.action === "PROJECT_MEMBER_ADDED" && meta.target) {
    return `${baseLabel} (${meta.target} · ${meta.role || "DEVELOPER"})`;
  }
  if (audit.action === "GITHUB_PR_STATUS_SYNCED" && meta.prNumber) {
    return `Synced GitHub status on PR #${meta.prNumber} (${meta.state || "updated"})`;
  }
  return baseLabel;
}

function buildActivityTimeline(formattedBuilds, auditEntries, { category = "all", limit = 20 } = {}) {
  const items = [];

  for (const audit of auditEntries || []) {
    if (!audit?.action) continue;
    const itemCategory = COLLABORATION_AUDIT_ACTIONS.has(audit.action) ? "collaboration" : "system";
    items.push({
      id: `audit-${audit.id}`,
      kind: "audit",
      category: itemCategory,
      action: audit.action,
      title: formatAuditTitle(audit),
      status: audit.status || "SUCCESS",
      resourceType: audit.resourceType || null,
      resourceId: audit.resourceId || null,
      projectId: audit.metadata?.projectId || (audit.resourceType === "Project" ? audit.resourceId : null),
      metadata: audit.metadata || null,
      timestamp: audit.createdAt
    });
  }

  for (const b of formattedBuilds) {
    const labelTarget = b.repoName && b.prNumber ? `${b.repoName} PR #${b.prNumber}` : `Build #${b.buildNumber}`;
    let title = `Build queued for ${labelTarget}`;
    if (b.status === "COMPLETED") title = `Deployment live for ${labelTarget}`;
    else if (b.status === "FAILED") title = `Build failed for ${labelTarget}`;
    else if (b.status === "RUNNING") title = `Building ${labelTarget}`;
    else if (b.status === "CANCELLED") title = `Build cancelled for ${labelTarget}`;
    else if (b.status === "SUPERSEDED") title = `Superseded build on ${labelTarget}`;

    items.push({
      id: `build-${b.id}`,
      kind: "build",
      category: "builds",
      action: `BUILD_${b.status}`,
      title,
      status: b.status === "FAILED" ? "FAILURE" : b.status === "CANCELLED" ? "DENIED" : "SUCCESS",
      previewId: b.previewId,
      projectId: b.projectId,
      prNumber: b.prNumber,
      repoOwner: b.repoOwner,
      repoName: b.repoName,
      commitSha: b.commitSha,
      durationSec: b.durationSec,
      timestamp: b.completedAt || b.failedAt || b.startedAt || b.queuedAt
    });
  }

  const normalizedCategory = String(category || "all").toLowerCase();
  const filtered =
    normalizedCategory === "builds"
      ? items.filter((item) => item.category === "builds")
      : normalizedCategory === "collaboration"
        ? items.filter((item) => item.category === "collaboration")
        : items;

  return filtered
    .filter((item) => item.timestamp)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limit);
}

async function fetchAccessibleProjects(userId) {
  const ownedProjects =
    (await prisma.project
      .findMany({
        where: { userId },
        include: {
          previews: {
            orderBy: { prNumber: "desc" }
          }
        }
      })
      .catch(() => [])) || [];

  const byId = new Map();
  for (const proj of ownedProjects) {
    byId.set(proj.id, { ...proj, currentUserRole: "OWNER" });
  }

  const sharedProjectIds = [];
  if (typeof prisma.projectMember?.findMany === "function") {
    try {
      const memberships =
        (await prisma.projectMember.findMany({
          where: { userId, status: "ACTIVE" },
          include: {
            project: {
              include: {
                previews: {
                  orderBy: { prNumber: "desc" }
                }
              }
            }
          }
        })) || [];

      for (const m of memberships) {
        if (m?.project?.id && !byId.has(m.project.id)) {
          byId.set(m.project.id, { ...m.project, currentUserRole: m.role || "VIEWER" });
          sharedProjectIds.push(m.project.id);
        }
      }
    } catch {
      // ignore if ProjectMember unavailable in lightweight mocks
    }
  }

  return {
    projects: Array.from(byId.values()),
    sharedProjectIds
  };
}

router.get("/projects", requireAuth, async (req, res) => {
  try {
    const userId = req.auth.userId;
    const { projects } = await fetchAccessibleProjects(userId);
    res.json(projects.map(serializeProjectSafe));
  } catch (err) {
    logger.error("Failed to load projects", { err });
    res.status(500).json({ error: err.message || "Failed to load projects" });
  }
});

/**
 * GET /api/dashboard/overview
 * Returns accessible projects (owner + team), deployment statistics, recent builds, and activity timeline.
 */
router.get("/dashboard/overview", requireAuth, async (req, res) => {
  try {
    const userId = req.auth.userId;
    const { projects, sharedProjectIds } = await fetchAccessibleProjects(userId);
    const safeProjects = projects.map(serializeProjectSafe);
    const accessibleWhere =
      sharedProjectIds.length > 0
        ? getAccessibleProjectsWhere(userId)
        : { userId };

    const recentBuildsRaw =
      typeof prisma.build?.findMany === "function"
        ? await prisma.build
            .findMany({
              where: { preview: { project: accessibleWhere } },
              include: {
                preview: {
                  select: {
                    id: true,
                    prNumber: true,
                    url: true,
                    project: {
                      select: { id: true, repoOwner: true, repoName: true, framework: true }
                    }
                  }
                }
              },
              orderBy: { queuedAt: "desc" },
              take: 15
            })
            .catch(() => [])
        : [];

    const [totalBuildsDb, completedDb, failedDb, auditEntries, unreadNotifications, recentNotifications] = await Promise.all([
      typeof prisma.build?.count === "function"
        ? prisma.build.count({ where: { preview: { project: accessibleWhere } } }).catch(() => null)
        : Promise.resolve(null),
      typeof prisma.build?.count === "function"
        ? prisma.build
            .count({ where: { status: "COMPLETED", preview: { project: accessibleWhere } } })
            .catch(() => null)
        : Promise.resolve(null),
      typeof prisma.build?.count === "function"
        ? prisma.build
            .count({ where: { status: "FAILED", preview: { project: accessibleWhere } } })
            .catch(() => null)
        : Promise.resolve(null),
      typeof prisma.auditLog?.findMany === "function"
        ? prisma.auditLog
            .findMany({
              where: { actorUserId: userId },
              orderBy: { createdAt: "desc" },
              take: 15
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof prisma.notification?.count === "function"
        ? prisma.notification.count({ where: { userId, isRead: false } }).catch(() => 0)
        : Promise.resolve(0),
      typeof prisma.notification?.findMany === "function"
        ? prisma.notification
            .findMany({
              where: { userId },
              orderBy: { createdAt: "desc" },
              take: 20
            })
            .catch(() => [])
        : Promise.resolve([])
    ]);

    const formattedBuilds = (recentBuildsRaw || []).map(formatRecentBuild);

    const completedFallback = formattedBuilds.filter((b) => b.status === "COMPLETED").length;
    const failedFallback = formattedBuilds.filter((b) => b.status === "FAILED").length;
    const completedBuilds =
      typeof completedDb === "number" && (completedDb > 0 || completedFallback === 0)
        ? completedDb
        : completedFallback;
    const failedBuilds =
      typeof failedDb === "number" && (failedDb > 0 || failedFallback === 0)
        ? failedDb
        : failedFallback;
    const totalBuilds =
      typeof totalBuildsDb === "number" && (totalBuildsDb > 0 || formattedBuilds.length === 0)
        ? totalBuildsDb
        : formattedBuilds.length;

    const stats = computeDeploymentStats({
      projects: safeProjects,
      builds: formattedBuilds,
      totalBuilds,
      completedBuilds,
      failedBuilds
    });

    const activity = buildActivityTimeline(formattedBuilds, auditEntries, { limit: 20 });

    return res.json({
      projects: safeProjects,
      stats,
      recentBuilds: formattedBuilds,
      activity,
      notifications: recentNotifications || [],
      unreadNotificationCount:
        typeof unreadNotifications === "number" ? unreadNotifications : 0
    });
  } catch (err) {
    logger.error("Failed to load dashboard overview", { err });
    return res.status(500).json({ error: "failed_to_load_dashboard" });
  }
});

/**
 * GET /api/dashboard/activity?category=all|builds|collaboration&projectId=...&limit=40
 */
router.get("/dashboard/activity", requireAuth, async (req, res) => {
  try {
    const userId = req.auth.userId;
    const category = typeof req.query?.category === "string" ? req.query.category : "all";
    const projectIdFilter =
      typeof req.query?.projectId === "string" && req.query.projectId.trim()
        ? req.query.projectId.trim()
        : null;
    const parsedLimit = parseInt(req.query?.limit, 10);
    const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 40;

    const accessibleWhere = getAccessibleProjectsWhere(userId);
    const buildWhere = projectIdFilter
      ? { preview: { projectId: projectIdFilter, project: accessibleWhere } }
      : { preview: { project: accessibleWhere } };

    const [recentBuildsRaw, auditEntries] = await Promise.all([
      typeof prisma.build?.findMany === "function"
        ? prisma.build
            .findMany({
              where: buildWhere,
              include: {
                preview: {
                  select: {
                    id: true,
                    prNumber: true,
                    url: true,
                    project: {
                      select: { id: true, repoOwner: true, repoName: true, framework: true }
                    }
                  }
                }
              },
              orderBy: { queuedAt: "desc" },
              take: limit
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof prisma.auditLog?.findMany === "function"
        ? prisma.auditLog
            .findMany({
              where: { actorUserId: userId },
              orderBy: { createdAt: "desc" },
              take: limit
            })
            .catch(() => [])
        : Promise.resolve([])
    ]);

    const formattedBuilds = (recentBuildsRaw || []).map(formatRecentBuild);
    const allActivity = buildActivityTimeline(formattedBuilds, auditEntries, {
      category,
      limit: limit * 2
    });
    const activity = projectIdFilter
      ? allActivity.filter((item) => !item.projectId || item.projectId === projectIdFilter).slice(0, limit)
      : allActivity.slice(0, limit);

    return res.json({ activity });
  } catch (err) {
    logger.error("Failed to load deployment activity feed", { err });
    return res.status(500).json({ error: "failed_to_load_activity" });
  }
});

export default router;
