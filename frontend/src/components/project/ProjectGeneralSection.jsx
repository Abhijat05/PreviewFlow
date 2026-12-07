import React, { useEffect, useState } from "react";
import { Loader2, Save, SlidersHorizontal } from "lucide-react";
import api from "../../api.js";
import { SafeTextMorph } from "../ui/text-morph.jsx";

const FRAMEWORK_OPTIONS = [
  { value: "", label: "Auto-detect on next build" },
  { value: "nextjs", label: "Next.js" },
  { value: "vite", label: "Vite" },
  { value: "react-cra", label: "Create React App" },
  { value: "astro", label: "Astro" },
  { value: "remix", label: "Remix" },
  { value: "nuxt", label: "Nuxt" },
  { value: "sveltekit", label: "SvelteKit" },
  { value: "node-backend", label: "Node.js" },
  { value: "static", label: "Static" },
  { value: "dockerfile", label: "Dockerfile" }
];

const DEFAULT_TTL_OPTIONS = [
  { value: "", label: "Never expire automatically" },
  { value: "24", label: "24 hours" },
  { value: "72", label: "72 hours (3 days)" },
  { value: "168", label: "168 hours (7 days)" }
];

export default function ProjectGeneralSection({ project, onUpdated, showToast }) {
  const [name, setName] = useState(project?.name || "");
  const [framework, setFramework] = useState(project?.framework || "");
  const [defaultTtl, setDefaultTtl] = useState(
    project?.defaultPreviewTtlHours ? String(project.defaultPreviewTtlHours) : ""
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(project?.name || "");
    setFramework(project?.framework || "");
    setDefaultTtl(project?.defaultPreviewTtlHours ? String(project.defaultPreviewTtlHours) : "");
  }, [project?.id, project?.name, project?.framework, project?.defaultPreviewTtlHours]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!project?.id || saving) return;

    const trimmedName = name.trim();
    const cleanName = trimmedName ? trimmedName.slice(0, 80) : null;
    const cleanFramework = framework || null;
    const initialTtl = project?.defaultPreviewTtlHours ? String(project.defaultPreviewTtlHours) : "";

    setSaving(true);
    try {
      const payload = {
        name: cleanName,
        framework: cleanFramework
      };
      if (defaultTtl !== initialTtl) {
        payload.defaultPreviewTtlHours = defaultTtl ? Number(defaultTtl) : null;
      }

      const res = await api.patch(`/api/projects/${project.id}`, payload);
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
              <SafeTextMorph numbers>{`${name.length}/80`}</SafeTextMorph>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
              className="w-full px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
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

          <div className="space-y-1.5">
            <label
              htmlFor="project-default-ttl"
              className="block text-xs font-medium text-neutral-700"
            >
              Default Preview Expiration (TTL)
            </label>
            <select
              id="project-default-ttl"
              name="defaultPreviewTtlHours"
              value={defaultTtl}
              onChange={(e) => setDefaultTtl(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            >
              {DEFAULT_TTL_OPTIONS.map((opt) => (
                <option key={opt.value || "never"} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-neutral-500">
              Automatically schedule PR previews for container cleanup after this duration.
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-3">
          <span
            title={
              project?.repoOwner && project?.repoName
                ? `${project.repoOwner}/${project.repoName}`
                : ""
            }
            className="text-xs font-mono text-neutral-500 truncate min-w-0 flex-1"
          >
            {project?.repoOwner && project?.repoName
              ? `${project.repoOwner}/${project.repoName}`
              : ""}
          </span>

          <button
            type="submit"
            disabled={saving || !project?.id}
            className="px-3.5 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] shrink-0"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Save className="w-3.5 h-3.5 shrink-0" />
            )}
            Save Changes
          </button>
        </div>
      </form>
    </section>
  );
}
