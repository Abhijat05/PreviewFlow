import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Loader2,
  Trash2,
  X
} from "lucide-react";
import api from "../../api.js";
import { pluralize } from "../../lib/formatters.js";

export default function ProjectDangerZone({
  project,
  onArchivedChange,
  onDeleted,
  showToast
}) {
  const [archiving, setArchiving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmRepo, setConfirmRepo] = useState("");
  const [deleting, setDeleting] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (!deleteOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !deleting) {
        setDeleteOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deleteOpen, deleting]);

  const handleArchive = async () => {
    if (!project?.id || archiving) return;
    setArchiving(true);
    try {
      const res = await api.post(`/api/projects/${project.id}/archive`, {});
      if (res.data?.project) {
        onArchivedChange?.(res.data.project);
      }
      const closedCount = res.data?.closedPreviewsCount ?? 0;
      showToast?.(
        closedCount > 0
          ? `Project archived and ${closedCount} active ${pluralize(closedCount, "preview")} stopped.`
          : "Project archived.",
        "success"
      );
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to archive project.",
        "error"
      );
    } finally {
      setArchiving(false);
    }
  };

  const handleRestore = async () => {
    if (!project?.id || archiving) return;
    setArchiving(true);
    try {
      const res = await api.post(`/api/projects/${project.id}/unarchive`, {});
      if (res.data?.project) {
        onArchivedChange?.(res.data.project);
      }
      showToast?.("Project restored to active workspace.", "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to restore project.",
        "error"
      );
    } finally {
      setArchiving(false);
    }
  };

  const openDeleteModal = () => {
    setConfirmRepo("");
    setDeleteOpen(true);
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setDeleteOpen(false);
    setConfirmRepo("");
  };

  const handleDelete = async (e) => {
    e.preventDefault();
    if (!project?.id || deleting) return;

    const trimmed = confirmRepo.trim();
    if (!trimmed || trimmed !== project.repoName) {
      showToast?.(`Type "${project.repoName}" to confirm deletion.`, "warning");
      return;
    }

    setDeleting(true);
    try {
      await api.delete(`/api/projects/${project.id}`, {
        data: { confirmRepo: trimmed }
      });
      setDeleteOpen(false);
      showToast?.(`Project ${project.repoName} permanently deleted.`, "success");
      onDeleted?.();
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to delete project.",
        "error"
      );
    } finally {
      setDeleting(false);
    }
  };

  const isArchived = Boolean(project?.isArchived);
  const canConfirmDelete =
    Boolean(project?.repoName) && confirmRepo.trim() === project.repoName;

  return (
    <div className="space-y-5">
      {/* Archive / Restore Card */}
      <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex items-center gap-2.5">
          <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
            {isArchived ? (
              <ArchiveRestore className="w-4 h-4" />
            ) : (
              <Archive className="w-4 h-4" />
            )}
          </div>
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
              {isArchived ? "Restore Project" : "Archive Project"}
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              {isArchived
                ? "Re-enable webhook triggers and claim an active repository slot."
                : "Temporarily suspend preview deployments without losing project settings."}
            </p>
          </div>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-neutral-600 leading-relaxed max-w-xl">
            {isArchived
              ? "This project is currently archived. Restoring it resumes PR webhook processing if an active repository quota slot is available."
              : "Archiving stops all running preview containers, pauses incoming PR webhook triggers, and frees up your active repository quota slot."}
          </p>

          {isArchived ? (
            <button
              type="button"
              onClick={handleRestore}
              disabled={archiving || !project?.id}
              className="px-3.5 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1.5 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] shrink-0"
            >
              {archiving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArchiveRestore className="w-3.5 h-3.5" />
              )}
              Restore Project
            </button>
          ) : (
            <button
              type="button"
              onClick={handleArchive}
              disabled={archiving || !project?.id}
              className="px-3.5 py-2 text-xs font-medium bg-white border border-amber-300 hover:bg-amber-50 disabled:opacity-50 text-amber-800 rounded-md inline-flex items-center gap-1.5 transition-[transform,background-color,border-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] shrink-0"
            >
              {archiving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Archive className="w-3.5 h-3.5" />
              )}
              Archive Project
            </button>
          )}
        </div>
      </section>

      {/* Permanent Delete Card */}
      <section className="bg-white border border-red-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-red-200 bg-red-50/50 flex items-center gap-2.5">
          <div className="p-2 bg-white border border-red-200 rounded-lg text-red-600">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-red-950">
              Danger Zone
            </h2>
            <p className="text-xs text-red-700 mt-0.5">
              Irreversible actions that permanently destroy project resources.
            </p>
          </div>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <p className="text-xs font-semibold text-neutral-900">
              Delete this project permanently
            </p>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Tears down all running preview containers, removes build history and environment
              variables, and unregisters the GitHub webhook. This cannot be undone.
            </p>
          </div>

          <button
            type="button"
            onClick={openDeleteModal}
            disabled={!project?.id}
            className="px-3.5 py-2 text-xs font-medium bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1.5 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Project
          </button>
        </div>
      </section>

      {/* Permanent Delete Confirmation Modal */}
      <AnimatePresence>
        {deleteOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="absolute inset-0 bg-neutral-950/30 backdrop-blur-[1px]"
              onClick={closeDeleteModal}
              aria-hidden="true"
            />

            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Confirm project deletion"
              initial={
                shouldReduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, transform: "translateY(6px) scale(0.96)" }
              }
              animate={{ opacity: 1, transform: "translateY(0px) scale(1)" }}
              exit={
                shouldReduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, transform: "translateY(6px) scale(0.96)" }
              }
              transition={{ duration: shouldReduceMotion ? 0.1 : 0.18, ease: [0.23, 1, 0.32, 1] }}
              className="relative z-10 bg-white border border-neutral-200 rounded-xl shadow-xl max-w-md w-full p-6 space-y-4"
            >
            <div className="flex items-start justify-between gap-3">
              <div className="w-10 h-10 bg-red-50 border border-red-200 rounded-full flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={deleting}
                aria-label="Close modal"
                className="p-1.5 text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 min-w-0">
              <h3 className="text-base font-semibold tracking-tight text-neutral-950 [overflow-wrap:anywhere]">
                Delete {project?.repoName}?
              </h3>
              <p className="text-xs text-neutral-600 leading-relaxed [overflow-wrap:anywhere]">
                This will permanently delete{" "}
                <span className="font-mono font-semibold text-neutral-900 [overflow-wrap:anywhere]">
                  {project?.repoOwner}/{project?.repoName}
                </span>
                , its preview deployments, build logs, and environment variables.
              </p>
            </div>

            <form onSubmit={handleDelete} className="space-y-4">
              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="confirm-delete-repo"
                  className="block text-xs font-medium text-neutral-700 [overflow-wrap:anywhere]"
                >
                  Confirm repository name (type{" "}
                  <span className="font-mono font-semibold text-neutral-900 [overflow-wrap:anywhere]">
                    {project?.repoName}
                  </span>
                  )
                </label>
                <input
                  id="confirm-delete-repo"
                  type="text"
                  value={confirmRepo}
                  onChange={(e) => setConfirmRepo(e.target.value)}
                  placeholder={project?.repoName || ""}
                  autoFocus
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-400"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2.5">
                <button
                  type="button"
                  onClick={closeDeleteModal}
                  disabled={deleting}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg whitespace-nowrap transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!canConfirmDelete || deleting}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg inline-grid place-items-center whitespace-nowrap shrink-0 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]"
                >
                  <span className={`col-start-1 row-start-1 ${deleting ? "invisible" : ""}`}>
                    Permanently Delete
                  </span>
                  {deleting && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin col-start-1 row-start-1" aria-hidden="true" />
                  )}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
      </AnimatePresence>
    </div>
  );
}
