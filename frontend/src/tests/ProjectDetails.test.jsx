import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import ProjectDetails from "../pages/ProjectDetails.jsx";
import api from "../api.js";

const mockAuthState = { tier: "PRO" };

vi.mock("../api.js", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn()
  }
}));

vi.mock("../context/AuthContext.jsx", () => ({
  useAuth: () => ({
    tier: mockAuthState.tier,
    refreshUser: vi.fn().mockResolvedValue({})
  })
}));

vi.mock("../pages/Logs.jsx", () => ({
  default: ({ previewId, onClose }) => (
    <div data-testid="mock-logs-drawer">
      <span>Logs for {previewId}</span>
      <button type="button" onClick={onClose}>
        Close Logs
      </button>
    </div>
  )
}));

const sampleProject = {
  id: "proj_1",
  name: "Marketing Web",
  repoOwner: "octocat",
  repoName: "web-app",
  framework: "nextjs",
  defaultBranch: "main",
  allowedBranches: [],
  allowForkBuilds: false,
  hasWebhook: true,
  isArchived: false
};

const sampleBuilds = [
  {
    id: "bld_1",
    previewId: "prev_1",
    buildNumber: 12,
    prNumber: 7,
    branch: "feat/ui",
    commitSha: "abcdef1234567890",
    commitMessage: "feat: add workspace shell",
    status: "COMPLETED",
    durationSec: 18,
    queuedAt: "2026-11-28T06:00:00.000Z",
    completedAt: "2026-11-28T06:00:18.000Z",
    previewUrl: "http://pr-7.localhost:3000",
    previewStatus: "live",
    annotationCount: 2
  },
  {
    id: "bld_2",
    previewId: "prev_2",
    buildNumber: 11,
    prNumber: 6,
    branch: "fix/api",
    commitSha: "1122334455667788",
    commitMessage: "fix: guard null env",
    status: "FAILED",
    errorMessage: "Build exited with code 1",
    durationSec: 9,
    queuedAt: "2026-11-28T05:00:00.000Z",
    failedAt: "2026-11-28T05:00:09.000Z"
  }
];

function renderProjectWorkspace(initialEntry = "/projects/proj_1") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/projects/:id" element={<ProjectDetails />} />
        <Route path="/dashboard" element={<div>Dashboard Workspace</div>} />
      </Routes>
    </MemoryRouter>
  );
}

function setupDefaultGetMocks({ projectOverrides = {}, envVars = [] } = {}) {
  const project = { ...sampleProject, ...projectOverrides };
  api.get.mockImplementation((url, config) => {
    if (url === "/api/projects/proj_1") {
      return Promise.resolve({
        data: {
          project,
          previews: [
            {
              id: "prev_1",
              prNumber: 7,
              status: "live",
              url: "http://pr-7.localhost:3000"
            }
          ],
          envVarCount: envVars.length
        }
      });
    }

    if (url === "/api/projects/proj_1/builds") {
      const params = config?.params || {};
      const filtered = sampleBuilds.filter((b) => {
        if (params.status && b.status !== params.status) return false;
        if (params.branch && b.branch !== params.branch) return false;
        if (params.q) {
          const q = String(params.q).toLowerCase();
          const hit =
            b.commitSha.toLowerCase().includes(q) ||
            b.commitMessage.toLowerCase().includes(q) ||
            b.branch.toLowerCase().includes(q) ||
            String(b.prNumber).includes(q);
          if (!hit) return false;
        }
        return true;
      });
      return Promise.resolve({
        data: {
          builds: filtered,
          total: filtered.length,
          branches: ["feat/ui", "fix/api"],
          stats: { total: 2, completed: 1, failed: 1, successRate: 50 }
        }
      });
    }

    if (url === "/api/projects/proj_1/github/branches") {
      return Promise.resolve({
        data: {
          branches: [
            { name: "main", protected: true },
            { name: "develop", protected: false }
          ],
          defaultBranch: project.defaultBranch || "main",
          githubSynced: true
        }
      });
    }

    if (url === "/api/projects/proj_1/env") {
      return Promise.resolve({
        data: {
          envVars
        }
      });
    }

    return Promise.resolve({ data: {} });
  });
}

describe("ProjectDetails Workspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.tier = "PRO";
  });

  it("renders loading skeleton while project request is pending", () => {
    api.get.mockImplementation(() => new Promise(() => {}));

    const { container } = renderProjectWorkspace();

    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);
  });

  it("displays explicit error recovery state and retries project load", async () => {
    const user = userEvent.setup();
    let projectAttempt = 0;
    api.get.mockImplementation((url) => {
      if (url === "/api/projects/proj_1") {
        projectAttempt += 1;
        if (projectAttempt === 1) {
          return Promise.reject({ response: { data: { error: "Project service unavailable" } } });
        }
        return Promise.resolve({
          data: {
            project: sampleProject,
            previews: [],
            envVarCount: 2
          }
        });
      }
      if (url === "/api/projects/proj_1/builds") {
        return Promise.resolve({
          data: { builds: [], total: 0, branches: [], stats: null }
        });
      }
      return Promise.resolve({ data: {} });
    });

    renderProjectWorkspace();

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByText("Project service unavailable")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /^retry$/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Marketing Web" })).toBeInTheDocument();
    });
    expect(screen.getByText("octocat/web-app")).toBeInTheDocument();
    expect(screen.getByText("Next.js")).toBeInTheDocument();
    expect(screen.getByText(/2 env vars/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /build history/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /settings/i })).toBeInTheDocument();
  });

  it("navigates back to dashboard when Back button is clicked", async () => {
    const user = userEvent.setup();
    setupDefaultGetMocks();

    renderProjectWorkspace();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Marketing Web" })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /back to dashboard/i }));
    expect(screen.getByText("Dashboard Workspace")).toBeInTheDocument();
  });

  it("supports build history search, status/branch filters, logs drawer, and commit redeploy", async () => {
    const user = userEvent.setup();
    setupDefaultGetMocks();
    api.post.mockResolvedValue({ data: { success: true } });

    renderProjectWorkspace("/projects/proj_1?tab=builds");

    await waitFor(() => {
      expect(screen.getByText("feat: add workspace shell")).toBeInTheDocument();
      expect(screen.getByText("fix: guard null env")).toBeInTheDocument();
      expect(screen.getByText("2 notes")).toBeInTheDocument();
    });

    // Search builds (debounced 250ms in ProjectBuildHistory)
    await user.type(screen.getByLabelText("Search builds"), "abcdef1");
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith("/api/projects/proj_1/builds", {
        params: { q: "abcdef1" }
      });
    });

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => {
      expect(screen.getByText("fix: guard null env")).toBeInTheDocument();
    });

    // Filter by status
    await user.click(screen.getByRole("button", { name: "Failed" }));
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith("/api/projects/proj_1/builds", {
        params: { status: "FAILED" }
      });
    });

    // Reset status back to All and filter by branch
    await user.click(screen.getByRole("button", { name: "All" }));
    await user.selectOptions(screen.getByLabelText("Filter by branch"), "feat/ui");
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith("/api/projects/proj_1/builds", {
        params: { branch: "feat/ui" }
      });
    });

    // Open and close Logs drawer
    await user.click(screen.getByRole("button", { name: /^logs$/i }));
    expect(screen.getByTestId("mock-logs-drawer")).toHaveTextContent("Logs for prev_1");
    await user.click(screen.getByRole("button", { name: /close logs/i }));
    expect(screen.queryByTestId("mock-logs-drawer")).not.toBeInTheDocument();

    // Redeploy commit
    await user.click(screen.getByRole("button", { name: /redeploy commit/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/builds/bld_1/redeploy", {});
    });
  });

  it("updates project name, GitHub branch policy & webhook, and env vars on Settings tab", async () => {
    const user = userEvent.setup();
    setupDefaultGetMocks({
      envVars: [
        {
          id: "env_existing",
          key: "LEGACY_SECRET",
          isSecret: true,
          exposeAtBuild: false,
          maskedValue: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"
        }
      ]
    });

    api.patch.mockImplementation((url, body) => {
      if (url === "/api/projects/proj_1") {
        return Promise.resolve({
          data: {
            project: {
              ...sampleProject,
              ...body
            }
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    api.post.mockImplementation((url, body) => {
      if (url === "/api/projects/proj_1/webhook/sync") {
        return Promise.resolve({
          data: {
            project: { ...sampleProject, hasWebhook: true }
          }
        });
      }
      if (url === "/api/projects/proj_1/env") {
        return Promise.resolve({
          data: {
            created: true,
            envVar: {
              id: "env_new",
              key: body.key,
              isSecret: body.isSecret,
              exposeAtBuild: body.exposeAtBuild,
              maskedValue: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"
            }
          }
        });
      }
      if (url === "/api/projects/proj_1/env/env_new/reveal") {
        return Promise.resolve({
          data: {
            value: "super-secret-token"
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    api.delete.mockResolvedValue({ data: { success: true } });

    renderProjectWorkspace();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Marketing Web" })).toBeInTheDocument();
    });

    // Switch to Settings tab
    await user.click(screen.getByRole("button", { name: /settings/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/display name/i)).toBeInTheDocument();
      expect(api.get).toHaveBeenCalledWith("/api/projects/proj_1/github/branches");
      expect(api.get).toHaveBeenCalledWith("/api/projects/proj_1/env");
    });

    // General Settings: rename project
    const nameInput = screen.getByLabelText(/display name/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Customer Portal");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith("/api/projects/proj_1", {
        name: "Customer Portal",
        framework: "nextjs"
      });
      expect(screen.getByRole("heading", { name: "Customer Portal" })).toBeInTheDocument();
    });

    // GitHub section: toggle branch allowlist + allowForkBuilds + sync webhook
    await user.click(screen.getByRole("button", { name: /selected branches/i }));
    await user.click(screen.getByRole("button", { name: "develop" }));
    await user.click(screen.getByRole("checkbox", { name: /allow pr builds from external forks/i }));
    await user.click(screen.getByRole("button", { name: /save branch settings/i }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith("/api/projects/proj_1", {
        defaultBranch: "main",
        allowedBranches: ["develop"],
        allowForkBuilds: true
      });
    });

    await user.click(screen.getByRole("button", { name: /sync webhook/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/webhook/sync", {});
    });

    // Env Vars section: add masked variable, reveal, delete
    await user.type(screen.getByLabelText(/^key$/i), "API_KEY");
    await user.type(screen.getByLabelText(/^value$/i), "super-secret-token");
    await user.click(screen.getByRole("button", { name: /save variable/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/env", {
        key: "API_KEY",
        value: "super-secret-token",
        isSecret: true,
        exposeAtBuild: false
      });
      expect(screen.getByText("API_KEY")).toBeInTheDocument();
    });

    expect(screen.getAllByText("\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022").length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole("button", { name: "Reveal API_KEY" }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/env/env_new/reveal", {});
      expect(screen.getByText("super-secret-token")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Delete API_KEY" }));
    await user.click(screen.getByRole("button", { name: "Confirm delete API_KEY" }));
    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith("/api/projects/proj_1/env/env_new");
      expect(screen.queryByText("API_KEY")).not.toBeInTheDocument();
    });
  });

  it("supports archiving, restoring, and typed repoName confirmed deletion in Danger Zone", async () => {
    const user = userEvent.setup();
    setupDefaultGetMocks();

    api.post.mockImplementation((url) => {
      if (url === "/api/projects/proj_1/archive") {
        return Promise.resolve({
          data: {
            project: { ...sampleProject, isArchived: true },
            closedPreviewsCount: 1
          }
        });
      }
      if (url === "/api/projects/proj_1/unarchive") {
        return Promise.resolve({
          data: {
            project: { ...sampleProject, isArchived: false }
          }
        });
      }
      return Promise.resolve({ data: {} });
    });
    api.delete.mockResolvedValue({ data: { success: true } });

    renderProjectWorkspace("/projects/proj_1?tab=settings");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /archive project/i })).toBeInTheDocument();
    });

    // Archive project
    await user.click(screen.getByRole("button", { name: /archive project/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/archive", {});
      expect(screen.getByText("Archived")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /restore project/i })).toBeInTheDocument();
    });

    // Restore project
    await user.click(screen.getByRole("button", { name: /restore project/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/unarchive", {});
      expect(screen.queryByText("Archived")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /archive project/i })).toBeInTheDocument();
    });

    // Permanent delete requires typed repoName
    await user.click(screen.getByRole("button", { name: /^delete project$/i }));

    const dialog = screen.getByRole("dialog", { name: /confirm project deletion/i });
    expect(dialog).toBeInTheDocument();

    const confirmDeleteBtn = screen.getByRole("button", { name: /permanently delete/i });
    expect(confirmDeleteBtn).toBeDisabled();

    const confirmInput = screen.getByLabelText(/confirm repository name/i);
    await user.type(confirmInput, "wrong-name");
    expect(confirmDeleteBtn).toBeDisabled();

    await user.clear(confirmInput);
    await user.type(confirmInput, "web-app");
    expect(confirmDeleteBtn).toBeEnabled();

    await user.click(confirmDeleteBtn);
    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith("/api/projects/proj_1", {
        data: { confirmRepo: "web-app" }
      });
      expect(screen.getByText("Dashboard Workspace")).toBeInTheDocument();
    });
  });

  it("supports monorepo build settings, repo workspace scan, and command overrides", async () => {
    const user = userEvent.setup();
    setupDefaultGetMocks();

    api.get.mockImplementation((url) => {
      if (url === "/api/projects/proj_1") {
        return Promise.resolve({
          data: {
            project: sampleProject,
            previews: [],
            envVarCount: 0
          }
        });
      }
      if (url === "/api/projects/proj_1/detect") {
        return Promise.resolve({
          data: {
            available: true,
            suggestedFramework: "astro",
            packageManager: "pnpm",
            isMonorepo: true,
            workspaceCandidates: ["apps/web", "packages/ui"]
          }
        });
      }
      return Promise.resolve({ data: { branches: [], envVars: [] } });
    });

    api.patch.mockResolvedValue({
      data: {
        project: {
          ...sampleProject,
          framework: "astro",
          buildPreset: "astro",
          rootDirectory: "apps/web",
          installCommand: "pnpm install",
          buildCommand: "pnpm --filter web build",
          outputDirectory: "dist"
        }
      }
    });

    renderProjectWorkspace("/projects/proj_1?tab=settings");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /scan repo/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /scan repo/i }));
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith("/api/projects/proj_1/detect");
      expect(screen.getByRole("button", { name: "apps/web" })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "apps/web" }));
    await user.selectOptions(screen.getByLabelText("Build Preset"), "astro");
    await user.type(screen.getByLabelText("Install Command"), "pnpm install");
    await user.type(screen.getByLabelText("Build Command"), "pnpm --filter web build");
    await user.type(screen.getByLabelText("Output Directory"), "dist");

    await user.click(screen.getByRole("button", { name: /save build configuration/i }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith("/api/projects/proj_1", {
        buildPreset: "astro",
        rootDirectory: "apps/web",
        installCommand: "pnpm install",
        buildCommand: "pnpm --filter web build",
        outputDirectory: "dist",
        startCommand: null
      });
    });
  });

  it("supports team member invites, role management, member removal, and GitHub PR sync toggles", async () => {
    const user = userEvent.setup();
    const membersState = [
      {
        id: "owner_u1",
        projectId: "proj_1",
        userId: "u1",
        role: "OWNER",
        status: "ACTIVE",
        isOwner: true,
        user: { id: "u1", name: "Owner", githubUsername: "octocat" }
      }
    ];

    api.get.mockImplementation((url) => {
      if (url === "/api/projects/proj_1") {
        return Promise.resolve({
          data: {
            project: {
              ...sampleProject,
              currentUserRole: "OWNER",
              enableGithubStatusSync: true,
              enableGithubPrComments: true
            },
            previews: [],
            envVarCount: 0
          }
        });
      }
      if (url === "/api/projects/proj_1/members") {
        return Promise.resolve({
          data: {
            currentUserRole: "OWNER",
            members: membersState
          }
        });
      }
      return Promise.resolve({ data: { branches: [], envVars: [] } });
    });

    api.post.mockImplementation((url, body) => {
      if (url === "/api/projects/proj_1/members") {
        const added = {
          id: "mem_2",
          projectId: "proj_1",
          userId: null,
          invitedHandle: body.identifier.replace(/^@/, "").toLowerCase(),
          role: body.role,
          status: "PENDING",
          isOwner: false,
          user: null
        };
        membersState.push(added);
        return Promise.resolve({ data: { member: added } });
      }
      return Promise.resolve({ data: {} });
    });

    api.patch.mockImplementation((url, body) => {
      if (url === "/api/projects/proj_1/members/mem_2") {
        return Promise.resolve({
          data: {
            member: {
              id: "mem_2",
              projectId: "proj_1",
              invitedHandle: "teammate",
              role: body.role,
              status: "PENDING",
              isOwner: false
            }
          }
        });
      }
      if (url === "/api/projects/proj_1") {
        return Promise.resolve({
          data: {
            project: { ...sampleProject, ...body }
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    api.delete.mockResolvedValue({ data: { removed: true, id: "mem_2" } });

    renderProjectWorkspace("/projects/proj_1?tab=team");

    await waitFor(() => {
      expect(screen.getByText("@octocat")).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/github username or email/i), "@teammate");
    await user.selectOptions(screen.getByLabelText("Member role"), "DEVELOPER");
    await user.click(screen.getByRole("button", { name: /invite member/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/members", {
        identifier: "@teammate",
        role: "DEVELOPER"
      });
      expect(screen.getByText("@teammate")).toBeInTheDocument();
      expect(screen.getByText("Pending")).toBeInTheDocument();
    });

    await user.selectOptions(screen.getByLabelText("Role for mem_2"), "ADMIN");
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith("/api/projects/proj_1/members/mem_2", {
        role: "ADMIN"
      });
    });

    await user.click(screen.getByRole("button", { name: "Remove mem_2" }));
    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith("/api/projects/proj_1/members/mem_2");
      expect(screen.queryByText("@teammate")).not.toBeInTheDocument();
    });

    // Switch to Settings tab and toggle GitHub PR status & sticky comment integration
    await user.click(screen.getByRole("button", { name: /^settings$/i }));
    await waitFor(() => {
      expect(
        screen.getByRole("checkbox", { name: /sync github pr deployment statuses/i })
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("checkbox", { name: /sync github pr deployment statuses/i }));
    await user.click(screen.getByRole("button", { name: /save branch settings/i }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith("/api/projects/proj_1", {
        defaultBranch: "main",
        allowedBranches: [],
        allowForkBuilds: false,
        enableGithubStatusSync: false
      });
    });
  });

  it("manages custom domains, deployment aliases, environments, and scoped env vars (Phase 4F)", async () => {
    const user = userEvent.setup();

    let domainList = [
      {
        id: "dom_1",
        domain: "preview.acme.dev",
        status: "PENDING",
        targetPreviewId: "prev_1",
        targetPreview: { id: "prev_1", prNumber: 42, status: "RUNNING", url: "https://pr-42.preview.local" },
        setup: {
          txtRecordName: "_prreview-verify.preview.acme.dev",
          txtRecordValue: "prreview-verify=tok_1",
          cnameRecordName: "preview.acme.dev",
          cnameRecordValue: "proxy.preview.local"
        }
      }
    ];
    let aliasList = [
      {
        id: "ali_1",
        slug: "staging",
        branch: "main",
        targetPreviewId: "prev_1",
        targetPreview: { id: "prev_1", prNumber: 42, status: "RUNNING", url: "https://pr-42.preview.local" },
        url: "https://staging.preview.local"
      }
    ];
    let envProfiles = [
      {
        id: "envp_1",
        name: "staging",
        branchPattern: "release/*",
        installCommand: "npm ci",
        buildCommand: "npm run build:staging",
        outputDirectory: "dist",
        startCommand: "npm start",
        defaultTtlHours: 72
      }
    ];

    api.get.mockImplementation((url) => {
      if (url === "/api/projects/proj_1") {
        return Promise.resolve({
          data: {
            project: { ...sampleProject, currentUserRole: "OWNER" },
            previews: [
              { id: "prev_1", prNumber: 42, status: "RUNNING", url: "https://pr-42.preview.local" },
              { id: "prev_2", prNumber: 43, status: "RUNNING", url: "https://pr-43.preview.local" }
            ],
            envVarCount: 0
          }
        });
      }
      if (url === "/api/projects/proj_1/domains") {
        return Promise.resolve({ data: { domains: domainList } });
      }
      if (url === "/api/projects/proj_1/aliases") {
        return Promise.resolve({ data: { aliases: aliasList } });
      }
      if (url === "/api/projects/proj_1/environments") {
        return Promise.resolve({ data: { environments: envProfiles } });
      }
      if (url === "/api/projects/proj_1/env") {
        return Promise.resolve({ data: { envVars: [] } });
      }
      if (url === "/api/projects/proj_1/builds") {
        return Promise.resolve({ data: { builds: [] } });
      }
      if (url === "/api/projects/presets") {
        return Promise.resolve({ data: { presets: [] } });
      }
      return Promise.resolve({ data: {} });
    });

    api.post.mockImplementation((url, body) => {
      if (url === "/api/projects/proj_1/domains") {
        const created = {
          id: "dom_2",
          domain: body.domain,
          status: "PENDING",
          targetPreviewId: body.targetPreviewId || null,
          targetPreview: null,
          setup: {
            txtRecordName: `_prreview-verify.${body.domain}`,
            txtRecordValue: "prreview-verify=tok_2",
            cnameRecordName: body.domain,
            cnameRecordValue: "proxy.preview.local"
          }
        };
        domainList = [created, ...domainList];
        return Promise.resolve({ data: { domain: created } });
      }
      if (url === "/api/projects/proj_1/domains/dom_1/verify") {
        domainList = domainList.map((d) => (d.id === "dom_1" ? { ...d, status: "VERIFIED" } : d));
        return Promise.resolve({ data: { verified: true, domain: domainList.find((d) => d.id === "dom_1") } });
      }
      if (url === "/api/projects/proj_1/aliases") {
        const created = {
          id: "ali_2",
          slug: body.slug,
          branch: body.branch || null,
          targetPreviewId: body.targetPreviewId || null,
          targetPreview: null,
          url: `https://${body.slug}.preview.local`
        };
        aliasList = [created, ...aliasList];
        return Promise.resolve({ data: { alias: created } });
      }
      if (url === "/api/projects/proj_1/environments") {
        const created = { id: "envp_2", ...body };
        envProfiles = [...envProfiles, created];
        return Promise.resolve({ data: { environment: created } });
      }
      if (url === "/api/projects/proj_1/env") {
        return Promise.resolve({
          data: {
            envVar: {
              id: "env_scoped_1",
              key: body.key,
              value: null,
              maskedValue: "••••",
              isSecret: Boolean(body.isSecret),
              exposeAtBuild: Boolean(body.exposeAtBuild),
              environment: body.environment || "ALL"
            }
          }
        });
      }
      return Promise.resolve({ data: {} });
    });

    api.patch.mockImplementation((url, body) => {
      if (url === "/api/projects/proj_1/aliases/ali_1") {
        aliasList = aliasList.map((a) =>
          a.id === "ali_1" ? { ...a, targetPreviewId: body.targetPreviewId } : a
        );
        return Promise.resolve({ data: { alias: aliasList.find((a) => a.id === "ali_1") } });
      }
      return Promise.resolve({ data: {} });
    });

    renderProjectWorkspace("/projects/proj_1?tab=domains");

    await waitFor(() => {
      expect(screen.getAllByText("preview.acme.dev").length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByText(/prreview-verify=tok_1/)).toBeInTheDocument();
    expect(screen.getByText("https://staging.preview.local")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/custom domain/i), "demo.acme.dev");
    await user.click(screen.getByRole("button", { name: /add domain/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/domains", {
        domain: "demo.acme.dev",
        targetPreviewId: ""
      });
    });

    const verifyButtons = screen.getAllByRole("button", { name: /verify dns/i });
    await user.click(verifyButtons[verifyButtons.length - 1]);
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/domains/dom_1/verify");
    });

    await user.type(screen.getByLabelText(/alias slug/i), "canary");
    await user.click(screen.getByRole("button", { name: /create alias/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/aliases", {
        slug: "canary",
        targetPreviewId: "",
        branch: ""
      });
    });

    await user.selectOptions(screen.getByLabelText("Promote preview for staging"), "prev_2");
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith("/api/projects/proj_1/aliases/ali_1", {
        targetPreviewId: "prev_2"
      });
    });

    // Switch to Environments tab and create a new environment profile
    await user.click(screen.getByRole("button", { name: /^environments$/i }));
    await waitFor(() => {
      expect(screen.getByText("release/*")).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/environment name/i), "production");
    await user.type(screen.getByLabelText(/branch pattern/i), "main");
    await user.click(screen.getByRole("button", { name: /save environment/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/environments", {
        name: "production",
        branchPattern: "main",
        installCommand: "",
        buildCommand: "",
        outputDirectory: "",
        startCommand: "",
        defaultTtlHours: ""
      });
    });

    // Switch to Settings tab and save an environment-scoped variable
    await user.click(screen.getByRole("button", { name: /^settings$/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/environment scope/i)).toBeInTheDocument();
    });

    await user.clear(screen.getByLabelText(/environment scope/i));
    await user.type(screen.getByLabelText(/environment scope/i), "staging");
    await user.type(screen.getByLabelText(/^key$/i), "STAGING_FLAG");
    await user.type(screen.getByLabelText(/^value$/i), "enabled");
    await user.click(screen.getByRole("button", { name: /save variable/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/projects/proj_1/env", {
        key: "STAGING_FLAG",
        value: "enabled",
        isSecret: true,
        exposeAtBuild: false,
        environment: "staging"
      });
    });
  });

  it("saves health check path and auto-restart policy in Build Settings (Phase 5A)", async () => {
    const user = userEvent.setup();
    api.get.mockImplementation((url) => {
      if (url === "/api/projects/proj_1") {
        return Promise.resolve({
          data: {
            project: {
              ...sampleProject,
              healthCheckPath: "/",
              autoRestartUnhealthy: true
            },
            previews: [],
            envVarCount: 0
          }
        });
      }
      return Promise.resolve({ data: { branches: [], envVars: [] } });
    });

    api.patch.mockResolvedValue({
      data: {
        project: {
          ...sampleProject,
          healthCheckPath: "/healthz",
          autoRestartUnhealthy: false
        }
      }
    });

    renderProjectWorkspace("/projects/proj_1?tab=settings");

    await waitFor(() => {
      expect(screen.getByLabelText("Health Check Path")).toBeInTheDocument();
    });

    await user.clear(screen.getByLabelText("Health Check Path"));
    await user.type(screen.getByLabelText("Health Check Path"), "/healthz");
    await user.click(screen.getByRole("checkbox", { name: /auto-restart unhealthy containers/i }));
    await user.click(screen.getByRole("button", { name: /save build configuration/i }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith("/api/projects/proj_1", {
        buildPreset: "nextjs",
        rootDirectory: null,
        installCommand: null,
        buildCommand: null,
        outputDirectory: null,
        startCommand: null,
        healthCheckPath: "/healthz",
        autoRestartUnhealthy: false
      });
    });
  });
});
