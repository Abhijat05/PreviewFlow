// backend/src/routes/previews.js
import express from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { decryptSecret, serializeProjectSafe } from "../services/cryptoService.js";
import { closeOrDeletePreview } from "../services/buildOrchestrator.js";
import { parseExpirationInput } from "../services/previewExpirationService.js";
import { compareRepoCommits } from "../services/githubRepoService.js";
import { recordHttpAudit } from "../services/auditService.js";
import { logger } from "../utils/logger.js";

const router = express.Router();

let previewCloserOverride = null;

export function setPreviewDetailsCloser(fn) {
  previewCloserOverride = fn || null;
}

export function resetPreviewDetailsCloser() {
  previewCloserOverride = null;
}

function getPreviewCloser() {
  return previewCloserOverride || closeOrDeletePreview;
}

function formatPreviewDto(preview) {
  if (!preview || typeof preview !== "object") return preview;
  const { project: _proj, builds: _builds, buildLogs: _logs, ...rest } = preview;
  return {
    ...rest,
    expiresAt: preview.expiresAt || null
  };
}

function formatBuildSummary(build) {
  if (!build || typeof build !== "object") return null;
  const startMs = build.startedAt ? new Date(build.startedAt).getTime() : null;
  const endMs = build.completedAt
    ? new Date(build.completedAt).getTime()
    : build.failedAt
      ? new Date(build.failedAt).getTime()
      : build.cancelledAt
        ? new Date(build.cancelledAt).getTime()
        : null;
  const durationSec =
    startMs !== null && endMs !== null && endMs >= startMs
      ? Math.round(((endMs - startMs) / 1000) * 10) / 10
      : null;

  const logText = typeof build.buildLogs === "string" ? build.buildLogs : "";
  const logLineCount = logText ? logText.split(/\r?\n/).filter(Boolean).length : 0;

  return {
    id: build.id,
    previewId: build.previewId,
    buildNumber: build.buildNumber,
    commitSha: build.commitSha,
    commitMessage: build.commitMessage || null,
    branch: build.branch,
    source: build.source,
    status: build.status,
    attempt: build.attempt ?? 1,
    maxAttempts: build.maxAttempts ?? 3,
    queuedAt: build.queuedAt ?? null,
    startedAt: build.startedAt || null,
    completedAt: build.completedAt || null,
    failedAt: build.failedAt || null,
    cancelledAt: build.cancelledAt || null,
    durationSec,
    logLineCount,
    errorMessage: build.errorMessage || null,
    exitCode: build.exitCode ?? null
  };
}

function isRealCommitSha(sha) {
  if (typeof sha !== "string") return false;
  const trimmed = sha.trim();
  if (!trimmed || trimmed === "pr-head" || trimmed === "HEAD") return false;
  return /^[0-9a-fA-F]{6,64}$/.test(trimmed);
}

async function loadAuthorizedPreview(req, res) {
  const previewId = req.params?.id;
  if (!previewId) {
    res.status(400).json({ error: "missing_preview_id" });
    return null;
  }

  const preview = await prisma.preview.findUnique({
    where: { id: previewId },
    include: { project: true }
  });

  if (!preview || !preview.project) {
    res.status(404).json({ error: "preview_not_found" });
    return null;
  }

  if (preview.project.userId !== req.auth?.userId) {
    res.status(403).json({ error: "forbidden" });
    return null;
  }

  return preview;
}

/**
 * GET /api/previews/:id
 * Returns deployment details, safe parent project metadata, and build run summaries.
 */
export async function handleGetPreviewDetails(req, res) {
  try {
    const preview = await loadAuthorizedPreview(req, res);
    if (!preview) return;

    const rawBuilds =
      typeof prisma.build?.findMany === "function"
        ? (await prisma.build.findMany({
            where: { previewId: preview.id },
            orderBy: { buildNumber: "desc" },
            take: 30
          })) || []
        : [];

    const builds = rawBuilds.map(formatBuildSummary).filter(Boolean);
    const activeBuild =
      builds.find((b) => b.id === preview.activeBuildId) ||
      builds.find((b) => b.status === "RUNNING" || b.status === "QUEUED" || b.status === "RETRYING") ||
      null;
    const latestBuild =
      builds.find((b) => b.id === preview.latestBuildId) || builds[0] || null;

    return res.json({
      preview: formatPreviewDto(preview),
      project: serializeProjectSafe(preview.project),
      activeBuild,
      latestBuild,
      builds
    });
  } catch (err) {
    logger.error("Failed to load preview details", { previewId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_load_preview_details" });
  }
}

/**
 * PATCH /api/previews/:id/expiration
 * Sets, extends, or clears a preview deployment's automatic expiration timestamp.
 */
export async function handleUpdatePreviewExpiration(req, res) {
  try {
    const preview = await loadAuthorizedPreview(req, res);
    if (!preview) return;

    const parsed = parseExpirationInput(req.body || {});
    if (!parsed.valid) {
      return res.status(400).json({ error: "invalid_expiration", message: parsed.error });
    }

    const updated = await prisma.preview.update({
      where: { id: preview.id },
      data: { expiresAt: parsed.expiresAt }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PREVIEW_EXPIRATION_UPDATED",
      resourceType: "Preview",
      resourceId: preview.id,
      status: "SUCCESS",
      metadata: {
        expiresAt: parsed.expiresAt ? parsed.expiresAt.toISOString() : null
      }
    });

    return res.json({
      ok: true,
      preview: formatPreviewDto(updated)
    });
  } catch (err) {
    logger.error("Failed to update preview expiration", { previewId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_update_expiration" });
  }
}

/**
 * POST /api/previews/:id/cleanup
 * Immediately tears down preview containers/ports, marks deleted, and clears expiresAt.
 */
export async function handleCleanupPreview(req, res) {
  try {
    const preview = await loadAuthorizedPreview(req, res);
    if (!preview) return;

    const closer = getPreviewCloser();
    const closed = await closer({
      previewId: preview.id,
      project: preview.project,
      prNumber: preview.prNumber,
      reason: req.body?.reason || "Manual preview cleanup",
      userId: req.auth.userId
    });

    const updated = await prisma.preview
      .update({
        where: { id: preview.id },
        data: { expiresAt: null }
      })
      .catch(() => closed || { ...preview, status: "deleted", url: null, expiresAt: null });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PREVIEW_CLEANED_UP",
      resourceType: "Preview",
      resourceId: preview.id,
      status: "SUCCESS",
      metadata: {
        projectId: preview.projectId,
        prNumber: preview.prNumber
      }
    });

    return res.json({
      ok: true,
      preview: formatPreviewDto(updated)
    });
  } catch (err) {
    logger.error("Failed to clean up preview", { previewId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_cleanup_preview" });
  }
}

/**
 * GET /api/previews/:id/compare?baseBuildId=...&headBuildId=...
 * Compares two builds on a preview (metadata, duration delta, and optional GitHub file diff).
 */
export async function handleComparePreviewBuilds(req, res) {
  try {
    const preview = await loadAuthorizedPreview(req, res);
    if (!preview) return;

    const rawBuilds =
      typeof prisma.build?.findMany === "function"
        ? (await prisma.build.findMany({
            where: { previewId: preview.id },
            orderBy: { buildNumber: "desc" },
            take: 30
          })) || []
        : [];

    const builds = rawBuilds.map(formatBuildSummary).filter(Boolean);
    if (builds.length === 0) {
      return res.json({
        previewId: preview.id,
        builds: [],
        baseBuild: null,
        headBuild: null,
        comparison: null
      });
    }

    const headId = typeof req.query?.headBuildId === "string" ? req.query.headBuildId.trim() : "";
    const baseId = typeof req.query?.baseBuildId === "string" ? req.query.baseBuildId.trim() : "";

    const headBuild = headId ? builds.find((b) => b.id === headId) : builds[0];
    const defaultBase =
      builds.find((b) => b.id !== headBuild?.id && b.commitSha !== headBuild?.commitSha) ||
      builds.find((b) => b.id !== headBuild?.id) ||
      headBuild;
    const baseBuild = baseId ? builds.find((b) => b.id === baseId) : defaultBase;

    if (!headBuild || !baseBuild) {
      return res.status(404).json({ error: "build_not_found" });
    }

    const durationDeltaSec =
      headBuild.durationSec !== null && baseBuild.durationSec !== null
        ? Math.round((headBuild.durationSec - baseBuild.durationSec) * 10) / 10
        : null;
    const logLineDelta = headBuild.logLineCount - baseBuild.logLineCount;
    const sameCommit = Boolean(
      headBuild.commitSha && baseBuild.commitSha && headBuild.commitSha === baseBuild.commitSha
    );

    const ghToken = decryptSecret(preview.project.accessToken) || req.auth?.accessToken || null;
    const compareBaseUrl = `https://github.com/${encodeURIComponent(preview.project.repoOwner)}/${encodeURIComponent(preview.project.repoName)}/compare/${encodeURIComponent(baseBuild.commitSha)}...${encodeURIComponent(headBuild.commitSha)}`;

    let diff = {
      githubCompared: false,
      status: sameCommit ? "identical" : null,
      aheadBy: 0,
      behindBy: 0,
      totalCommits: 0,
      htmlUrl: isRealCommitSha(baseBuild.commitSha) && isRealCommitSha(headBuild.commitSha) ? compareBaseUrl : null,
      files: [],
      warning: null
    };

    if (sameCommit) {
      diff.warning = "Both builds point to the same commit SHA.";
    } else if (!isRealCommitSha(baseBuild.commitSha) || !isRealCommitSha(headBuild.commitSha)) {
      diff.warning = "Full GitHub diff requires two pinned commit SHAs.";
    } else if (!ghToken) {
      diff.warning = "GitHub access token unavailable; showing build metadata comparison only.";
    } else {
      try {
        const ghCompare = await compareRepoCommits({
          repoOwner: preview.project.repoOwner,
          repoName: preview.project.repoName,
          baseSha: baseBuild.commitSha,
          headSha: headBuild.commitSha,
          accessToken: ghToken
        });
        diff = {
          ...ghCompare,
          htmlUrl: ghCompare.htmlUrl || compareBaseUrl,
          warning: null
        };
      } catch (ghErr) {
        logger.warn("GitHub commit compare fallback to metadata only", {
          previewId: preview.id,
          status: ghErr?.response?.status || null
        });
        diff.warning =
          ghErr?.response?.data?.message || ghErr?.message || "Unable to load GitHub file diff.";
      }
    }

    return res.json({
      previewId: preview.id,
      builds,
      baseBuild,
      headBuild,
      comparison: {
        sameCommit,
        statusChanged: headBuild.status !== baseBuild.status,
        durationDeltaSec,
        logLineDelta,
        ...diff
      }
    });
  } catch (err) {
    logger.error("Failed to compare preview builds", { previewId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_compare_builds" });
  }
}

router.get("/:id", requireAuth, handleGetPreviewDetails);
router.patch("/:id/expiration", requireAuth, handleUpdatePreviewExpiration);
router.post("/:id/cleanup", requireAuth, handleCleanupPreview);
router.get("/:id/compare", requireAuth, handleComparePreviewBuilds);

export default router;
