import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  formatCount,
  formatDecimal,
  pluralize,
  getInitials,
  middleTruncate,
  formatRelativeTimeSmart
} from "../lib/formatters.js";
import { ResourceMonitor } from "../components/ResourceMonitor.jsx";
import MonitoringPanel from "../components/MonitoringPanel.jsx";

vi.mock("../hooks/usePreviewStats", () => ({
  usePreviewStats: () => ({
    history: [{ time: "12:00:00", cpu: 12.3, memoryMB: 1536, networkRxMB: 1.2, networkTxMB: 0.8 }],
    currentStats: {
      cpu: 142.345,
      memory: 1536 * 1024 * 1024,
      memoryLimit: 2048 * 1024 * 1024,
      memoryPercent: 75,
      networkRx: 1048576,
      networkTx: 524288,
      uptime: 3665
    },
    isLoadingHistory: false,
    error: null,
    peakCpu: 142.345,
    peakMemory: 1536,
    peakNetwork: 2.0,
    timeRange: "1h",
    setTimeRange: vi.fn()
  })
}));

describe("Break-UI Edge Cases & Formatters", () => {
  it("handles emoji, ZWJ sequences, suffixes, diacritics, and whitespace in initials", () => {
    expect(getInitials("Aleksandra Wiśniewska-Kowalczyk")).toBe("AW");
    expect(getInitials("Christopher Alexander Montgomery III")).toBe("CM");
    expect(getInitials("🦊 Fox")).toBe("🦊F");
    expect(getInitials("👩🏽‍💻 Priya")).toBe("👩🏽‍💻P");
    expect(getInitials("   ", "U")).toBe("U");
    expect(getInitials("dana")).toBe("D");
  });

  it("handles zero, singular, large counts, NaN, and pluralization cleanly", () => {
    expect(formatCount(1284)).toBe("1,284");
    expect(formatCount(NaN)).toBe("—");
    expect(formatDecimal(0.1 + 0.2, 1)).toBe("0.3");
    expect(pluralize(0, "member")).toBe("members");
    expect(pluralize(1, "member")).toBe("member");
    expect(pluralize(2, "member")).toBe("members");
    expect(pluralize(1, "alias", "aliases")).toBe("alias");
    expect(pluralize(0, "alias", "aliases")).toBe("aliases");
  });

  it("middle-truncates long file paths while preserving extension and formats boundary times", () => {
    const truncated = middleTruncate(
      "apps/northwind-enterprise/packages/design-system/src/Banner.final.v12.jsx",
      44
    );
    expect(truncated).toContain("…");
    expect(truncated.endsWith("Banner.final.v12.jsx")).toBe(true);
    expect(formatRelativeTimeSmart(new Date())).toBe("just now");
    expect(formatRelativeTimeSmart("1970-01-01T00:00:00Z")).toBe("—");
  });

  it("renders ResourceMonitor safely with null, negative, or oversized telemetry", () => {
    render(<ResourceMonitor stats={{ cpu: null, memory: -200 }} />);
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("0 MB")).toBeInTheDocument();
  });

  it("renders MonitoringPanel GB values without duplicate MB unit suffix", () => {
    render(<MonitoringPanel previewId="prev_1" status="live" />);
    expect(screen.getByText("1.5")).toBeInTheDocument();
    expect(screen.getByText("GB")).toBeInTheDocument();
    expect(screen.queryByText(/GB MB/)).not.toBeInTheDocument();
  });
});
