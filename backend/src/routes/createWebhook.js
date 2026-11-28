// backend/src/routes/createWebhook.js
import express from "express";
import { requireAuth } from "../middleware/auth.js";
import { getTierLimits } from "../middleware/tierLimits.js";
import { prisma } from "../db.js";
import { decryptSecret } from "../services/cryptoService.js";
import { registerProjectWebhook } from "../services/githubRepoService.js";
import { hasMinimumRole, resolveProjectRole } from "../services/projectAccessService.js";
import { isValidRepoCoordinates } from "../utils/validation.js";
import { logger } from "../utils/logger.js";
import { recordHttpAudit } from "../services/auditService.js";

const router = express.Router();

export async function handleCreateWebhook(req, res) {
  try {
    const { projectId } = req.body || {};
    const user = req.auth?.user;
    const tier = user?.tier || "FREE";
    const limits = getTierLimits(tier);

    if (!limits.allowWebhooks) {
      return res.status(403).json({
        error: "webhook_not_allowed",
        message: "GitHub webhooks are only available on PRO and ENTERPRISE plans."
      });
    }

    const authAccessToken = req.auth?.accessToken;

    if (!projectId || typeof projectId !== "string") {
      return res.status(400).json({ error: "missing_project_id" });
    }

    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      return res.status(404).json({ error: "project_not_found" });
    }
    if (user?.id) {
      const role = await resolveProjectRole(user.id, project);
      if (!hasMinimumRole(role, "ADMIN")) {
        return res.status(404).json({ error: "project_not_found" });
      }
    }

    if (!isValidRepoCoordinates(project.repoOwner, project.repoName)) {
      return res.status(400).json({ error: "invalid_repo_identifier" });
    }

    const ghAccessToken = decryptSecret(project.accessToken) || authAccessToken;
    if (!ghAccessToken) {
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
      accessToken: ghAccessToken,
      baseUrl,
      client: prisma
    });

    await recordHttpAudit(req, {
      actorUserId: user?.id || null,
      action: "WEBHOOK_CREATED",
      resourceType: "Project",
      resourceId: projectId,
      status: "SUCCESS",
      metadata: { webhookId }
    });

    return res.json({ ok: true, webhookId });
  } catch (err) {
    logger.error("Webhook creation failed", {
      projectId: req.body?.projectId || null,
      status: err?.response?.status || null,
      err
    });
    await recordHttpAudit(req, {
      actorUserId: req.auth?.user?.id || null,
      action: "WEBHOOK_CREATE_FAILED",
      resourceType: "Project",
      resourceId: req.body?.projectId || null,
      status: "FAILURE",
      metadata: { reason: err?.response?.data?.message || err?.message || "unknown" }
    });
    return res.status(500).json({ error: "webhook_creation_failed" });
  }
}

router.post("/create-webhook", requireAuth, handleCreateWebhook);

export default router;
