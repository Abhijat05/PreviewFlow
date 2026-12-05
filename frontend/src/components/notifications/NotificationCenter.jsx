import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  UserPlus,
  XCircle
} from "lucide-react";
import api from "../../api.js";
import { useSocket } from "../../context/SocketContext.jsx";
import { SafeTextMorph } from "../ui/text-morph.jsx";

function formatShortTime(value) {
  if (!value) return "";
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

function getTypeVisuals(type) {
  switch (type) {
    case "BUILD_SUCCEEDED":
    case "PREVIEW_RECOVERED":
      return {
        icon: CheckCircle2,
        cls: "text-emerald-600 bg-emerald-50 border-emerald-200"
      };
    case "BUILD_FAILED":
    case "PREVIEW_UNHEALTHY":
      return {
        icon: XCircle,
        cls: "text-red-600 bg-red-50 border-red-200"
      };
    case "MEMBER_INVITED":
    case "MEMBER_JOINED":
      return {
        icon: UserPlus,
        cls: "text-indigo-600 bg-indigo-50 border-indigo-200"
      };
    default:
      return {
        icon: Clock,
        cls: "text-neutral-600 bg-neutral-100 border-neutral-200"
      };
  }
}

export default function NotificationCenter({
  showToast,
  initialNotifications = [],
  initialUnreadCount = 0,
  fetchOnOpenOnly = false
}) {
  const navigate = useNavigate();
  const { socket } = useSocket();

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("all");
  const [notifications, setNotifications] = useState(
    Array.isArray(initialNotifications) ? initialNotifications : []
  );
  const [unreadCount, setUnreadCount] = useState(
    typeof initialUnreadCount === "number" ? initialUnreadCount : 0
  );
  const [busyAll, setBusyAll] = useState(false);

  const containerRef = useRef(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (Array.isArray(initialNotifications) && initialNotifications.length > 0) {
      setNotifications(initialNotifications);
    }
  }, [initialNotifications]);

  useEffect(() => {
    if (typeof initialUnreadCount === "number") {
      setUnreadCount(initialUnreadCount);
    }
  }, [initialUnreadCount]);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await api.get("/api/notifications", { params: { limit: 30 } });
      if (!mountedRef.current) return;
      const list = Array.isArray(res?.data?.notifications) ? res.data.notifications : [];
      const count =
        typeof res?.data?.unreadCount === "number"
          ? res.data.unreadCount
          : list.filter((item) => !item.isRead).length;
      setNotifications(list);
      setUnreadCount(count);
    } catch {
      // Keep header control silent if notifications endpoint is unavailable
    }
  }, []);

  useEffect(() => {
    if (!fetchOnOpenOnly) {
      fetchNotifications();
    }
  }, [fetchNotifications, fetchOnOpenOnly]);

  useEffect(() => {
    if (!socket || typeof socket.on !== "function") return undefined;

    const handleIncomingNotification = (payload) => {
      const incoming = payload?.notification;
      if (!incoming?.id) return;

      setNotifications((prev) => {
        if (prev.some((item) => item.id === incoming.id)) return prev;
        return [incoming, ...prev].slice(0, 40);
      });
      if (!incoming.isRead) {
        setUnreadCount((count) => count + 1);
      }

      if (showToast && incoming.title) {
        const toastType =
          incoming.type === "BUILD_FAILED"
            ? "error"
            : incoming.type === "BUILD_SUCCEEDED"
              ? "success"
              : "info";
        showToast(incoming.title, toastType);
      }
    };

    socket.on("notification:created", handleIncomingNotification);
    return () => {
      socket.off?.("notification:created", handleIncomingNotification);
    };
  }, [socket, showToast]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleNotificationClick = async (item) => {
    if (!item?.id) return;
    if (!item.isRead) {
      setNotifications((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, isRead: true } : row))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      try {
        const res = await api.patch(`/api/notifications/${item.id}/read`, {});
        if (mountedRef.current && typeof res?.data?.unreadCount === "number") {
          setUnreadCount(res.data.unreadCount);
        }
      } catch {
        // Ignore read update errors during navigation
      }
    }

    setOpen(false);
    if (item.link) {
      navigate(item.link);
    }
  };

  const handleMarkAllRead = async () => {
    if (busyAll || unreadCount === 0) return;
    setBusyAll(true);
    try {
      await api.post("/api/notifications/read-all", {});
      if (!mountedRef.current) return;
      setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
    } catch {
      showToast?.("Failed to mark notifications read.", "error");
    } finally {
      if (mountedRef.current) setBusyAll(false);
    }
  };

  const visibleItems =
    filter === "unread" ? notifications.filter((item) => !item.isRead) : notifications;

  const handleToggleOpen = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && fetchOnOpenOnly) {
      fetchNotifications();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggleOpen}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative p-2 bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-lg transition-colors"
        title="Notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-neutral-950 text-white text-[10px] font-semibold leading-[18px] text-center tabular-nums shadow-xs">
            <SafeTextMorph numbers>{unreadCount > 99 ? "99+" : String(unreadCount)}</SafeTextMorph>
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Notification center"
            initial={{ opacity: 0, scale: 0.97, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformOrigin: "top right" }}
            className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-neutral-200 rounded-xl shadow-lg z-50 overflow-hidden"
          >
          <div className="px-4 py-3 border-b border-neutral-200 bg-neutral-50/70 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-neutral-950">Notifications</span>
              <div className="inline-flex bg-neutral-200/70 p-0.5 rounded-md text-[11px]">
                <button
                  type="button"
                  onClick={() => setFilter("all")}
                  className={`px-2 py-0.5 rounded font-medium transition-colors ${
                    filter === "all" ? "bg-white text-neutral-950 shadow-xs" : "text-neutral-600"
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setFilter("unread")}
                  className={`px-2 py-0.5 rounded font-medium transition-colors ${
                    filter === "unread" ? "bg-white text-neutral-950 shadow-xs" : "text-neutral-600"
                  }`}
                >
                  Unread
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={handleMarkAllRead}
              disabled={unreadCount === 0 || busyAll}
              className="text-[11px] font-medium text-neutral-600 hover:text-neutral-950 disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-neutral-100">
            {visibleItems.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-1.5">
                <Check className="w-5 h-5 text-neutral-300 mx-auto" />
                <p className="text-xs font-medium text-neutral-700">
                  {filter === "unread" ? "All caught up!" : "No notifications yet"}
                </p>
                <p className="text-[11px] text-neutral-500">
                  Build completions, failures, and project invites appear here.
                </p>
              </div>
            ) : (
              visibleItems.map((item) => {
                const visual = getTypeVisuals(item.type);
                const Icon = visual.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNotificationClick(item)}
                    className={`w-full text-left px-4 py-3 hover:bg-neutral-50 transition-colors flex items-start gap-3 ${
                      item.isRead ? "opacity-75" : "bg-blue-50/20"
                    }`}
                  >
                    <span
                      className={`mt-0.5 p-1.5 rounded-lg border shrink-0 ${visual.cls}`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-neutral-900 leading-snug">
                          {item.title}
                        </p>
                        {!item.isRead && (
                          <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0 mt-1" />
                        )}
                      </div>
                      <p className="text-xs text-neutral-600 line-clamp-2">{item.message}</p>
                      <p className="text-[10px] font-mono text-neutral-400">
                        {formatShortTime(item.createdAt)}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
