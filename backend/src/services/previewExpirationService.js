// backend/src/services/previewExpirationService.js
import { prisma as defaultPrisma } from "../db.js";
import { closeOrDeletePreview } from "./buildOrchestrator.js";
import { recordAuditEvent } from "./auditService.js";
import { logger } from "../utils/logger.js";
import { computeExpirationDate, MAX_PREVIEW_TTL_HOURS } from "../utils/validation.js";

export { computeExpirationDate, MAX_PREVIEW_TTL_HOURS };
export const DEFAULT_EXPIRATION_SWEEP_INTERVAL_MS =
  Number(process.env.PREVIEW_EXPIRATION_INTERVAL_MS) || 5 * 60 * 1000;

/**
 * Parses and validates user-supplied expiration parameters (`ttlHours` or explicit `expiresAt`).
 */
export function parseExpirationInput({ ttlHours, expiresAt } = {}, now = new Date()) {
  if (ttlHours !== undefined) {
    if (ttlHours === null || ttlHours === "") {
      return { valid: true, expiresAt: null };
    }
    const parsedHours = Number(ttlHours);
    if (!Number.isInteger(parsedHours) || parsedHours < 1 || parsedHours > MAX_PREVIEW_TTL_HOURS) {
      return {
        valid: false,
        error: `ttlHours must be null or an integer between 1 and ${MAX_PREVIEW_TTL_HOURS}.`
      };
    }
    return { valid: true, expiresAt: new Date(now.getTime() + parsedHours * 3600_000) };
  }

  if (expiresAt !== undefined) {
    if (expiresAt === null || expiresAt === "") {
      return { valid: true, expiresAt: null };
    }
    const parsedDate = new Date(expiresAt);
    if (Number.isNaN(parsedDate.getTime())) {
      return { valid: false, error: "Invalid expiresAt ISO timestamp." };
    }
    const maxDate = new Date(now.getTime() + MAX_PREVIEW_TTL_HOURS * 3600_000);
    if (parsedDate.getTime() <= now.getTime() || parsedDate.getTime() > maxDate.getTime()) {
      return {
        valid: false,
        error: `expiresAt must be in the future and within ${MAX_PREVIEW_TTL_HOURS} hours.`
      };
    }
    return { valid: true, expiresAt: parsedDate };
  }

  return { valid: false, error: "Provide either ttlHours or expiresAt." };
}

/**
 * Sweeps active previews whose `expiresAt` is in the past, tearing down containers,
 * releasing ports, marking status deleted, and recording audit events.
 */
export async function cleanupExpiredPreviews({
  now = new Date(),
  client = defaultPrisma,
  previewCloser = closeOrDeletePreview,
  limit = 50
} = {}) {
  const report = {
    scannedCount: 0,
    cleanedCount: 0,
    failedIds: []
  };

  if (typeof client?.preview?.findMany !== "function") {
    return report;
  }

  let expired = [];
  try {
    expired =
      (await client.preview.findMany({
        where: {
          status: { not: "deleted" },
          expiresAt: { lte: now }
        },
        include: { project: true },
        orderBy: { expiresAt: "asc" },
        take: limit
      })) || [];
  } catch (err) {
    logger.warn("Expired preview query skipped", { err });
    return report;
  }

  report.scannedCount = expired.length;

  for (const pre of expired) {
    try {
      await previewCloser({
        previewId: pre.id,
        project: pre.project,
        prNumber: pre.prNumber,
        reason: "Preview TTL expired",
        userId: pre.project?.userId || null,
        client
      });

      await client.preview
        .update({
          where: { id: pre.id },
          data: { expiresAt: null }
        })
        .catch(() => {});

      await recordAuditEvent(
        {
          actorUserId: pre.project?.userId || null,
          actorType: "SYSTEM",
          action: "PREVIEW_EXPIRED",
          resourceType: "Preview",
          resourceId: pre.id,
          status: "SUCCESS",
          metadata: {
            projectId: pre.projectId,
            prNumber: pre.prNumber,
            expiredAt: pre.expiresAt
          }
        },
        { client }
      );

      report.cleanedCount++;
    } catch (err) {
      report.failedIds.push(pre.id);
      logger.warn("Failed to clean up expired preview", { previewId: pre.id, err });
    }
  }

  return report;
}

/**
 * Starts a periodic unreferenced timer that expires stale previews cleanly.
 */
export function startPeriodicPreviewExpiration({
  intervalMs = DEFAULT_EXPIRATION_SWEEP_INTERVAL_MS,
  client = defaultPrisma,
  previewCloser = closeOrDeletePreview
} = {}) {
  let sweeping = false;

  const timer = setInterval(async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      await cleanupExpiredPreviews({ client, previewCloser });
    } finally {
      sweeping = false;
    }
  }, intervalMs);

  if (timer.unref) {
    timer.unref();
  }

  return timer;
}
