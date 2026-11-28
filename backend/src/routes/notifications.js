// backend/src/routes/notifications.js
import express from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { logger } from "../utils/logger.js";

const router = express.Router();

/**
 * GET /api/notifications?unreadOnly=true&limit=30
 */
export async function handleListNotifications(req, res) {
  try {
    const userId = req.auth.userId;
    const unreadOnly = String(req.query?.unreadOnly || "").toLowerCase() === "true";
    const parsedLimit = parseInt(req.query?.limit, 10);
    const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 30;

    const where = unreadOnly ? { userId, isRead: false } : { userId };

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: limit
      }),
      prisma.notification.count({
        where: { userId, isRead: false }
      })
    ]);

    return res.json({
      notifications: notifications || [],
      unreadCount: typeof unreadCount === "number" ? unreadCount : 0
    });
  } catch (err) {
    logger.error("Failed to list notifications", { userId: req.auth?.userId, err });
    return res.status(500).json({ error: "failed_to_load_notifications" });
  }
}

/**
 * PATCH /api/notifications/:id/read
 */
export async function handleMarkNotificationRead(req, res) {
  try {
    const notificationId = req.params?.id;
    const userId = req.auth.userId;

    if (!notificationId) {
      return res.status(400).json({ error: "missing_notification_id" });
    }

    const existing = await prisma.notification.findUnique({
      where: { id: notificationId }
    });

    if (!existing) {
      return res.status(404).json({ error: "notification_not_found" });
    }
    if (existing.userId !== userId) {
      return res.status(403).json({ error: "forbidden" });
    }

    const updated = existing.isRead
      ? existing
      : await prisma.notification.update({
          where: { id: existing.id },
          data: { isRead: true, readAt: new Date() }
        });

    const unreadCount = await prisma.notification
      .count({ where: { userId, isRead: false } })
      .catch(() => 0);

    return res.json({ notification: updated, unreadCount });
  } catch (err) {
    logger.error("Failed to mark notification read", { notificationId: req.params?.id, err });
    return res.status(500).json({ error: "failed_to_update_notification" });
  }
}

/**
 * POST /api/notifications/read-all
 */
export async function handleMarkAllNotificationsRead(req, res) {
  try {
    const userId = req.auth.userId;
    const result = await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() }
    });

    return res.json({
      ok: true,
      updatedCount: result?.count ?? 0,
      unreadCount: 0
    });
  } catch (err) {
    logger.error("Failed to mark all notifications read", { userId: req.auth?.userId, err });
    return res.status(500).json({ error: "failed_to_update_notifications" });
  }
}

router.get("/", requireAuth, handleListNotifications);
router.patch("/:id/read", requireAuth, handleMarkNotificationRead);
router.post("/read-all", requireAuth, handleMarkAllNotificationsRead);

export default router;
