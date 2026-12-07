import React, { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  Box,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X
} from "lucide-react";
import api from "../../api.js";
import { SafeTextMorph } from "../ui/text-morph.jsx";

const ENV_KEY_REGEX = /^[A-Z_][A-Z0-9_]{0,63}$/;
const RESERVED_ENV_KEYS = new Set([
  "PATH",
  "PORT",
  "HOST",
  "NODE_OPTIONS",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "DOCKER_HOST",
  "HOME",
  "PWD",
  "SHLVL"
]);
const SECRET_MASK_FALLBACK = "\u2022".repeat(8);

function sortEnvVars(list) {
  return list.slice().sort((a, b) => {
    const ka = String(a?.key || "");
    const kb = String(b?.key || "");
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

export default function ProjectEnvVarsSection({ projectId, showToast }) {
  const [envVars, setEnvVars] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const shouldReduceMotion = useReducedMotion();

  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [newEnvironment, setNewEnvironment] = useState("ALL");
  const [newIsSecret, setNewIsSecret] = useState(true);
  const [newExposeAtBuild, setNewExposeAtBuild] = useState(false);
  const [showNewValue, setShowNewValue] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [revealedValues, setRevealedValues] = useState({});
  const [revealingId, setRevealingId] = useState(null);

  const [editingId, setEditingId] = useState(null);
  const [editValue, setEditValue] = useState("");
  const [editIsSecret, setEditIsSecret] = useState(true);
  const [editExposeAtBuild, setEditExposeAtBuild] = useState(false);
  const [savingEditId, setSavingEditId] = useState(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const handleCopyEnvValue = async (envId, val) => {
    if (!val) return;
    try {
      await navigator.clipboard?.writeText(val);
      setCopiedId(envId);
      setTimeout(() => setCopiedId((prev) => (prev === envId ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const loadEnvVars = useCallback(async () => {
    if (!projectId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/api/projects/${projectId}/env`);
      const list = Array.isArray(res.data?.envVars) ? res.data.envVars : [];
      setEnvVars(sortEnvVars(list));
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to load environment variables."
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setRevealedValues({});
    setEditingId(null);
    setConfirmDeleteId(null);
    loadEnvVars();
  }, [loadEnvVars]);

  const normalizedKey = newKey.trim().toUpperCase();
  const isReservedKey = Boolean(normalizedKey) && RESERVED_ENV_KEYS.has(normalizedKey);
  const hasInvalidKeyFormat = Boolean(normalizedKey) && !ENV_KEY_REGEX.test(normalizedKey);

  const handleUpsert = async (e) => {
    e.preventDefault();
    if (!projectId || submitting) return;

    if (!ENV_KEY_REGEX.test(normalizedKey)) {
      showToast?.(
        "Key must match ^[A-Z_][A-Z0-9_]{0,63}$ (uppercase letters, numbers, underscores).",
        "warning"
      );
      return;
    }

    if (RESERVED_ENV_KEYS.has(normalizedKey)) {
      showToast?.(
        `Key '${normalizedKey}' is reserved for container runtime stability.`,
        "warning"
      );
      return;
    }

    if (!newValue) {
      showToast?.("Environment variable value is required.", "warning");
      return;
    }

    setSubmitting(true);
    try {
      const trimmedEnv = newEnvironment.trim();
      const payload = {
        key: normalizedKey,
        value: newValue,
        isSecret: newIsSecret,
        exposeAtBuild: newExposeAtBuild,
        ...(trimmedEnv && trimmedEnv.toUpperCase() !== "ALL"
          ? { environment: trimmedEnv.toLowerCase() }
          : {})
      };
      const res = await api.post(`/api/projects/${projectId}/env`, payload);
      setNewEnvironment("ALL");

      const saved = res.data?.envVar;
      if (saved) {
        setEnvVars((prev) => {
          const filtered = prev.filter((item) => item.id !== saved.id && item.key !== saved.key);
          return sortEnvVars([...filtered, saved]);
        });
        setRevealedValues((prev) => {
          if (!(saved.id in prev)) return prev;
          const next = { ...prev };
          delete next[saved.id];
          return next;
        });
      }

      setNewKey("");
      setNewValue("");
      setNewIsSecret(true);
      setNewExposeAtBuild(false);
      setShowNewValue(false);

      showToast?.(
        res.data?.created ? `Added ${normalizedKey}.` : `Updated ${normalizedKey}.`,
        "success"
      );
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to save environment variable.",
        "error"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleReveal = async (env) => {
    if (!projectId || !env?.id || revealingId === env.id) return;

    if (Object.prototype.hasOwnProperty.call(revealedValues, env.id)) {
      setRevealedValues((prev) => {
        const next = { ...prev };
        delete next[env.id];
        return next;
      });
      return;
    }

    setRevealingId(env.id);
    try {
      const res = await api.post(`/api/projects/${projectId}/env/${env.id}/reveal`, {});
      setRevealedValues((prev) => ({
        ...prev,
        [env.id]: res.data?.value ?? ""
      }));
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to reveal secret value.",
        "error"
      );
    } finally {
      setRevealingId(null);
    }
  };

  const startEdit = (env) => {
    setConfirmDeleteId(null);
    setEditingId(env.id);
    setEditValue("");
    setEditIsSecret(Boolean(env.isSecret));
    setEditExposeAtBuild(Boolean(env.exposeAtBuild));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditValue("");
  };

  const handleSaveEdit = async (env) => {
    if (!projectId || !env?.id || savingEditId === env.id) return;

    const payload = {
      isSecret: editIsSecret,
      exposeAtBuild: editExposeAtBuild
    };
    if (editValue.length > 0) {
      payload.value = editValue;
    }

    setSavingEditId(env.id);
    try {
      const res = await api.patch(`/api/projects/${projectId}/env/${env.id}`, payload);
      const updated = res.data?.envVar;
      if (updated) {
        setEnvVars((prev) =>
          sortEnvVars(prev.map((item) => (item.id === updated.id ? updated : item)))
        );
        if (editValue.length > 0 || updated.isSecret) {
          setRevealedValues((prev) => {
            if (!(updated.id in prev)) return prev;
            const next = { ...prev };
            delete next[updated.id];
            return next;
          });
        }
      }
      setEditingId(null);
      setEditValue("");
      showToast?.(`Updated ${env.key}.`, "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to update environment variable.",
        "error"
      );
    } finally {
      setSavingEditId(null);
    }
  };

  const handleDelete = async (env) => {
    if (!projectId || !env?.id || deletingId === env.id) return;

    setDeletingId(env.id);
    try {
      await api.delete(`/api/projects/${projectId}/env/${env.id}`);
      setEnvVars((prev) => prev.filter((item) => item.id !== env.id));
      setRevealedValues((prev) => {
        if (!(env.id in prev)) return prev;
        const next = { ...prev };
        delete next[env.id];
        return next;
      });
      if (editingId === env.id) setEditingId(null);
      setConfirmDeleteId(null);
      showToast?.(`Deleted ${env.key}.`, "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to delete environment variable.",
        "error"
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
                Environment Variables
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-neutral-200 bg-white text-[11px] font-mono text-neutral-600 tabular-nums">
                <SafeTextMorph numbers>{String(envVars.length)}</SafeTextMorph>
              </span>
            </div>
            <p className="text-xs text-neutral-500 mt-0.5">
              Encrypted AES-256-GCM secrets and build-time variables injected into preview containers.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadEnvVars}
          disabled={loading}
          className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 disabled:opacity-50 text-neutral-700 rounded-md inline-flex items-center gap-1.5 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Inline Upsert Form */}
      <form onSubmit={handleUpsert} className="p-5 border-b border-neutral-200 bg-neutral-50/30 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label htmlFor="env-var-key" className="block text-xs font-medium text-neutral-700">
              Key
            </label>
            <input
              id="env-var-key"
              type="text"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value.toUpperCase())}
              placeholder="API_SECRET_KEY"
              autoComplete="off"
              className="w-full px-3 py-2 text-xs sm:text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            />
            <p className="text-[11px] font-mono text-neutral-500">
              Pattern: ^[A-Z_][A-Z0-9_]&#123;0,63&#125;$
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="env-var-value" className="block text-xs font-medium text-neutral-700">
              Value
            </label>
            <div className="relative">
              <input
                id="env-var-value"
                type={newIsSecret && !showNewValue ? "password" : "text"}
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="Enter variable value"
                autoComplete="new-password"
                className="w-full pl-3 pr-9 py-2 text-xs sm:text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
              />
              {newIsSecret && (
                <button
                  type="button"
                  onClick={() => setShowNewValue((v) => !v)}
                  aria-label={showNewValue ? "Hide input value" : "Show input value"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-700 rounded transition-colors"
                >
                  {showNewValue ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="env-var-environment" className="block text-xs font-medium text-neutral-700">
              Environment scope
            </label>
            <input
              id="env-var-environment"
              aria-label="Environment scope"
              type="text"
              value={newEnvironment}
              onChange={(e) => setNewEnvironment(e.target.value)}
              placeholder="ALL"
              className="w-full px-3 py-2 text-xs sm:text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            />
            <p className="text-[11px] font-mono text-neutral-500">
              ALL or environment profile name
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-5">
            <label className="inline-flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
              <input
                type="checkbox"
                checked={newIsSecret}
                onChange={(e) => setNewIsSecret(e.target.checked)}
                className="h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
              />
              <span>Keep secret</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
              <input
                type="checkbox"
                checked={newExposeAtBuild}
                onChange={(e) => setNewExposeAtBuild(e.target.checked)}
                className="h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
              />
              <span>Expose during Docker build</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting || !projectId}
            className="px-3.5 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Plus className="w-3.5 h-3.5 shrink-0" />
            )}
            Save Variable
          </button>
        </div>

        {(isReservedKey || hasInvalidKeyFormat) && (
          <div className="flex items-start gap-2 p-2.5 rounded-lg border border-amber-200 bg-amber-50/70 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              {isReservedKey
                ? `Key '${normalizedKey}' is reserved (e.g. PORT, PATH, HOST, NODE_OPTIONS) and cannot be overridden.`
                : "Key must start with A-Z or _ and contain only A-Z, 0-9, or _ (max 64 chars)."}
            </span>
          </div>
        )}
      </form>

      {/* Variables List */}
      {loading ? (
        <div className="divide-y divide-neutral-100" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="px-5 py-4 flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-36 bg-neutral-200 rounded animate-pulse" />
                <div className="h-3.5 w-48 bg-neutral-100 rounded animate-pulse" />
              </div>
              <div className="flex gap-2">
                <div className="h-7 w-16 bg-neutral-100 rounded animate-pulse" />
                <div className="h-7 w-16 bg-neutral-100 rounded animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="p-8 text-center">
          <div className="max-w-md mx-auto p-5 border border-red-200 bg-red-50/60 rounded-xl space-y-3">
            <AlertCircle className="w-5 h-5 text-red-600 mx-auto" />
            <div>
              <p className="text-sm font-medium text-red-900">Unable to load variables</p>
              <p className="text-xs text-red-700 mt-1">{error}</p>
            </div>
            <button
              type="button"
              onClick={loadEnvVars}
              className="px-3.5 py-1.5 text-xs font-medium bg-white border border-red-200 text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        </div>
      ) : envVars.length === 0 ? (
        <div className="p-10 text-center space-y-2">
          <KeyRound className="w-5 h-5 text-neutral-300 mx-auto" />
          <p className="text-sm font-medium text-neutral-800">No environment variables configured</p>
          <p className="text-xs text-neutral-500 max-w-md mx-auto">
            Add runtime secrets or Docker build arguments above to inject them cleanly into preview deployments.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-neutral-100">
          {envVars.map((env) => {
            const isRevealed = Object.prototype.hasOwnProperty.call(revealedValues, env.id);
            const isEditing = editingId === env.id;
            const isConfirmingDelete = confirmDeleteId === env.id;

            const displayValue = env.isSecret
              ? isRevealed
                ? revealedValues[env.id]
                : env.maskedValue || SECRET_MASK_FALLBACK
              : env.value ?? "";

            return (
              <div key={env.id} className="px-5 py-4 hover:bg-neutral-50/60 transition-colors space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="text-xs sm:text-sm font-mono font-semibold text-neutral-950 min-w-0 [overflow-wrap:anywhere]">
                        {env.key}
                      </span>

                      {env.isSecret && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-neutral-200 bg-neutral-100 text-neutral-700 text-[10px] font-medium shrink-0 whitespace-nowrap">
                          <Lock className="w-2.5 h-2.5 shrink-0" />
                          Secret
                        </span>
                      )}

                      {env.exposeAtBuild && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-sky-200 bg-sky-50 text-sky-700 text-[10px] font-medium shrink-0 whitespace-nowrap">
                          <Box className="w-2.5 h-2.5 shrink-0" />
                          Build arg
                        </span>
                      )}

                      {env.environment && env.environment !== "ALL" && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-indigo-200 bg-indigo-50 text-indigo-700 text-[10px] font-mono font-medium shrink-0 max-w-full truncate">
                          env:{env.environment}
                        </span>
                      )}
                    </div>

                    <div className="text-xs font-mono text-neutral-600 [overflow-wrap:anywhere]">
                      {displayValue}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {env.isSecret && (
                      <button
                        type="button"
                        onClick={() => handleToggleReveal(env)}
                        disabled={revealingId === env.id}
                        aria-label={isRevealed ? `Hide ${env.key}` : `Reveal ${env.key}`}
                        className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 disabled:opacity-50 text-neutral-700 rounded-md inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                      >
                        {revealingId === env.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : isRevealed ? (
                          <EyeOff className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="pf-reserve" data-reserve="Reveal">
                          <SafeTextMorph>{isRevealed ? "Hide" : "Reveal"}</SafeTextMorph>
                        </span>
                      </button>
                    )}

                    <div className="w-[34px] flex justify-center shrink-0">
                      {(!env.isSecret || isRevealed) && displayValue && (
                        <button
                          type="button"
                          onClick={() => handleCopyEnvValue(env.id, displayValue)}
                          aria-label={`Copy ${env.key}`}
                          className="px-2 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-600 hover:text-neutral-950 rounded-md inline-flex items-center gap-1 transition-colors"
                          title="Copy value"
                        >
                          {copiedId === env.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => (isEditing ? cancelEdit() : startEdit(env))}
                      aria-label={`Edit ${env.key}`}
                      className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-md inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5 shrink-0" />
                      Edit
                    </button>

                    {isConfirmingDelete ? (
                      <div className="inline-flex flex-wrap items-center gap-1 bg-red-50 border border-red-200 rounded-md px-1.5 py-1">
                        <span className="text-[11px] font-medium text-red-800 px-1">Delete?</span>
                        <button
                          type="button"
                          onClick={() => handleDelete(env)}
                          disabled={deletingId === env.id}
                          aria-label={`Confirm delete ${env.key}`}
                          className="px-2 py-0.5 text-[11px] font-medium bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded whitespace-nowrap transition-colors"
                        >
                          <span className="pf-reserve" data-reserve="Deleting...">
                            {deletingId === env.id ? "Deleting..." : "Confirm"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={deletingId === env.id}
                          aria-label={`Cancel delete ${env.key}`}
                          className="px-2 py-0.5 text-[11px] font-medium text-neutral-700 hover:bg-white rounded whitespace-nowrap transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setConfirmDeleteId(env.id);
                        }}
                        aria-label={`Delete ${env.key}`}
                        className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-red-200 hover:bg-red-50 hover:text-red-700 text-neutral-600 rounded-md inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <motion.div
                    initial={
                      shouldReduceMotion
                        ? { opacity: 0 }
                        : { opacity: 0, transform: "translateY(-4px)" }
                    }
                    animate={{ opacity: 1, transform: "translateY(0px)" }}
                    transition={{
                      duration: shouldReduceMotion ? 0.1 : 0.16,
                      ease: [0.23, 1, 0.32, 1]
                    }}
                    className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50 space-y-3"
                  >
                    <div className="space-y-1">
                      <label
                        htmlFor={`edit-env-${env.id}`}
                        className="block text-xs font-medium text-neutral-700"
                      >
                        New Value (leave blank to keep existing)
                      </label>
                      <input
                        id={`edit-env-${env.id}`}
                        type={editIsSecret ? "password" : "text"}
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        placeholder="Enter new value"
                        autoComplete="new-password"
                        className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-neutral-200 rounded-md text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="inline-flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editIsSecret}
                            onChange={(e) => setEditIsSecret(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                          />
                          <span>Keep secret</span>
                        </label>

                        <label className="inline-flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editExposeAtBuild}
                            onChange={(e) => setEditExposeAtBuild(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                          />
                          <span>Expose during Docker build</span>
                        </label>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="px-2.5 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-200/70 rounded-md inline-flex items-center gap-1 transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(env)}
                          disabled={savingEditId === env.id}
                          className="px-3 py-1 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1 transition-colors"
                        >
                          {savingEditId === env.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          Save
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
