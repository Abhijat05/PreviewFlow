import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { GitBranch, Layers, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import api from "../../api.js";
import { SafeTextMorph } from "../ui/text-morph.jsx";

export default function ProjectEnvironmentsSection({
  projectId,
  currentUserRole = "OWNER",
  showToast
}) {
  const [environments, setEnvironments] = useState([]);
  const [loading, setLoading] = useState(true);
  const shouldReduceMotion = useReducedMotion();
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const [name, setName] = useState("");
  const [branchPattern, setBranchPattern] = useState("");
  const [installCommand, setInstallCommand] = useState("");
  const [buildCommand, setBuildCommand] = useState("");
  const [outputDirectory, setOutputDirectory] = useState("");
  const [startCommand, setStartCommand] = useState("");
  const [defaultTtlHours, setDefaultTtlHours] = useState("");

  const showToastRef = useRef(showToast);
  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  const loadEnvironments = useCallback(async () => {
    if (!projectId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.get(`/api/projects/${projectId}/environments`);
      setEnvironments(Array.isArray(res.data?.environments) ? res.data.environments : []);
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to load environment configurations.",
        "error"
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadEnvironments();
  }, [loadEnvironments]);

  const canManage = currentUserRole === "OWNER" || currentUserRole === "ADMIN";

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!projectId || !canManage || submitting) return;
    const cleanName = name.trim().toLowerCase();
    const cleanPattern = branchPattern.trim();
    if (!cleanName || !cleanPattern) return;

    setSubmitting(true);
    try {
      const res = await api.post(`/api/projects/${projectId}/environments`, {
        name: cleanName,
        branchPattern: cleanPattern,
        installCommand: installCommand.trim(),
        buildCommand: buildCommand.trim(),
        outputDirectory: outputDirectory.trim(),
        startCommand: startCommand.trim(),
        defaultTtlHours: defaultTtlHours.trim()
      });
      if (res.data?.environment) {
        setEnvironments((prev) => [...prev, res.data.environment]);
      }
      setName("");
      setBranchPattern("");
      setInstallCommand("");
      setBuildCommand("");
      setOutputDirectory("");
      setStartCommand("");
      setDefaultTtlHours("");
      showToastRef.current?.("Environment profile saved.", "success");
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to save environment profile.",
        "error"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (envId) => {
    if (!projectId || !canManage || deletingId) return;
    setDeletingId(envId);
    try {
      await api.delete(`/api/projects/${projectId}/environments/${envId}`);
      setEnvironments((prev) => prev.filter((item) => item.id !== envId));
      showToastRef.current?.("Environment profile deleted.", "success");
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message || "Failed to delete environment profile.",
        "error"
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
      <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
                Environment Configurations
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-neutral-200 bg-white text-[11px] font-mono text-neutral-600 tabular-nums">
                <SafeTextMorph numbers>{String(environments.length)}</SafeTextMorph>
              </span>
            </div>
            <p className="text-xs text-neutral-500 mt-0.5">
              Override build commands, output paths, and TTL per branch glob (e.g. release/* or main).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadEnvironments}
          disabled={loading}
          className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 disabled:opacity-50 text-neutral-700 rounded-md inline-flex items-center gap-1.5 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {canManage && (
        <form onSubmit={handleCreate} className="p-5 border-b border-neutral-200 bg-neutral-50/30 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label htmlFor="env-prof-name" className="block text-xs font-medium text-neutral-700">
                Environment name
              </label>
              <input
                id="env-prof-name"
                aria-label="Environment name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="staging"
                className="w-full px-3 py-2 text-xs sm:text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="env-prof-branch" className="block text-xs font-medium text-neutral-700">
                Branch pattern
              </label>
              <input
                id="env-prof-branch"
                aria-label="Branch pattern"
                type="text"
                value={branchPattern}
                onChange={(e) => setBranchPattern(e.target.value)}
                placeholder="release/*"
                className="w-full px-3 py-2 text-xs sm:text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="env-prof-ttl" className="block text-xs font-medium text-neutral-700">
                Default TTL (hours)
              </label>
              <input
                id="env-prof-ttl"
                aria-label="Default TTL (hours)"
                type="number"
                min="1"
                value={defaultTtlHours}
                onChange={(e) => setDefaultTtlHours(e.target.value)}
                placeholder="Optional (e.g. 72)"
                className="w-full px-3 py-2 text-xs sm:text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="env-prof-install" className="block text-xs font-medium text-neutral-700">
                Install command
              </label>
              <input
                id="env-prof-install"
                aria-label="Install command"
                type="text"
                value={installCommand}
                onChange={(e) => setInstallCommand(e.target.value)}
                placeholder="npm ci"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="env-prof-build" className="block text-xs font-medium text-neutral-700">
                Build command
              </label>
              <input
                id="env-prof-build"
                aria-label="Build command"
                type="text"
                value={buildCommand}
                onChange={(e) => setBuildCommand(e.target.value)}
                placeholder="npm run build:staging"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="env-prof-output" className="block text-xs font-medium text-neutral-700">
                Output directory
              </label>
              <input
                id="env-prof-output"
                aria-label="Output directory"
                type="text"
                value={outputDirectory}
                onChange={(e) => setOutputDirectory(e.target.value)}
                placeholder="dist"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
            </div>

            <div className="space-y-1 sm:col-span-2 lg:col-span-3">
              <label htmlFor="env-prof-start" className="block text-xs font-medium text-neutral-700">
                Start command
              </label>
              <input
                id="env-prof-start"
                aria-label="Start command"
                type="text"
                value={startCommand}
                onChange={(e) => setStartCommand(e.target.value)}
                placeholder="Optional start command override"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || !name.trim() || !branchPattern.trim()}
              className="px-3.5 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1.5 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Save Environment
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="divide-y divide-neutral-100" aria-busy="true">
          {[1, 2].map((i) => (
            <div key={i} className="px-5 py-4 flex items-center justify-between gap-4">
              <div className="space-y-2">
                <div className="h-4 w-36 bg-neutral-200/70 rounded animate-pulse" />
                <div className="h-3 w-52 bg-neutral-100 rounded animate-pulse" />
              </div>
              <div className="h-7 w-7 bg-neutral-100 rounded-md animate-pulse" />
            </div>
          ))}
        </div>
      ) : environments.length === 0 ? (
        <div className="p-10 text-center space-y-2">
          <Layers className="w-5 h-5 text-neutral-300 mx-auto" />
          <p className="text-sm font-medium text-neutral-800">No environment profiles configured</p>
          <p className="text-xs text-neutral-500 max-w-md mx-auto">
            Define branch-matched environments above to pair custom build commands with scoped environment variables.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-neutral-100">
          {environments.map((env, idx) => (
            <motion.div
              key={env.id}
              initial={
                shouldReduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, transform: "translateY(4px)" }
              }
              animate={{ opacity: 1, transform: "translateY(0px)" }}
              transition={{
                duration: shouldReduceMotion ? 0.1 : 0.18,
                delay: shouldReduceMotion ? 0 : Math.min(idx * 0.03, 0.15),
                ease: [0.23, 1, 0.32, 1]
              }}
              className="px-5 py-4 flex items-start justify-between gap-4 hover:bg-neutral-50/50 transition-colors"
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-sm font-mono font-semibold text-neutral-950 max-w-full [overflow-wrap:anywhere]">{env.name}</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-neutral-200 bg-neutral-100 text-neutral-700 text-[11px] font-mono max-w-full [overflow-wrap:anywhere]">
                    <GitBranch className="w-2.5 h-2.5 shrink-0" />
                    {env.branchPattern}
                  </span>
                  {env.defaultTtlHours && (
                    <span className="px-2 py-0.5 rounded-full border border-sky-200 bg-sky-50 text-sky-700 text-[10px] font-mono shrink-0 whitespace-nowrap tabular-nums">
                      TTL {new Intl.NumberFormat("en-US").format(env.defaultTtlHours)}h
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-neutral-600 min-w-0 [overflow-wrap:anywhere]">
                  {env.installCommand && <span>install: {env.installCommand}</span>}
                  {env.buildCommand && <span>build: {env.buildCommand}</span>}
                  {env.outputDirectory && <span>out: {env.outputDirectory}</span>}
                  {env.startCommand && <span>start: {env.startCommand}</span>}
                </div>
              </div>

              {canManage && (
                <button
                  type="button"
                  aria-label={`Delete environment ${env.name}`}
                  onClick={() => handleDelete(env.id)}
                  disabled={deletingId === env.id}
                  className="p-1.5 text-neutral-400 hover:text-red-600 hover:bg-red-50 border border-transparent hover:border-red-100 rounded-md transition-colors shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </motion.div>
          ))}
        </div>
      )}
    </section>
  );
}
