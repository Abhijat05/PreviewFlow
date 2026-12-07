import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FolderTree, Loader2, RotateCcw, Save, TerminalSquare } from "lucide-react";
import api from "../../api.js";

const BUILD_PRESET_OPTIONS = [
  {
    value: "",
    label: "Auto-detect framework",
    install: "npm ci (auto by lockfile)",
    build: "npm run build",
    output: "dist / .next",
    start: "npm start"
  },
  {
    value: "nextjs",
    label: "Next.js",
    install: "npm ci",
    build: "npm run build",
    output: ".next",
    start: "npm start"
  },
  {
    value: "vite",
    label: "Vite",
    install: "npm ci",
    build: "npm run build",
    output: "dist",
    start: "Nginx static"
  },
  {
    value: "react-cra",
    label: "Create React App",
    install: "npm ci",
    build: "npm run build",
    output: "build",
    start: "Nginx static"
  },
  {
    value: "astro",
    label: "Astro",
    install: "npm ci",
    build: "npm run build",
    output: "dist",
    start: "Nginx static"
  },
  {
    value: "remix",
    label: "Remix",
    install: "npm ci",
    build: "npm run build",
    output: "build",
    start: "npm start"
  },
  {
    value: "nuxt",
    label: "Nuxt",
    install: "npm ci",
    build: "npm run build",
    output: ".output",
    start: "node .output/server/index.mjs"
  },
  {
    value: "sveltekit",
    label: "SvelteKit",
    install: "npm ci",
    build: "npm run build",
    output: "build",
    start: "npm start"
  },
  {
    value: "node-backend",
    label: "Node.js",
    install: "npm ci",
    build: "npm run build || true",
    output: ".",
    start: "npm start"
  },
  {
    value: "static",
    label: "Static HTML",
    install: "None",
    build: "None",
    output: ".",
    start: "Nginx static"
  },
  {
    value: "dockerfile",
    label: "Dockerfile",
    install: "Managed in Dockerfile",
    build: "Managed in Dockerfile",
    output: ".",
    start: "Managed in Dockerfile"
  }
];

function trimToNull(val) {
  const clean = typeof val === "string" ? val.trim() : "";
  return clean || null;
}

export default function ProjectBuildSettingsSection({ project, onUpdated, showToast }) {
  const [buildPreset, setBuildPreset] = useState(project?.buildPreset || project?.framework || "");
  const [rootDirectory, setRootDirectory] = useState(project?.rootDirectory || "");
  const [installCommand, setInstallCommand] = useState(project?.installCommand || "");
  const [buildCommand, setBuildCommand] = useState(project?.buildCommand || "");
  const [outputDirectory, setOutputDirectory] = useState(project?.outputDirectory || "");
  const [startCommand, setStartCommand] = useState(project?.startCommand || "");
  const [healthCheckPath, setHealthCheckPath] = useState(project?.healthCheckPath || "/");
  const [autoRestartUnhealthy, setAutoRestartUnhealthy] = useState(
    project?.autoRestartUnhealthy !== false
  );
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [hints, setHints] = useState(null);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    setBuildPreset(project?.buildPreset || project?.framework || "");
    setRootDirectory(project?.rootDirectory || "");
    setInstallCommand(project?.installCommand || "");
    setBuildCommand(project?.buildCommand || "");
    setOutputDirectory(project?.outputDirectory || "");
    setStartCommand(project?.startCommand || "");
    setHealthCheckPath(project?.healthCheckPath || "/");
    setAutoRestartUnhealthy(project?.autoRestartUnhealthy !== false);
    setHints(null);
  }, [
    project?.id,
    project?.buildPreset,
    project?.framework,
    project?.rootDirectory,
    project?.installCommand,
    project?.buildCommand,
    project?.outputDirectory,
    project?.startCommand,
    project?.healthCheckPath,
    project?.autoRestartUnhealthy
  ]);

  const activePresetMeta =
    BUILD_PRESET_OPTIONS.find((opt) => opt.value === buildPreset) || BUILD_PRESET_OPTIONS[0];

  const handleScanRepo = async () => {
    if (!project?.id || scanning) return;
    setScanning(true);
    try {
      const res = await api.get(`/api/projects/${project.id}/detect`);
      const data = res.data || {};
      setHints(data);
      if (data.suggestedFramework && !buildPreset) {
        setBuildPreset(data.suggestedFramework);
      }
      showToast?.(
        data.isMonorepo
          ? `Detected monorepo (${data.packageManager || "npm"}) with ${
              data.workspaceCandidates?.length || 0
            } workspace apps.`
          : data.available
            ? `Repository scanned (${data.packageManager || "npm"}).`
            : "GitHub token unavailable for deep workspace scan.",
        data.available ? "info" : "warning"
      );
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Could not scan repository structure.",
        "error"
      );
    } finally {
      setScanning(false);
    }
  };

  const handleResetOverrides = () => {
    setRootDirectory("");
    setInstallCommand("");
    setBuildCommand("");
    setOutputDirectory("");
    setStartCommand("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!project?.id || saving) return;

    setSaving(true);
    try {
      const payload = {
        buildPreset: trimToNull(buildPreset),
        rootDirectory: trimToNull(rootDirectory),
        installCommand: trimToNull(installCommand),
        buildCommand: trimToNull(buildCommand),
        outputDirectory: trimToNull(outputDirectory),
        startCommand: trimToNull(startCommand)
      };

      const initialHealthPath = project?.healthCheckPath || "/";
      const cleanHealthPath = healthCheckPath.trim() || "/";
      if (cleanHealthPath !== initialHealthPath) {
        payload.healthCheckPath = cleanHealthPath;
      }

      const initialAutoRestart = project?.autoRestartUnhealthy !== false;
      if (autoRestartUnhealthy !== initialAutoRestart) {
        payload.autoRestartUnhealthy = autoRestartUnhealthy;
      }

      const res = await api.patch(`/api/projects/${project.id}`, payload);
      if (res.data?.project) {
        onUpdated?.(res.data.project);
      }
      showToast?.("Build and monorepo configuration saved.", "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to save build configuration.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  };

  const workspaceCandidates = Array.isArray(hints?.workspaceCandidates)
    ? hints.workspaceCandidates
    : [];

  return (
    <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
      <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700 shrink-0">
            <TerminalSquare className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
              Build &amp; Monorepo Configuration
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Override framework presets, configure workspace Root Directory, and customize build commands.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleScanRepo}
          disabled={scanning || !project?.id}
          className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 disabled:opacity-50 text-neutral-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          {scanning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : (
            <FolderTree className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          )}
          Scan Repo
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="build-preset-select"
              className="block text-xs font-medium text-neutral-700"
            >
              Build Preset
            </label>
            <select
              id="build-preset-select"
              name="buildPreset"
              value={buildPreset}
              onChange={(e) => setBuildPreset(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            >
              {BUILD_PRESET_OPTIONS.map((opt) => (
                <option key={opt.value || "auto"} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="build-root-dir"
              className="block text-xs font-medium text-neutral-700"
            >
              Root Directory (Monorepo)
            </label>
            <input
              id="build-root-dir"
              name="rootDirectory"
              type="text"
              value={rootDirectory}
              onChange={(e) => setRootDirectory(e.target.value)}
              placeholder="e.g. apps/web (leave blank for repo root)"
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            />
          </div>
        </div>

            {(workspaceCandidates.length > 0 || hints?.packageManager || scanning) && (
              <motion.div
                initial={
                  shouldReduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: "translateY(4px)" }
                }
                animate={{ opacity: 1, transform: "translateY(0px)" }}
                transition={{
                  duration: shouldReduceMotion ? 0.1 : 0.16,
                  ease: [0.23, 1, 0.32, 1]
                }}
                className="p-3 bg-neutral-50 border border-neutral-200 rounded-lg space-y-2 min-h-[68px]"
              >
                {scanning && !hints ? (
                  <div className="space-y-2 animate-pulse">
                    <div className="h-4 w-56 bg-neutral-200 rounded" />
                    <div className="h-5 w-40 bg-neutral-100 rounded" />
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
                      <span>
                        Detected workspace package manager:{" "}
                        <strong className="font-mono text-neutral-900">
                          {hints?.packageManager || "npm"}
                        </strong>
                      </span>
                      {hints?.suggestedFramework && (
                        <span>
                          Suggested preset:{" "}
                          <strong className="font-mono text-neutral-900">
                            {hints.suggestedFramework}
                          </strong>
                        </span>
                      )}
                    </div>
                    {workspaceCandidates.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-neutral-500 mr-1">Workspace apps:</span>
                        {workspaceCandidates.map((dir) => (
                          <button
                            key={dir}
                            type="button"
                            onClick={() => setRootDirectory(dir)}
                            className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors ${
                              rootDirectory === dir
                                ? "bg-neutral-900 text-white border-neutral-900"
                                : "bg-white text-neutral-700 border-neutral-200 hover:border-neutral-400"
                            }`}
                          >
                            {dir}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </motion.div>
            )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="build-install-cmd"
              className="block text-xs font-medium text-neutral-700"
            >
              Install Command
            </label>
            <input
              id="build-install-cmd"
              name="installCommand"
              type="text"
              value={installCommand}
              onChange={(e) => setInstallCommand(e.target.value)}
              placeholder={activePresetMeta.install}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="build-command-input"
              className="block text-xs font-medium text-neutral-700"
            >
              Build Command
            </label>
            <input
              id="build-command-input"
              name="buildCommand"
              type="text"
              value={buildCommand}
              onChange={(e) => setBuildCommand(e.target.value)}
              placeholder={activePresetMeta.build}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="build-output-dir"
              className="block text-xs font-medium text-neutral-700"
            >
              Output Directory
            </label>
            <input
              id="build-output-dir"
              name="outputDirectory"
              type="text"
              value={outputDirectory}
              onChange={(e) => setOutputDirectory(e.target.value)}
              placeholder={activePresetMeta.output}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="build-start-cmd"
              className="block text-xs font-medium text-neutral-700"
            >
              Start Command (Node / SSR)
            </label>
            <input
              id="build-start-cmd"
              name="startCommand"
              type="text"
              value={startCommand}
              onChange={(e) => setStartCommand(e.target.value)}
              placeholder={activePresetMeta.start}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="build-health-path"
              className="block text-xs font-medium text-neutral-700"
            >
              Health Check Path
            </label>
            <input
              id="build-health-path"
              name="healthCheckPath"
              type="text"
              value={healthCheckPath}
              onChange={(e) => setHealthCheckPath(e.target.value)}
              placeholder="/healthz"
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            />
          </div>

          <div className="flex items-center md:pt-5">
            <label className="w-full px-3 py-2 rounded-lg border border-neutral-200/80 bg-neutral-50/70 inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer hover:border-neutral-300 transition-colors">
              <input
                type="checkbox"
                checked={autoRestartUnhealthy}
                onChange={(e) => setAutoRestartUnhealthy(e.target.checked)}
                className="h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
              />
              <span>Auto-restart unhealthy containers</span>
            </label>
          </div>
        </div>

        <div className="pt-4 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleResetOverrides}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 text-neutral-600 hover:text-neutral-900 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-[transform,background-color,border-color,color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              Reset Overrides
            </button>
            <span className="text-[11px] text-neutral-500 hidden sm:inline">
              Defaults from <span className="font-medium text-neutral-700">{activePresetMeta.label}</span>
            </span>
          </div>

          <button
            type="submit"
            disabled={saving || !project?.id}
            className="px-3.5 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Save className="w-3.5 h-3.5 shrink-0" />
            )}
            Save Build Configuration
          </button>
        </div>
      </form>
    </section>
  );
}
