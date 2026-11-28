// backend/tests/unit/previewExpirationService.test.js
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  computeExpirationDate,
  parseExpirationInput,
  cleanupExpiredPreviews,
  startPeriodicPreviewExpiration
} from "../../src/services/previewExpirationService.js";
import { serializeProjectSafe } from "../../src/services/cryptoService.js";

describe("Preview Expiration Service Unit Tests", () => {
  test("computeExpirationDate returns future date for valid TTL hours and null otherwise", () => {
    const now = new Date("2026-11-28T10:00:00.000Z");
    const expiry = computeExpirationDate(24, now);
    assert.equal(expiry.toISOString(), "2026-11-29T10:00:00.000Z");

    assert.equal(computeExpirationDate(null, now), null);
    assert.equal(computeExpirationDate(0, now), null);
    assert.equal(computeExpirationDate(9999, now), null);
    assert.equal(computeExpirationDate(1.5, now), null);
  });

  test("parseExpirationInput validates ttlHours and explicit future ISO expiresAt bounds", () => {
    const now = new Date("2026-11-28T10:00:00.000Z");

    const clearRes = parseExpirationInput({ ttlHours: null }, now);
    assert.deepEqual(clearRes, { valid: true, expiresAt: null });

    const validTtl = parseExpirationInput({ ttlHours: 72 }, now);
    assert.equal(validTtl.valid, true);
    assert.equal(validTtl.expiresAt.toISOString(), "2026-12-01T10:00:00.000Z");

    const invalidTtl = parseExpirationInput({ ttlHours: 1000 }, now);
    assert.equal(invalidTtl.valid, false);

    const pastDate = parseExpirationInput({ expiresAt: "2026-11-28T09:00:00.000Z" }, now);
    assert.equal(pastDate.valid, false);

    const validFuture = parseExpirationInput({ expiresAt: "2026-11-30T10:00:00.000Z" }, now);
    assert.equal(validFuture.valid, true);
    assert.equal(validFuture.expiresAt.toISOString(), "2026-11-30T10:00:00.000Z");
  });

  test("cleanupExpiredPreviews closes expired previews, clears expiresAt, and records audit logs", async () => {
    const closedCalls = [];
    const updatedCalls = [];
    const auditCalls = [];

    const mockClient = {
      preview: {
        findMany: async () => [
          {
            id: "prev_exp_1",
            projectId: "proj_1",
            prNumber: 14,
            status: "live",
            expiresAt: new Date("2026-11-28T09:00:00.000Z"),
            project: { id: "proj_1", userId: "user_1", repoOwner: "octocat", repoName: "web" }
          },
          {
            id: "prev_exp_2",
            projectId: "proj_1",
            prNumber: 15,
            status: "error",
            expiresAt: new Date("2026-11-28T09:30:00.000Z"),
            project: { id: "proj_1", userId: "user_1", repoOwner: "octocat", repoName: "web" }
          }
        ],
        update: async (args) => {
          updatedCalls.push(args);
          return args;
        }
      },
      auditLog: {
        create: async ({ data }) => {
          auditCalls.push(data);
          return { id: `aud_${auditCalls.length}` };
        }
      }
    };

    const report = await cleanupExpiredPreviews({
      now: new Date("2026-11-28T10:00:00.000Z"),
      client: mockClient,
      previewCloser: async (args) => {
        if (args.previewId === "prev_exp_2") {
          throw new Error("docker socket down");
        }
        closedCalls.push(args);
      }
    });

    assert.equal(report.scannedCount, 2);
    assert.equal(report.cleanedCount, 1);
    assert.deepEqual(report.failedIds, ["prev_exp_2"]);
    assert.equal(closedCalls.length, 1);
    assert.equal(closedCalls[0].previewId, "prev_exp_1");
    assert.equal(closedCalls[0].reason, "Preview TTL expired");
    assert.equal(updatedCalls.length, 1);
    assert.deepEqual(updatedCalls[0], {
      where: { id: "prev_exp_1" },
      data: { expiresAt: null }
    });
    assert.equal(auditCalls.length, 1);
    assert.equal(auditCalls[0].action, "PREVIEW_EXPIRED");
  });

  test("startPeriodicPreviewExpiration returns an unreferenced timer and serializeProjectSafe preserves defaultPreviewTtlHours", () => {
    const timer = startPeriodicPreviewExpiration({ intervalMs: 60_000 });
    assert.ok(timer);
    clearInterval(timer);

    const safe = serializeProjectSafe({
      id: "proj_ttl",
      defaultPreviewTtlHours: 72,
      webhookSecret: "enc_secret"
    });
    assert.equal(safe.defaultPreviewTtlHours, 72);
    assert.equal(safe.webhookSecret, undefined);
  });
});
