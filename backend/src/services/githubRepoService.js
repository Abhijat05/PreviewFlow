// backend/src/services/githubRepoService.js
import axios from "axios";
import { prisma as defaultPrisma } from "../db.js";
import { decryptSecret, encryptSecret } from "./cryptoService.js";
import { isValidRepoCoordinates } from "../utils/validation.js";
import { logger } from "../utils/logger.js";

const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_TIMEOUT_MS = 8000;

let githubApiClient = axios;

/**
 * Overrides the GitHub HTTP client (used by unit/integration tests for deterministic stubbing).
 */
export function setGithubApiClient(client) {
  githubApiClient = client || axios;
}

/**
 * Restores the default axios HTTP client for GitHub REST requests.
 */
export function resetGithubApiClient() {
  githubApiClient = axios;
}

function buildGithubHeaders(accessToken) {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github.v3+json"
  };
}

function buildRepoApiPath(repoOwner, repoName) {
  if (!isValidRepoCoordinates(repoOwner, repoName)) {
    const err = new Error("Invalid repository coordinates");
    err.code = "INVALID_REPO_COORDINATES";
    throw err;
  }
  return `${GITHUB_API_BASE}/repos/${encodeURIComponent(repoOwner.trim())}/${encodeURIComponent(repoName.trim())}`;
}

function requireAccessToken(accessToken) {
  if (typeof accessToken !== "string" || !accessToken.trim()) {
    const err = new Error("Missing GitHub access token");
    err.code = "MISSING_GITHUB_TOKEN";
    throw err;
  }
}

async function trySyncExistingWebhook({ hooksUrl, webhookUrl, hookPayload, project, headers }) {
  if (typeof githubApiClient.get !== "function" || typeof githubApiClient.patch !== "function") {
    return null;
  }

  const listRes = await githubApiClient.get(hooksUrl, { headers, timeout: GITHUB_TIMEOUT_MS });
  const hooks = Array.isArray(listRes?.data) ? listRes.data : [];
  const existing = hooks.find(
    (h) =>
      (project.webhookId && String(h?.id) === String(project.webhookId)) ||
      h?.config?.url === webhookUrl
  );
  if (!existing?.id) {
    return null;
  }

  return githubApiClient.patch(
    `${hooksUrl}/${encodeURIComponent(String(existing.id))}`,
    {
      config: hookPayload.config,
      events: hookPayload.events,
      active: true
    },
    { headers, timeout: GITHUB_TIMEOUT_MS }
  );
}

/**
 * Fetches repository default branch and branch list from GitHub REST API.
 */
export async function fetchRepoBranches({ repoOwner, repoName, accessToken }) {
  const repoBase = buildRepoApiPath(repoOwner, repoName);
  requireAccessToken(accessToken);

  const requestOptions = {
    headers: buildGithubHeaders(accessToken),
    timeout: GITHUB_TIMEOUT_MS
  };

  const [repoRes, branchesRes] = await Promise.all([
    githubApiClient.get(repoBase, requestOptions),
    githubApiClient.get(`${repoBase}/branches?per_page=100`, requestOptions)
  ]);

  const rawDefault = repoRes?.data?.default_branch;
  const defaultBranch = typeof rawDefault === "string" && rawDefault.trim() ? rawDefault.trim() : null;
  const rawBranches = Array.isArray(branchesRes?.data) ? branchesRes.data : [];
  const branches = rawBranches
    .filter((branch) => typeof branch?.name === "string" && branch.name.trim())
    .map((branch) => ({
      name: branch.name.trim(),
      protected: Boolean(branch.protected)
    }));

  return { defaultBranch, branches };
}

/**
 * Registers (or syncs if already present) the pull_request GitHub webhook for a project
 * and persists the resulting webhookId and encrypted accessToken.
 */
export async function registerProjectWebhook({
  project,
  accessToken,
  baseUrl,
  client = defaultPrisma
}) {
  if (!project || typeof project !== "object") {
    throw new Error("Project is required");
  }

  const repoBase = buildRepoApiPath(project.repoOwner, project.repoName);
  requireAccessToken(accessToken);

  if (!baseUrl || typeof baseUrl !== "string") {
    throw new Error("Missing webhook base URL");
  }

  const plainWebhookSecret = decryptSecret(project.webhookSecret);
  const webhookUrl = `${baseUrl.replace(/\/+$/, "")}/webhooks/github`;
  const hooksUrl = `${repoBase}/hooks`;
  const headers = buildGithubHeaders(accessToken);
  const hookPayload = {
    name: "web",
    config: {
      url: webhookUrl,
      content_type: "json",
      secret: plainWebhookSecret
    },
    events: ["pull_request"],
    active: true
  };

  let ghResponse;
  try {
    ghResponse = await githubApiClient.post(hooksUrl, hookPayload, {
      headers,
      timeout: GITHUB_TIMEOUT_MS
    });
  } catch (err) {
    if (err?.response?.status !== 422) {
      throw err;
    }
    ghResponse = await trySyncExistingWebhook({
      hooksUrl,
      webhookUrl,
      hookPayload,
      project,
      headers
    }).catch(() => null);
    if (!ghResponse) {
      throw err;
    }
  }

  const webhookId = ghResponse?.data?.id ? String(ghResponse.data.id) : null;

  if (webhookId && typeof client?.project?.update === "function") {
    await client.project.update({
      where: { id: project.id },
      data: {
        webhookId,
        accessToken: encryptSecret(accessToken)
      }
    });
  }

  return { webhookId };
}

/**
 * Best-effort removes an existing GitHub webhook for a project.
 */
export async function unregisterProjectWebhook({ project, accessToken }) {
  if (!project?.webhookId || !accessToken || !isValidRepoCoordinates(project.repoOwner, project.repoName)) {
    return false;
  }

  const repoBase = buildRepoApiPath(project.repoOwner, project.repoName);
  const hookUrl = `${repoBase}/hooks/${encodeURIComponent(String(project.webhookId))}`;

  try {
    await githubApiClient.delete(hookUrl, {
      headers: buildGithubHeaders(accessToken),
      timeout: GITHUB_TIMEOUT_MS
    });
    return true;
  } catch (err) {
    if (err?.response?.status === 404 || err?.response?.status === 410) {
      return true;
    }
    logger.warn("Failed to unregister GitHub webhook", {
      projectId: project.id,
      webhookId: project.webhookId,
      status: err?.response?.status || null,
      err
    });
    return false;
  }
}

/**
 * Compares two commits on GitHub and returns summarized ahead/behind counts and changed files.
 */
export async function compareRepoCommits({ repoOwner, repoName, baseSha, headSha, accessToken }) {
  const repoBase = buildRepoApiPath(repoOwner, repoName);
  requireAccessToken(accessToken);

  if (typeof baseSha !== "string" || !baseSha.trim() || typeof headSha !== "string" || !headSha.trim()) {
    const err = new Error("Both baseSha and headSha are required");
    err.code = "INVALID_COMPARE_SHAS";
    throw err;
  }

  const compareUrl = `${repoBase}/compare/${encodeURIComponent(baseSha.trim())}...${encodeURIComponent(headSha.trim())}`;
  const res = await githubApiClient.get(compareUrl, {
    headers: buildGithubHeaders(accessToken),
    timeout: GITHUB_TIMEOUT_MS
  });

  const data = res?.data || {};
  const rawFiles = Array.isArray(data.files) ? data.files : [];

  return {
    githubCompared: true,
    status: data.status || null,
    aheadBy: Number(data.ahead_by) || 0,
    behindBy: Number(data.behind_by) || 0,
    totalCommits:
      typeof data.total_commits === "number"
        ? data.total_commits
        : Array.isArray(data.commits)
          ? data.commits.length
          : 0,
    htmlUrl: data.html_url || null,
    files: rawFiles.slice(0, 100).map((f) => ({
      filename: f.filename,
      status: f.status || "modified",
      additions: Number(f.additions) || 0,
      deletions: Number(f.deletions) || 0,
      changes: Number(f.changes) || 0
    }))
  };
}
