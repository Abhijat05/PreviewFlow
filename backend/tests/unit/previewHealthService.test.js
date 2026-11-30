import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { normalizeHealthCheckPath } from "../../src/utils/validation.js";
import {
  evaluatePreviewHealthTransition,
  probePreviewHealth,
  recordAndApplyPreviewHealth,
  sweepLivePreviewHealth,
  pruneExpiredHealthChecks,
  startPeriodicHealthMonitor
} from "../../src/services/previewHealthService.js";

describe("Phase 5A: Preview Health Monitoring Service", () => {
  test("normalizeHealthCheckPath validates and normalizes safe HTTP paths", () => {
    assert.deepEqual(normalizeHealthCheckPath(null), { valid: true, value: "/" });
    assert.deepEqual(normalizeHealthCheckPath(""), { valid: true, value: "/" });
    assert.deepEqual(normalizeHealthCheckPath("///healthz//ready"), {
      valid: true,
      value: "/healthz/ready"
    });
    assert.equal(normalizeHealthCheckPath("health").valid, false);
    assert.equal(normalizeHealthCheckPath("/../etc/passwd").valid, false);
    assert.equal(normalizeHealthCheckPath("/bad\\path").valid, false);
    assert.equal(normalizeHealthCheckPath("/has space").valid, false);
  });

  test("evaluatePreviewHealthTransition classifies HEALTHY, DEGRADED, UNHEALTHY, and STOPPED", () => {
    const healthy = evaluatePreviewHealthTransition({
      probe: { ok: true, containerRunning: true, httpStatus: 200, latencyMs: 18 },
      previousFailures: 2,
      unhealthyThreshold: 3
    });
    assert.equal(healthy.status, "HEALTHY");
    assert.equal(healthy.consecutiveHealthFailures, 0);

    const degraded = evaluatePreviewHealthTransition({
      probe: { ok: false, containerRunning: true, httpStatus: 503, errorMessage: "HTTP 503" },
      previousFailures: 1,
      unhealthyThreshold: 3
    });
    assert.equal(degraded.status, "DEGRADED");
    assert.equal(degraded.consecutiveHealthFailures, 2);

    const unhealthy = evaluatePreviewHealthTransition({
      probe: { ok: false, containerRunning: true, httpStatus: 503, errorMessage: "HTTP 503" },
      previousFailures: 2,
      unhealthyThreshold: 3
    });
    assert.equal(unhealthy.status, "UNHEALTHY");
    assert.equal(unhealthy.consecutiveHealthFailures, 3);

    const stopped = evaluatePreviewHealthTransition({
      probe: {
        ok: false,
        containerRunning: false,
        containerState: "exited",
        exitCode: 137,
        oomKilled: true,
        errorMessage: "Container exited (exit code 137, OOMKilled)"
      },
      previousFailures: 0,
      unhealthyThreshold: 3
    });
    assert.equal(stopped.status, "STOPPED");
    assert.equal(stopped.consecutiveHealthFailures, 1);
  });

  test("probePreviewHealth detects stopped/OOM container without calling HTTP probe", async () => {
    let httpCalled = false;
    const result = await probePreviewHealth(
      {
        id: "prev_1",
        containerName: "preview-acme-pr1-b1",
        port: 4100,
        project: { healthCheckPath: "/health" }
      },
      {
        inspectFn: async () => ({
          status: "exited",
          running: false,
          exitCode: 137,
          oomKilled: true
        }),
        httpProbeFn: async () => {
          httpCalled = true;
          return { ok: true, status: 200, latencyMs: 5 };
        }
      }
    );

    assert.equal(httpCalled, false);
    assert.equal(result.containerRunning, false);
    assert.equal(result.oomKilled, true);
    assert.match(result.errorMessage, /OOMKilled/i);
  });

  test("recordAndApplyPreviewHealth auto-restarts STOPPED container once and emits recovery", async () => {
    const updatedPreviews = [];
    const checkRows = [];
    const audits = [];
    const notifications = [];
    const socketEvents = [];

    const mockClient = {
      preview: {
        update: async ({ where, data }) => {
          updatedPreviews.push({ id: where.id, ...data });
          return { id: where.id, ...data };
        }
      },
      previewHealthCheck: {
        create: async ({ data }) => {
          const row = { id: `chk_${checkRows.length + 1}`, checkedAt: new Date(), ...data };
          checkRows.push(row);
          return row;
        }
      }
    };

    const samplePreview = {
      id: "prev_health_1",
      projectId: "proj_1",
      prNumber: 12,
      status: "live",
      containerName: "preview-acme-pr12-b1",
      port: 4205,
      healthStatus: "HEALTHY",
      consecutiveHealthFailures: 0,
      restartCount: 0,
      project: {
        id: "proj_1",
        userId: "user_1",
        repoOwner: "acme",
        repoName: "web",
        healthCheckPath: "/healthz",
        autoRestartUnhealthy: true
      }
    };

    let restartCalls = 0;
    const outcome = await recordAndApplyPreviewHealth(samplePreview, {
      client: mockClient,
      inspectFn: async () => ({ status: "exited", running: false, exitCode: 1, oomKilled: false }),
      httpProbeFn: async () => ({ ok: true, status: 200, latencyMs: 14 }),
      restartFn: async () => {
        restartCalls++;
        return { restarted: true, status: 200, elapsedMs: 120 };
      },
      auditFn: async (evt) => audits.push(evt),
      notifyFn: async (note) => notifications.push(note),
      ioEmitter: () => {
        const rooms = [];
        const chain = {
          to: (room) => {
            rooms.push(room);
            return chain;
          },
          emit: (event, payload) => {
            socketEvents.push({ rooms: [...rooms], event, payload });
          }
        };
        return chain;
      }
    });

    assert.equal(restartCalls, 1);
    assert.equal(outcome.healthStatus, "HEALTHY");
    assert.equal(outcome.restarted, true);
    assert.equal(updatedPreviews.at(-1).restartCount, 1);
    assert.equal(checkRows.length, 1);
    assert.ok(audits.some((a) => a.action === "PREVIEW_HEALTH_RECOVERED"));
    assert.ok(notifications.some((n) => n.type === "PREVIEW_RECOVERED"));
    assert.ok(socketEvents.some((s) => s.event === "preview-health-update"));
  });

  test("recordAndApplyPreviewHealth alerts UNHEALTHY when max auto-restarts exhausted", async () => {
    const audits = [];
    const notifications = [];
    let restartCalled = false;

    const mockClient = {
      preview: {
        update: async ({ where, data }) => ({ id: where.id, ...data })
      },
      previewHealthCheck: {
        create: async ({ data }) => ({ id: "chk_fail", checkedAt: new Date(), ...data })
      }
    };

    const preview = {
      id: "prev_exhausted",
      projectId: "proj_1",
      prNumber: 15,
      status: "live",
      containerName: "preview-acme-pr15-b1",
      port: 4210,
      healthStatus: "DEGRADED",
      consecutiveHealthFailures: 2,
      restartCount: 3,
      project: {
        id: "proj_1",
        userId: "user_1",
        repoOwner: "acme",
        repoName: "web",
        healthCheckPath: "/",
        autoRestartUnhealthy: true
      }
    };

    const outcome = await recordAndApplyPreviewHealth(preview, {
      client: mockClient,
      maxAutoRestarts: 3,
      unhealthyThreshold: 3,
      inspectFn: async () => ({ status: "running", running: true, exitCode: 0, oomKilled: false }),
      httpProbeFn: async () => ({ ok: false, status: 500, latencyMs: 30, errorMessage: "HTTP 500" }),
      restartFn: async () => {
        restartCalled = true;
        return { restarted: true };
      },
      auditFn: async (evt) => audits.push(evt),
      notifyFn: async (note) => notifications.push(note)
    });

    assert.equal(restartCalled, false);
    assert.equal(outcome.healthStatus, "UNHEALTHY");
    assert.equal(outcome.consecutiveHealthFailures, 3);
    assert.ok(audits.some((a) => a.action === "PREVIEW_UNHEALTHY"));
    assert.ok(notifications.some((n) => n.type === "PREVIEW_UNHEALTHY"));
  });

  test("sweepLivePreviewHealth skips when PostgreSQL advisory lock is held by peer", async () => {
    let findManyCalled = false;
    const mockClient = {
      $queryRaw: async () => [{ acquired: false }],
      preview: {
        findMany: async () => {
          findManyCalled = true;
          return [];
        }
      }
    };

    const report = await sweepLivePreviewHealth({ client: mockClient });
    assert.equal(report.skipped, true);
    assert.equal(report.reason, "advisory_lock_held");
    assert.equal(findManyCalled, false);
  });

  test("pruneExpiredHealthChecks deletes old records and startPeriodicHealthMonitor returns unreffed timer", async () => {
    let deletedWhere = null;
    const mockClient = {
      previewHealthCheck: {
        deleteMany: async ({ where }) => {
          deletedWhere = where;
          return { count: 4 };
        }
      }
    };

    const count = await pruneExpiredHealthChecks({ retentionHours: 24, client: mockClient });
    assert.equal(count, 4);
    assert.ok(deletedWhere?.checkedAt?.lt instanceof Date);

    const timer = startPeriodicHealthMonitor({ intervalMs: 60_000, client: mockClient });
    assert.ok(timer);
    clearInterval(timer);
  });
});
