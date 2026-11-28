// backend/src/services/notificationService.js
import { prisma as defaultPrisma } from "../db.js";
import { getIO } from "../socket.js";
import { logger } from "../utils/logger.js";

function defaultIoEmitter() {
  try {
    return getIO();
  } catch {
    return null;
  }
}

/**
 * Persists a single user notification and pushes it live over Socket.IO.
 * Never throws so notification delivery issues never disrupt builds or HTTP requests.
 */
export async function createNotification({
  userId,
  projectId = null,
  previewId = null,
  buildId = null,
  type = "BUILD_SUCCEEDED",
  title,
  message,
  link = null,
  metadata = null,
  ioEmitter = defaultIoEmitter,
  client = defaultPrisma
}) {
  if (!userId || !title || !message || typeof client?.notification?.create !== "function") {
    return null;
  }

  try {
    const notification = await client.notification.create({
      data: {
        userId,
        projectId,
        previewId,
        buildId,
        type,
        title,
        message,
        link,
        metadata
      }
    });

    try {
      const io = typeof ioEmitter === "function" ? ioEmitter() : null;
      if (io && typeof io.to === "function") {
        io.to(`user:${userId}`).emit("notification:created", { notification });
      }
    } catch {
      // Ignore socket emit errors cleanly
    }

    return notification;
  } catch (err) {
    logger.warn("Failed to create notification", { userId, type, err });
    return null;
  }
}

/**
 * Fans out a notification to the project owner and every ACTIVE ProjectMember.
 */
export async function notifyProjectStakeholders({
  project = null,
  projectId = null,
  excludeUserId = null,
  previewId = null,
  buildId = null,
  type,
  title,
  message,
  link = null,
  metadata = null,
  ioEmitter = defaultIoEmitter,
  client = defaultPrisma
}) {
  const targetProjectId = project?.id || projectId;
  if (!targetProjectId) return [];

  const recipientIds = new Set();
  if (project?.userId) {
    recipientIds.add(project.userId);
  } else if (typeof client?.project?.findUnique === "function") {
    const projRow = await client.project
      .findUnique({ where: { id: targetProjectId }, select: { userId: true } })
      .catch(() => null);
    if (projRow?.userId) recipientIds.add(projRow.userId);
  }

  if (typeof client?.projectMember?.findMany === "function") {
    try {
      const members =
        (await client.projectMember.findMany({
          where: {
            projectId: targetProjectId,
            status: "ACTIVE"
          },
          select: { userId: true }
        })) || [];
      for (const m of members) {
        if (m?.userId) recipientIds.add(m.userId);
      }
    } catch {
      // ignore if ProjectMember table unavailable
    }
  }

  if (excludeUserId) {
    recipientIds.delete(excludeUserId);
  }

  const created = [];
  for (const recipientId of recipientIds) {
    const row = await createNotification({
      userId: recipientId,
      projectId: targetProjectId,
      previewId,
      buildId,
      type,
      title,
      message,
      link,
      metadata,
      ioEmitter,
      client
    });
    if (row) created.push(row);
  }

  return created;
}
