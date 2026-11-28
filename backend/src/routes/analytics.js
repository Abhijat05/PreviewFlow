// backend/src/routes/analytics.js
import express from "express";
import { requireAuth } from "../middleware/auth.js";
import { loadUserAnalyticsOverview } from "../services/analyticsService.js";
import { logger } from "../utils/logger.js";

const router = express.Router();

/**
 * GET /api/analytics/overview?days=7|14|30&projectId=...
 */
export async function handleGetAnalyticsOverview(req, res) {
  try {
    const userId = req.auth.userId;
    const userTier = req.auth.tier || "FREE";
    const days = Number.parseInt(req.query?.days, 10) || 14;
    const projectId =
      typeof req.query?.projectId === "string" && req.query.projectId.trim()
        ? req.query.projectId.trim()
        : null;

    const overview = await loadUserAnalyticsOverview({
      userId,
      userTier,
      days,
      projectId
    });

    return res.json(overview);
  } catch (err) {
    if (err?.status === 403) {
      return res.status(403).json({ error: "forbidden" });
    }
    logger.error("Failed to load deployment analytics", { userId: req.auth?.userId, err });
    return res.status(500).json({ error: "failed_to_load_analytics" });
  }
}

router.get("/overview", requireAuth, handleGetAnalyticsOverview);

export default router;
