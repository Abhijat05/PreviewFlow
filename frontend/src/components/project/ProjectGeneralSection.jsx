import React, { useEffect, useState } from "react";
import { Loader2, Save, SlidersHorizontal } from "lucide-react";
import api from "../../api.js";

const FRAMEWORK_OPTIONS = [
  { value: "", label: "Auto-detect on next build" },
  { value: "nextjs", label: "Next.js" },
  { value: "vite", label: "Vite" },
  { value: "node-backend", label: "Node.js" },
  { value: "static", label: "Static" },
  { value: "dockerfile", label: "Dockerfile" }
];

export default function ProjectGeneralSection({ project, onUpdated, showToast }) {
  const [name, setName] = useState(project?.name || "");
  const [framework, setFramework] = useState(project?.framework || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(project?.name || "");
    setFramework(project?.framework || "");
  }, [project?.id, project?.name, project?.framework]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!project?.id || saving) return;

    const trimmedName = name.trim();
    const cleanName = trimmedName ? trimmedName.slice(0, 80) : null;
    const cleanFramework = framework || null;

    setSaving(true);
    try {
      const res = await api.patch(`/api/projects/${project.id}`, {
        name: cleanName,
        framework: cleanFramework
      });
      if (res.data?.project) {
        onUpdated?.(res.data.project);
      }
      showToast?.("General settings updated.", "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to update project settings.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
      <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex items-center gap-2.5">
        <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
          <SlidersHorizontal className="w-4 h-4" />
        </div>
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
            General Settings
          </h2>
          <p className="text-xs text-neutral-500 mt-0.5">
            Customize how this repository appears and override framework detection.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="project-display-name"
              className="text-xs font-medium text-neutral-700"
            >
              Display Name
            </label>
            <span className="text-[11px] font-mono text-neutral-400 tabular-nums">
              {name.length}/80
            </span>
          </div>
          <input
            id="project-display-name"
            name="name"
            type="text"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder={project?.repoName || "Repository name"}
            className="w-full px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
          />
          <p className="text-xs text-neutral-500">
            Leave empty to use the GitHub repository name (
            <span className="font-mono text-neutral-700">
              {project?.repoName || "repo"}
            </span>
            ).
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="project-framework-preset"
            className="block text-xs font-medium text-neutral-700"
          >
            Framework Preset
          </label>
          <select
            id="project-framework-preset"
            name="framework"
            value={framework}
            onChange={(e) => setFramework(e.target.value)}
            className="w-full sm:max-w-sm px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
          >
            {FRAMEWORK_OPTIONS.map((opt) => (
              <option key={opt.value || "auto"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-neutral-500">
            Controls how containers are built and started for future preview deployments.
          </p>
        </div>

        <div className="pt-4 border-t border-neutral-100 flex items-center justify-between gap-3">
          <span className="text-xs font-mono text-neutral-500 truncate">
            {project?.repoOwner && project?.repoName
              ? `${project.repoOwner}/${project.repoName}`
              : ""}
          </span>

          <button
            type="submit"
            disabled={saving || !project?.id}
            className="px-3.5 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1.5 transition-colors shrink-0"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            Save Changes
          </button>
        </div>
      </form>
    </section>
  );
}
