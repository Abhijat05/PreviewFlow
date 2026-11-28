import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import Analytics from "../pages/Analytics.jsx";
import api from "../api.js";

vi.mock("../api.js", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn()
  }
}));

vi.mock("../context/SocketContext.jsx", () => ({
  useSocket: () => ({ socket: null })
}));

vi.mock("recharts", () => {
  const Wrap = ({ children, testId = "rechart-mock" }) => (
    <div data-testid={testId}>{children}</div>
  );
  return {
    ResponsiveContainer: ({ children }) => <div data-testid="recharts-responsive">{children}</div>,
    AreaChart: ({ children }) => <Wrap testId="recharts-area-chart">{children}</Wrap>,
    ComposedChart: ({ children }) => <Wrap testId="recharts-composed-chart">{children}</Wrap>,
    Area: () => null,
    Bar: () => null,
    Line: () => null,
    CartesianGrid: () => null,
    Tooltip: () => null,
    XAxis: () => null,
    YAxis: () => null
  };
});

const sampleAnalytics = {
  summary: {
    totalBuilds: 18,
    completedBuilds: 15,
    failedBuilds: 3,
    cancelledBuilds: 0,
    successRate: 83,
    avgDurationSec: 21.4,
    p95DurationSec: 44.2,
    totalPreviews: 4,
    livePreviews: 2,
    verifiedDomains: 1,
    totalAliases: 2
  },
  dailySeries: [
    { date: "2026-11-27", label: "11-27", total: 8, completed: 7, failed: 1, successRate: 88, avgDurationSec: 19.2, p95DurationSec: 38.0 },
    { date: "2026-11-28", label: "11-28", total: 10, completed: 8, failed: 2, successRate: 80, avgDurationSec: 23.1, p95DurationSec: 44.2 }
  ],
  byProject: [
    {
      projectId: "proj_1",
      name: "Acme Portal",
      repoSlug: "acme/portal",
      framework: "nextjs",
      totalBuilds: 18,
      completedBuilds: 15,
      failedBuilds: 3,
      successRate: 83,
      avgDurationSec: 21.4,
      livePreviews: 2
    }
  ],
  usage: {
    tier: "PRO",
    limits: { maxProjects: null, maxPreviews: null, maxConcurrentBuilds: 3, allowWebhooks: true },
    projectsUsed: 1,
    livePreviews: 2,
    concurrentBuildsActive: 1,
    cpuAvgPercent: 24.5,
    cpuPeakPercent: 51.0,
    memoryTotalMb: 384,
    memoryPeakMb: 256,
    networkRxMb: 12.4,
    networkTxMb: 5.2,
    previewConsumption: [
      {
        previewId: "prev_8",
        prNumber: 8,
        projectId: "proj_1",
        projectName: "Acme Portal",
        environmentName: "staging",
        avgCpuPercent: 24.5,
        memoryMb: 256,
        networkRxMb: 8.2,
        networkTxMb: 3.1
      }
    ]
  }
};

describe("Analytics & Usage Dashboard (Phase 4F)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders KPIs, duration/success charts, quota & resource telemetry, and switches range/project filters", async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: sampleAnalytics });

    render(
      <MemoryRouter initialEntries={["/analytics"]}>
        <Routes>
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/dashboard" element={<div>Dashboard Workspace</div>} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Deployment Analytics & Usage")).toBeInTheDocument();
    });

    expect(screen.getAllByText("83%").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("21.4s").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("384 MB")).toBeInTheDocument();
    expect(screen.getByTestId("recharts-area-chart")).toBeInTheDocument();
    expect(screen.getByTestId("recharts-composed-chart")).toBeInTheDocument();
    expect(screen.getByText(/PR #8/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "30d" }));
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith("/api/analytics/overview", {
        params: { days: 30 }
      });
    });

    await user.selectOptions(screen.getByLabelText("Filter analytics by project"), "proj_1");
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith("/api/analytics/overview", {
        params: { days: 30, projectId: "proj_1" }
      });
    });
  });
});
