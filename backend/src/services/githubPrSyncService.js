// backend/src/services/githubPrSyncService.js
import axios from "axios";
import { prisma as defaultPrisma } from "../db.js";
import { decryptSecret } from "./cryptoService.js";
import { buildRepoApiPath } from "./githubRepoService.js";
import { recordAuditEvent } from "./auditService.js";
import { logger } from "../utils/logger.js";

const GITHUB_TIMEOUT_MS = Number(process.env.GITHUB_API_TIMEOUT_MS) || 10000;
const REAL_SHA_REGEX = /^[0-9a-fA-F]{7,64}$/;

function buildHeaders(accessToken) {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "PreviewFlow-Platform"
  };
}

function getAppBaseUrl() {
  const raw = process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || "http://localhost:5173";
  return String(raw).replace(/\/+$/, "");
}

export function isSyncableCommitSha(sha) {
  return typeof sha === "string" && REAL_SHA_REGEX.test(sha.trim());
}

/**
 * Renders deterministic sticky PR comment markdown scoped to a PR number.
 */
export function buildStickyCommentBody({
  repoOwner,
  repoName,
  prNumber,
  state,
  url = null,
  commitSha = null,
  buildNumber = null,
  previewId = null,
  durationSeconds = null,
  errorMessage = null
}) {
  const marker = `<!-- previewflow:pr-${prNumber} -->`;
  const shortSha = commitSha ? String(commitSha).slice(0, 7) : "head";
  const detailsUrl = previewId ? `${getAppBaseUrl()}/previews/${previewId}` : null;

  let statusLine = "Building preview deployment...";
  if (state === "success") {
    statusLine = "Ready";
  } else if (state === "failure" || state === "error") {
    statusLine = "Build Failed";
  }

  const lines = [
    marker,
    `### PreviewFlow Deployment — \`${repoOwner}/${repoName}\` PR #${prNumber}`,
    "",
    "| Field | Value |",
    "| :--- | :--- |",
    `| **Status** | ${statusLine} |`,
    `| **Commit** | \`${shortSha}\`${buildNumber ? ` (Build #${buildNumber})` : ""} |`
  ];

  if (url && state === "success") {
    lines.push(`| **Preview URL** | [${url}](${url}) |`);
  }
  if (typeof durationSeconds === "number" && Number.isFinite(durationSeconds)) {
    lines.push(`| **Duration** | ${Math.round(durationSeconds * 10) / 10}s |`);
  }
  if (detailsUrl) {
    lines.push(`| **Inspector** | [Logs, Metrics & Annotations](${detailsUrl}) |`);
  }
  if ((state === "failure" || state === "error") && errorMessage) {
    const cleanErr = String(errorMessage).replace(/\r?\n/g, " ").slice(0, 180);
    lines.push("", `> Error: \`${cleanErr}\``);
  }

  return lines.join("\n");
}

function mapCommitStatusState(state) {
  if (state === "success") return "success";
  if (state === "failure" || state === "error") return "failure";
  return "pending";
}

function mapDeploymentState(state) {
  if (state === "success") return "success";
  if (state === "failure" || state === "error") return "failure";
  return "in_progress";
}

/**
 * Best-effort sync of GitHub Commit Status, Deployments API, and sticky PR comment.
 * Never throws so external GitHub outages never break builds.
 */
export async function syncGithubPrDeploymentStatus({
  project,
  preview,
  build = null,
  state = "pending",
  url = null,
  durationSeconds = null,
  errorMessage = null,
  accessToken = null,
  apiClient = axios,
  client = defaultPrisma
}) {
  if (!project || !preview || !preview.prNumber) {
    return { synced: false, reason: "missing_context" };
  }

  const statusEnabled = project.enableGithubStatusSync !== false;
  const commentEnabled = project.enableGithubPrComments !== false;
  if (!statusEnabled && !commentEnabled) {
    return { synced: false, reason: "disabled" };
  }

  const token =
    accessToken ||
    decryptSecret(project.accessToken) ||
    decryptSecret(project.user?.accessToken) ||
    null;
  if (!token || (apiClient === axios && process.env.NODE_ENV === "test" && token.startsWith("mock"))) {
    return { synced: false, reason: "missing_token" };
  }

  const commitSha = build?.commitSha || preview.desiredCommitSha || preview.deployedCommitSha;
  let repoBase;
  try {
    repoBase = buildRepoApiPath(project.repoOwner, project.repoName);
  } catch {
    return { synced: false, reason: "invalid_repo_coordinates" };
  }

  const headers = buildHeaders(token);
  const detailsUrl = preview.id ? `${getAppBaseUrl()}/previews/${preview.id}` : url;
  const previewUpdateData = {};
  let didSync = false;

  // 1. GitHub Commit Status + Deployments API
  if (statusEnabled && isSyncableCommitSha(commitSha)) {
    const commitState = mapCommitStatusState(state);
    const description =
      commitState === "success"
        ? "Preview deployment ready"
        : commitState === "failure"
          ? "Preview build failed"
          : "Building preview deployment...";

    try {
      await apiClient.post(
        `${repoBase}/statuses/${encodeURIComponent(commitSha.trim())}`,
        {
          state: commitState,
          target_url: (state === "success" ? url : detailsUrl) || undefined,
          description,
          context: "PreviewFlow / PR Preview"
        },
        { headers, timeout: GITHUB_TIMEOUT_MS }
      );
      didSync = true;
    } catch (err) {
      logger.warn("GitHub Commit Status sync skipped", {
        projectId: project.id,
        prNumber: preview.prNumber,
        status: err?.response?.status || null
      });
    }

    try {
      let deploymentId = preview.githubDeploymentId || null;
      if (!deploymentId) {
        const depRes = await apiClient.post(
          `${repoBase}/deployments`,
          {
            ref: commitSha.trim(),
            environment: `preview-pr-${preview.prNumber}`,
            transient_environment: true,
            auto_merge: false,
            required_contexts: [],
            description: `PreviewFlow deployment for PR #${preview.prNumber}`
          },
          { headers, timeout: GITHUB_TIMEOUT_MS }
        );
        if (depRes?.data?.id) {
          deploymentId = String(depRes.data.id);
          previewUpdateData.githubDeploymentId = deploymentId;
        }
      }

      if (deploymentId) {
        await apiClient.post(
          `${repoBase}/deployments/${encodeURIComponent(deploymentId)}/statuses`,
          {
            state: mapDeploymentState(state),
            environment_url: state === "success" && url ? url : undefined,
            log_url: detailsUrl || undefined,
            description
          },
          { headers, timeout: GITHUB_TIMEOUT_MS }
        );
        didSync = true;
      }
    } catch (err) {
      logger.warn("GitHub Deployment status sync skipped", {
        projectId: project.id,
        prNumber: preview.prNumber,
        status: err?.response?.status || null
      });
    }
  }

  // 2. Sticky PR Comment
  if (commentEnabled) {
    const commentBody = buildStickyCommentBody({
      repoOwner: project.repoOwner,
      repoName: project.repoName,
      prNumber: preview.prNumber,
      state,
      url,
      commitSha,
      buildNumber: build?.buildNumber || preview.buildNumber,
      previewId: preview.id,
      durationSeconds,
      errorMessage
    });
    const marker = `<!-- previewflow:pr-${preview.prNumber} -->`;

    try {
      let commentId = preview.githubCommentId || null;
      if (!commentId && typeof apiClient.get === "function") {
        const listRes = await apiClient
          .get(`${repoBase}/issues/${preview.prNumber}/comments?per_page=30`, {
            headers,
            timeout: GITHUB_TIMEOUT_MS
          })
          .catch(() => null);
        const existing = Array.isArray(listRes?.data)
          ? listRes.data.find((c) => typeof c?.body === "string" && c.body.includes(marker))
          : null;
        if (existing?.id) {
          commentId = String(existing.id);
        }
      }

      if (commentId && typeof apiClient.patch === "function") {
        await apiClient.patch(
          `${repoBase}/issues/comments/${encodeURIComponent(commentId)}`,
          { body: commentBody },
          { headers, timeout: GITHUB_TIMEOUT_MS }
        );
        previewUpdateData.githubCommentId = commentId;
        didSync = true;
      } else {
        const createdComment = await apiClient.post(
          `${repoBase}/issues/${preview.prNumber}/comments`,
          { body: commentBody },
          { headers, timeout: GITHUB_TIMEOUT_MS }
        );
        if (createdComment?.data?.id) {
          previewUpdateData.githubCommentId = String(createdComment.data.id);
        }
        didSync = true;
      }
    } catch (err) {
      logger.warn("GitHub PR sticky comment sync skipped", {
        projectId: project.id,
        prNumber: preview.prNumber,
        status: err?.response?.status || null
      });
    }
  }

  if (Object.keys(previewUpdateData).length > 0 && typeof client?.preview?.update === "function") {
    await client.preview
      .update({
        where: { id: preview.id },
        data: previewUpdateData
      })
      .catch(() => {});
  }

  if (didSync && (state === "success" || state === "failure")) {
    void recordAuditEvent(
      {
        actorUserId: project.userId || null,
        actorType: "SYSTEM",
        action: "GITHUB_PR_STATUS_SYNCED",
        resourceType: "Preview",
        resourceId: preview.id,
        status: "SUCCESS",
        metadata: {
          projectId: project.id,
          prNumber: preview.prNumber,
          state
        }
      },
      { client }
    );
  }

  return { synced: didSync };
}
