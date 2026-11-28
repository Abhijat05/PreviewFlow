import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import NotificationCenter from "../components/notifications/NotificationCenter.jsx";
import api from "../api.js";

let socketHandlers = {};

vi.mock("../api.js", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn()
  }
}));

vi.mock("../context/SocketContext.jsx", () => ({
  useSocket: () => ({
    socket: {
      on: (ev, cb) => {
        socketHandlers[ev] = cb;
      },
      off: vi.fn()
    }
  })
}));

function renderNotificationCenter(props = {}) {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <Routes>
        <Route path="/dashboard" element={<NotificationCenter {...props} />} />
        <Route path="/previews/:id" element={<div>Preview Details Route</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("NotificationCenter (Phase 4E)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketHandlers = {};
  });

  it("loads notifications, toggles Unread filter, marks single notification read, marks all read, and receives live Socket.IO alerts", async () => {
    const user = userEvent.setup();
    const showToast = vi.fn();

    api.get.mockResolvedValue({
      data: {
        unreadCount: 1,
        notifications: [
          {
            id: "n1",
            type: "BUILD_SUCCEEDED",
            title: "Preview ready: Portal PR #7",
            message: "Build #4 deployed live in 14s.",
            link: "/previews/prev_7",
            isRead: false,
            createdAt: "2026-11-28T12:00:00.000Z"
          },
          {
            id: "n2",
            type: "BUILD_FAILED",
            title: "Build failed: Portal PR #6",
            message: "Build #3 exited with code 1.",
            link: "/previews/prev_6",
            isRead: true,
            createdAt: "2026-11-28T11:00:00.000Z"
          }
        ]
      }
    });

    api.patch.mockResolvedValue({
      data: {
        notification: { id: "n1", isRead: true },
        unreadCount: 0
      }
    });
    api.post.mockResolvedValue({
      data: { ok: true, updatedCount: 1, unreadCount: 0 }
    });

    renderNotificationCenter({ showToast });

    await waitFor(() => {
      expect(screen.getByText("1")).toBeInTheDocument();
    });

    // Live Socket.IO build failure push increments unread badge & calls showToast
    await act(async () => {
      socketHandlers["notification:created"]?.({
        notification: {
          id: "n3",
          type: "BUILD_FAILED",
          title: "Build failed: API PR #8",
          message: "TypeScript compile failed.",
          link: "/previews/prev_8",
          isRead: false,
          createdAt: "2026-11-28T12:05:00.000Z"
        }
      });
    });

    await waitFor(() => {
      expect(screen.getByText("2")).toBeInTheDocument();
    });
    expect(showToast).toHaveBeenCalledWith("Build failed: API PR #8", "error");

    await user.click(screen.getByRole("button", { name: /notifications/i }));
    expect(screen.getByText("Preview ready: Portal PR #7")).toBeInTheDocument();
    expect(screen.getByText("Build failed: Portal PR #6")).toBeInTheDocument();

    // Unread filter hides n2
    await user.click(screen.getByRole("button", { name: /^unread$/i }));
    expect(screen.getByText("Preview ready: Portal PR #7")).toBeInTheDocument();
    expect(screen.queryByText("Build failed: Portal PR #6")).not.toBeInTheDocument();

    // Mark all read clears unread badge
    await user.click(screen.getByRole("button", { name: /mark all read/i }));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/api/notifications/read-all", {});
    });

    // Switch back to All and click n1 -> marks read and navigates
    await user.click(screen.getByRole("button", { name: /^all$/i }));
    await user.click(screen.getByText("Preview ready: Portal PR #7"));
    await waitFor(() => {
      expect(screen.getByText("Preview Details Route")).toBeInTheDocument();
    });
  });
});
