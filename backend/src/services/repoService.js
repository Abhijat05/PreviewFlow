// backend/src/services/repoService.js
import simpleGit from "simple-git";
import fs from "fs";
import path from "path";
import os from "os";
import { logger } from "../utils/logger.js";

export const DEFAULT_GIT_CLONE_TIMEOUT_MS = Number(process.env.GIT_CLONE_TIMEOUT_MS) || 60_000;

/**
 * Builds a secure clone URL with optional token authentication for private repos.
 */
export function buildCloneUrl({ repoOwner, repoName, accessToken }) {
  const safeOwner = String(repoOwner || "").trim();
  const safeRepo = String(repoName || "").trim();

  if (accessToken && typeof accessToken === "string" && accessToken.trim()) {
    const encodedToken = encodeURIComponent(accessToken.trim());
    return `https://x-access-token:${encodedToken}@github.com/${safeOwner}/${safeRepo}.git`;
  }

  return `https://github.com/${safeOwner}/${safeRepo}.git`;
}

/**
 * Scrubs tokens and credentials from git error messages.
 */
export function sanitizeGitError(err) {
  if (!err) return new Error("Unknown git error");
  const msg = (err.message || String(err)).replace(
    /https:\/\/[^@\s]+@github\.com/gi,
    "https://***@github.com"
  );
  const sanitized = new Error(msg);
  sanitized.stack = err.stack
    ? err.stack.replace(/https:\/\/[^@\s]+@github\.com/gi, "https://***@github.com")
    : undefined;
  if (err.isTimeout) {
    sanitized.isTimeout = true;
    sanitized.name = "TimeoutError";
  }
  return sanitized;
}

async function checkoutFirstAvailableBranch(git, tempDir, candidates, originalErr) {
  const seen = new Set();
  for (const candidate of candidates) {
    const clean = typeof candidate === "string" ? candidate.trim() : "";
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    try {
      await git.cwd(tempDir).checkout(clean);
      return;
    } catch {
      // Try next fallback branch candidate
    }
  }
  throw originalErr;
}

/**
 * Clones a repository and checks out the specific PR or branch ref.
 * Supports private repositories via accessToken, cooperative AbortSignal, and execution timeouts.
 */
export async function cloneRepo({
  repoOwner,
  repoName,
  ref,
  defaultBranch,
  commitSha,
  prNumber,
  accessToken,
  cloneUrlOverride,
  abortSignal,
  timeoutMs = DEFAULT_GIT_CLONE_TIMEOUT_MS
}) {
  if (
    !repoOwner ||
    !repoName ||
    typeof repoOwner !== "string" ||
    typeof repoName !== "string" ||
    !repoOwner.trim() ||
    !repoName.trim()
  ) {
    throw new Error("Invalid repository coordinates: repoOwner and repoName are required.");
  }

  if (abortSignal?.aborted) {
    const err = new Error("Clone aborted before starting");
    err.name = "AbortError";
    err.isAborted = true;
    throw err;
  }

  const hasPinnedSha =
    typeof commitSha === "string" &&
    commitSha.trim() !== "" &&
    commitSha !== "pr-head" &&
    commitSha !== "HEAD";

  const cleanOwner = repoOwner.trim();
  const cleanRepo = repoName.trim();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-build-"));

  const compositeController = new AbortController();
  let timedOut = false;
  let timeoutTimer = null;

  const onExternalAbort = () => {
    compositeController.abort();
  };

  if (abortSignal) {
    abortSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  if (timeoutMs && timeoutMs > 0) {
    timeoutTimer = setTimeout(() => {
      timedOut = true;
      compositeController.abort();
    }, timeoutMs);
    if (timeoutTimer.unref) timeoutTimer.unref();
  }

  const git = simpleGit({
    abort: compositeController.signal,
    ...(timeoutMs > 0 ? { timeout: { block: timeoutMs } } : {})
  });

  const cloneUrl =
    cloneUrlOverride || buildCloneUrl({ repoOwner: cleanOwner, repoName: cleanRepo, accessToken });

  try {
    // Clone repository (depth 50 to allow PR branch fetch)
    await git.clone(cloneUrl, tempDir, ["--depth", "50"]);

    if (compositeController.signal.aborted) {
      if (timedOut) {
        const timeoutErr = new Error(`Git clone timed out after ${timeoutMs}ms`);
        timeoutErr.name = "TimeoutError";
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }
      const abortErr = new Error("Clone aborted after git clone");
      abortErr.name = "AbortError";
      abortErr.isAborted = true;
      throw abortErr;
    }

    // If prNumber is provided, fetch pull request head directly (works for forks & cross-repo PRs)
    if (prNumber) {
      try {
        await git.cwd(tempDir).fetch("origin", `pull/${prNumber}/head:pr-${prNumber}`);
        if (hasPinnedSha) {
          await git.cwd(tempDir).checkout(commitSha.trim());
        } else {
          await git.cwd(tempDir).checkout(`pr-${prNumber}`);
        }
      } catch (prErr) {
        if (timedOut || abortSignal?.aborted) {
          throw prErr;
        }
        // Fallback to commitSha, explicit non-synthetic branch ref, or repo default branch
        const cleanRef = typeof ref === "string" ? ref.trim() : "";
        const isSyntheticPrRef = cleanRef === `pr-${prNumber}`;
        if (hasPinnedSha) {
          await git.cwd(tempDir).checkout(commitSha.trim());
        } else {
          const candidates = isSyntheticPrRef
            ? [defaultBranch, "main", "master"]
            : [cleanRef, defaultBranch, "main", "master"];
          await checkoutFirstAvailableBranch(git, tempDir, candidates, prErr);
        }
      }
    } else if (hasPinnedSha) {
      await git.cwd(tempDir).checkout(commitSha.trim());
    } else if (ref) {
      await git.cwd(tempDir).checkout(ref);
    }

    if (compositeController.signal.aborted) {
      if (timedOut) {
        const timeoutErr = new Error(`Git checkout timed out after ${timeoutMs}ms`);
        timeoutErr.name = "TimeoutError";
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }
      const abortErr = new Error("Clone aborted after checkout");
      abortErr.name = "AbortError";
      abortErr.isAborted = true;
      throw abortErr;
    }

    // Security: Reset origin remote URL to remove token from local .git/config on disk
    if (accessToken) {
      try {
        const publicUrl = `https://github.com/${cleanOwner}/${cleanRepo}.git`;
        await git.cwd(tempDir).remote(["set-url", "origin", publicUrl]);
      } catch {
        // non-fatal if remote url cannot be reset
      }
    }

    return tempDir;
  } catch (err) {
    // Cleanup temp directory immediately if clone fails, times out, or is aborted
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}

    if (timedOut) {
      const timeoutErr = new Error(`Git operation timed out after ${timeoutMs}ms`);
      timeoutErr.name = "TimeoutError";
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }

    if (err?.isAborted || err?.name === "AbortError" || abortSignal?.aborted) {
      const abortErr = new Error(err?.message || "Clone aborted");
      abortErr.name = "AbortError";
      abortErr.isAborted = true;
      throw abortErr;
    }

    throw sanitizeGitError(err);
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    if (abortSignal) abortSignal.removeEventListener("abort", onExternalAbort);
  }
}

/**
 * Cleans up orphaned temporary build directories older than maxAgeMs (default: 1 hour).
 */
export function cleanupOrphanedBuildDirs(maxAgeMs = 60 * 60 * 1000) {
  try {
    const tmpDir = os.tmpdir();
    const entries = fs.readdirSync(tmpDir);
    const now = Date.now();
    let cleanedCount = 0;

    for (const entry of entries) {
      if (entry.startsWith("pr-build-")) {
        const fullPath = path.join(tmpDir, entry);
        try {
          const stats = fs.statSync(fullPath);
          if (stats.isDirectory() && now - stats.mtimeMs > maxAgeMs) {
            fs.rmSync(fullPath, { recursive: true, force: true });
            cleanedCount++;
          }
        } catch {
          // ignore individual folder access or deletion errors
        }
      }
    }
    return cleanedCount;
  } catch (err) {
    logger.error("Orphaned build dir cleanup error", { err });
    return 0;
  }
}

/**
 * Starts periodic cleanup of orphaned build directories.
 */
export function startPeriodicDiskCleanup(intervalMs = 60 * 60 * 1000, maxAgeMs = 60 * 60 * 1000) {
  cleanupOrphanedBuildDirs(maxAgeMs);

  const timer = setInterval(() => {
    cleanupOrphanedBuildDirs(maxAgeMs);
  }, intervalMs);

  if (timer.unref) {
    timer.unref();
  }

  return timer;
}
