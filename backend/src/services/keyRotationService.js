// backend/src/services/keyRotationService.js
import { prisma as defaultPrisma } from "../db.js";
import { reencryptSecret } from "./cryptoService.js";
import { recordAuditEvent } from "./auditService.js";
import { logger } from "../utils/logger.js";

async function runInTx(client, fn) {
  if (typeof client?.$transaction === "function") {
    return client.$transaction((tx) => fn(tx));
  }
  return fn(client);
}

/**
 * Validates encryption key strength before permitting database key rotation.
 */
function assertStrongKey(key, label) {
  if (!key || typeof key !== "string" || key.length < 32) {
    throw new Error(`${label} must be at least 32 characters`);
  }
}

/**
 * Attempts to re-encrypt a single secret field, recording metrics or decryption errors on `report`.
 */
function tryRotateField(value, { oldKey, newKey, report, model, id, field }) {
  if (!value) return null;

  try {
    const res = reencryptSecret(value, { fromKey: oldKey, toKey: newKey });
    if (res.rotated) {
      report.fieldsRotated++;
      return res.value;
    }
    if (res.alreadyCurrent) {
      report.skippedAlreadyCurrent++;
    }
  } catch (err) {
    report.errors.push({ model, id, field, reason: err.message });
  }

  return null;
}

/**
 * Re-encrypts User.accessToken, Project.accessToken, Project.webhookSecret,
 * and ProjectEnvVar.encryptedValue from `oldKey` (or configured fallbacks / legacy plaintext)
 * to `newKey`. Supports dry-run auditing and executes atomically without logging secrets.
 */
export async function rotateDatabaseSecrets({
  oldKey = null,
  newKey,
  dryRun = false,
  client = defaultPrisma
} = {}) {
  assertStrongKey(newKey, "newKey");
  if (oldKey !== null && oldKey !== undefined && oldKey !== "") {
    assertStrongKey(oldKey, "oldKey");
    if (oldKey === newKey) {
      throw new Error("newKey must differ from oldKey");
    }
  }

  const report = {
    dryRun: Boolean(dryRun),
    usersScanned: 0,
    usersRotated: 0,
    projectsScanned: 0,
    projectsRotated: 0,
    envVarsScanned: 0,
    envVarsRotated: 0,
    fieldsRotated: 0,
    skippedAlreadyCurrent: 0,
    errors: []
  };

  const users = (await client.user.findMany({})) || [];
  const userUpdates = [];

  for (const user of users) {
    report.usersScanned++;
    const rotatedToken = tryRotateField(user.accessToken, {
      oldKey,
      newKey,
      report,
      model: "User",
      id: user.id,
      field: "accessToken"
    });
    if (rotatedToken !== null) {
      report.usersRotated++;
      userUpdates.push({ id: user.id, data: { accessToken: rotatedToken } });
    }
  }

  const projects = (await client.project.findMany({})) || [];
  const projectUpdates = [];

  for (const project of projects) {
    report.projectsScanned++;
    const patch = {};

    const rotatedWebhook = tryRotateField(project.webhookSecret, {
      oldKey,
      newKey,
      report,
      model: "Project",
      id: project.id,
      field: "webhookSecret"
    });
    if (rotatedWebhook !== null) {
      patch.webhookSecret = rotatedWebhook;
    }

    const rotatedAccess = tryRotateField(project.accessToken, {
      oldKey,
      newKey,
      report,
      model: "Project",
      id: project.id,
      field: "accessToken"
    });
    if (rotatedAccess !== null) {
      patch.accessToken = rotatedAccess;
    }

    if (Object.keys(patch).length > 0) {
      report.projectsRotated++;
      projectUpdates.push({ id: project.id, data: patch });
    }
  }

  const envVars =
    typeof client?.projectEnvVar?.findMany === "function"
      ? (await client.projectEnvVar.findMany({})) || []
      : [];
  const envVarUpdates = [];

  for (const ev of envVars) {
    report.envVarsScanned++;
    const rotatedValue = tryRotateField(ev.encryptedValue, {
      oldKey,
      newKey,
      report,
      model: "ProjectEnvVar",
      id: ev.id,
      field: "encryptedValue"
    });
    if (rotatedValue !== null) {
      report.envVarsRotated++;
      envVarUpdates.push({ id: ev.id, data: { encryptedValue: rotatedValue } });
    }
  }

  if (report.errors.length > 0) {
    logger.error("Key rotation encountered decryption errors; aborting writes", {
      dryRun: report.dryRun,
      errorCount: report.errors.length
    });
    const err = new Error(`Key rotation failed for ${report.errors.length} record field(s)`);
    err.report = report;
    throw err;
  }

  if (!dryRun && (userUpdates.length > 0 || projectUpdates.length > 0 || envVarUpdates.length > 0)) {
    await runInTx(client, async (tx) => {
      for (const u of userUpdates) {
        await tx.user.update({ where: { id: u.id }, data: u.data });
      }
      for (const p of projectUpdates) {
        await tx.project.update({ where: { id: p.id }, data: p.data });
      }
      for (const ev of envVarUpdates) {
        await tx.projectEnvVar.update({ where: { id: ev.id }, data: ev.data });
      }
    });
  }

  if (!dryRun) {
    await recordAuditEvent(
      {
        actorType: "SYSTEM",
        action: "KEYS_ROTATED",
        resourceType: "EncryptionKey",
        status: "SUCCESS",
        metadata: {
          usersRotated: report.usersRotated,
          projectsRotated: report.projectsRotated,
          envVarsRotated: report.envVarsRotated,
          fieldsRotated: report.fieldsRotated,
          skippedAlreadyCurrent: report.skippedAlreadyCurrent
        }
      },
      { client }
    );
  }

  logger.info("Database key rotation finished", report);
  return report;
}
