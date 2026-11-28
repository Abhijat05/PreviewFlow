// backend/src/services/domainService.js
import crypto from "node:crypto";
import dns from "node:dns/promises";

const DNS_TIMEOUT_MS = 5000;

export function generateDomainVerificationToken() {
  return `pf-verify-${crypto.randomBytes(12).toString("hex")}`;
}

export function buildDomainSetupInstructions(domainRow, baseDomain = process.env.PREVIEW_BASE_DOMAIN || "previewflow.dev") {
  const cleanBase = String(baseDomain || "previewflow.dev").trim().replace(/^\.+/, "");
  return {
    txtRecordName: `_previewflow.${domainRow.domain}`,
    txtRecordValue: domainRow.verificationToken,
    cnameRecordName: domainRow.domain,
    cnameRecordValue: `edge.${cleanBase}`
  };
}

function withDnsTimeout(promise, label) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${DNS_TIMEOUT_MS}ms`);
      err.code = "ETIMEOUT";
      reject(err);
    }, DNS_TIMEOUT_MS);
    if (timer.unref) timer.unref();
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Verifies ownership & routing DNS records for a CustomDomain row.
 * Supports explicit test resolvers and optional ALLOW_DEV_DOMAIN_VERIFY=true override.
 */
export async function verifyCustomDomainDns(
  domainRow,
  {
    baseDomain = process.env.PREVIEW_BASE_DOMAIN || "",
    txtResolver = (host) => dns.resolveTxt(host),
    cnameResolver = (host) => dns.resolveCname(host),
    allowDevBypass = process.env.ALLOW_DEV_DOMAIN_VERIFY === "true"
  } = {}
) {
  if (!domainRow?.domain || !domainRow?.verificationToken) {
    return { verified: false, errorMessage: "Missing domain or verification token." };
  }

  if (allowDevBypass) {
    return { verified: true, errorMessage: null, mode: "dev_bypass" };
  }

  const txtHost = `_previewflow.${domainRow.domain}`;
  let txtRecords = [];
  try {
    txtRecords = (await withDnsTimeout(txtResolver(txtHost), "DNS TXT lookup")) || [];
  } catch (err) {
    return {
      verified: false,
      errorMessage: `TXT record lookup failed for ${txtHost} (${err?.code || err?.message || "NXDOMAIN"}).`
    };
  }

  const flattenedTxt = txtRecords
    .map((chunks) => (Array.isArray(chunks) ? chunks.join("") : String(chunks || "")))
    .map((val) => val.trim());

  if (!flattenedTxt.includes(domainRow.verificationToken)) {
    return {
      verified: false,
      errorMessage: `TXT record at ${txtHost} does not match expected verification token.`
    };
  }

  const cleanBase = String(baseDomain || "").trim().toLowerCase().replace(/^\.+/, "");
  if (cleanBase && typeof cnameResolver === "function") {
    try {
      const cnames = (await withDnsTimeout(cnameResolver(domainRow.domain), "DNS CNAME lookup")) || [];
      const hasValidTarget = cnames.some((target) => {
        const cleanTarget = String(target || "").trim().toLowerCase().replace(/\.+$/, "");
        return cleanTarget === cleanBase || cleanTarget.endsWith(`.${cleanBase}`);
      });
      if (!hasValidTarget) {
        return {
          verified: false,
          errorMessage: `TXT verified, but CNAME for ${domainRow.domain} does not point to *.${cleanBase}.`
        };
      }
    } catch {
      return {
        verified: false,
        errorMessage: `TXT verified, but CNAME record for ${domainRow.domain} could not be resolved.`
      };
    }
  }

  return { verified: true, errorMessage: null };
}
