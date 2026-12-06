import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import PreviewDetails from "../pages/PreviewDetails.jsx";
import PreviewBuildProgress from "../components/preview/PreviewBuildProgress.jsx";
import api from "../api.js";

const mockJoinPreview = vi.fn();
const mockLeavePreview = vi.fn();
let socketHandlers = {};

vi.mock("../api.js", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn()
  }
}));

vi.mock("../context/SocketContext.jsx", () => ({
  useSocket: () => ({
    socket: {
      on: (event, cb) => {
        socketHandlers[event] = cb;
      },
      off: vi.fn()
    },
    joinPreview: mockJoinPreview,
    leavePreview: mockLeavePreview
  })
}));

vi.mock("../context/AuthContext.jsx", () => ({
  useAuth: () => ({
    tier: "PRO",
    token: "test-jwt"
  })
}));

vi.mock("../components/MonitoringPanel.jsx", () => ({
  default: ({ previewId, status }) => (
    <div data-testid="mock-monitoring-panel">
      Telemetry for {previewId} ({status})
    </div>
  )
}));

const samplePreview = {
  id: "prev_4c",
  projectId: "proj_1",
  prNumber: 21,
  status: "live",
  url: "https://pr-21.previewflow.dev",
  expiresAt: null,
  buildStartedAt: "2026-11-28T10:00:00Z",
  buildCompletedAt: "2026-11-28T10:00:22Z",
  deployedCommitSha: "bbbbbbb2222222"
};

const sampleProject = {
  id: "proj_1",
  name: "Marketing Portal",
  repoOwner: "octocat",
  repoName: "portal",
  framework: "nextjs",
  isArchived: false
};

const sampleBuilds = [
  {
    id: "bld_2",
    previewId: "prev_4c",
    buildNumber: 2,
    commitSha: "bbbbbbb2222222",
    branch: "feat/banner",
    status: "COMPLETED",
    durationSec: 22,
    logLineCount: 4
  },
  {
    id: "bld_1",
    previewId: "prev_4c",
    buildNumber: 1,
    commitSha: "aaaaaaa1111111",
    branch: "feat/banner",
    status: "FAILED",
    durationSec: 12,
    logLineCount: 2,
    errorMessage: "Type error"
  }
];

function renderPreviewPage() {
  return render(
    <MemoryRouter initialEntries={["/previews/prev_4c"]}>
      <Routes>
        <Route path="/previews/:id" element={<PreviewDetails />} />
        <Route path="/projects/:id" element={<div>Project Workspace</div>} />
        <Route path="/dashboard" element={<div>Dashboard Workspace</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("PreviewDetails Workspace (Phase 4C)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketHandlers = {};
    localStorage.setItem("token", "test-jwt");
  });

  it("renders loading skeleton and error recovery retry flow", async () => {
    const user = userEvent.setup();
    let attempt = 0;

    api.get.mockImplementation((url) => {
      if (url === "/api/previews/prev_4c") {
        attempt += 1;
        if (attempt === 1) {
          return Promise.reject({ response: { data: { error: "Preview unavailable" } } });
        }
        return Promise.resolve({
          data: {
            preview: samplePreview,
            project: sampleProject,
            latestBuild: sampleBuilds[0],
            builds: sampleBuilds
          }
        });
      }
      if (url === "/api/preview/prev_4c/logs") {
        return Promise.resolve({ data: { logs: "> docker build\nReady in 22s" } });
      }
      if (url === "/api/previews/prev_4c/compare") {
        return Promise.resolve({
          data: {
            builds: sampleBuilds,
            baseBuild: sampleBuilds[1],
            headBuild: sampleBuilds[0],
            comparison: {
              sameCommit: false,
              statusChanged: true,
              durationDeltaSec: 10,
              logLineDelta: 2,
              githubCompared: true,
              totalCommits: 1,
              htmlUrl: "https://github.com/octocat/portal/compare/aaaaaaa1111111...bbbbbbb2222222",
              files: [
                { filename: "src/Banner.jsx", status: "added", additions: 42, deletions: 0, changes: 42 }
              ]
            }
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    const { container } = renderPreviewPage();
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(screen.getByText("Could not load preview deployment")).toBeInTheDocument();
      expect(screen.getByText("Preview unavailable")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /^retry$/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /pr #21/i })).toBeInTheDocument();
    });
  });

  it("supports URL copy/open, build progress, log filtering, expiration TTL, cleanup, and commit compare", async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
      writable: true
    });

    api.get.mockImplementation((url) => {
      if (url === "/api/previews/prev_4c") {
        return Promise.resolve({
          data: {
            preview: samplePreview,
            project: sampleProject,
            latestBuild: sampleBuilds[0],
            builds: sampleBuilds
          }
        });
      }
      if (url === "/api/preview/prev_4c/logs") {
        return Promise.resolve({
          data: {
            logs: "> docker build -t web .\nWARN slow bundle\nnpm ERR! build error\nServer live"
          }
        });
      }
      if (url === "/api/previews/prev_4c/compare") {
        return Promise.resolve({
          data: {
            builds: sampleBuilds,
            baseBuild: sampleBuilds[1],
            headBuild: sampleBuilds[0],
            comparison: {
              sameCommit: false,
              statusChanged: true,
              durationDeltaSec: 10,
              logLineDelta: 2,
              githubCompared: true,
              totalCommits: 1,
              htmlUrl: "https://github.com/octocat/portal/compare/aaaaaaa1111111...bbbbbbb2222222",
              files: [
                { filename: "src/Banner.jsx", status: "added", additions: 42, deletions: 0, changes: 42 }
              ]
            }
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    api.patch.mockResolvedValue({
      data: {
        ok: true,
        preview: { ...samplePreview, expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString() }
      }
    });

    api.post.mockImplementation((url) => {
      if (url === "/api/previews/prev_4c/cleanup") {
        return Promise.resolve({
          data: {
            ok: true,
            preview: { ...samplePreview, status: "deleted", url: null, expiresAt: null }
          }
        });
      }
      return Promise.resolve({ data: { ok: true } });
    });

    renderPreviewPage();

    await waitFor(() => {
      expect(screen.getByText("https://pr-21.previewflow.dev")).toBeInTheDocument();
    });

    // URL Copy & Open preview
    await user.click(screen.getByRole("button", { name: /copy url/i }));
    expect(writeTextMock).toHaveBeenCalledWith("https://pr-21.previewflow.dev");
    expect(screen.getByRole("link", { name: /open preview/i })).toHaveAttribute(
      "href",
      "https://pr-21.previewflow.dev"
    );

    // 5-stage progress + commit compare file diff + telemetry rendered
    expect(screen.getByText("Deployment Progress")).toBeInTheDocument();
    expect(screen.getByText("Building Image")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("src/Banner.jsx")).toBeInTheDocument();
    });
    expect(screen.getByTestId("mock-monitoring-panel")).toHaveTextContent("prev_4c");

    // Log search inside embedded Logs viewer
    await user.type(screen.getByLabelText("Search build logs"), "Server live");
    expect(screen.getByText("1 match")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /clear log search/i }));

    // Expiration TTL update
    await user.click(screen.getByRole("button", { name: "24h" }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith("/api/previews/prev_4c/expiration", { ttlHours: 24 });
    });

    // Redeploy button
    await user.click(screen.getByRole("button", { name: /^redeploy$/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/preview/prev_4c/rebuild", {});
    });

    // Manual cleanup confirmation
    await user.click(screen.getByRole("button", { name: /clean up now/i }));
    await user.click(screen.getByRole("button", { name: /confirm clean up/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/previews/prev_4c/cleanup", {
        reason: "Manual preview cleanup"
      });
    });
  });

  it("supports creating and deleting deployment annotations with tags", async () => {
    const user = userEvent.setup();

    api.get.mockImplementation((url) => {
      if (url === "/api/previews/prev_4c") {
        return Promise.resolve({
          data: {
            preview: samplePreview,
            project: sampleProject,
            latestBuild: sampleBuilds[0],
            builds: sampleBuilds,
            annotations: [
              {
                id: "ann_existing",
                previewId: "prev_4c",
                buildId: "bld_2",
                buildNumber: 2,
                authorUserId: "user_1",
                authorName: "Alice Dev",
                tag: "NOTE",
                body: "Initial deploy note",
                createdAt: "2026-11-28T11:00:00.000Z"
              }
            ]
          }
        });
      }
      if (url === "/api/preview/prev_4c/logs") {
        return Promise.resolve({ data: { logs: "Server live" } });
      }
      if (url === "/api/previews/prev_4c/compare") {
        return Promise.resolve({
          data: {
            builds: sampleBuilds,
            baseBuild: sampleBuilds[1],
            headBuild: sampleBuilds[0],
            comparison: { sameCommit: false, files: [] }
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    api.post.mockImplementation((url, body) => {
      if (url === "/api/previews/prev_4c/annotations") {
        return Promise.resolve({
          data: {
            annotation: {
              id: "ann_new",
              previewId: "prev_4c",
              buildId: body.buildId || null,
              buildNumber: body.buildId ? 2 : null,
              authorUserId: "user_1",
              authorName: "Alice Dev",
              tag: body.tag,
              body: body.body,
              createdAt: "2026-11-28T12:00:00.000Z"
            }
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    api.delete.mockResolvedValue({ data: { deleted: true, id: "ann_new" } });

    renderPreviewPage();

    await waitFor(() => {
      expect(screen.getByText("Initial deploy note")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Verified" }));
    await user.type(screen.getByLabelText("Deployment annotation"), "Ready for release sign-off");
    await user.click(screen.getByRole("button", { name: /add annotation/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/previews/prev_4c/annotations", {
        body: "Ready for release sign-off",
        tag: "VERIFIED",
        buildId: null
      });
      expect(screen.getByText("Ready for release sign-off")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Delete annotation ann_new" }));
    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith("/api/previews/prev_4c/annotations/ann_new");
      expect(screen.queryByText("Ready for release sign-off")).not.toBeInTheDocument();
    });
  });

  it("renders environment profile badge, verified custom domains, and deployment aliases", async () => {
    api.get.mockImplementation((url) => {
      if (url === "/api/previews/prev_4c") {
        return Promise.resolve({
          data: {
            preview: { ...samplePreview, environmentName: "staging" },
            project: sampleProject,
            latestBuild: sampleBuilds[0],
            builds: sampleBuilds,
            annotations: [],
            domains: [{ id: "dom_1", domain: "preview.acme.dev", status: "VERIFIED" }],
            aliases: [{ id: "ali_1", slug: "staging", url: "https://staging.preview.local" }]
          }
        });
      }
      if (url === "/api/preview/prev_4c/logs") {
        return Promise.resolve({ data: { logs: "Server live" } });
      }
      if (url === "/api/previews/prev_4c/compare") {
        return Promise.resolve({ data: { builds: sampleBuilds, comparison: { sameCommit: true, files: [] } } });
      }
      return Promise.resolve({ data: {} });
    });

    renderPreviewPage();

    await waitFor(() => {
      expect(screen.getByText("Env: staging")).toBeInTheDocument();
    });
    expect(screen.getByText("preview.acme.dev")).toBeInTheDocument();
    expect(screen.getByText("Alias: staging")).toBeInTheDocument();
  });

  it("renders runtime health card, runs manual checks, restarts container, and handles live socket updates (Phase 5A)", async () => {
    const user = userEvent.setup();
    api.get.mockImplementation((url) => {
      if (url === "/api/previews/prev_4c") {
        return Promise.resolve({
          data: {
            preview: {
              ...samplePreview,
              healthStatus: "DEGRADED",
              healthLatencyMs: 85,
              healthError: "HTTP 503",
              consecutiveHealthFailures: 1,
              restartCount: 0,
              lastHealthCheckAt: "2026-11-30T08:00:00Z"
            },
            project: {
              ...sampleProject,
              healthCheckPath: "/healthz",
              autoRestartUnhealthy: true
            },
            latestBuild: sampleBuilds[0],
            builds: sampleBuilds,
            annotations: [],
            healthChecks: [
              {
                id: "chk_init",
                status: "DEGRADED",
                containerRunning: true,
                httpStatus: 503,
                latencyMs: 85,
                errorMessage: "HTTP 503",
                checkedAt: "2026-11-30T08:00:00Z"
              }
            ]
          }
        });
      }
      if (url === "/api/preview/prev_4c/logs") {
        return Promise.resolve({ data: { logs: "Server live" } });
      }
      if (url === "/api/previews/prev_4c/compare") {
        return Promise.resolve({ data: { builds: sampleBuilds, comparison: { sameCommit: true, files: [] } } });
      }
      return Promise.resolve({ data: {} });
    });

    api.post.mockImplementation((url) => {
      if (url === "/api/previews/prev_4c/health-check") {
        return Promise.resolve({
          data: {
            ok: true,
            result: {
              healthStatus: "HEALTHY",
              healthLatencyMs: 24,
              check: {
                id: "chk_2",
                status: "HEALTHY",
                httpStatus: 200,
                latencyMs: 24,
                checkedAt: "2026-11-30T08:01:00Z"
              }
            },
            preview: {
              ...samplePreview,
              healthStatus: "HEALTHY",
              healthLatencyMs: 24,
              healthError: null,
              consecutiveHealthFailures: 0,
              restartCount: 0
            }
          }
        });
      }
      if (url === "/api/previews/prev_4c/restart") {
        return Promise.resolve({
          data: {
            ok: true,
            restarted: true,
            preview: {
              ...samplePreview,
              healthStatus: "HEALTHY",
              healthLatencyMs: 41,
              restartCount: 1
            }
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    renderPreviewPage();

    await waitFor(() => {
      expect(screen.getByText("Runtime Health")).toBeInTheDocument();
    });
    expect(screen.getByText("/healthz")).toBeInTheDocument();
    expect(screen.getAllByText("Degraded").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("HTTP 503").length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole("button", { name: /run health check/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/previews/prev_4c/health-check", {});
      expect(screen.getAllByText("Healthy").length).toBeGreaterThanOrEqual(1);
    });

    await user.click(screen.getByRole("button", { name: /restart container/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/previews/prev_4c/restart", {});
    });

    act(() => {
      socketHandlers["preview-health-update"]?.({
        previewId: "prev_4c",
        healthStatus: "STOPPED",
        healthError: "Container exited, exit code 137, OOMKilled",
        restartCount: 1
      });
    });

    await waitFor(() => {
      expect(screen.getAllByText("Stopped").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/OOMKilled/)).toBeInTheDocument();
    });
  });

  it("supports expandable pipeline sub-steps, live phase progress, and inline approval gate", async () => {
    const user = userEvent.setup();
    const onApprove = vi.fn();
    const onDecline = vi.fn();

    const { rerender } = render(
      <PreviewBuildProgress
        preview={{ ...samplePreview, status: "building", url: null }}
        project={{ ...sampleProject, hasWebhook: true, rootDirectory: "apps/web", healthCheckPath: "/healthz" }}
        latestBuild={{ ...sampleBuilds[0], durationSec: null, startedAt: new Date().toISOString() }}
        liveStage="building"
      />
    );

    // Building stage auto-expands with 2/5 completed steps and sub-step artifacts
    expect(screen.getByText("2/5")).toBeInTheDocument();
    expect(screen.getByText("Building")).toBeInTheDocument();
    expect(screen.getByText("Prepared container build context")).toBeInTheDocument();
    expect(screen.getByText("apps/web")).toBeInTheDocument();

    // Completed step starts collapsed and expands on click
    const queuedBtn = screen.getByRole("button", { name: /queued/i });
    expect(queuedBtn).toHaveAttribute("aria-expanded", "false");
    await user.click(queuedBtn);
    expect(queuedBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("HMAC-SHA256")).toBeInTheDocument();

    // Live completion auto-updates counter to 5/5 and collapses stages
    rerender(
      <PreviewBuildProgress
        preview={samplePreview}
        project={{ ...sampleProject, hasWebhook: true, rootDirectory: "apps/web", healthCheckPath: "/healthz" }}
        latestBuild={sampleBuilds[0]}
        liveStage="live"
      />
    );
    await waitFor(() => {
      expect(screen.getByText("5/5")).toBeInTheDocument();
    });

    // Optional inline approval gate renders "Needs you" -> "Approve"
    rerender(
      <PreviewBuildProgress
        preview={{ ...samplePreview, status: "building" }}
        project={sampleProject}
        latestBuild={sampleBuilds[0]}
        liveStage="live"
        approvalGate={{
          stageKey: "live",
          message: "Promote PR #21 to staging alias?",
          approveLabel: "Approve Promotion"
        }}
        onApprove={onApprove}
        onDecline={onDecline}
      />
    );

    const needsYouBtn = screen.getByRole("button", { name: /needs you/i });
    await user.click(needsYouBtn);
    expect(screen.getByText("Promote PR #21 to staging alias?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve Promotion" }));
    expect(onApprove).toHaveBeenCalledTimes(1);
  });
});
