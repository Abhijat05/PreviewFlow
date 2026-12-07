import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  Webhook,
  X
} from "lucide-react";
import api from "../../api.js";

function normalizeBranchItem(item) {
  if (typeof item === "string") {
    return { name: item, protected: false };
  }
  if (item && typeof item.name === "string") {
    return { name: item.name, protected: Boolean(item.protected) };
  }
  return null;
}

export default function ProjectGitHubSection({
  project,
  userTier = "FREE",
  onUpdated,
  showToast
}) {
  const projectBranchesKey = Array.isArray(project?.allowedBranches)
    ? project.allowedBranches.join("\0")
    : "";

  const [defaultBranch, setDefaultBranch] = useState(project?.defaultBranch || "main");
  const [branchMode, setBranchMode] = useState(
    project?.allowedBranches?.length > 0 ? "selected" : "all"
  );
  const [selectedBranches, setSelectedBranches] = useState(
    Array.isArray(project?.allowedBranches) ? project.allowedBranches : []
  );
  const [customBranchInput, setCustomBranchInput] = useState("");
  const [allowForkBuilds, setAllowForkBuilds] = useState(Boolean(project?.allowForkBuilds));
  const [enableGithubStatusSync, setEnableGithubStatusSync] = useState(
    project?.enableGithubStatusSync !== false
  );
  const [enableGithubPrComments, setEnableGithubPrComments] = useState(
    project?.enableGithubPrComments !== false
  );

  const [githubBranches, setGithubBranches] = useState([]);
  const [githubSynced, setGithubSynced] = useState(true);
  const [branchWarning, setBranchWarning] = useState(null);
  const [branchesLoading, setBranchesLoading] = useState(false);

  const [saving, setSaving] = useState(false);
  const [webhookBusy, setWebhookBusy] = useState(false);

  const projectDefaultBranchRef = useRef(project?.defaultBranch);
  const branchRequestSeqRef = useRef(0);

  useEffect(() => {
    projectDefaultBranchRef.current = project?.defaultBranch;
  }, [project?.defaultBranch]);

  useEffect(() => {
    setDefaultBranch(project?.defaultBranch || "main");
    const allowed = projectBranchesKey ? projectBranchesKey.split("\0") : [];
    setSelectedBranches(allowed);
    setBranchMode(allowed.length > 0 ? "selected" : "all");
    setAllowForkBuilds(Boolean(project?.allowForkBuilds));
    setEnableGithubStatusSync(project?.enableGithubStatusSync !== false);
    setEnableGithubPrComments(project?.enableGithubPrComments !== false);
  }, [
    project?.id,
    project?.defaultBranch,
    projectBranchesKey,
    project?.allowForkBuilds,
    project?.enableGithubStatusSync,
    project?.enableGithubPrComments
  ]);

  const loadBranches = useCallback(async () => {
    const seq = ++branchRequestSeqRef.current;
    if (!project?.id) {
      setBranchesLoading(false);
      return;
    }

    setBranchesLoading(true);
    setBranchWarning(null);
    try {
      const res = await api.get(`/api/projects/${project.id}/github/branches`);
      if (seq !== branchRequestSeqRef.current) return;

      const data = res.data || {};
      const parsed = (Array.isArray(data.branches) ? data.branches : [])
        .map(normalizeBranchItem)
        .filter(Boolean);

      setGithubBranches(parsed);
      setGithubSynced(data.githubSynced !== false);
      if (data.warning) {
        setBranchWarning(data.warning);
      } else if (data.githubSynced === false) {
        setBranchWarning("Branches could not be synced from GitHub. Enter branches manually.");
      }

      if (!projectDefaultBranchRef.current && data.defaultBranch) {
        setDefaultBranch(data.defaultBranch);
      }
    } catch (err) {
      if (seq !== branchRequestSeqRef.current) return;
      setGithubBranches([]);
      setGithubSynced(false);
      setBranchWarning(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Could not load GitHub branches. Configure branches manually."
      );
    } finally {
      if (seq === branchRequestSeqRef.current) {
        setBranchesLoading(false);
      }
    }
  }, [project?.id]);

  useEffect(() => {
    loadBranches();
  }, [loadBranches]);

  const toggleAllowedBranch = (branchName) => {
    setSelectedBranches((prev) =>
      prev.includes(branchName) ? prev.filter((b) => b !== branchName) : [...prev, branchName]
    );
  };

  const handleAddCustomBranch = () => {
    const trimmed = customBranchInput.trim();
    if (!trimmed) return;
    setSelectedBranches((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    setCustomBranchInput("");
  };

  const handleCustomBranchKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddCustomBranch();
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!project?.id || saving) return;

    const cleanDefault = defaultBranch.trim();
    if (!cleanDefault) {
      showToast?.("Default branch cannot be empty.", "warning");
      return;
    }

    if (branchMode === "selected" && selectedBranches.length === 0) {
      showToast?.(
        "Select at least one base branch or switch to All base branches.",
        "warning"
      );
      return;
    }

    setSaving(true);
    try {
      const initialStatusSync = project?.enableGithubStatusSync !== false;
      const initialPrComments = project?.enableGithubPrComments !== false;
      const payload = {
        defaultBranch: cleanDefault,
        allowedBranches: branchMode === "all" ? [] : selectedBranches,
        allowForkBuilds
      };
      if (enableGithubStatusSync !== initialStatusSync) {
        payload.enableGithubStatusSync = enableGithubStatusSync;
      }
      if (enableGithubPrComments !== initialPrComments) {
        payload.enableGithubPrComments = enableGithubPrComments;
      }

      const res = await api.patch(`/api/projects/${project.id}`, payload);
      if (res.data?.project) {
        onUpdated?.(res.data.project);
      }
      showToast?.("GitHub branch and trigger settings saved.", "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to save GitHub settings.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSyncWebhook = async () => {
    if (!project?.id || webhookBusy) return;
    setWebhookBusy(true);
    try {
      const res = await api.post(`/api/projects/${project.id}/webhook/sync`, {});
      if (res.data?.project) {
        onUpdated?.(res.data.project);
      }
      showToast?.("GitHub webhook synced.", "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to sync GitHub webhook.",
        "error"
      );
    } finally {
      setWebhookBusy(false);
    }
  };

  const handleRemoveWebhook = async () => {
    if (!project?.id || webhookBusy) return;
    setWebhookBusy(true);
    try {
      const res = await api.delete(`/api/projects/${project.id}/webhook`);
      if (res.data?.project) {
        onUpdated?.(res.data.project);
      }
      showToast?.("GitHub webhook removed.", "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to remove GitHub webhook.",
        "error"
      );
    } finally {
      setWebhookBusy(false);
    }
  };

  const isProTier = userTier === "PRO" || userTier === "ENTERPRISE";
  const hasLiveBranches = githubBranches.length > 0;
  const selectBranchList =
    hasLiveBranches && defaultBranch && !githubBranches.some((b) => b.name === defaultBranch)
      ? [{ name: defaultBranch, protected: false }, ...githubBranches]
      : githubBranches;

  const knownBranchNames = new Set(githubBranches.map((b) => b.name));
  const customOnlyBranches = selectedBranches.filter((b) => !knownBranchNames.has(b));

  return (
    <div className="space-y-5">
      {/* Branch & PR Trigger Policy Card */}
      <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
              <GitBranch className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
                GitHub Branches &amp; PR Triggers
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                Configure base branch rules and pull request build permissions.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadBranches}
            disabled={branchesLoading}
            className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 disabled:opacity-50 text-neutral-700 rounded-md inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${branchesLoading ? "animate-spin" : ""}`} />
            Refresh branches
          </button>
        </div>

        <form onSubmit={handleSaveSettings} className="p-5 space-y-6">
          {/* Default Branch */}
          <div className="space-y-1.5">
            <label
              htmlFor="project-default-branch"
              className="block text-xs font-medium text-neutral-700"
            >
              Default Branch
            </label>

            {hasLiveBranches && githubSynced ? (
              <select
                id="project-default-branch"
                aria-label="Default branch"
                value={defaultBranch}
                onChange={(e) => setDefaultBranch(e.target.value)}
                className="w-full sm:max-w-sm px-3 py-2 text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
              >
                {selectBranchList.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                    {b.protected ? " (protected)" : ""}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="project-default-branch"
                aria-label="Default branch"
                type="text"
                value={defaultBranch}
                onChange={(e) => setDefaultBranch(e.target.value)}
                placeholder="main"
                className="w-full sm:max-w-sm px-3 py-2 text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
              />
            )}

            <p className="text-xs text-neutral-500">
              Primary branch used as the default baseline reference for this repository.
            </p>
          </div>

          {/* Auto-preview PR base branches */}
          <div className="space-y-3">
            <div>
              <span className="block text-xs font-medium text-neutral-700">
                Auto-preview PR base branches
              </span>
              <p className="text-xs text-neutral-500 mt-0.5">
                Choose which target base branches automatically trigger PR preview builds.
              </p>
            </div>

            <div className="inline-flex bg-neutral-200/70 p-0.5 rounded-lg">
              <button
                type="button"
                aria-pressed={branchMode === "all"}
                onClick={() => setBranchMode("all")}
                className={`relative z-10 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  branchMode === "all"
                    ? "text-neutral-950"
                    : "text-neutral-600 hover:text-neutral-900"
                }`}
              >
                {branchMode === "all" && (
                  <motion.span
                    layoutId="github-branch-mode-pill"
                    transition={{ type: "spring", duration: 0.22, bounce: 0 }}
                    className="absolute inset-0 bg-white rounded-md shadow-xs -z-10"
                  />
                )}
                All base branches
              </button>
              <button
                type="button"
                aria-pressed={branchMode === "selected"}
                onClick={() => setBranchMode("selected")}
                className={`relative z-10 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  branchMode === "selected"
                    ? "text-neutral-950"
                    : "text-neutral-600 hover:text-neutral-900"
                }`}
              >
                {branchMode === "selected" && (
                  <motion.span
                    layoutId="github-branch-mode-pill"
                    transition={{ type: "spring", duration: 0.22, bounce: 0 }}
                    className="absolute inset-0 bg-white rounded-md shadow-xs -z-10"
                  />
                )}
                Selected branches
              </button>
            </div>

            {branchMode === "selected" && (
              <motion.div
                initial={{ opacity: 0, transform: "translateY(4px)" }}
                animate={{ opacity: 1, transform: "translateY(0px)" }}
                transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                className="p-4 rounded-lg border border-neutral-200 bg-neutral-50/50 space-y-3"
              >
                {hasLiveBranches && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                      GitHub branches
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {githubBranches.map((branch) => {
                        const isSelected = selectedBranches.includes(branch.name);
                        return (
                          <button
                            key={branch.name}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => toggleAllowedBranch(branch.name)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-mono max-w-full min-w-0 [overflow-wrap:anywhere] transition-colors ${
                              isSelected
                                ? "bg-neutral-900 text-white border-neutral-900"
                                : "bg-white text-neutral-700 border-neutral-200 hover:border-neutral-300"
                            }`}
                          >
                            {branch.protected && <Lock className="w-3 h-3 opacity-75 shrink-0" />}
                            <span className="min-w-0 [overflow-wrap:anywhere]">{branch.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {customOnlyBranches.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                      Custom branch tags
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {customOnlyBranches.map((branchName) => (
                        <span
                          key={branchName}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-neutral-900 bg-neutral-900 text-white text-xs font-mono max-w-full min-w-0"
                        >
                          <span className="min-w-0 [overflow-wrap:anywhere]">{branchName}</span>
                          <button
                            type="button"
                            onClick={() => toggleAllowedBranch(branchName)}
                            aria-label={`Remove branch ${branchName}`}
                            className="hover:text-neutral-300 shrink-0 transition-colors"
                          >
                            <X className="w-3 h-3 shrink-0" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    maxLength={120}
                    aria-label="Add custom branch"
                    value={customBranchInput}
                    onChange={(e) => setCustomBranchInput(e.target.value)}
                    onKeyDown={handleCustomBranchKeyDown}
                    placeholder="Add branch manually (e.g. develop)"
                    className="flex-1 min-w-[180px] px-3 py-1.5 text-xs font-mono bg-white border border-neutral-200 rounded-md text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomBranch}
                    disabled={!customBranchInput.trim()}
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 disabled:opacity-40 text-neutral-800 rounded-md inline-flex items-center gap-1 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>

                <div className="min-h-[20px]">
                  {selectedBranches.length === 0 && (
                    <p className="text-xs text-amber-700">
                      Select at least one branch above or add a branch tag manually.
                    </p>
                  )}
                </div>
              </motion.div>
            )}
          </div>

          {/* Allow Fork Builds */}
          <div className="p-4 rounded-lg border border-neutral-200 bg-neutral-50/40 space-y-2">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowForkBuilds}
                onChange={(e) => setAllowForkBuilds(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
              />
              <div className="space-y-1">
                <span className="text-xs font-semibold text-neutral-900 block">
                  Allow PR builds from external forks
                </span>
                <span className="text-xs text-neutral-600 flex items-start gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Security warning: External fork pull requests execute untrusted code inside
                    build containers. Keep disabled unless you review fork diffs before previewing.
                  </span>
                </span>
              </div>
            </label>
          </div>

          {/* GitHub PR Deployment Status & Sticky Comments */}
          <div className="p-4 rounded-lg border border-neutral-200 bg-neutral-50/40 space-y-3">
            <p className="text-xs font-semibold text-neutral-900">
              GitHub PR Status Integration
            </p>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={enableGithubStatusSync}
                onChange={(e) => setEnableGithubStatusSync(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
              />
              <div>
                <span className="text-xs font-medium text-neutral-900 block">
                  Sync GitHub PR deployment statuses &amp; checks
                </span>
                <span className="text-xs text-neutral-500">
                  Report pending, live preview URL, and failure states to GitHub Commit Status and Deployments API.
                </span>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={enableGithubPrComments}
                onChange={(e) => setEnableGithubPrComments(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
              />
              <div>
                <span className="text-xs font-medium text-neutral-900 block">
                  Post auto-updated PR preview comment
                </span>
                <span className="text-xs text-neutral-500">
                  Maintain a single sticky comment per pull request with live preview link and build summary.
                </span>
              </div>
            </label>
          </div>

          <div className="pt-2 border-t border-neutral-100 flex justify-end">
            <button
              type="submit"
              disabled={saving || !project?.id}
              className="px-3.5 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Save className="w-3.5 h-3.5 shrink-0" />
              )}
              Save Branch Settings
            </button>
          </div>

          {(!githubSynced || branchWarning) && (
            <div
              role="status"
              className="flex items-start gap-2.5 p-3 rounded-lg border border-amber-200 bg-amber-50/70 text-xs text-amber-900"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-medium">GitHub branch sync fallback active</p>
                <p className="text-amber-800 [overflow-wrap:anywhere]">{branchWarning}</p>
              </div>
            </div>
          )}
        </form>
      </section>

      {/* Webhook Management Card */}
      <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
              <Webhook className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold tracking-tight text-neutral-950">
                  GitHub Webhook
                </h3>
                {project?.hasWebhook ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-medium">
                    <CheckCircle2 className="w-3 h-3" />
                    Active
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-neutral-200 bg-neutral-100 text-neutral-600 text-[11px] font-medium">
                    Not registered
                  </span>
                )}
              </div>
              <p className="text-xs text-neutral-500 mt-0.5">
                Automatically triggers preview deployments when pull requests open or update.
              </p>
            </div>
          </div>

          {!isProTier && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-mono font-medium">
              PRO / ENTERPRISE
            </span>
          )}
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-neutral-600 leading-relaxed">
            {project?.hasWebhook
              ? "Webhook is currently registered on GitHub. Re-sync to rotate or repair the webhook endpoint."
              : isProTier
                ? "Register a GitHub webhook to enable instant pull request preview builds."
                : "Automatic webhook registration requires a PRO or ENTERPRISE plan."}
          </p>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSyncWebhook}
              disabled={webhookBusy || !project?.id}
              className="px-3 py-1.5 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1.5 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${webhookBusy ? "animate-spin" : ""}`} />
              Sync Webhook
            </button>

            <button
              type="button"
              onClick={handleRemoveWebhook}
              disabled={webhookBusy || !project?.hasWebhook}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-40 disabled:cursor-not-allowed text-neutral-700 rounded-md inline-flex items-center gap-1.5 transition-[transform,background-color,border-color,color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove Webhook
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
