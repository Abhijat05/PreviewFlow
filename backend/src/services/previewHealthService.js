// backend/src/services/previewHealthService.js
import { execFile } from "child_process";
import { prisma as defaultPrisma } from "../db.js";
import { getIO } from "../socket.js";
import { logger } from "../utils/logger.js";
import { recordAuditEvent } from "./auditService.js";
import { notifyProjectStakeholders } from "./notificationService.js";
import { defaultAlertManager } from "./alertService.js";
import { recordHealthCheckMetric } from "./metricsService.js";
import {
  getDockerExecutable,
  isValidContainerName,
  waitForContainerReady
} from "./dockerService.js";
import { isPortAllowedForTier } from "../middleware/subscription.js";

export const HEALTH_CHECK_LOCK_ID = 724919;
export const DEFAULT_HEALTH_CHECK_INTERVAL_MS =
  Number(process.env.HEALTH_CHECK_INTERVAL_MS) || 30_000;
export const DEFAULT_HEALTH_PROBE_TIMEOUT_MS =
  Number(process.env.HEALTH_PROBE_TIMEOUT_MS) || 2500;
export const DEFAULT_UNHEALTHY_THRESHOLD =
  Number(process.env.HEALTH_UNHEALTHY_THRESHOLD) || 3;
export const DEFAULT_MAX_AUTO_RESTARTS =
  Number(process.env.HEALTH_MAX_AUTO_RESTARTS) || 3;
export const DEFAULT_HEALTH_CHECK_RETENTION_HOURS =
  Number(process.env.HEALTH_CHECK_RETENTION_HOURS) || 168;

function defaultExec(bin, args) {
  return new Promise((resolve) => {
    execFile(bin, args, (err, stdout, stderr) => {
      resolve({ err, stdout: stdout || "", stderr: stderr || "" });
    });
  });
}

function defaultIoEmitter() {
  try {
    return getIO();
  } catch {
    return null;
  }
}

export async function inspectDetailedContainerState(containerName, { execFn = defaultExec } = {}) {
  if (!isValidContainerName(containerName)) return null;
  const dockerBin = getDockerExecutable();
  const { err, stdout } = await execFn(dockerBin, [
    "inspect",
    "-f",
    "{{.State.Status}}|{{.State.Running}}|{{.State.ExitCode}}|{{.State.OOMKilled}}",
    containerName
  ]);
  if (err || !stdout) return null;
  const parts = stdout.trim().split("|");
  if (parts.length < 3) return null;
  return {
    status: parts[0],
    running: parts[1] === "true",
    exitCode: Number.parseInt(parts[2], 10) || 0,
    oomKilled: parts[3] === "true"
  };
}

export async function probeHttpEndpoint(
  port,
  probePath = "/",
  { timeoutMs = DEFAULT_HEALTH_PROBE_TIMEOUT_MS, fetchFn = fetch } = {}
) {
  const normalizedPath = String(probePath || "/").startsWith("/")
    ? String(probePath || "/")
    : `/${probePath}`;
  const url = `http://127.0.0.1:${port}${normalizedPath}`;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (timer.unref) timer.unref();

  try {
    const res = await fetchFn(url, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal
    });
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const ok = res.status >= 200 && res.status < 500;
    return {
      ok,
      httpStatus: res.status,
      latencyMs,
      errorMessage: ok ? null : `HTTP ${res.status}`
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: null,
      latencyMs: Math.max(0, Date.now() - startedAt),
      errorMessage: err?.message || "Connection failed"
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function probePreviewHealth(
  preview,
  {
    inspectFn = inspectDetailedContainerState,
    httpProbeFn = probeHttpEndpoint
  } = {}
) {
  if (!preview?.containerName) {
    return {
      ok: false,
      containerRunning: false,
      containerState: "missing",
      exitCode: null,
      oomKilled: false,
      httpStatus: null,
      latencyMs: null,
      errorMessage: "No container assigned to preview"
    };
  }

  const state = await inspectFn(preview.containerName);
  if (!state || !state.running) {
    const reasonParts = [
      state?.status ? `Container ${state.status}` : "Container missing or unreachable"
    ];
    if (typeof state?.exitCode === "number" && state.status && state.status !== "running") {
      reasonParts.push(`exit code ${state.exitCode}`);
    }
    if (state?.oomKilled) {
      reasonParts.push("OOMKilled");
    }
    return {
      ok: false,
      containerRunning: false,
      containerState: state?.status || "missing",
      exitCode: state?.exitCode ?? null,
      oomKilled: Boolean(state?.oomKilled),
      httpStatus: null,
      latencyMs: null,
      errorMessage: reasonParts.join(", ")
    };
  }

  if (!preview.port) {
    return {
      ok: false,
      containerRunning: true,
      containerState: state.status || "running",
      exitCode: state.exitCode ?? 0,
      oomKilled: Boolean(state.oomKilled),
      httpStatus: null,
      latencyMs: null,
      errorMessage: "No host port mapped for preview"
    };
  }

  const healthPath = preview.project?.healthCheckPath || "/";
  const httpRes = await httpProbeFn(preview.port, healthPath);

  return {
    ok: Boolean(httpRes?.ok),
    containerRunning: true,
    containerState: state.status || "running",
    exitCode: state.exitCode ?? 0,
    oomKilled: Boolean(state.oomKilled),
    httpStatus: httpRes?.httpStatus ?? httpRes?.status ?? null,
    latencyMs: typeof httpRes?.latencyMs === "number" ? httpRes.latencyMs : null,
    errorMessage: httpRes?.ok ? null : httpRes?.errorMessage || "Health check failed"
  };
}

export function evaluatePreviewHealthTransition({
  probe,
  previousFailures = 0,
  unhealthyThreshold = DEFAULT_UNHEALTHY_THRESHOLD
}) {
  if (!probe?.containerRunning) {
    return {
      status: "STOPPED",
      consecutiveHealthFailures: previousFailures + 1,
      errorMessage: probe?.errorMessage || "Container stopped"
    };
  }

  if (probe.ok) {
    return {
      status: "HEALTHY",
      consecutiveHealthFailures: 0,
      errorMessage: null
    };
  }

  const nextFailures = previousFailures + 1;
  return {
    status: nextFailures >= unhealthyThreshold ? "UNHEALTHY" : "DEGRADED",
    consecutiveHealthFailures: nextFailures,
    errorMessage: probe.errorMessage || "HTTP probe failed"
  };
}

export async function restartUnhealthyContainer(
  preview,
  {
    execFn = defaultExec,
    readyFn = waitForContainerReady
  } = {}
) {
  if (!isValidContainerName(preview?.containerName)) {
    return { restarted: false, error: "Invalid or missing container name" };
  }

  const dockerBin = getDockerExecutable();
  const res = await execFn(dockerBin, ["restart", preview.containerName]);
  if (res.err) {
    return { restarted: false, error: res.stderr?.trim() || res.err.message || "docker restart failed" };
  }

  if (preview.port && readyFn) {
    try {
      const ready = await readyFn({
        port: preview.port,
        containerName: preview.containerName,
        path: preview.project?.healthCheckPath || "/",
        timeoutMs: 15_000
      });
      return {
        restarted: true,
        status: ready?.status || 200,
        elapsedMs: ready?.elapsedMs ?? null
      };
    } catch (err) {
      return { restarted: false, error: err?.message || "Container failed readiness after restart" };
    }
  }

  return { restarted: true, status: null, elapsedMs: null };
}

export function emitPreviewHealthUpdate(previewId, userId, payload, { ioEmitter = defaultIoEmitter } = {}) {
  try {
    const io = typeof ioEmitter === "function" ? ioEmitter() : null;
    if (!io || typeof io.to !== "function") return;
    const target = userId
      ? io.to(`preview:${previewId}`).to(previewId).to(`user:${userId}`)
      : io.to(`preview:${previewId}`).to(previewId);
    target.emit("preview-health-update", payload);
  } catch {
    // Ignore socket errors when unconnected
  }
}

export async function recordAndApplyPreviewHealth(
  preview,
  {
    client = defaultPrisma,
    inspectFn = inspectDetailedContainerState,
    httpProbeFn = probeHttpEndpoint,
    restartFn = restartUnhealthyContainer,
    ioEmitter = defaultIoEmitter,
    auditFn = (evt, opts) => recordAuditEvent(evt, opts),
    notifyFn = (payload) => notifyProjectStakeholders(payload),
    unhealthyThreshold = DEFAULT_UNHEALTHY_THRESHOLD,
    maxAutoRestarts = DEFAULT_MAX_AUTO_RESTARTS
  } = {}
) {
  const checkedAt = new Date();
  const prevStatus = preview.healthStatus || "UNKNOWN";
  const prevFailures = preview.consecutiveHealthFailures || 0;
  let restartCount = preview.restartCount || 0;
  let restarted = false;

  const probe = await probePreviewHealth(preview, { inspectFn, httpProbeFn });
  let evaluated = evaluatePreviewHealthTransition({
    probe,
    previousFailures: prevFailures,
    unhealthyThreshold
  });

  let finalLatencyMs = probe.latencyMs;
  let finalHttpStatus = probe.httpStatus;
  let finalContainerRunning = probe.containerRunning;
  let finalContainerState = probe.containerState;

  const ownerTier = preview.project?.user?.tier;
  const portDisallowedForTier = Boolean(
    ownerTier &&
    preview.port != null &&
    !isPortAllowedForTier(preview.port, ownerTier)
  );

  const shouldAttemptAutoRestart =
    !portDisallowedForTier &&
    (evaluated.status === "STOPPED" || evaluated.status === "UNHEALTHY") &&
    preview.project?.autoRestartUnhealthy !== false &&
    restartCount < maxAutoRestarts;

  if (shouldAttemptAutoRestart) {
    const restartRes = await restartFn(preview);
    restartCount += 1;
    if (restartRes?.restarted) {
      restarted = true;
      evaluated = {
        status: "HEALTHY",
        consecutiveHealthFailures: 0,
        errorMessage: null
      };
      finalContainerRunning = true;
      finalContainerState = "running";
      if (typeof restartRes.elapsedMs === "number") {
        finalLatencyMs = restartRes.elapsedMs;
      }
      if (restartRes.status) {
        finalHttpStatus = restartRes.status;
      }
    } else if (restartRes?.error) {
      evaluated = {
        ...evaluated,
        errorMessage: `${evaluated.errorMessage || "Unhealthy"} (auto-restart failed: ${restartRes.error})`
      };
    }
  }

  let checkRecord = null;
  if (typeof client?.previewHealthCheck?.create === "function") {
    try {
      checkRecord = await client.previewHealthCheck.create({
        data: {
          previewId: preview.id,
          status: evaluated.status,
          containerRunning: finalContainerRunning,
          containerState: finalContainerState,
          httpStatus: finalHttpStatus,
          latencyMs: finalLatencyMs,
          errorMessage: evaluated.errorMessage,
          checkedAt
        }
      });
    } catch (err) {
      logger.warn("Failed to store preview health check record", { previewId: preview.id, err });
    }
  }

  const updateData = {
    healthStatus: evaluated.status,
    lastHealthCheckAt: checkedAt,
    healthLatencyMs: finalLatencyMs,
    healthError: evaluated.errorMessage,
    consecutiveHealthFailures: evaluated.consecutiveHealthFailures,
    restartCount,
    ...(evaluated.status === "HEALTHY" ? { lastHealthyAt: checkedAt } : {})
  };

  if (typeof client?.preview?.update === "function") {
    await client.preview.update({
      where: { id: preview.id },
      data: updateData
    });
  }

  recordHealthCheckMetric({
    outcome: evaluated.status,
    durationSeconds: typeof finalLatencyMs === "number" ? finalLatencyMs / 1000 : null
  });

  const userId = preview.project?.userId || null;
  const repoLabel =
    preview.project?.repoOwner && preview.project?.repoName
      ? `${preview.project.repoOwner}/${preview.project.repoName}`
      : "project";

  if (restarted) {
    await auditFn(
      {
        actorUserId: userId,
        actorType: "SYSTEM",
        action: "PREVIEW_HEALTH_RECOVERED",
        resourceType: "Preview",
        resourceId: preview.id,
        status: "SUCCESS",
        metadata: { projectId: preview.projectId, prNumber: preview.prNumber, restartCount }
      },
      { client }
    ).catch(() => {});

    await notifyFn({
      project: preview.project,
      projectId: preview.projectId,
      previewId: preview.id,
      type: "PREVIEW_RECOVERED",
      title: `Preview PR #${preview.prNumber} recovered`,
      message: `Container restarted cleanly for ${repoLabel} PR #${preview.prNumber}.`,
      link: `/previews/${preview.id}`,
      metadata: { prNumber: preview.prNumber, restartCount },
      ioEmitter,
      client
    }).catch(() => {});
  } else if (
    (evaluated.status === "UNHEALTHY" || evaluated.status === "STOPPED") &&
    prevStatus !== evaluated.status
  ) {
    await auditFn(
      {
        actorUserId: userId,
        actorType: "SYSTEM",
        action: "PREVIEW_UNHEALTHY",
        resourceType: "Preview",
        resourceId: preview.id,
        status: "FAILURE",
        metadata: {
          projectId: preview.projectId,
          prNumber: preview.prNumber,
          healthStatus: evaluated.status,
          errorMessage: evaluated.errorMessage
        }
      },
      { client }
    ).catch(() => {});

    await notifyFn({
      project: preview.project,
      projectId: preview.projectId,
      previewId: preview.id,
      type: "PREVIEW_UNHEALTHY",
      title: `Preview PR #${preview.prNumber} is ${evaluated.status.toLowerCase()}`,
      message: `${repoLabel} PR #${preview.prNumber}: ${evaluated.errorMessage || "Health check failed"}`,
      link: `/previews/${preview.id}`,
      metadata: {
        prNumber: preview.prNumber,
        healthStatus: evaluated.status,
        errorMessage: evaluated.errorMessage
      },
      ioEmitter,
      client
    }).catch(() => {});

    defaultAlertManager.triggerAlert({
      rule: "PREVIEW_CONTAINER_UNHEALTHY",
      severity: evaluated.status === "STOPPED" ? "critical" : "warning",
      message: `${repoLabel} PR #${preview.prNumber} became ${evaluated.status}: ${evaluated.errorMessage}`,
      details: { previewId: preview.id, projectId: preview.projectId, prNumber: preview.prNumber }
    });
  } else if (
    evaluated.status === "HEALTHY" &&
    (prevStatus === "UNHEALTHY" || prevStatus === "STOPPED" || prevStatus === "DEGRADED")
  ) {
    await auditFn(
      {
        actorUserId: userId,
        actorType: "SYSTEM",
        action: "PREVIEW_HEALTH_RECOVERED",
        resourceType: "Preview",
        resourceId: preview.id,
        status: "SUCCESS",
        metadata: { projectId: preview.projectId, prNumber: preview.prNumber }
      },
      { client }
    ).catch(() => {});

    await notifyFn({
      project: preview.project,
      projectId: preview.projectId,
      previewId: preview.id,
      type: "PREVIEW_RECOVERED",
      title: `Preview PR #${preview.prNumber} is healthy again`,
      message: `${repoLabel} PR #${preview.prNumber} resumed responding normally.`,
      link: `/previews/${preview.id}`,
      metadata: { prNumber: preview.prNumber },
      ioEmitter,
      client
    }).catch(() => {});
  }

  emitPreviewHealthUpdate(
    preview.id,
    userId,
    {
      previewId: preview.id,
      projectId: preview.projectId,
      prNumber: preview.prNumber,
      healthStatus: evaluated.status,
      lastHealthCheckAt: checkedAt.toISOString(),
      lastHealthyAt:
        evaluated.status === "HEALTHY" ? checkedAt.toISOString() : preview.lastHealthyAt || null,
      healthLatencyMs: finalLatencyMs,
      healthError: evaluated.errorMessage,
      consecutiveHealthFailures: evaluated.consecutiveHealthFailures,
      restartCount,
      restarted,
      check: checkRecord
    },
    { ioEmitter }
  );

  return {
    previewId: preview.id,
    healthStatus: evaluated.status,
    lastHealthCheckAt: checkedAt,
    healthLatencyMs: finalLatencyMs,
    healthError: evaluated.errorMessage,
    consecutiveHealthFailures: evaluated.consecutiveHealthFailures,
    restartCount,
    restarted,
    check: checkRecord
  };
}

async function tryAcquireHealthLock(client) {
  if (typeof client?.$queryRaw !== "function") {
    return { locked: true, pgSupported: false };
  }
  try {
    const res = await client.$queryRaw`
      SELECT pg_try_advisory_lock(${HEALTH_CHECK_LOCK_ID}) AS acquired;
    `;
    if (Array.isArray(res) && res.length > 0) {
      return { locked: Boolean(res[0].acquired), pgSupported: true };
    }
    return { locked: true, pgSupported: false };
  } catch {
    return { locked: true, pgSupported: false };
  }
}

async function releaseHealthLock(client) {
  if (typeof client?.$queryRaw !== "function") return;
  try {
    await client.$queryRaw`
      SELECT pg_advisory_unlock(${HEALTH_CHECK_LOCK_ID});
    `;
  } catch {
    // ignore lock release error
  }
}

export async function pruneExpiredHealthChecks({
  retentionHours = DEFAULT_HEALTH_CHECK_RETENTION_HOURS,
  client = defaultPrisma
} = {}) {
  if (typeof client?.previewHealthCheck?.deleteMany !== "function") {
    return 0;
  }
  const cutoff = new Date(Date.now() - retentionHours * 3600_000);
  try {
    const res = await client.previewHealthCheck.deleteMany({
      where: { checkedAt: { lt: cutoff } }
    });
    return res?.count || 0;
  } catch {
    return 0;
  }
}

export async function sweepLivePreviewHealth({
  client = defaultPrisma,
  limit = 50,
  ...applyOpts
} = {}) {
  const report = {
    skipped: false,
    reason: null,
    checkedCount: 0,
    healthyCount: 0,
    unhealthyCount: 0,
    restartedCount: 0
  };

  if (typeof client?.preview?.findMany !== "function") {
    return report;
  }

  const lock = await tryAcquireHealthLock(client);
  if (lock.pgSupported && !lock.locked) {
    return { ...report, skipped: true, reason: "advisory_lock_held" };
  }

  try {
    const livePreviews =
      (await client.preview.findMany({
        where: {
          status: "live",
          containerName: { not: null }
        },
        include: {
          project: {
            select: {
              id: true,
              userId: true,
              repoOwner: true,
              repoName: true,
              healthCheckPath: true,
              autoRestartUnhealthy: true
            }
          }
        },
        orderBy: { lastHealthCheckAt: "asc" },
        take: limit
      })) || [];

    for (const preview of livePreviews) {
      const outcome = await recordAndApplyPreviewHealth(preview, { client, ...applyOpts });
      report.checkedCount++;
      if (outcome.healthStatus === "HEALTHY") report.healthyCount++;
      else report.unhealthyCount++;
      if (outcome.restarted) report.restartedCount++;
    }

    return report;
  } catch (err) {
    logger.warn("Preview health monitor sweep warning", { err });
    return report;
  } finally {
    if (lock.pgSupported && lock.locked) {
      await releaseHealthLock(client);
    }
  }
}

export function startPeriodicHealthMonitor({
  intervalMs = DEFAULT_HEALTH_CHECK_INTERVAL_MS,
  client = defaultPrisma,
  ...opts
} = {}) {
  let isSweepRunning = false;
  let lastPruneMs = 0;

  const timer = setInterval(async () => {
    if (isSweepRunning) return;
    isSweepRunning = true;
    try {
      const now = Date.now();
      if (now - lastPruneMs > 60 * 60 * 1000) {
        lastPruneMs = now;
        await pruneExpiredHealthChecks({ client });
      }
      await sweepLivePreviewHealth({ client, ...opts });
    } catch (err) {
      logger.warn("Periodic health monitor error", { err });
    } finally {
      isSweepRunning = false;
    }
  }, intervalMs);

  if (timer.unref) {
    timer.unref();
  }
  return timer;
}
