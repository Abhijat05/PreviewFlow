// backend/src/routes/githubWebhook.js
import express from "express";
import { prisma } from "../db.js";
import { verifyGithubSignature } from "../utils/gitHubVerify.js";
import { handlePROpenOrSync, handlePRClosed } from "../services/prHandlers.js";
import {
  isDuplicateDelivery,
  recordDelivery,
  markDeliveryProcessed
} from "../services/webhookDeliveryService.js";
import { decryptSecret } from "../services/cryptoService.js";
import { enforceBuildQuota } from "../services/quotaService.js";
import { isValidRepoCoordinates } from "../utils/validation.js";
import { logger, extendContext } from "../utils/logger.js";
import { recordHttpAudit } from "../services/auditService.js";
import { recordWebhookMetric } from "../services/metricsService.js";
import { defaultAlertManager } from "../services/alertService.js";

const router = express.Router();

let openOrSyncHandler = handlePROpenOrSync;
let closedHandler = handlePRClosed;

export function setPRHandlers({ onOpenOrSync, onClosed } = {}) {
  openOrSyncHandler = onOpenOrSync || handlePROpenOrSync;
  closedHandler = onClosed || handlePRClosed;
}

async function ignoreWebhookDelivery(
  res,
  { deliveryId, event, outcome, errorMessage = outcome, responseText = outcome }
) {
  if (deliveryId) {
    await markDeliveryProcessed(deliveryId, { status: "IGNORED", errorMessage });
  }
  recordWebhookMetric({ event: event || "unknown", outcome });
  return res.status(200).send(responseText);
}

export async function handleGithubWebhook(req, res) {
  const deliveryId = req.header("X-GitHub-Delivery");
  const event = req.header("X-GitHub-Event");
  const signature = req.header("X-Hub-Signature-256");
  const payload = req.body;
  const raw = req.rawBody;

  try {
    const repoOwner = payload?.repository?.owner?.login;
    const repoName = payload?.repository?.name;
    if (!repoOwner || !repoName) return res.status(400).send("no repo");
    if (!isValidRepoCoordinates(repoOwner, repoName)) {
      return res.status(400).send("invalid repo");
    }

    // 1. Multi-tenant safe project resolution & HMAC authentication FIRST
    //    (Never leak deliveryId existence or mutate WebhookDelivery before signature passes)
    const candidateProjects = await prisma.project.findMany({
      where: { repoOwner, repoName },
      include: { user: true }
    });

    if (!candidateProjects.length) {
      recordWebhookMetric({ event: event || "unknown", outcome: "unregistered_project" });
      return res.status(404).send("project not registered");
    }

    const project = candidateProjects.find((p) => {
      const secret = decryptSecret(p.webhookSecret);
      return verifyGithubSignature(raw, signature, secret);
    });

    if (!project) {
      recordWebhookMetric({ event: event || "unknown", outcome: "invalid_signature" });
      defaultAlertManager.recordInvalidSignature({ repoOwner, repoName, deliveryId });
      await recordHttpAudit(req, {
        actorType: "WEBHOOK",
        action: "WEBHOOK_SIGNATURE_INVALID",
        resourceType: "Webhook",
        resourceId: `${repoOwner}/${repoName}`,
        status: "DENIED",
        metadata: { deliveryId, event }
      });
      return res.status(401).send("invalid signature");
    }

    extendContext({ projectId: project.id, userId: project.userId });

    // 2. Deduplication check AFTER authentic HMAC verification
    if (deliveryId) {
      const isDup = await isDuplicateDelivery(deliveryId);
      if (isDup) {
        recordWebhookMetric({ event: event || "unknown", outcome: "duplicate" });
        return res.status(200).send("duplicate");
      }

      await recordDelivery({
        deliveryId,
        eventType: event || "unknown",
        action: payload?.action || null,
        projectId: project.id,
        prNumber: payload?.pull_request?.number || null,
        commitSha: payload?.pull_request?.head?.sha || null
      });
    }

    if (event !== "pull_request") {
      return ignoreWebhookDelivery(res, {
        deliveryId,
        event,
        outcome: "ignored",
        errorMessage: null,
        responseText: "ignored"
      });
    }

    if (project.isArchived) {
      return ignoreWebhookDelivery(res, {
        deliveryId,
        event,
        outcome: "project_archived"
      });
    }

    const action = payload.action;
    const prNumber = payload.pull_request?.number;
    const headRef = payload.pull_request?.head?.ref;
    const headSha = payload.pull_request?.head?.sha;

    if (!prNumber) {
      if (deliveryId) {
        await markDeliveryProcessed(deliveryId, { status: "FAILED", errorMessage: "missing pr number" });
      }
      recordWebhookMetric({ event, outcome: "missing_pr_number" });
      return res.status(400).send("missing pr number");
    }

    const tier = project.user?.tier || "FREE";

    if (["opened", "synchronize", "reopened"].includes(action)) {
      if (tier === "FREE") {
        return ignoreWebhookDelivery(res, {
          deliveryId,
          event,
          outcome: "free_tier_blocked"
        });
      }

      if (tier === "HOBBY" && action !== "opened") {
        return ignoreWebhookDelivery(res, {
          deliveryId,
          event,
          outcome: "hobby_sync_ignored"
        });
      }

      const allowedBranches = Array.isArray(project.allowedBranches)
        ? project.allowedBranches.map((branch) => String(branch || "").trim()).filter(Boolean)
        : [];
      if (allowedBranches.length > 0) {
        const baseRef = payload.pull_request?.base?.ref;
        if (baseRef && !allowedBranches.includes(baseRef)) {
          return ignoreWebhookDelivery(res, {
            deliveryId,
            event,
            outcome: "branch_filtered"
          });
        }
      }

      // 3. Untrusted fork-PR gate: prevent arbitrary Dockerfile/build code execution from external forks unless explicitly enabled
      const headFullName = payload.pull_request?.head?.repo?.full_name;
      const baseFullName = payload.pull_request?.base?.repo?.full_name;
      const isForkPR =
        Boolean(payload.pull_request?.head?.repo?.fork) ||
        Boolean(headFullName && baseFullName && headFullName !== baseFullName);

      if (isForkPR && !project.allowForkBuilds) {
        await recordHttpAudit(req, {
          actorUserId: project.userId,
          actorType: "WEBHOOK",
          action: "FORK_PR_BLOCKED",
          resourceType: "Project",
          resourceId: project.id,
          status: "DENIED",
          metadata: { prNumber, headFullName, baseFullName }
        });
        return ignoreWebhookDelivery(res, {
          deliveryId,
          event,
          outcome: "fork_pr_blocked"
        });
      }

      // 4. Unified tenant concurrency & preview quota enforcement
      let existingPreview = null;
      try {
        existingPreview = await prisma.preview.findFirst({
          where: { projectId: project.id, prNumber }
        });
      } catch {
        existingPreview = null;
      }

      const quota = await enforceBuildQuota({
        userId: project.userId,
        tier,
        previewId: existingPreview?.id || null,
        isNewPreview: !existingPreview || existingPreview.status === "deleted"
      });

      if (!quota.allowed) {
        await recordHttpAudit(req, {
          actorUserId: project.userId,
          actorType: "WEBHOOK",
          action: "WEBHOOK_QUOTA_EXCEEDED",
          resourceType: "Project",
          resourceId: project.id,
          status: "DENIED",
          metadata: { prNumber, code: quota.code }
        });
        return ignoreWebhookDelivery(res, {
          deliveryId,
          event,
          outcome: "quota_exceeded",
          errorMessage: quota.code,
          responseText: "quota_exceeded"
        });
      }

      const actionToSource = {
        opened: "WEBHOOK_OPEN",
        synchronize: "WEBHOOK_SYNC",
        reopened: "WEBHOOK_REOPEN"
      };

      await openOrSyncHandler({
        project,
        prNumber,
        ref: headRef || headSha,
        commitSha: headSha,
        user: project.user,
        source: actionToSource[action] || "WEBHOOK_SYNC",
        commitMessage: payload.pull_request?.title || null,
        asyncQueue: true
      });

      if (deliveryId) {
        await markDeliveryProcessed(deliveryId, { status: "PROCESSED" });
      }
      recordWebhookMetric({ event, outcome: "processed" });
    } else if (action === "closed" || action === "deleted") {
      await closedHandler({ project, prNumber });

      if (deliveryId) {
        await markDeliveryProcessed(deliveryId, { status: "PROCESSED" });
      }
      recordWebhookMetric({ event, outcome: "processed" });
    } else {
      if (deliveryId) {
        await markDeliveryProcessed(deliveryId, { status: "IGNORED" });
      }
      recordWebhookMetric({ event, outcome: "ignored" });
    }

    return res.status(200).send("ok");
  } catch (err) {
    logger.error("GitHub webhook handler failed", { deliveryId, event, err });
    recordWebhookMetric({ event: event || "unknown", outcome: "error" });
    if (deliveryId) {
      await markDeliveryProcessed(deliveryId, { status: "FAILED", errorMessage: err.message }).catch(() => {});
    }
    return res.status(500).send("error");
  }
}

router.post("/webhooks/github", handleGithubWebhook);

export default router;
