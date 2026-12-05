import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Crown,
  FolderGit2,
  GitPullRequest,
  PlusCircle,
  Search,
  Settings,
  Terminal,
  X,
} from "lucide-react";

export default function DashboardCommandPalette({
  isOpen,
  onClose,
  projects = [],
  onSelectProject,
  onOpenLogs,
  onOpenCreate,
  onOpenPlan,
  onNavigateAnalytics,
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setActiveIndex(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [isOpen]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [];

    // Quick workspace commands
    const actions = [
      {
        id: "action-create",
        group: "Actions",
        label: "Create Project",
        meta: "Connect a GitHub repository",
        icon: PlusCircle,
        run: () => onOpenCreate?.(),
      },
      {
        id: "action-analytics",
        group: "Actions",
        label: "Open Analytics",
        meta: "Usage and build telemetry",
        icon: BarChart3,
        run: () => onNavigateAnalytics?.(),
      },
      {
        id: "action-plan",
        group: "Actions",
        label: "Change Plan",
        meta: "Manage tier and build slots",
        icon: Crown,
        run: () => onOpenPlan?.(),
      },
    ];

    for (const act of actions) {
      if (!q || act.label.toLowerCase().includes(q) || act.meta.toLowerCase().includes(q)) {
        list.push(act);
      }
    }

    for (const proj of projects) {
      const repoLabel = `${proj.repoOwner}/${proj.repoName}`;
      const title = proj.name || proj.repoName;
      if (!q || title.toLowerCase().includes(q) || repoLabel.toLowerCase().includes(q)) {
        list.push({
          id: `proj-${proj.id}`,
          group: "Projects",
          label: title,
          meta: `${repoLabel}${proj.framework ? ` · ${proj.framework}` : ""}`,
          icon: FolderGit2,
          run: () => onSelectProject?.(proj.id, "builds"),
        });
        list.push({
          id: `proj-settings-${proj.id}`,
          group: "Projects",
          label: `${title} — Settings`,
          meta: "Health probes, env vars & domains",
          icon: Settings,
          run: () => onSelectProject?.(proj.id, "settings"),
        });
      }

      for (const pre of proj.previews || []) {
        if (pre.status === "deleted") continue;
        const prLabel = `PR #${pre.prNumber}`;
        if (
          !q ||
          prLabel.toLowerCase().includes(q) ||
          title.toLowerCase().includes(q) ||
          String(pre.prNumber).includes(q)
        ) {
          list.push({
            id: `logs-${pre.id}`,
            group: "Previews",
            label: `${title} · ${prLabel} Logs`,
            meta: pre.status === "live" ? "Live container" : pre.status,
            icon: pre.status === "live" ? Terminal : GitPullRequest,
            run: () => onOpenLogs?.(pre.id),
          });
        }
      }
    }

    return list.slice(0, 12);
  }, [
    query,
    projects,
    onOpenCreate,
    onNavigateAnalytics,
    onOpenPlan,
    onSelectProject,
    onOpenLogs,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) =>
          items.length ? (prev - 1 + items.length) % items.length : 0
        );
      } else if (e.key === "Enter" && items[activeIndex]) {
        e.preventDefault();
        items[activeIndex].run();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, items, activeIndex, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-neutral-950/35 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-lg bg-white rounded-2xl border border-neutral-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-neutral-200">
          <Search className="w-4 h-4 text-neutral-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to project, #PR logs, or action..."
            className="flex-1 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none bg-transparent"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-md text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto py-2">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-neutral-500">
              No matching projects, previews, or commands.
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.run();
                    onClose();
                  }}
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                    isSelected ? "bg-neutral-100 text-neutral-950" : "text-neutral-700 hover:bg-neutral-50"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`p-1.5 rounded-md border ${
                        isSelected
                          ? "bg-white border-neutral-300 text-neutral-950"
                          : "bg-neutral-50 border-neutral-200 text-neutral-500"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{item.label}</p>
                      <p className="text-[11px] text-neutral-500 font-mono truncate">
                        {item.meta}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-neutral-400 shrink-0">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-neutral-100 bg-neutral-50 flex items-center justify-between text-[11px] text-neutral-500 font-mono">
          <span>↑↓ navigate · ↵ select</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}
