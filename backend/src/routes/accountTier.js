// backend/src/routes/accountTier.js
import express from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { getTierLimits, compareTier, normalizeTier } from "../middleware/tierLimits.js";
import { isPortAllowedForTier } from "../middleware/subscription.js";
import { removeContainer, resolveContainerResourceLimits } from "../services/dockerService.js";
import { releasePreviewPorts } from "../services/portService.js";
import { logger } from "../utils/logger.js";
import { recordHttpAudit } from "../services/auditService.js";
import { issueUserSessionToken } from "../utils/jwtHelper.js";

const router = express.Router();

const VALID_TIERS = ["FREE", "HOBBY", "PRO", "ENTERPRISE"];

function isActiveOrAllocatedPreview(pre) {
  return Boolean(
    pre &&
    (pre.status === "live" || pre.status === "building" || pre.containerName || pre.port != null)
  );
}

function findRetainedPreviewsRequiringReprovision(keptPreviews, currentTier, targetTier) {
  const curLimits = resolveContainerResourceLimits(currentTier);
  const tgtLimits = resolveContainerResourceLimits(targetTier);
  const cgroupsShrank =
    curLimits.memory !== tgtLimits.memory ||
    curLimits.cpus !== tgtLimits.cpus ||
    curLimits.pidsLimit !== tgtLimits.pidsLimit;

  return keptPreviews.filter((pre) => {
    if (!isActiveOrAllocatedPreview(pre)) return false;
    if (cgroupsShrank) return true;
    return pre.port != null && !isPortAllowedForTier(pre.port, targetTier);
  });
}

const PREVIEW_RETENTION_PRIORITY = {
  live: 0,
  building: 1,
};

function getPreviewRetentionPriority(status) {
  return Object.prototype.hasOwnProperty.call(PREVIEW_RETENTION_PRIORITY, status)
    ? PREVIEW_RETENTION_PRIORITY[status]
    : 2;
}

function compareByIdAsc(a, b) {
  const idA = String(a?.id ?? "");
  const idB = String(b?.id ?? "");
  if (idA < idB) return -1;
  if (idA > idB) return 1;
  return 0;
}

async function fetchActiveDowngradeSnapshot(client, userId) {
  return client.project.findMany({
    where: { userId, isArchived: false },
    orderBy: { id: "asc" },
    include: {
      previews: {
        where: { status: { not: "deleted" } },
        orderBy: { id: "asc" },
      },
    },
  });
}

function computeDowngradePlan(rawProjects, currentTier, targetTier, limits) {
  const maxProjects = limits.maxProjects;
  const maxPreviews = limits.maxPreviews;

  // Filter active items & sort deterministically even when unit mocks ignore where/orderBy.
  const projects = (rawProjects || [])
    .filter((p) => p && !p.isArchived)
    .sort(compareByIdAsc)
    .map((p) => ({
      ...p,
      previews: (p.previews || [])
        .filter((pre) => pre && pre.status !== "deleted")
        .sort(compareByIdAsc),
    }));

  const totalPreviews = projects.reduce((acc, p) => acc + p.previews.length, 0);

  let projectsToKeep = projects;
  let projectsToDelete = [];
  if (Number.isFinite(maxProjects) && projects.length > maxProjects) {
    projectsToKeep = projects.slice(0, maxProjects);
    projectsToDelete = projects.slice(maxProjects);
  }

  const previewsInKeptProjects = projectsToKeep
    .flatMap((p) =>
      p.previews.map((pre) => ({
        ...pre,
        projectId: p.id,
      }))
    )
    .sort((a, b) => {
      const priorityDiff =
        getPreviewRetentionPriority(a.status) - getPreviewRetentionPriority(b.status);
      return priorityDiff !== 0 ? priorityDiff : compareByIdAsc(a, b);
    });

  const previewsInDeletedProjects = projectsToDelete.flatMap((p) =>
    p.previews.map((pre) => ({
      ...pre,
      projectId: p.id,
    }))
  );

  let previewsToDeleteFromKept = [];
  if (Number.isFinite(maxPreviews) && previewsInKeptProjects.length > maxPreviews) {
    previewsToDeleteFromKept = previewsInKeptProjects.slice(maxPreviews);
  }

  const allPreviewsToDelete = [
    ...previewsInDeletedProjects,
    ...previewsToDeleteFromKept,
  ];
  const projectIdsToDelete = projectsToDelete.map((p) => p.id);
  const previewIdsToDelete = allPreviewsToDelete.map((p) => p.id);
  const deletedPreviewIdSet = new Set(previewIdsToDelete);
  const retainedPreviews = previewsInKeptProjects.filter(
    (pre) => !deletedPreviewIdSet.has(pre.id)
  );
  const retainedToReprovision = findRetainedPreviewsRequiringReprovision(
    retainedPreviews,
    currentTier,
    targetTier
  );
  const retainedReprovisionIds = retainedToReprovision.map((p) => p.id);

  const responseSummary = {
    needsCleanup: projectIdsToDelete.length > 0 || previewIdsToDelete.length > 0,
    currentTier,
    newTier: targetTier,
    totalProjects: projects.length,
    totalPreviews,
    willDeleteProjects: projectsToDelete.map((p) => ({
      id: p.id,
      repoOwner: p.repoOwner,
      repoName: p.repoName,
    })),
    willDeletePreviews: allPreviewsToDelete.map((pre) => ({
      id: pre.id,
      projectId: pre.projectId,
      prNumber: pre.prNumber,
      status: pre.status,
    })),
  };

  return {
    allPreviewsToDelete,
    projectIdsToDelete,
    previewIdsToDelete,
    retainedToReprovision,
    retainedReprovisionIds,
    responseSummary,
  };
}

async function runInTransaction(fn) {
  if (typeof prisma.$transaction === "function") {
    return prisma.$transaction(fn);
  }
  return fn(prisma);
}

async function removeContainersBestEffort(containers, contextMessage) {
  for (const [previewId, containerName] of containers.entries()) {
    if (!containerName) continue;
    try {
      await removeContainer(containerName);
    } catch (e) {
      logger.warn(contextMessage, {
        previewId,
        containerName,
        err: e,
      });
    }
  }
}

/**
 * Core handler for changing account tier.
 * Exported for testability.
 */
export async function handleChangeTier(req, res) {
  try {
    const { newTier, confirmCleanup, paymentToken } = req.body || {};
    const user = req.auth?.user;

    if (!user || !user.id) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    if (!newTier || typeof newTier !== "string") {
      return res.status(400).json({ error: "newTier is required" });
    }

    const upperTier = newTier.trim().toUpperCase();
    if (!VALID_TIERS.includes(upperTier)) {
      return res.status(400).json({ error: "Invalid tier", allowed: VALID_TIERS });
    }

    const targetTier = upperTier;
    const currentTier = normalizeTier(user.tier);
    const tierComparison = compareTier(currentTier, targetTier);
    const limits = getTierLimits(targetTier);

    // If not actually changing, just echo back
    if (tierComparison === 0) {
      return res.json({
        needsCleanup: false,
        changed: false,
        currentTier,
        newTier: targetTier,
      });
    }

    // If upgrading (target > current) → enforce payment authorization
    if (tierComparison === 1) {
      const adminToken = req.headers?.["x-admin-token"];
      const clientPaymentToken = paymentToken || req.headers?.["x-payment-token"];
      const isDev = process.env.NODE_ENV !== "production";
      const selfServeAllowed = process.env.ALLOW_SELF_SERVE_UPGRADES === "true" || isDev;
      const hasAdminAuth = Boolean(process.env.ADMIN_SECRET && adminToken === process.env.ADMIN_SECRET);

      if (!selfServeAllowed && !hasAdminAuth && !clientPaymentToken) {
        await recordHttpAudit(req, {
          actorUserId: user.id,
          action: "TIER_UPGRADE_DENIED",
          resourceType: "User",
          resourceId: user.id,
          status: "DENIED",
          metadata: { currentTier, targetTier }
        });
        return res.status(402).json({
          error: "payment_required",
          message: `Upgrades to ${targetTier} require valid payment verification or admin authorization.`
        });
      }

      const updatedUser = await prisma.user.update({
        where: { id: user.id },
        data: { tier: targetTier },
      });

      const token = issueUserSessionToken(updatedUser, { expiresIn: "7d" });

      await recordHttpAudit(req, {
        actorUserId: updatedUser.id,
        action: "TIER_UPGRADED",
        resourceType: "User",
        resourceId: updatedUser.id,
        status: "SUCCESS",
        metadata: { currentTier, targetTier }
      });

      return res.json({
        needsCleanup: false,
        changed: true,
        currentTier,
        newTier: targetTier,
        token,
      });
    }

    // From here on → it's a downgrade (target < current).
    // Lock the user row, evaluate the snapshot, release ports, apply deletions/resets,
    // and commit the downgraded tier atomically before removing Docker containers.
    const txResult = await runInTransaction(async (tx) => {
      let effectiveCurrentTier = currentTier;
      if (typeof tx.$queryRaw === "function") {
        const lockedRows = await tx.$queryRaw`
          SELECT id, tier FROM "User" WHERE id = ${user.id} FOR UPDATE
        `;
        if (Array.isArray(lockedRows) && lockedRows[0]?.tier) {
          effectiveCurrentTier = normalizeTier(lockedRows[0].tier);
        }
      }

      const lockedComparison = compareTier(effectiveCurrentTier, targetTier);
      if (lockedComparison === 0) {
        return { unchanged: true, effectiveCurrentTier };
      }
      if (lockedComparison === 1) {
        return { conflict: true };
      }

      const txProjects = await fetchActiveDowngradeSnapshot(tx, user.id);
      const plan = computeDowngradePlan(
        txProjects,
        effectiveCurrentTier,
        targetTier,
        limits
      );

      // Dry-run when cleanup is needed and user has not confirmed yet
      if (plan.responseSummary.needsCleanup && !confirmCleanup) {
        return { dryRun: true, plan };
      }

      const allPreviewIdsToDelete = [...plan.previewIdsToDelete];
      const previewIdSet = new Set(allPreviewIdsToDelete);
      const containersToRemove = new Map();
      for (const pre of [...plan.allPreviewsToDelete, ...plan.retainedToReprovision]) {
        if (pre.containerName) {
          containersToRemove.set(pre.id, pre.containerName);
        }
      }

      if (plan.projectIdsToDelete.length > 0) {
        const projectPreviews = await tx.preview.findMany({
          where: { projectId: { in: plan.projectIdsToDelete } },
          select: { id: true, containerName: true },
        });
        for (const pre of projectPreviews || []) {
          if (!previewIdSet.has(pre.id)) {
            previewIdSet.add(pre.id);
            allPreviewIdsToDelete.push(pre.id);
          }
          if (pre.containerName) {
            containersToRemove.set(pre.id, pre.containerName);
          }
        }
      }

      // Release port leases inside the transaction BEFORE preview.deleteMany triggers
      // PortAllocation.previewId ON DELETE SET NULL.
      const allAffectedPreviewIds = [
        ...new Set([...allPreviewIdsToDelete, ...plan.retainedReprovisionIds]),
      ];
      for (const previewId of allAffectedPreviewIds) {
        await releasePreviewPorts({ previewId, client: tx });
      }

      if (plan.retainedReprovisionIds.length > 0) {
        await tx.preview.updateMany({
          where: { id: { in: plan.retainedReprovisionIds } },
          data: {
            status: "error",
            url: null,
            containerName: null,
            port: null,
            activeBuildId: null,
            healthStatus: "STOPPED",
            healthError:
              "Account tier downgraded; rebuild preview to apply updated resource and port limits",
          },
        });
      }

      if (allPreviewIdsToDelete.length > 0) {
        // Cascade delete child metrics first to satisfy foreign key integrity
        await tx.previewMetric.deleteMany({
          where: { previewId: { in: allPreviewIdsToDelete } },
        });

        await tx.preview.deleteMany({
          where: { id: { in: allPreviewIdsToDelete } },
        });
      }

      if (plan.projectIdsToDelete.length > 0) {
        await tx.project.deleteMany({
          where: { id: { in: plan.projectIdsToDelete } },
        });
      }

      const updatedUser = await tx.user.update({
        where: { id: user.id },
        data: { tier: targetTier },
      });

      return {
        effectiveCurrentTier,
        plan,
        updatedUser,
        containersToRemove,
      };
    });

    if (txResult.unchanged) {
      return res.json({
        needsCleanup: false,
        changed: false,
        currentTier: txResult.effectiveCurrentTier,
        newTier: targetTier,
      });
    }

    if (txResult.conflict) {
      return res.status(409).json({
        error: "tier_changed_concurrently",
        message: "Account tier changed concurrently; retry request.",
      });
    }

    if (txResult.dryRun) {
      return res.json(txResult.plan.responseSummary);
    }

    // Best-effort container cleanup runs AFTER transaction commit so DB tier/quota state
    // cannot be raced while slow Docker commands execute.
    await removeContainersBestEffort(
      txResult.containersToRemove,
      "Failed to remove container during tier downgrade"
    );

    const { plan, updatedUser, effectiveCurrentTier } = txResult;
    const deletedProjectsCount = plan.projectIdsToDelete.length;
    const deletedPreviewsCount = plan.previewIdsToDelete.length;
    const reprovisionedPreviewsCount = plan.retainedReprovisionIds.length;

    const token = issueUserSessionToken(
      updatedUser || { id: user.id, tier: targetTier, tokenVersion: user.tokenVersion },
      { expiresIn: "7d" }
    );

    await recordHttpAudit(req, {
      actorUserId: updatedUser?.id || user.id,
      action: "TIER_DOWNGRADED",
      resourceType: "User",
      resourceId: updatedUser?.id || user.id,
      status: "SUCCESS",
      metadata: {
        currentTier: effectiveCurrentTier,
        targetTier,
        deletedProjectsCount,
        deletedPreviewsCount,
        reprovisionedPreviewsCount,
      },
    });

    return res.json({
      ...plan.responseSummary,
      needsCleanup: false,
      changed: true,
      token,
      deletedProjectsCount,
      deletedPreviewsCount,
      reprovisionedPreviewsCount,
    });
  } catch (err) {
    logger.error("Failed to change account tier", { err });
    return res.status(500).json({ error: "internal_error" });
  }
}

router.post("/change-tier", requireAuth, handleChangeTier);

export default router;
