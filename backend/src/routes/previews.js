// backend/src/routes/previews.js
import express from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { decryptSecret, serializeProjectSafe } from "../services/cryptoService.js";
import { closeOrDeletePreview } from "../services/buildOrchestrator.js";
import { parseExpirationInput } from "../services/previewExpirationService.js";
import { compareRepoCommits } from "../services/githubRepoService.js";
import { recordHttpAudit } from "../services/auditService.js";
import {
  hasMinimumRole,
  loadAuthorizedPreview as loadAuthorizedPreviewWithRole
} from "../services/projectAccessService.js";
import { normalizeAnnotationTag } from "../utils/validation.js";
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

function formatAnnotationDto(row) {
  if (!row || typeof row !== "object") return null;
  return {
    id: row.id,
    previewId: row.previewId,
    buildId: row.buildId || null,
    buildNumber: row.build?.buildNumber ?? null,
    authorUserId: row.authorUserId,
    authorName: row.authorName || "Owner",
    tag: row.tag || "NOTE",
    body: row.body,
    createdAt: row.createdAt
  };
}

function isRealCommitSha(sha) {
  if (typeof sha !== "string") return false;
  const trimmed = sha.trim();
  if (!trimmed || trimmed === "pr-head" || trimmed === "HEAD") return false;
  return /^[0-9a-fA-F]{6,64}$/.test(trimmed);
}

async function loadAuthorizedPreview(req, res, minRole = "VIEWER") {
  const result = await loadAuthorizedPreviewWithRole(req, res, { minRole });
  if (!result) return null;
  req._previewRole = result.role;
  return result.preview;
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

    let annotations = [];
    if (typeof prisma.deploymentAnnotation?.findMany === "function") {
      try {
        const rawAnnotations =
          (await prisma.deploymentAnnotation.findMany({
            where: { previewId: preview.id },
            include: { build: { select: { id: true, buildNumber: true } } },
            orderBy: { createdAt: "desc" },
            take: 20
          })) || [];
        annotations = rawAnnotations.map(formatAnnotationDto).filter(Boolean);
      } catch {
        annotations = [];
      }
    }

    let domains = [];
    let aliases = [];
    if (typeof prisma.customDomain?.findMany === "function") {
      domains =
        (await prisma.customDomain
          .findMany({
            where: { targetPreviewId: preview.id },
            orderBy: { createdAt: "desc" }
          })
          .catch(() => [])) || [];
    }
    if (typeof prisma.deploymentAlias?.findMany === "function") {
      aliases =
        (await prisma.deploymentAlias
          .findMany({
            where: { targetPreviewId: preview.id },
            orderBy: { createdAt: "desc" }
          })
          .catch(() => [])) || [];
    }

    return res.json({
      preview: formatPreviewDto(preview),
      project: serializeProjectSafe({
        ...preview.project,
        currentUserRole: req._previewRole || "OWNER"
      }),
      activeBuild,
      latestBuild,
      builds,
      annotations,
      annotationCount: annotations.length,
      domains,
      aliases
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
    const preview = await loadAuthorizedPreview(req, res, "DEVELOPER");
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
    const preview = await loadAuthorizedPreview(req, res, "DEVELOPER");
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

/**
 * GET /api/previews/:id/annotations
 */
export async function handleListPreviewAnnotations(req, res) {
  try {
    const preview = await loadAuthorizedPreview(req, res);
    if (!preview) return;

    const buildIdFilter =
      typeof req.query?.buildId === "string" && req.query.buildId.trim()
        ? req.query.buildId.trim()
        : null;

    const rows =
      typeof prisma.deploymentAnnotation?.findMany === "function"
        ? (await prisma.deploymentAnnotation.findMany({
            where: buildIdFilter
              ? { previewId: preview.id, buildId: buildIdFilter }
              : { previewId: preview.id },
            include: { build: { select: { id: true, buildNumber: true } } },
            orderBy: { createdAt: "desc" },
            take: 50
          })) || []
        : [];

    return res.json({
      previewId: preview.id,
      annotations: rows.map(formatAnnotationDto).filter(Boolean)
    });
  } catch (err) {
    logger.error("Failed to list preview annotations", { previewId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_list_annotations" });
  }
}

/**
 * POST /api/previews/:id/annotations
 */
export async function handleCreatePreviewAnnotation(req, res) {
  try {
    const preview = await loadAuthorizedPreview(req, res, "DEVELOPER");
    if (!preview) return;

    const rawBody = typeof req.body?.body === "string" ? req.body.body.trim() : "";
    if (!rawBody || rawBody.length > 1000) {
      return res.status(400).json({
        error: "invalid_annotation_body",
        message: "Annotation note must be between 1 and 1000 characters."
      });
    }

    const tag = normalizeAnnotationTag(req.body?.tag);
    let buildId = null;
    if (typeof req.body?.buildId === "string" && req.body.buildId.trim()) {
      const candidateBuildId = req.body.buildId.trim();
      const buildRow = await prisma.build.findUnique({ where: { id: candidateBuildId } });
      if (!buildRow || buildRow.previewId !== preview.id) {
        return res.status(404).json({ error: "build_not_found" });
      }
      buildId = buildRow.id;
    }

    const actor = await prisma.user.findUnique({ where: { id: req.auth.userId } }).catch(() => null);
    const created = await prisma.deploymentAnnotation.create({
      data: {
        previewId: preview.id,
        buildId,
        authorUserId: req.auth.userId,
        authorName: actor?.name || actor?.email || "Owner",
        tag,
        body: rawBody
      },
      include: {
        build: { select: { id: true, buildNumber: true } }
      }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PREVIEW_ANNOTATION_CREATED",
      resourceType: "DeploymentAnnotation",
      resourceId: created.id,
      status: "SUCCESS",
      metadata: {
        previewId: preview.id,
        buildId,
        tag
      }
    });

    return res.status(201).json({
      annotation: formatAnnotationDto(created)
    });
  } catch (err) {
    logger.error("Failed to create preview annotation", { previewId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_create_annotation" });
  }
}

/**
 * DELETE /api/previews/:id/annotations/:annotationId
 */
export async function handleDeletePreviewAnnotation(req, res) {
  try {
    const preview = await loadAuthorizedPreview(req, res);
    if (!preview) return;

    const annotationId = req.params?.annotationId;
    if (!annotationId) {
      return res.status(400).json({ error: "missing_annotation_id" });
    }

    const existing = await prisma.deploymentAnnotation.findUnique({
      where: { id: annotationId }
    });
    if (!existing || existing.previewId !== preview.id) {
      return res.status(404).json({ error: "annotation_not_found" });
    }
    if (
      existing.authorUserId !== req.auth.userId &&
      !hasMinimumRole(req._previewRole, "ADMIN")
    ) {
      return res.status(403).json({ error: "forbidden" });
    }

    await prisma.deploymentAnnotation.delete({
      where: { id: existing.id }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PREVIEW_ANNOTATION_DELETED",
      resourceType: "DeploymentAnnotation",
      resourceId: existing.id,
      status: "SUCCESS",
      metadata: { previewId: preview.id }
    });

    return res.json({ deleted: true, id: existing.id });
  } catch (err) {
    logger.error("Failed to delete preview annotation", {
      previewId: req.params?.id,
      annotationId: req.params?.annotationId,
      err
    });
    return res.status(500).json({ error: "failed_to_delete_annotation" });
  }
}

router.get("/:id", requireAuth, handleGetPreviewDetails);
router.patch("/:id/expiration", requireAuth, handleUpdatePreviewExpiration);
router.post("/:id/cleanup", requireAuth, handleCleanupPreview);
router.get("/:id/compare", requireAuth, handleComparePreviewBuilds);
router.get("/:id/annotations", requireAuth, handleListPreviewAnnotations);
router.post("/:id/annotations", requireAuth, handleCreatePreviewAnnotation);
router.delete("/:id/annotations/:annotationId", requireAuth, handleDeletePreviewAnnotation);

export default router;
