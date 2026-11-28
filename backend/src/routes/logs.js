import express from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { hasMinimumRole, resolveProjectRole } from "../services/projectAccessService.js";

const router = express.Router();

router.get("/preview/:id/logs", requireAuth, async (req, res) => {
  try {
    const preview = await prisma.preview.findUnique({
      where: { id: req.params.id },
      include: { project: true }
    });
    if (!preview || !preview.project) return res.status(404).json({ error: "Preview not found" });

    const role = await resolveProjectRole(req.auth.userId, preview.project);
    if (!hasMinimumRole(role, "VIEWER")) {
      return res.status(403).json({ error: "Forbidden" });
    }

    res.json({ logs: preview.buildLogs || "" });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to load logs" });
  }
});

export default router;
