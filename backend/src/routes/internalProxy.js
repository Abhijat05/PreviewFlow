// backend/src/routes/internalProxy.js
import express from "express";
import crypto from "node:crypto";
import { prisma } from "../db.js";
import { logger } from "../utils/logger.js";

const router = express.Router();

// Matches resolved subdomain pattern from dockerService.resolvePreviewUrl: pr-<num>-b<num>-<shortId>.<domain>
const PREVIEW_HOST_RE = /^pr-(\d+)-b(\d+)-([a-z0-9]+)\.([a-z0-9.-]+)$/i;

function timingSafeMatch(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided), "utf8");
  const b = Buffer.from(String(expected), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function authorizeInternalProxy(req, expectedToken) {
  if (!expectedToken) return true;
  const header = req.header("Authorization") || "";
  const bearer = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : null;
  const altHeader = req.header("X-Internal-Proxy-Token") || null;
  return timingSafeMatch(bearer, expectedToken) || timingSafeMatch(altHeader, expectedToken);
}

function sendUpstreamResponse(res, upstreamHost, preview, matchedBy = "preview") {
  if (!preview || !preview.port || preview.port < 1024 || preview.port > 65535 || preview.status !== "live") {
    return res.status(404).json({ error: "preview_not_live" });
  }
  const healthStatus = preview.healthStatus || "UNKNOWN";
  res.setHeader("X-Preview-Health", healthStatus);
  if (healthStatus === "STOPPED") {
    return res.status(503).json({ error: "preview_container_stopped", healthStatus });
  }
  const upstream = `${upstreamHost}:${preview.port}`;
  res.setHeader("X-Preview-Port", String(preview.port));
  res.setHeader("X-Preview-Upstream", upstream);
  res.setHeader("Cache-Control", "no-store");

  return res.status(200).json({
    ok: true,
    matchedBy,
    previewId: preview.id,
    prNumber: preview.prNumber,
    port: preview.port,
    healthStatus,
    upstream
  });
}

/**
 * Internal reverse-proxy upstream lookup endpoint supporting:
 *   1. Preview subdomains (pr-<n>-b<m>-<id>.<domain>)
 *   2. Verified custom domains (CustomDomain.domain)
 *   3. Deployment aliases (<slug>.<PREVIEW_BASE_DOMAIN>)
 */
export async function handleResolvePreviewUpstream(req, res) {
  const configuredToken = process.env.INTERNAL_PROXY_TOKEN;
  if (configuredToken && !authorizeInternalProxy(req, configuredToken)) {
    return res.status(401).json({ error: "unauthorized_internal_proxy" });
  }

  const rawHost = String(req.query?.host || req.header("X-Forwarded-Host") || "")
    .split(",")[0]
    .trim()
    .replace(/:\d+$/, "")
    .toLowerCase();

  if (!rawHost || rawHost.length > 253) {
    return res.status(400).json({ error: "invalid_preview_host" });
  }

  const configuredBaseDomain = (process.env.PREVIEW_BASE_DOMAIN || "")
    .trim()
    .replace(/^\.+/, "")
    .toLowerCase();
  const upstreamHost = (process.env.PREVIEW_UPSTREAM_HOST || "127.0.0.1").trim();

  try {
    // 1. Classic preview host pattern
    const match = rawHost.match(PREVIEW_HOST_RE);
    if (match) {
      const [, prStr, , shortId, domainPart] = match;
      if (configuredBaseDomain && domainPart !== configuredBaseDomain && !domainPart.endsWith(`.${configuredBaseDomain}`)) {
        return res.status(404).json({ error: "unknown_preview_domain" });
      }

      const prNumber = Number.parseInt(prStr, 10);
      const candidates = await prisma.preview.findMany({
        where: { prNumber, status: "live" }
      });

      const preview = (candidates || []).find((p) => {
        if (!p.port || !Number.isInteger(p.port)) return false;
        if (p.url && p.url.toLowerCase().includes(rawHost)) return true;
        const cleanIdPrefix = String(p.id || "").slice(0, 6).toLowerCase().replace(/[^a-z0-9]/g, "");
        return cleanIdPrefix === shortId;
      });

      return sendUpstreamResponse(res, upstreamHost, preview, "preview");
    }

    // 2. Verified Custom Domain lookup
    if (typeof prisma.customDomain?.findFirst === "function") {
      const domainRow = await prisma.customDomain.findFirst({
        where: { domain: rawHost, status: "VERIFIED" },
        include: { targetPreview: true }
      });
      if (domainRow) {
        return sendUpstreamResponse(res, upstreamHost, domainRow.targetPreview, "custom_domain");
      }
    }

    // 3. Deployment Alias subdomain lookup (<slug>.<baseDomain>)
    if (
      configuredBaseDomain &&
      rawHost.endsWith(`.${configuredBaseDomain}`) &&
      typeof prisma.deploymentAlias?.findFirst === "function"
    ) {
      const slugPart = rawHost.slice(0, -(configuredBaseDomain.length + 1));
      if (slugPart && !slugPart.includes(".")) {
        const aliasRow = await prisma.deploymentAlias.findFirst({
          where: { slug: slugPart },
          include: { targetPreview: true }
        });

        if (aliasRow) {
          let resolvedPreview = aliasRow.targetPreview || null;
          if (!resolvedPreview && aliasRow.projectId && typeof prisma.preview?.findFirst === "function") {
            resolvedPreview = await prisma.preview.findFirst({
              where: { projectId: aliasRow.projectId, status: "live" },
              orderBy: { buildCompletedAt: "desc" }
            });
          }
          return sendUpstreamResponse(res, upstreamHost, resolvedPreview, "alias");
        }
      }
    }

    return res.status(400).json({ error: "invalid_preview_host" });
  } catch (err) {
    logger.error("Failed to resolve internal preview upstream", { host: rawHost, err });
    return res.status(500).json({ error: "upstream_resolution_failed" });
  }
}

router.get("/resolve-preview", handleResolvePreviewUpstream);

export default router;
