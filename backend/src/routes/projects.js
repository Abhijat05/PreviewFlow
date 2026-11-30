// backend/src/routes/projects.js
import express from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { assertRepoQuota } from "../middleware/subscription.js";
import { getTierLimits } from "../middleware/tierLimits.js";
import {
  serializeProjectSafe,
  encryptSecret,
  decryptSecret
} from "../services/cryptoService.js";
import {
  computeValueLast4,
  serializeEnvVarSafe
} from "../services/projectEnvService.js";
import {
  fetchRepoBranches,
  registerProjectWebhook,
  unregisterProjectWebhook,
  inspectRepoBuildHints
} from "../services/githubRepoService.js";
import { enforceBuildQuota } from "../services/quotaService.js";
import { triggerBuild, closeOrDeletePreview } from "../services/buildOrchestrator.js";
import { recordHttpAudit } from "../services/auditService.js";
import { createNotification } from "../services/notificationService.js";
import {
  ASSIGNABLE_PROJECT_ROLES,
  hasMinimumRole,
  loadAuthorizedProject as loadAuthorizedProjectWithRole,
  normalizeProjectRole
} from "../services/projectAccessService.js";
import {
  BUILD_PRESETS,
  validateEnvVarKey,
  normalizeFrameworkPreset,
  normalizeProjectDisplayName,
  isValidBranchName,
  normalizeAllowedBranches,
  normalizeRepoRelativePath,
  normalizeBuildCommand,
  normalizeCustomDomain,
  normalizeAliasSlug,
  normalizeEnvironmentName,
  normalizeBranchPattern,
  normalizeHealthCheckPath,
  MAX_PREVIEW_TTL_HOURS
} from "../utils/validation.js";
import {
  buildDomainSetupInstructions,
  generateDomainVerificationToken,
  verifyCustomDomainDns
} from "../services/domainService.js";
import { logger } from "../utils/logger.js";

const router = express.Router();
const MAX_ENV_VALUE_BYTES = 16384;

let projectBuildTrigger = triggerBuild;
let projectPreviewCloser = closeOrDeletePreview;

/**
 * Overrides the build trigger implementation (used by isolated route tests).
 */
export function setProjectBuildTrigger(fn) {
  projectBuildTrigger = typeof fn === "function" ? fn : triggerBuild;
}

/**
 * Restores the default build orchestrator trigger.
 */
export function resetProjectBuildTrigger() {
  projectBuildTrigger = triggerBuild;
}

/**
 * Overrides the preview teardown implementation (used by isolated route tests).
 */
export function setProjectPreviewCloser(fn) {
  projectPreviewCloser = typeof fn === "function" ? fn : closeOrDeletePreview;
}

/**
 * Restores the default preview teardown handler.
 */
export function resetProjectPreviewCloser() {
  projectPreviewCloser = closeOrDeletePreview;
}

function toSafeProject(project) {
  if (!project || typeof project !== "object") return project;
  const { envVars: _envVars, _currentUserRole, ...rest } = project;
  return serializeProjectSafe({
    ...rest,
    ...(typeof _currentUserRole === "string" ? { currentUserRole: _currentUserRole } : {})
  });
}

/**
 * Loads a project by `:id` and enforces project RBAC, sending 400/403/404 and returning null on failure.
 */
async function loadAuthorizedProject(req, res, includeOrOptions = undefined) {
  let include;
  let minRole = "VIEWER";
  if (includeOrOptions && typeof includeOrOptions === "object") {
    if (
      Object.prototype.hasOwnProperty.call(includeOrOptions, "minRole") ||
      Object.prototype.hasOwnProperty.call(includeOrOptions, "include")
    ) {
      minRole = includeOrOptions.minRole || "VIEWER";
      include = includeOrOptions.include;
    } else {
      include = includeOrOptions;
    }
  }

  const result = await loadAuthorizedProjectWithRole(req, res, { minRole, include });
  if (!result) return null;
  result.project._currentUserRole = result.role;
  return result.project;
}

/**
 * Loads an environment variable by `:envId` and enforces parent project scoping (404 otherwise).
 */
async function loadAuthorizedEnvVar(req, res, project) {
  const envId = req.params?.envId;
  if (!envId || typeof envId !== "string") {
    res.status(400).json({ error: "missing_env_id" });
    return null;
  }

  const envRow = await prisma.projectEnvVar.findUnique({ where: { id: envId } });
  if (!envRow || envRow.projectId !== project.id) {
    res.status(404).json({ error: "env_var_not_found" });
    return null;
  }

  return envRow;
}

function resolveGithubToken(project, req) {
  if (project?.accessToken) {
    try {
      const decrypted = decryptSecret(project.accessToken);
      if (decrypted) return decrypted;
    } catch {
      // Fall back cleanly to authenticated user token if project token decryption fails
    }
  }
  return req.auth?.accessToken || null;
}

async function closeActiveProjectPreviews(project, reason, userId) {
  const activePreviews = (project.previews || []).filter(
    (p) => String(p.status || "").toLowerCase() !== "deleted"
  );

  let closedCount = 0;
  for (const preview of activePreviews) {
    await projectPreviewCloser({
      previewId: preview.id,
      project,
      prNumber: preview.prNumber,
      reason,
      userId
    });
    closedCount++;
  }

  return closedCount;
}

function validateAndBuildProjectPatch(body = {}) {
  const data = {};

  if (Object.prototype.hasOwnProperty.call(body, "name")) {
    data.name = normalizeProjectDisplayName(body.name);
  }

  if (Object.prototype.hasOwnProperty.call(body, "framework")) {
    const rawFw = body.framework;
    if (rawFw === null || (typeof rawFw === "string" && !rawFw.trim())) {
      data.framework = null;
    } else {
      const normalizedFw = normalizeFrameworkPreset(rawFw);
      if (!normalizedFw) {
        return { error: "invalid_framework" };
      }
      data.framework = normalizedFw;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "defaultBranch")) {
    if (!isValidBranchName(body.defaultBranch)) {
      return { error: "invalid_branch_name" };
    }
    data.defaultBranch = body.defaultBranch.trim();
  }

  if (Object.prototype.hasOwnProperty.call(body, "allowedBranches")) {
    data.allowedBranches = normalizeAllowedBranches(body.allowedBranches);
  }

  if (Object.prototype.hasOwnProperty.call(body, "allowForkBuilds")) {
    data.allowForkBuilds = Boolean(body.allowForkBuilds);
  }

  if (Object.prototype.hasOwnProperty.call(body, "enableGithubStatusSync")) {
    data.enableGithubStatusSync = Boolean(body.enableGithubStatusSync);
  }

  if (Object.prototype.hasOwnProperty.call(body, "enableGithubPrComments")) {
    data.enableGithubPrComments = Boolean(body.enableGithubPrComments);
  }

  if (Object.prototype.hasOwnProperty.call(body, "defaultPreviewTtlHours")) {
    const rawTtl = body.defaultPreviewTtlHours;
    if (rawTtl === null || rawTtl === "") {
      data.defaultPreviewTtlHours = null;
    } else {
      const parsedTtl = Number(rawTtl);
      if (!Number.isInteger(parsedTtl) || parsedTtl < 1 || parsedTtl > 720) {
        return { error: "invalid_preview_ttl" };
      }
      data.defaultPreviewTtlHours = parsedTtl;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "buildPreset")) {
    const rawPreset = body.buildPreset;
    if (rawPreset === null || (typeof rawPreset === "string" && !rawPreset.trim())) {
      data.buildPreset = null;
    } else {
      const normalizedPreset = normalizeFrameworkPreset(rawPreset);
      if (!normalizedPreset) {
        return { error: "invalid_framework" };
      }
      data.buildPreset = normalizedPreset;
      if (!Object.prototype.hasOwnProperty.call(body, "framework")) {
        data.framework = normalizedPreset;
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "rootDirectory")) {
    const rootCheck = normalizeRepoRelativePath(body.rootDirectory);
    if (!rootCheck.valid) {
      return { error: "invalid_path", message: rootCheck.error };
    }
    data.rootDirectory = rootCheck.value;
  }

  if (Object.prototype.hasOwnProperty.call(body, "outputDirectory")) {
    const outCheck = normalizeRepoRelativePath(body.outputDirectory, { allowDot: true });
    if (!outCheck.valid) {
      return { error: "invalid_path", message: outCheck.error };
    }
    data.outputDirectory = outCheck.value;
  }

  for (const field of ["installCommand", "buildCommand", "startCommand"]) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      const cmdCheck = normalizeBuildCommand(body[field]);
      if (!cmdCheck.valid) {
        return { error: "invalid_command", message: cmdCheck.error };
      }
      data[field] = cmdCheck.value;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "healthCheckPath")) {
    const pathCheck = normalizeHealthCheckPath(body.healthCheckPath);
    if (!pathCheck.valid) {
      return { error: "invalid_health_check_path", message: pathCheck.error };
    }
    data.healthCheckPath = pathCheck.value;
  }

  if (Object.prototype.hasOwnProperty.call(body, "autoRestartUnhealthy")) {
    data.autoRestartUnhealthy = Boolean(body.autoRestartUnhealthy);
  }

  return { error: null, data };
}

function formatProjectBuild(build) {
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
    errorMessage: build.errorMessage || null,
    exitCode: build.exitCode ?? null,
    prNumber: build.preview?.prNumber ?? null,
    previewUrl: build.preview?.url || null,
    previewStatus: build.preview?.status || null,
    annotationCount: Number(build._count?.annotations) || 0
  };
}

function matchesBuildSearch(build, q) {
  if (!q) return true;
  const normalizedQ = q.startsWith("#") ? q.slice(1) : q;
  if (String(build.commitSha || "").toLowerCase().includes(q)) return true;
  if (String(build.commitMessage || "").toLowerCase().includes(q)) return true;
  if (String(build.branch || "").toLowerCase().includes(q)) return true;
  if (String(build.errorMessage || "").toLowerCase().includes(q)) return true;
  if (normalizedQ && String(build.buildNumber ?? "").includes(normalizedQ)) return true;
  if (normalizedQ && build.prNumber !== null && build.prNumber !== undefined) {
    if (String(build.prNumber).includes(normalizedQ)) return true;
  }
  return false;
}

function filterProjectBuilds(builds, query = {}) {
  const q = typeof query.q === "string" ? query.q.trim().toLowerCase() : "";
  const status = typeof query.status === "string" ? query.status.trim().toUpperCase() : "";
  const branch = typeof query.branch === "string" ? query.branch.trim() : "";
  const hasPrFilter = query.prNumber !== undefined && query.prNumber !== "";
  const prNumber = hasPrFilter ? Number.parseInt(query.prNumber, 10) : null;

  return builds.filter((build) => {
    if (q && !matchesBuildSearch(build, q)) return false;
    if (status && status !== "ALL" && String(build.status || "").toUpperCase() !== status) {
      return false;
    }
    if (branch && branch !== "ALL" && build.branch !== branch) return false;
    if (hasPrFilter && (!Number.isInteger(prNumber) || build.prNumber !== prNumber)) return false;
    return true;
  });
}

function computeProjectBuildStats(builds) {
  let completed = 0;
  let failed = 0;
  let running = 0;
  let cancelled = 0;
  let superseded = 0;

  for (const build of builds) {
    const status = String(build.status || "").toUpperCase();
    if (status === "COMPLETED") completed++;
    else if (status === "FAILED") failed++;
    else if (status === "RUNNING" || status === "QUEUED" || status === "RETRYING") running++;
    else if (status === "CANCELLED") cancelled++;
    else if (status === "SUPERSEDED") superseded++;
  }

  const finished = completed + failed;
  return {
    total: builds.length,
    completed,
    failed,
    running,
    cancelled,
    superseded,
    successRate: finished > 0 ? Math.round((completed / finished) * 100) : null
  };
}

function parseBuildPagination(query = {}) {
  const parsedLimit = Number.parseInt(query.limit, 10);
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 25;
  const parsedOffset = Number.parseInt(query.offset, 10);
  const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;
  return { limit, offset };
}

/**
 * GET /api/projects (fallback when mounted standalone)
 */
export async function handleListProjects(req, res) {
  try {
    const projects = await prisma.project.findMany({
      where: { userId: req.auth.userId },
      include: { previews: { orderBy: { prNumber: "desc" } } }
    });

    return res.json((projects || []).map(toSafeProject));
  } catch (err) {
    logger.error("Failed to load projects", { err });
    return res.status(500).json({ error: "Failed to load projects" });
  }
}

/**
 * GET /api/projects/:id
 */
export async function handleGetProject(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, {
      previews: { orderBy: { prNumber: "desc" } }
    });
    if (!project) return;

    const envVarCount =
      typeof prisma.projectEnvVar?.count === "function"
        ? await prisma.projectEnvVar.count({ where: { projectId: project.id } })
        : 0;

    return res.json({
      project: toSafeProject(project),
      previews: project.previews || [],
      envVarCount
    });
  } catch (err) {
    logger.error("Failed to load project details", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_load_project" });
  }
}

/**
 * GET /api/projects/presets
 */
export function handleGetBuildPresets(_req, res) {
  return res.json({
    presets: Object.values(BUILD_PRESETS)
  });
}

/**
 * GET /api/projects/:id/detect
 */
export async function handleDetectProjectBuildConfig(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res);
    if (!project) return;

    const ghToken = resolveGithubToken(project, req);
    if (!ghToken) {
      return res.json({
        available: false,
        suggestedFramework: project.framework || null,
        packageManager: "npm",
        isMonorepo: Boolean(project.rootDirectory),
        workspaceCandidates: project.rootDirectory ? [project.rootDirectory] : []
      });
    }

    try {
      const hints = await inspectRepoBuildHints({
        repoOwner: project.repoOwner,
        repoName: project.repoName,
        branch: project.defaultBranch || "main",
        accessToken: ghToken
      });
      return res.json(hints);
    } catch (ghErr) {
      logger.warn("GitHub build hint detection fallback", {
        projectId: project.id,
        status: ghErr?.response?.status || null
      });
      return res.json({
        available: false,
        suggestedFramework: project.framework || null,
        packageManager: "npm",
        isMonorepo: Boolean(project.rootDirectory),
        workspaceCandidates: project.rootDirectory ? [project.rootDirectory] : []
      });
    }
  } catch (err) {
    logger.error("Failed to detect project build config", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_detect_build_config" });
  }
}

/**
 * PATCH /api/projects/:id
 */
export async function handlePatchProject(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const { error, message, data } = validateAndBuildProjectPatch(req.body || {});
    if (error) {
      return res.status(400).json(message ? { error, message } : { error });
    }

    const updatedFields = Object.keys(data);
    const updated =
      updatedFields.length > 0
        ? await prisma.project.update({ where: { id: project.id }, data })
        : project;

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_UPDATED",
      resourceType: "Project",
      resourceId: project.id,
      status: "SUCCESS",
      metadata: { updatedFields }
    });

    return res.json({ project: toSafeProject(updated) });
  } catch (err) {
    logger.error("Failed to update project settings", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_update_project" });
  }
}

/**
 * POST /api/projects/:id/archive
 */
export async function handleArchiveProject(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, {
      minRole: "OWNER",
      include: { previews: true }
    });
    if (!project) return;

    const closedPreviewsCount = await closeActiveProjectPreviews(
      project,
      "Project archived",
      req.auth.userId
    );

    const updated = await prisma.project.update({
      where: { id: project.id },
      data: {
        isArchived: true,
        archivedAt: new Date()
      }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_ARCHIVED",
      resourceType: "Project",
      resourceId: project.id,
      status: "SUCCESS",
      metadata: { closedPreviewsCount }
    });

    return res.json({
      project: toSafeProject(updated),
      closedPreviewsCount
    });
  } catch (err) {
    logger.error("Failed to archive project", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_archive_project" });
  }
}

/**
 * POST /api/projects/:id/unarchive
 */
export async function handleUnarchiveProject(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "OWNER" });
    if (!project) return;

    if (!project.isArchived) {
      return res.json({ project: toSafeProject(project) });
    }

    try {
      await assertRepoQuota(req.auth.user);
    } catch (quotaErr) {
      if (quotaErr?.code === "REPO_QUOTA_EXCEEDED") {
        await recordHttpAudit(req, {
          actorUserId: req.auth.userId,
          action: "PROJECT_UNARCHIVE_DENIED",
          resourceType: "Project",
          resourceId: project.id,
          status: "DENIED",
          metadata: { code: quotaErr.code }
        });
        return res.status(429).json({
          error: quotaErr.message,
          code: quotaErr.code
        });
      }
      throw quotaErr;
    }

    const updated = await prisma.project.update({
      where: { id: project.id },
      data: {
        isArchived: false,
        archivedAt: null
      }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_UNARCHIVED",
      resourceType: "Project",
      resourceId: project.id,
      status: "SUCCESS"
    });

    return res.json({ project: toSafeProject(updated) });
  } catch (err) {
    logger.error("Failed to unarchive project", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_unarchive_project" });
  }
}

/**
 * DELETE /api/projects/:id
 */
export async function handleDeleteProject(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, {
      minRole: "OWNER",
      include: { previews: true }
    });
    if (!project) return;

    const confirmRepo =
      typeof req.body?.confirmRepo === "string" ? req.body.confirmRepo.trim() : "";
    const fullRepoName = `${project.repoOwner}/${project.repoName}`;
    if (!confirmRepo || (confirmRepo !== project.repoName && confirmRepo !== fullRepoName)) {
      return res.status(400).json({ error: "confirmation_mismatch" });
    }

    const closedPreviewsCount = await closeActiveProjectPreviews(
      project,
      "Project deleted",
      req.auth.userId
    );

    const ghToken = resolveGithubToken(project, req);
    if (project.webhookId && ghToken) {
      await unregisterProjectWebhook({ project, accessToken: ghToken }).catch(() => false);
    }

    await prisma.project.delete({ where: { id: project.id } });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_DELETED",
      resourceType: "Project",
      resourceId: project.id,
      status: "SUCCESS",
      metadata: {
        repoOwner: project.repoOwner,
        repoName: project.repoName,
        closedPreviewsCount
      }
    });

    return res.json({ ok: true });
  } catch (err) {
    logger.error("Failed to delete project", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_delete_project" });
  }
}

/**
 * GET /api/projects/:id/env
 */
export async function handleListProjectEnv(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res);
    if (!project) return;

    const rows =
      (await prisma.projectEnvVar.findMany({
        where: { projectId: project.id },
        orderBy: { key: "asc" }
      })) || [];

    const orderedRows = rows.slice().sort((a, b) => {
      const ka = String(a?.key || "");
      const kb = String(b?.key || "");
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });

    return res.json({ envVars: orderedRows.map(serializeEnvVarSafe) });
  } catch (err) {
    logger.error("Failed to list project env vars", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_list_env_vars" });
  }
}

/**
 * POST /api/projects/:id/env
 */
export async function handleUpsertProjectEnv(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const keyCheck = validateEnvVarKey(req.body?.key);
    if (!keyCheck.valid) {
      return res.status(400).json({ error: "invalid_env_key", message: keyCheck.error });
    }

    const envCheck = normalizeEnvironmentName(req.body?.environment ?? "ALL", { allowAll: true });
    if (!envCheck.valid) {
      return res.status(400).json({ error: "invalid_environment", message: envCheck.error });
    }

    const rawValue = req.body?.value;
    if (typeof rawValue !== "string" || rawValue.length === 0) {
      return res.status(400).json({
        error: "invalid_env_value",
        message: "Environment variable value must be a non-empty string."
      });
    }

    if (Buffer.byteLength(rawValue, "utf8") > MAX_ENV_VALUE_BYTES) {
      return res.status(400).json({
        error: "env_value_too_large",
        message: "Environment variable value must not exceed 16384 bytes."
      });
    }

    const isSecret = req.body?.isSecret === undefined ? true : Boolean(req.body.isSecret);
    const exposeAtBuild =
      req.body?.exposeAtBuild === undefined ? false : Boolean(req.body.exposeAtBuild);

    const payload = {
      encryptedValue: encryptSecret(rawValue),
      last4: computeValueLast4(rawValue),
      isSecret,
      exposeAtBuild,
      environment: envCheck.value
    };

    const existing = await prisma.projectEnvVar.findFirst({
      where: { projectId: project.id, key: keyCheck.key, environment: envCheck.value }
    });

    const saved = existing
      ? await prisma.projectEnvVar.update({
          where: { id: existing.id },
          data: payload
        })
      : await prisma.projectEnvVar.create({
          data: {
            projectId: project.id,
            key: keyCheck.key,
            ...payload
          }
        });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_ENV_UPSERTED",
      resourceType: "ProjectEnvVar",
      resourceId: saved.id,
      status: "SUCCESS",
      metadata: {
        projectId: project.id,
        key: keyCheck.key,
        created: !existing,
        isSecret,
        exposeAtBuild
      }
    });

    return res.status(existing ? 200 : 201).json({
      envVar: serializeEnvVarSafe(saved),
      created: !existing
    });
  } catch (err) {
    logger.error("Failed to upsert project env var", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_save_env_var" });
  }
}

/**
 * PATCH /api/projects/:id/env/:envId
 */
export async function handleUpdateProjectEnv(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const envRow = await loadAuthorizedEnvVar(req, res, project);
    if (!envRow) return;

    const body = req.body || {};
    const data = {};

    if (typeof body.value === "string" && body.value.length > 0) {
      if (Buffer.byteLength(body.value, "utf8") > MAX_ENV_VALUE_BYTES) {
        return res.status(400).json({
          error: "env_value_too_large",
          message: "Environment variable value must not exceed 16384 bytes."
        });
      }
      data.encryptedValue = encryptSecret(body.value);
      data.last4 = computeValueLast4(body.value);
    } else if (body.value !== undefined && body.value !== null && typeof body.value !== "string") {
      return res.status(400).json({
        error: "invalid_env_value",
        message: "Environment variable value must be a string."
      });
    }

    if (body.isSecret !== undefined) {
      data.isSecret = Boolean(body.isSecret);
    }
    if (body.exposeAtBuild !== undefined) {
      data.exposeAtBuild = Boolean(body.exposeAtBuild);
    }

    const updated =
      Object.keys(data).length > 0
        ? await prisma.projectEnvVar.update({ where: { id: envRow.id }, data })
        : envRow;

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_ENV_UPDATED",
      resourceType: "ProjectEnvVar",
      resourceId: envRow.id,
      status: "SUCCESS",
      metadata: {
        projectId: project.id,
        key: envRow.key,
        valueUpdated: Boolean(data.encryptedValue),
        isSecret: updated.isSecret,
        exposeAtBuild: updated.exposeAtBuild
      }
    });

    return res.json({ envVar: serializeEnvVarSafe(updated) });
  } catch (err) {
    logger.error("Failed to update project env var", {
      projectId: req.params?.id,
      envId: req.params?.envId,
      err
    });
    return res.status(500).json({ error: "failed_to_update_env_var" });
  }
}

/**
 * DELETE /api/projects/:id/env/:envId
 */
export async function handleDeleteProjectEnv(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const envRow = await loadAuthorizedEnvVar(req, res, project);
    if (!envRow) return;

    await prisma.projectEnvVar.delete({ where: { id: envRow.id } });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_ENV_DELETED",
      resourceType: "ProjectEnvVar",
      resourceId: envRow.id,
      status: "SUCCESS",
      metadata: { projectId: project.id, key: envRow.key }
    });

    return res.json({ ok: true });
  } catch (err) {
    logger.error("Failed to delete project env var", {
      projectId: req.params?.id,
      envId: req.params?.envId,
      err
    });
    return res.status(500).json({ error: "failed_to_delete_env_var" });
  }
}

/**
 * POST /api/projects/:id/env/:envId/reveal
 */
export async function handleRevealProjectEnv(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const envRow = await loadAuthorizedEnvVar(req, res, project);
    if (!envRow) return;

    const value = decryptSecret(envRow.encryptedValue);

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_ENV_REVEALED",
      resourceType: "ProjectEnvVar",
      resourceId: envRow.id,
      status: "SUCCESS",
      metadata: { projectId: project.id, key: envRow.key }
    });

    return res.json({
      id: envRow.id,
      key: envRow.key,
      value
    });
  } catch (err) {
    logger.error("Failed to reveal project env var", {
      projectId: req.params?.id,
      envId: req.params?.envId,
      err
    });
    return res.status(500).json({ error: "failed_to_reveal_env_var" });
  }
}

/**
 * GET /api/projects/:id/github/branches
 */
export async function handleGetGithubBranches(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res);
    if (!project) return;

    const fallbackDefault = project.defaultBranch || "main";
    const ghToken = resolveGithubToken(project, req);
    if (!ghToken) {
      return res.json({
        defaultBranch: fallbackDefault,
        branches: [],
        githubSynced: false,
        warning: "GitHub access token unavailable; configure branches manually or sign in again."
      });
    }

    try {
      const ghResult = await fetchRepoBranches({
        repoOwner: project.repoOwner,
        repoName: project.repoName,
        accessToken: ghToken
      });

      return res.json({
        defaultBranch: ghResult?.defaultBranch || fallbackDefault,
        branches: Array.isArray(ghResult?.branches) ? ghResult.branches : [],
        githubSynced: true
      });
    } catch (ghErr) {
      logger.warn("Failed to sync branches from GitHub", {
        projectId: project.id,
        status: ghErr?.response?.status || null,
        err: ghErr
      });
      return res.json({
        defaultBranch: fallbackDefault,
        branches: [],
        githubSynced: false,
        warning:
          ghErr?.response?.data?.message || ghErr?.message || "Failed to fetch branches from GitHub"
      });
    }
  } catch (err) {
    logger.error("Failed to resolve project branches", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_fetch_branches" });
  }
}

/**
 * POST /api/projects/:id/webhook/sync
 */
export async function handleSyncProjectWebhook(req, res) {
  let projectId = req.params?.id || null;
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;
    projectId = project.id;

    const limits = getTierLimits(req.auth.tier);
    if (!limits.allowWebhooks) {
      return res.status(403).json({
        error: "webhook_not_allowed",
        message: "GitHub webhooks are only available on PRO and ENTERPRISE plans."
      });
    }

    const ghToken = resolveGithubToken(project, req);
    if (!ghToken) {
      return res.status(400).json({
        error: "missing_github_token",
        message: "No GitHub access token available to register webhook."
      });
    }

    const baseUrl = process.env.PUBLIC_WEBHOOK_URL || process.env.APP_BASE_URL;
    if (!baseUrl) {
      return res.status(500).json({
        error: "missing_webhook_base_url",
        message: "Server configuration missing PUBLIC_WEBHOOK_URL"
      });
    }

    const { webhookId } = await registerProjectWebhook({
      project,
      accessToken: ghToken,
      baseUrl,
      client: prisma
    });

    const refreshed =
      (await prisma.project.findUnique({ where: { id: project.id } })) || project;

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "WEBHOOK_CREATED",
      resourceType: "Project",
      resourceId: project.id,
      status: "SUCCESS",
      metadata: { webhookId }
    });

    return res.json({
      ok: true,
      webhookId,
      project: toSafeProject({
        ...refreshed,
        webhookId: webhookId ?? refreshed.webhookId
      })
    });
  } catch (err) {
    logger.error("Project webhook sync failed", {
      projectId,
      status: err?.response?.status || null,
      err
    });
    await recordHttpAudit(req, {
      actorUserId: req.auth?.userId || null,
      action: "WEBHOOK_CREATE_FAILED",
      resourceType: "Project",
      resourceId: projectId,
      status: "FAILURE",
      metadata: { reason: err?.response?.data?.message || err?.message || "unknown" }
    });
    return res.status(500).json({ error: "webhook_creation_failed" });
  }
}

/**
 * DELETE /api/projects/:id/webhook
 */
export async function handleDeleteProjectWebhook(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const ghToken = resolveGithubToken(project, req);
    if (project.webhookId && ghToken) {
      await unregisterProjectWebhook({ project, accessToken: ghToken }).catch(() => false);
    }

    const updated = await prisma.project.update({
      where: { id: project.id },
      data: { webhookId: null }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "WEBHOOK_DELETED",
      resourceType: "Project",
      resourceId: project.id,
      status: "SUCCESS",
      metadata: { previousWebhookId: project.webhookId || null }
    });

    return res.json({
      ok: true,
      project: toSafeProject(updated)
    });
  } catch (err) {
    logger.error("Failed to delete project webhook", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_delete_webhook" });
  }
}

/**
 * GET /api/projects/:id/builds
 */
export async function handleGetProjectBuilds(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res);
    if (!project) return;

    const rawBuilds =
      (await prisma.build.findMany({
        where: { preview: { projectId: project.id } },
        include: {
          preview: {
            select: { id: true, prNumber: true, url: true, status: true }
          },
          _count: {
            select: { annotations: true }
          }
        },
        orderBy: { queuedAt: "desc" }
      })) || [];

    const formatted = rawBuilds.map(formatProjectBuild);
    const branches = Array.from(new Set(formatted.map((b) => b.branch).filter(Boolean))).sort();
    const stats = computeProjectBuildStats(formatted);
    const filtered = filterProjectBuilds(formatted, req.query || {});
    const { limit, offset } = parseBuildPagination(req.query || {});
    const paged = filtered.slice(offset, offset + limit);

    return res.json({
      project: toSafeProject(project),
      builds: paged,
      total: filtered.length,
      branches,
      stats
    });
  } catch (err) {
    logger.error("Failed to fetch project build history", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_load_project_builds" });
  }
}

/**
 * POST /api/projects/:id/builds/:buildId/redeploy
 */
export async function handleRedeployProjectBuild(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "DEVELOPER" });
    if (!project) return;

    if (project.isArchived) {
      return res.status(409).json({
        error: "project_archived",
        message: "Unarchive this project before redeploying a commit."
      });
    }

    const buildId = req.params?.buildId;
    if (!buildId || typeof buildId !== "string") {
      return res.status(400).json({ error: "missing_build_id" });
    }

    const build = await prisma.build.findUnique({
      where: { id: buildId },
      include: { preview: true }
    });

    if (!build || !build.preview || build.preview.projectId !== project.id) {
      return res.status(404).json({ error: "build_not_found" });
    }

    const quotaCheck = await enforceBuildQuota({
      userId: req.auth.userId,
      tier: req.auth.tier,
      previewId: build.previewId,
      isNewPreview: build.preview.status === "deleted"
    });

    if (!quotaCheck.allowed) {
      await recordHttpAudit(req, {
        actorUserId: req.auth.userId,
        action: "BUILD_REDEPLOY_QUOTA_EXCEEDED",
        resourceType: "Build",
        resourceId: build.id,
        status: "DENIED",
        metadata: { code: quotaCheck.code, projectId: project.id }
      });
      return res.status(429).json({
        error: quotaCheck.code || "build_limit_reached",
        message: quotaCheck.message
      });
    }

    const shortSha = String(build.commitSha || "").slice(0, 7);
    const { build: newBuild } = await projectBuildTrigger({
      project,
      prNumber: build.preview.prNumber,
      commitSha: build.commitSha,
      branch: build.branch,
      source: "MANUAL_REBUILD",
      commitMessage: `Redeploy ${shortSha}`
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "BUILD_COMMIT_REDEPLOYED",
      resourceType: "Build",
      resourceId: newBuild.id,
      status: "SUCCESS",
      metadata: {
        projectId: project.id,
        previewId: build.previewId,
        sourceBuildId: build.id,
        buildNumber: newBuild.buildNumber,
        commitSha: build.commitSha,
        branch: build.branch
      }
    });

    return res.status(202).json({
      ok: true,
      previewId: build.previewId,
      buildId: newBuild.id,
      buildNumber: newBuild.buildNumber,
      commitSha: build.commitSha
    });
  } catch (err) {
    logger.error("Failed to redeploy build commit", {
      projectId: req.params?.id,
      buildId: req.params?.buildId,
      err
    });
    return res.status(500).json({ error: "failed_to_redeploy_build" });
  }
}

function formatMemberDto(member) {
  if (!member || typeof member !== "object") return null;
  return {
    id: member.id,
    projectId: member.projectId,
    userId: member.userId || null,
    invitedHandle: member.invitedHandle || null,
    invitedEmail: member.invitedEmail || null,
    role: member.role,
    status: member.status,
    isOwner: Boolean(member.isOwner),
    createdAt: member.createdAt || null,
    acceptedAt: member.acceptedAt || null,
    user: member.user
      ? {
          id: member.user.id,
          name: member.user.name || null,
          githubUsername: member.user.githubUsername || null,
          email: member.user.email || null,
          avatarUrl: member.user.avatarUrl || null
        }
      : null
  };
}

/**
 * GET /api/projects/:id/members
 */
export async function handleListProjectMembers(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "VIEWER" });
    if (!project) return;

    const ownerUser =
      project.user ||
      (await prisma.user
        .findUnique({
          where: { id: project.userId },
          select: { id: true, name: true, githubUsername: true, email: true, avatarUrl: true }
        })
        .catch(() => null));

    const rawMembers =
      typeof prisma.projectMember?.findMany === "function"
        ? (await prisma.projectMember.findMany({
            where: { projectId: project.id },
            include: {
              user: {
                select: { id: true, name: true, githubUsername: true, email: true, avatarUrl: true }
              }
            },
            orderBy: { createdAt: "asc" }
          })) || []
        : [];

    const members = [
      formatMemberDto({
        id: `owner_${project.userId}`,
        projectId: project.id,
        userId: project.userId,
        invitedHandle: ownerUser?.githubUsername || null,
        invitedEmail: ownerUser?.email || null,
        role: "OWNER",
        status: "ACTIVE",
        isOwner: true,
        user: ownerUser
      }),
      ...rawMembers
        .filter((m) => m.userId !== project.userId)
        .map(formatMemberDto)
    ].filter(Boolean);

    return res.json({
      currentUserRole: project._currentUserRole || "OWNER",
      members
    });
  } catch (err) {
    logger.error("Failed to list project members", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_list_members" });
  }
}

/**
 * POST /api/projects/:id/members
 */
export async function handleAddProjectMember(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const rawIdentifier =
      typeof req.body?.identifier === "string"
        ? req.body.identifier
        : typeof req.body?.handleOrEmail === "string"
          ? req.body.handleOrEmail
          : "";
    const trimmed = rawIdentifier.trim().replace(/^@/, "");
    if (!trimmed || trimmed.length > 120) {
      return res.status(400).json({
        error: "invalid_member_identifier",
        message: "Provide a valid GitHub username or email address."
      });
    }

    const isEmail = trimmed.includes("@");
    const normalizedIdentifier = trimmed.toLowerCase();
    const requestedRole = normalizeProjectRole(req.body?.role || "DEVELOPER");
    if (!requestedRole || !ASSIGNABLE_PROJECT_ROLES.has(requestedRole)) {
      return res.status(400).json({ error: "invalid_role", message: "Role must be VIEWER, DEVELOPER, or ADMIN." });
    }

    if (requestedRole === "ADMIN" && project._currentUserRole !== "OWNER") {
      return res.status(403).json({
        error: "forbidden",
        message: "Only project owners can assign the ADMIN role."
      });
    }

    const matchedUser =
      typeof prisma.user?.findFirst === "function"
        ? await prisma.user
            .findFirst({
              where: isEmail
                ? { email: { equals: normalizedIdentifier, mode: "insensitive" } }
                : { githubUsername: { equals: normalizedIdentifier, mode: "insensitive" } }
            })
            .catch(() => null)
        : null;

    if (matchedUser?.id === project.userId) {
      return res.status(409).json({
        error: "already_project_owner",
        message: "This user is already the project owner."
      });
    }

    const existingMember =
      typeof prisma.projectMember?.findFirst === "function"
        ? await prisma.projectMember
            .findFirst({
              where: matchedUser?.id
                ? { projectId: project.id, userId: matchedUser.id }
                : isEmail
                  ? { projectId: project.id, invitedEmail: normalizedIdentifier }
                  : { projectId: project.id, invitedHandle: normalizedIdentifier }
            })
            .catch(() => null)
        : null;

    if (existingMember) {
      return res.status(409).json({
        error: "member_already_exists",
        message: "User or invitation is already listed on this project."
      });
    }

    const created = await prisma.projectMember.create({
      data: {
        projectId: project.id,
        userId: matchedUser?.id || null,
        invitedHandle: matchedUser?.githubUsername || (!isEmail ? normalizedIdentifier : null),
        invitedEmail: matchedUser?.email || (isEmail ? normalizedIdentifier : null),
        invitedByUserId: req.auth.userId,
        role: requestedRole,
        status: matchedUser ? "ACTIVE" : "PENDING",
        acceptedAt: matchedUser ? new Date() : null
      },
      include: {
        user: {
          select: { id: true, name: true, githubUsername: true, email: true, avatarUrl: true }
        }
      }
    });

    const projectLabel = project.name || project.repoName || "project";
    if (matchedUser?.id) {
      void createNotification({
        userId: matchedUser.id,
        projectId: project.id,
        type: "MEMBER_INVITED",
        title: `Added to ${projectLabel}`,
        message: `You now have ${requestedRole} access on ${project.repoOwner}/${project.repoName}.`,
        link: `/projects/${project.id}`
      }).catch(() => {});
    }

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_MEMBER_ADDED",
      resourceType: "ProjectMember",
      resourceId: created.id,
      status: "SUCCESS",
      metadata: {
        projectId: project.id,
        target: normalizedIdentifier,
        role: requestedRole,
        status: created.status
      }
    });

    return res.status(201).json({ member: formatMemberDto(created) });
  } catch (err) {
    logger.error("Failed to add project member", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_add_member" });
  }
}

/**
 * PATCH /api/projects/:id/members/:memberId
 */
export async function handleUpdateProjectMember(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const memberId = req.params?.memberId;
    const existing = await prisma.projectMember.findUnique({ where: { id: memberId } });
    if (!existing || existing.projectId !== project.id) {
      return res.status(404).json({ error: "member_not_found" });
    }

    const nextRole = normalizeProjectRole(req.body?.role);
    if (!nextRole) {
      return res.status(400).json({ error: "invalid_role" });
    }

    if (
      (existing.role === "ADMIN" || nextRole === "ADMIN") &&
      project._currentUserRole !== "OWNER"
    ) {
      return res.status(403).json({
        error: "forbidden",
        message: "Only project owners can grant or modify ADMIN access."
      });
    }

    const updated = await prisma.projectMember.update({
      where: { id: existing.id },
      data: { role: nextRole },
      include: {
        user: {
          select: { id: true, name: true, githubUsername: true, email: true, avatarUrl: true }
        }
      }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_MEMBER_ROLE_UPDATED",
      resourceType: "ProjectMember",
      resourceId: existing.id,
      status: "SUCCESS",
      metadata: { projectId: project.id, previousRole: existing.role, nextRole }
    });

    return res.json({ member: formatMemberDto(updated) });
  } catch (err) {
    logger.error("Failed to update project member", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_update_member" });
  }
}

/**
 * DELETE /api/projects/:id/members/:memberId
 */
export async function handleRemoveProjectMember(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "VIEWER" });
    if (!project) return;

    const memberId = req.params?.memberId;
    const existing = await prisma.projectMember.findUnique({ where: { id: memberId } });
    if (!existing || existing.projectId !== project.id) {
      return res.status(404).json({ error: "member_not_found" });
    }

    const isSelfLeave = Boolean(existing.userId && existing.userId === req.auth.userId);
    if (!isSelfLeave && !hasMinimumRole(project._currentUserRole, "ADMIN")) {
      return res.status(403).json({ error: "forbidden" });
    }
    if (existing.role === "ADMIN" && !isSelfLeave && project._currentUserRole !== "OWNER") {
      return res.status(403).json({
        error: "forbidden",
        message: "Only project owners can remove ADMIN members."
      });
    }

    await prisma.projectMember.delete({ where: { id: existing.id } });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_MEMBER_REMOVED",
      resourceType: "ProjectMember",
      resourceId: existing.id,
      status: "SUCCESS",
      metadata: { projectId: project.id, selfLeave: isSelfLeave }
    });

    return res.json({ removed: true, id: existing.id });
  } catch (err) {
    logger.error("Failed to remove project member", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_remove_member" });
  }
}

function formatDomainDto(row) {
  if (!row || typeof row !== "object") return null;
  return {
    id: row.id,
    projectId: row.projectId,
    targetPreviewId: row.targetPreviewId || null,
    targetPreview: row.targetPreview || null,
    domain: row.domain,
    status: row.status,
    verifiedAt: row.verifiedAt || null,
    lastCheckedAt: row.lastCheckedAt || null,
    errorMessage: row.errorMessage || null,
    createdAt: row.createdAt,
    setup: buildDomainSetupInstructions(row)
  };
}

function formatAliasDto(row) {
  if (!row || typeof row !== "object") return null;
  const baseDomain = (process.env.PREVIEW_BASE_DOMAIN || "previewflow.dev").trim().replace(/^\.+/, "");
  return {
    id: row.id,
    projectId: row.projectId,
    slug: row.slug,
    branch: row.branch || null,
    targetPreviewId: row.targetPreviewId || null,
    targetPreview: row.targetPreview || null,
    url: `https://${row.slug}.${baseDomain}`,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

async function resolveProjectTargetPreview(projectId, targetPreviewId) {
  if (!targetPreviewId) return { valid: true, previewId: null };
  if (typeof targetPreviewId !== "string") return { valid: false };
  const cleanId = targetPreviewId.trim();
  if (!cleanId) return { valid: true, previewId: null };
  const preview = await prisma.preview.findFirst({
    where: { id: cleanId, projectId }
  });
  return preview ? { valid: true, previewId: preview.id } : { valid: false };
}

/* ==================== CUSTOM DOMAINS ==================== */

export async function handleListProjectDomains(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "VIEWER" });
    if (!project) return;
    const rows =
      (await prisma.customDomain.findMany({
        where: { projectId: project.id },
        include: { targetPreview: { select: { id: true, prNumber: true, status: true, url: true } } },
        orderBy: { createdAt: "desc" }
      })) || [];
    return res.json({ domains: rows.map(formatDomainDto).filter(Boolean) });
  } catch (err) {
    logger.error("Failed to list custom domains", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_list_domains" });
  }
}

export async function handleCreateProjectDomain(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const domainCheck = normalizeCustomDomain(req.body?.domain);
    if (!domainCheck.valid) {
      return res.status(400).json({ error: "invalid_domain", message: domainCheck.error });
    }

    const targetCheck = await resolveProjectTargetPreview(project.id, req.body?.targetPreviewId);
    if (!targetCheck.valid) {
      return res.status(404).json({ error: "target_preview_not_found" });
    }

    const existing = await prisma.customDomain.findFirst({
      where: { domain: domainCheck.value }
    });
    if (existing) {
      return res.status(409).json({
        error: "domain_already_registered",
        message: "This domain is already connected to a project."
      });
    }

    const created = await prisma.customDomain.create({
      data: {
        projectId: project.id,
        domain: domainCheck.value,
        targetPreviewId: targetCheck.previewId,
        verificationToken: generateDomainVerificationToken(),
        status: "PENDING"
      },
      include: { targetPreview: { select: { id: true, prNumber: true, status: true, url: true } } }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "CUSTOM_DOMAIN_ADDED",
      resourceType: "CustomDomain",
      resourceId: created.id,
      status: "SUCCESS",
      metadata: { projectId: project.id, domain: created.domain }
    });

    return res.status(201).json({ domain: formatDomainDto(created) });
  } catch (err) {
    logger.error("Failed to add custom domain", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_create_domain" });
  }
}

export async function handleVerifyProjectDomain(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const domainRow = await prisma.customDomain.findUnique({
      where: { id: req.params?.domainId }
    });
    if (!domainRow || domainRow.projectId !== project.id) {
      return res.status(404).json({ error: "domain_not_found" });
    }

    const dnsResult = await verifyCustomDomainDns(domainRow);
    const updated = await prisma.customDomain.update({
      where: { id: domainRow.id },
      data: {
        status: dnsResult.verified ? "VERIFIED" : "FAILED",
        verifiedAt: dnsResult.verified ? new Date() : domainRow.verifiedAt,
        lastCheckedAt: new Date(),
        errorMessage: dnsResult.errorMessage || null
      },
      include: { targetPreview: { select: { id: true, prNumber: true, status: true, url: true } } }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "CUSTOM_DOMAIN_VERIFIED",
      resourceType: "CustomDomain",
      resourceId: updated.id,
      status: dnsResult.verified ? "SUCCESS" : "FAILURE",
      metadata: { projectId: project.id, domain: updated.domain, verified: dnsResult.verified }
    });

    return res.json({ verified: dnsResult.verified, domain: formatDomainDto(updated) });
  } catch (err) {
    logger.error("Failed to verify custom domain", { domainId: req.params?.domainId, err });
    return res.status(500).json({ error: "failed_to_verify_domain" });
  }
}

export async function handleUpdateProjectDomain(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const domainRow = await prisma.customDomain.findUnique({ where: { id: req.params?.domainId } });
    if (!domainRow || domainRow.projectId !== project.id) {
      return res.status(404).json({ error: "domain_not_found" });
    }

    const targetCheck = await resolveProjectTargetPreview(project.id, req.body?.targetPreviewId);
    if (!targetCheck.valid) {
      return res.status(404).json({ error: "target_preview_not_found" });
    }

    const updated = await prisma.customDomain.update({
      where: { id: domainRow.id },
      data: { targetPreviewId: targetCheck.previewId },
      include: { targetPreview: { select: { id: true, prNumber: true, status: true, url: true } } }
    });

    return res.json({ domain: formatDomainDto(updated) });
  } catch (err) {
    logger.error("Failed to update custom domain", { domainId: req.params?.domainId, err });
    return res.status(500).json({ error: "failed_to_update_domain" });
  }
}

export async function handleDeleteProjectDomain(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const domainRow = await prisma.customDomain.findUnique({ where: { id: req.params?.domainId } });
    if (!domainRow || domainRow.projectId !== project.id) {
      return res.status(404).json({ error: "domain_not_found" });
    }

    await prisma.customDomain.delete({ where: { id: domainRow.id } });
    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "CUSTOM_DOMAIN_DELETED",
      resourceType: "CustomDomain",
      resourceId: domainRow.id,
      status: "SUCCESS",
      metadata: { projectId: project.id, domain: domainRow.domain }
    });

    return res.json({ deleted: true, id: domainRow.id });
  } catch (err) {
    logger.error("Failed to delete custom domain", { domainId: req.params?.domainId, err });
    return res.status(500).json({ error: "failed_to_delete_domain" });
  }
}

/* ==================== DEPLOYMENT ALIASES ==================== */

export async function handleListProjectAliases(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "VIEWER" });
    if (!project) return;
    const rows =
      (await prisma.deploymentAlias.findMany({
        where: { projectId: project.id },
        include: { targetPreview: { select: { id: true, prNumber: true, status: true, url: true } } },
        orderBy: { createdAt: "desc" }
      })) || [];
    return res.json({ aliases: rows.map(formatAliasDto).filter(Boolean) });
  } catch (err) {
    logger.error("Failed to list deployment aliases", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_list_aliases" });
  }
}

export async function handleCreateProjectAlias(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "DEVELOPER" });
    if (!project) return;

    const slugCheck = normalizeAliasSlug(req.body?.slug);
    if (!slugCheck.valid) {
      return res.status(400).json({ error: "invalid_alias_slug", message: slugCheck.error });
    }

    const targetCheck = await resolveProjectTargetPreview(project.id, req.body?.targetPreviewId);
    if (!targetCheck.valid) {
      return res.status(404).json({ error: "target_preview_not_found" });
    }

    const branch =
      typeof req.body?.branch === "string" && isValidBranchName(req.body.branch)
        ? req.body.branch.trim()
        : null;

    const existing = await prisma.deploymentAlias.findFirst({ where: { slug: slugCheck.value } });
    if (existing) {
      return res.status(409).json({
        error: "alias_already_taken",
        message: "This deployment alias slug is already in use."
      });
    }

    const created = await prisma.deploymentAlias.create({
      data: {
        projectId: project.id,
        slug: slugCheck.value,
        targetPreviewId: targetCheck.previewId,
        branch
      },
      include: { targetPreview: { select: { id: true, prNumber: true, status: true, url: true } } }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "DEPLOYMENT_ALIAS_CREATED",
      resourceType: "DeploymentAlias",
      resourceId: created.id,
      status: "SUCCESS",
      metadata: { projectId: project.id, slug: created.slug }
    });

    return res.status(201).json({ alias: formatAliasDto(created) });
  } catch (err) {
    logger.error("Failed to create deployment alias", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_create_alias" });
  }
}

export async function handleUpdateProjectAlias(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "DEVELOPER" });
    if (!project) return;

    const aliasRow = await prisma.deploymentAlias.findUnique({ where: { id: req.params?.aliasId } });
    if (!aliasRow || aliasRow.projectId !== project.id) {
      return res.status(404).json({ error: "alias_not_found" });
    }

    const data = {};
    if (Object.prototype.hasOwnProperty.call(req.body || {}, "targetPreviewId")) {
      const targetCheck = await resolveProjectTargetPreview(project.id, req.body.targetPreviewId);
      if (!targetCheck.valid) {
        return res.status(404).json({ error: "target_preview_not_found" });
      }
      data.targetPreviewId = targetCheck.previewId;
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, "branch")) {
      const rawBranch = req.body.branch;
      if (rawBranch === null || (typeof rawBranch === "string" && !rawBranch.trim())) {
        data.branch = null;
      } else if (!isValidBranchName(rawBranch)) {
        return res.status(400).json({ error: "invalid_branch_name" });
      } else {
        data.branch = rawBranch.trim();
      }
    }

    const updated = await prisma.deploymentAlias.update({
      where: { id: aliasRow.id },
      data,
      include: { targetPreview: { select: { id: true, prNumber: true, status: true, url: true } } }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "DEPLOYMENT_ALIAS_UPDATED",
      resourceType: "DeploymentAlias",
      resourceId: updated.id,
      status: "SUCCESS",
      metadata: { projectId: project.id, slug: updated.slug, targetPreviewId: updated.targetPreviewId }
    });

    return res.json({ alias: formatAliasDto(updated) });
  } catch (err) {
    logger.error("Failed to update deployment alias", { aliasId: req.params?.aliasId, err });
    return res.status(500).json({ error: "failed_to_update_alias" });
  }
}

export async function handleDeleteProjectAlias(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const aliasRow = await prisma.deploymentAlias.findUnique({ where: { id: req.params?.aliasId } });
    if (!aliasRow || aliasRow.projectId !== project.id) {
      return res.status(404).json({ error: "alias_not_found" });
    }

    await prisma.deploymentAlias.delete({ where: { id: aliasRow.id } });
    return res.json({ deleted: true, id: aliasRow.id });
  } catch (err) {
    logger.error("Failed to delete deployment alias", { aliasId: req.params?.aliasId, err });
    return res.status(500).json({ error: "failed_to_delete_alias" });
  }
}

/* ==================== ENVIRONMENT CONFIGURATIONS ==================== */

function validateEnvProfileBody(body = {}, { partial = false } = {}) {
  const data = {};

  if (!partial || Object.prototype.hasOwnProperty.call(body, "name")) {
    const nameCheck = normalizeEnvironmentName(body.name, { allowAll: false });
    if (!nameCheck.valid) return { error: "invalid_environment_name", message: nameCheck.error };
    data.name = nameCheck.value;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, "branchPattern")) {
    const branchCheck = normalizeBranchPattern(body.branchPattern);
    if (!branchCheck.valid) return { error: "invalid_branch_pattern", message: branchCheck.error };
    data.branchPattern = branchCheck.value;
  }

  if (Object.prototype.hasOwnProperty.call(body, "outputDirectory")) {
    const outCheck = normalizeRepoRelativePath(body.outputDirectory, { allowDot: true });
    if (!outCheck.valid) return { error: "invalid_path", message: outCheck.error };
    data.outputDirectory = outCheck.value;
  }

  for (const cmdField of ["installCommand", "buildCommand", "startCommand"]) {
    if (Object.prototype.hasOwnProperty.call(body, cmdField)) {
      const cmdCheck = normalizeBuildCommand(body[cmdField]);
      if (!cmdCheck.valid) return { error: "invalid_command", message: cmdCheck.error };
      data[cmdField] = cmdCheck.value;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "defaultTtlHours")) {
    const rawTtl = body.defaultTtlHours;
    if (rawTtl === null || rawTtl === "") {
      data.defaultTtlHours = null;
    } else {
      const parsedTtl = Number(rawTtl);
      if (!Number.isInteger(parsedTtl) || parsedTtl < 1 || parsedTtl > MAX_PREVIEW_TTL_HOURS) {
        return { error: "invalid_preview_ttl", message: `TTL must be between 1 and ${MAX_PREVIEW_TTL_HOURS} hours.` };
      }
      data.defaultTtlHours = parsedTtl;
    }
  }

  return { error: null, data };
}

export async function handleListProjectEnvironments(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "VIEWER" });
    if (!project) return;

    const rows =
      (await prisma.projectEnvironment.findMany({
        where: { projectId: project.id },
        orderBy: { createdAt: "asc" }
      })) || [];
    return res.json({ environments: rows });
  } catch (err) {
    logger.error("Failed to list project environments", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_list_environments" });
  }
}

export async function handleCreateProjectEnvironment(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const { error, message, data } = validateEnvProfileBody(req.body || {});
    if (error) {
      return res.status(400).json({ error, message });
    }

    const existing = await prisma.projectEnvironment.findFirst({
      where: { projectId: project.id, name: data.name }
    });
    if (existing) {
      return res.status(409).json({
        error: "environment_exists",
        message: `Environment profile '${data.name}' already exists.`
      });
    }

    const created = await prisma.projectEnvironment.create({
      data: {
        projectId: project.id,
        ...data
      }
    });

    await recordHttpAudit(req, {
      actorUserId: req.auth.userId,
      action: "PROJECT_ENVIRONMENT_CREATED",
      resourceType: "ProjectEnvironment",
      resourceId: created.id,
      status: "SUCCESS",
      metadata: { projectId: project.id, name: created.name, branchPattern: created.branchPattern }
    });

    return res.status(201).json({ environment: created });
  } catch (err) {
    logger.error("Failed to create environment profile", { projectId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_create_environment" });
  }
}

export async function handleUpdateProjectEnvironment(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const existing = await prisma.projectEnvironment.findUnique({
      where: { id: req.params?.envProfileId }
    });
    if (!existing || existing.projectId !== project.id) {
      return res.status(404).json({ error: "environment_not_found" });
    }

    const { error, message, data } = validateEnvProfileBody(req.body || {}, { partial: true });
    if (error) {
      return res.status(400).json({ error, message });
    }

    const updated = await prisma.projectEnvironment.update({
      where: { id: existing.id },
      data
    });

    return res.json({ environment: updated });
  } catch (err) {
    logger.error("Failed to update environment profile", { envProfileId: req.params?.envProfileId, err });
    return res.status(500).json({ error: "failed_to_update_environment" });
  }
}

export async function handleDeleteProjectEnvironment(req, res) {
  try {
    const project = await loadAuthorizedProject(req, res, { minRole: "ADMIN" });
    if (!project) return;

    const existing = await prisma.projectEnvironment.findUnique({
      where: { id: req.params?.envProfileId }
    });
    if (!existing || existing.projectId !== project.id) {
      return res.status(404).json({ error: "environment_not_found" });
    }

    await prisma.projectEnvironment.delete({ where: { id: existing.id } });
    return res.json({ deleted: true, id: existing.id });
  } catch (err) {
    logger.error("Failed to delete environment profile", { envProfileId: req.params?.envProfileId, err });
    return res.status(500).json({ error: "failed_to_delete_environment" });
  }
}

router.get("/", requireAuth, handleListProjects);
router.get("/presets", requireAuth, handleGetBuildPresets);
router.get("/:id", requireAuth, handleGetProject);
router.get("/:id/detect", requireAuth, handleDetectProjectBuildConfig);
router.patch("/:id", requireAuth, handlePatchProject);
router.post("/:id/archive", requireAuth, handleArchiveProject);
router.post("/:id/unarchive", requireAuth, handleUnarchiveProject);
router.delete("/:id", requireAuth, handleDeleteProject);
router.get("/:id/env", requireAuth, handleListProjectEnv);
router.post("/:id/env", requireAuth, handleUpsertProjectEnv);
router.patch("/:id/env/:envId", requireAuth, handleUpdateProjectEnv);
router.delete("/:id/env/:envId", requireAuth, handleDeleteProjectEnv);
router.post("/:id/env/:envId/reveal", requireAuth, handleRevealProjectEnv);
router.get("/:id/github/branches", requireAuth, handleGetGithubBranches);
router.post("/:id/webhook/sync", requireAuth, handleSyncProjectWebhook);
router.delete("/:id/webhook", requireAuth, handleDeleteProjectWebhook);
router.get("/:id/builds", requireAuth, handleGetProjectBuilds);
router.post("/:id/builds/:buildId/redeploy", requireAuth, handleRedeployProjectBuild);
router.get("/:id/members", requireAuth, handleListProjectMembers);
router.post("/:id/members", requireAuth, handleAddProjectMember);
router.patch("/:id/members/:memberId", requireAuth, handleUpdateProjectMember);
router.delete("/:id/members/:memberId", requireAuth, handleRemoveProjectMember);
router.get("/:id/domains", requireAuth, handleListProjectDomains);
router.post("/:id/domains", requireAuth, handleCreateProjectDomain);
router.post("/:id/domains/:domainId/verify", requireAuth, handleVerifyProjectDomain);
router.patch("/:id/domains/:domainId", requireAuth, handleUpdateProjectDomain);
router.delete("/:id/domains/:domainId", requireAuth, handleDeleteProjectDomain);
router.get("/:id/aliases", requireAuth, handleListProjectAliases);
router.post("/:id/aliases", requireAuth, handleCreateProjectAlias);
router.patch("/:id/aliases/:aliasId", requireAuth, handleUpdateProjectAlias);
router.delete("/:id/aliases/:aliasId", requireAuth, handleDeleteProjectAlias);
router.get("/:id/environments", requireAuth, handleListProjectEnvironments);
router.post("/:id/environments", requireAuth, handleCreateProjectEnvironment);
router.patch("/:id/environments/:envProfileId", requireAuth, handleUpdateProjectEnvironment);
router.delete("/:id/environments/:envProfileId", requireAuth, handleDeleteProjectEnvironment);

export default router;
