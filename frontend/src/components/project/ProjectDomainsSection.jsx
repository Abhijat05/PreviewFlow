import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2
} from "lucide-react";
import api from "../../api.js";
import { SafeTextMorph } from "../ui/text-morph.jsx";

const DOMAIN_STATUS_STYLES = {
  VERIFIED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  FAILED: "bg-red-50 text-red-700 border-red-200"
};

export default function ProjectDomainsSection({
  projectId,
  previews = [],
  currentUserRole = "OWNER",
  showToast
}) {
  const [domains, setDomains] = useState([]);
  const [aliases, setAliases] = useState([]);
  const [loading, setLoading] = useState(true);
  const shouldReduceMotion = useReducedMotion();

  const [newDomain, setNewDomain] = useState("");
  const [newDomainPreviewId, setNewDomainPreviewId] = useState("");
  const [addingDomain, setAddingDomain] = useState(false);

  const [newSlug, setNewSlug] = useState("");
  const [newAliasBranch, setNewAliasBranch] = useState("");
  const [newAliasPreviewId, setNewAliasPreviewId] = useState("");
  const [addingAlias, setAddingAlias] = useState(false);

  const [busyId, setBusyId] = useState(null);
  const [copiedRecord, setCopiedRecord] = useState(null);
  const showToastRef = useRef(showToast);

  const handleCopyDnsValue = async (key, value) => {
    if (!value) return;
    try {
      await navigator.clipboard?.writeText(value);
      setCopiedRecord(key);
      setTimeout(() => setCopiedRecord((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  const loadDomainsAndAliases = useCallback(async () => {
    if (!projectId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [domainsRes, aliasesRes] = await Promise.all([
        api.get(`/api/projects/${projectId}/domains`),
        api.get(`/api/projects/${projectId}/aliases`)
      ]);
      setDomains(Array.isArray(domainsRes.data?.domains) ? domainsRes.data.domains : []);
      setAliases(Array.isArray(aliasesRes.data?.aliases) ? aliasesRes.data.aliases : []);
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to load custom domains and aliases.",
        "error"
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadDomainsAndAliases();
  }, [loadDomainsAndAliases]);

  const canManageDomains = currentUserRole === "OWNER" || currentUserRole === "ADMIN";
  const canManageAliases =
    currentUserRole === "OWNER" || currentUserRole === "ADMIN" || currentUserRole === "DEVELOPER";

  const handleAddDomain = async (e) => {
    e.preventDefault();
    const clean = newDomain.trim().toLowerCase();
    if (!projectId || !clean || !canManageDomains || addingDomain) return;

    setAddingDomain(true);
    try {
      const res = await api.post(`/api/projects/${projectId}/domains`, {
        domain: clean,
        targetPreviewId: newDomainPreviewId
      });
      if (res.data?.domain) {
        setDomains((prev) => [res.data.domain, ...prev]);
      }
      setNewDomain("");
      setNewDomainPreviewId("");
      showToastRef.current?.("Custom domain added. Configure DNS records to verify.", "success");
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to add custom domain.",
        "error"
      );
    } finally {
      setAddingDomain(false);
    }
  };

  const handleVerifyDomain = async (domainId) => {
    if (!projectId || !domainId || busyId) return;
    setBusyId(domainId);
    try {
      const res = await api.post(`/api/projects/${projectId}/domains/${domainId}/verify`);
      const updated = res.data?.domain;
      if (updated) {
        setDomains((prev) => prev.map((d) => (d.id === domainId ? updated : d)));
      }
      if (res.data?.verified) {
        showToastRef.current?.("Domain DNS verified and active.", "success");
      } else {
        showToastRef.current?.(
          updated?.errorMessage || "DNS verification records not found yet.",
          "error"
        );
      }
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "DNS verification check failed.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDomainPreviewChange = async (domainId, targetPreviewId) => {
    if (!projectId || !domainId || busyId) return;
    setBusyId(domainId);
    try {
      const res = await api.patch(`/api/projects/${projectId}/domains/${domainId}`, {
        targetPreviewId
      });
      if (res.data?.domain) {
        setDomains((prev) => prev.map((d) => (d.id === domainId ? res.data.domain : d)));
      }
      showToastRef.current?.("Domain preview target updated.", "success");
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message || "Failed to update domain target.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteDomain = async (domainId) => {
    if (!projectId || !domainId || busyId) return;
    setBusyId(domainId);
    try {
      await api.delete(`/api/projects/${projectId}/domains/${domainId}`);
      setDomains((prev) => prev.filter((d) => d.id !== domainId));
      showToastRef.current?.("Custom domain removed.", "success");
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message || "Failed to remove domain.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAlias = async (e) => {
    e.preventDefault();
    const clean = newSlug.trim().toLowerCase();
    if (!projectId || !clean || !canManageAliases || addingAlias) return;

    setAddingAlias(true);
    try {
      const res = await api.post(`/api/projects/${projectId}/aliases`, {
        slug: clean,
        targetPreviewId: newAliasPreviewId,
        branch: newAliasBranch.trim()
      });
      if (res.data?.alias) {
        setAliases((prev) => [res.data.alias, ...prev]);
      }
      setNewSlug("");
      setNewAliasBranch("");
      setNewAliasPreviewId("");
      showToastRef.current?.("Deployment alias created.", "success");
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to create deployment alias.",
        "error"
      );
    } finally {
      setAddingAlias(false);
    }
  };

  const handlePromoteAlias = async (aliasId, targetPreviewId) => {
    if (!projectId || !aliasId || busyId) return;
    setBusyId(aliasId);
    try {
      const res = await api.patch(`/api/projects/${projectId}/aliases/${aliasId}`, {
        targetPreviewId
      });
      if (res.data?.alias) {
        setAliases((prev) => prev.map((a) => (a.id === aliasId ? res.data.alias : a)));
      }
      showToastRef.current?.("Alias target promoted.", "success");
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message || "Failed to promote alias.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAlias = async (aliasId) => {
    if (!projectId || !aliasId || busyId) return;
    setBusyId(aliasId);
    try {
      await api.delete(`/api/projects/${projectId}/aliases/${aliasId}`);
      setAliases((prev) => prev.filter((a) => a.id !== aliasId));
      showToastRef.current?.("Deployment alias deleted.", "success");
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message || "Failed to delete alias.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Custom Domains Card */}
      <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
                  Custom Domains
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-neutral-200 bg-white text-[11px] font-mono text-neutral-600 tabular-nums">
                  <SafeTextMorph numbers>{String(domains.length)}</SafeTextMorph>
                </span>
              </div>
              <p className="text-xs text-neutral-500 mt-0.5">
                Map custom hostnames to live preview containers with DNS TXT + CNAME verification.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadDomainsAndAliases}
            disabled={loading}
            className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 disabled:opacity-50 text-neutral-700 rounded-md inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {canManageDomains && (
          <form onSubmit={handleAddDomain} className="p-5 border-b border-neutral-200 bg-neutral-50/30">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1 space-y-1">
                <label htmlFor="custom-domain-input" className="sr-only">
                  Custom domain
                </label>
                <input
                  id="custom-domain-input"
                  aria-label="Custom domain"
                  type="text"
                  maxLength={253}
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  placeholder="preview.example.com"
                  className="w-full px-3 py-2 text-xs sm:text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
                />
              </div>
              <select
                aria-label="Target preview"
                value={newDomainPreviewId}
                onChange={(e) => setNewDomainPreviewId(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-neutral-200 rounded-lg text-neutral-800 max-w-full min-w-0 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              >
                <option value="">Latest active preview</option>
                {previews.map((p) => (
                  <option key={p.id} value={p.id}>
                    PR #{p.prNumber} ({p.status})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={addingDomain || !newDomain.trim()}
                className="px-3.5 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] shrink-0"
              >
                {addingDomain ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Add Domain
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="divide-y divide-neutral-100" aria-busy="true">
            {[1, 2].map((i) => (
              <div key={i} className="p-5 flex items-center justify-between gap-4">
                <div className="h-4 w-48 bg-neutral-200/70 rounded animate-pulse" />
                <div className="h-8 w-36 bg-neutral-100 rounded-md animate-pulse" />
              </div>
            ))}
          </div>
        ) : domains.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Globe className="w-5 h-5 text-neutral-300 mx-auto" />
            <p className="text-sm font-medium text-neutral-800">No custom domains connected</p>
            <p className="text-xs text-neutral-500">
              Add a hostname above to point a domain directly to a PR preview.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100">
            {domains.map((dom, idx) => (
              <motion.div
                key={dom.id}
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
                className="p-5 space-y-3 hover:bg-neutral-50/50 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      title={dom.domain}
                      className="text-sm font-mono font-semibold text-neutral-950 truncate"
                    >
                      {dom.domain}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold uppercase tracking-wider shrink-0 whitespace-nowrap ${
                        DOMAIN_STATUS_STYLES[dom.status] || DOMAIN_STATUS_STYLES.PENDING
                      }`}
                    >
                      {dom.status === "VERIFIED" && <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />}
                      {dom.status}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 max-w-full">
                    <select
                      aria-label={`Target preview for ${dom.domain}`}
                      value={dom.targetPreviewId || ""}
                      disabled={!canManageDomains || busyId === dom.id}
                      onChange={(e) => handleDomainPreviewChange(dom.id, e.target.value)}
                      className="px-2.5 py-1.5 text-xs bg-white border border-neutral-200 rounded-md text-neutral-800 max-w-full min-w-0 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
                    >
                      <option value="">Latest active preview</option>
                      {previews.map((p) => (
                        <option key={p.id} value={p.id}>
                          PR #{p.prNumber} ({p.status})
                        </option>
                      ))}
                    </select>

                    {canManageDomains && dom.status !== "VERIFIED" && (
                      <button
                        type="button"
                        onClick={() => handleVerifyDomain(dom.id)}
                        disabled={busyId === dom.id}
                        className="px-2.5 py-1.5 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-md inline-flex items-center gap-1 transition-colors"
                      >
                        {busyId === dom.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        )}
                        Verify DNS
                      </button>
                    )}

                    {canManageDomains && (
                      <button
                        type="button"
                        aria-label={`Remove domain ${dom.domain}`}
                        onClick={() => handleDeleteDomain(dom.id)}
                        disabled={busyId === dom.id}
                        className="p-1.5 text-neutral-400 hover:text-red-600 hover:bg-red-50 border border-transparent hover:border-red-100 rounded-md transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {dom.setup && dom.status !== "VERIFIED" && (
                  <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200 text-xs space-y-1.5 font-mono text-neutral-700">
                    <div className="flex items-center justify-between gap-2">
                      <div
                        title={`${dom.setup.txtRecordName} → ${dom.setup.txtRecordValue}`}
                        className="min-w-0 truncate"
                      >
                        <span className="font-semibold text-neutral-900">TXT:</span>{" "}
                        {dom.setup.txtRecordName} <span className="text-neutral-400">→</span>{" "}
                        <span className="text-neutral-950">{dom.setup.txtRecordValue}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyDnsValue(`txt-${dom.id}`, dom.setup.txtRecordValue)}
                        className="p-1 text-neutral-400 hover:text-neutral-900 rounded transition-colors shrink-0"
                        title="Copy TXT value"
                      >
                        {copiedRecord === `txt-${dom.id}` ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div
                        title={`${dom.setup.cnameRecordName} → ${dom.setup.cnameRecordValue}`}
                        className="min-w-0 truncate"
                      >
                        <span className="font-semibold text-neutral-900">CNAME:</span>{" "}
                        {dom.setup.cnameRecordName} <span className="text-neutral-400">→</span>{" "}
                        <span className="text-neutral-950">{dom.setup.cnameRecordValue}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyDnsValue(`cname-${dom.id}`, dom.setup.cnameRecordValue)}
                        className="p-1 text-neutral-400 hover:text-neutral-900 rounded transition-colors shrink-0"
                        title="Copy CNAME value"
                      >
                        {copiedRecord === `cname-${dom.id}` ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                    {dom.errorMessage && (
                      <p className="font-sans text-red-700 text-[11px]">{dom.errorMessage}</p>
                    )}
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        )}
      </section>

      {/* Deployment Aliases Card */}
      <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
              <Link2 className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
                  Deployment Aliases
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-neutral-200 bg-white text-[11px] font-mono text-neutral-600 tabular-nums">
                  <SafeTextMorph numbers>{String(aliases.length)}</SafeTextMorph>
                </span>
              </div>
              <p className="text-xs text-neutral-500 mt-0.5">
                Stable preview URLs you can point or promote cleanly across PR builds.
              </p>
            </div>
          </div>
        </div>

        {canManageAliases && (
          <form onSubmit={handleCreateAlias} className="p-5 border-b border-neutral-200 bg-neutral-50/30">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                aria-label="Alias slug"
                type="text"
                maxLength={48}
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                placeholder="staging"
                className="px-3 py-2 text-xs sm:text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
              <input
                aria-label="Tracked branch"
                type="text"
                maxLength={120}
                value={newAliasBranch}
                onChange={(e) => setNewAliasBranch(e.target.value)}
                placeholder="Optional branch (e.g. main)"
                className="px-3 py-2 text-xs sm:text-sm font-mono bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
              <select
                aria-label="Alias target preview"
                value={newAliasPreviewId}
                onChange={(e) => setNewAliasPreviewId(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-neutral-200 rounded-lg text-neutral-800 max-w-full min-w-0 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              >
                <option value="">Auto-resolve preview</option>
                {previews.map((p) => (
                  <option key={p.id} value={p.id}>
                    PR #{p.prNumber} ({p.status})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={addingAlias || !newSlug.trim()}
                className="px-3.5 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-50 text-white rounded-lg inline-flex items-center justify-center gap-1.5 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]"
              >
                {addingAlias ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Create Alias
              </button>
            </div>
          </form>
        )}

        {aliases.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Link2 className="w-5 h-5 text-neutral-300 mx-auto" />
            <p className="text-sm font-medium text-neutral-800">No deployment aliases yet</p>
            <p className="text-xs text-neutral-500">
              Create a persistent alias slug to promote PR previews without changing URLs.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100">
            {aliases.map((alias) => (
              <div
                key={alias.id}
                className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 hover:bg-neutral-50/50 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-neutral-100 border border-neutral-200 font-mono text-xs font-semibold text-neutral-900 max-w-full [overflow-wrap:anywhere]">
                      {alias.slug}
                    </span>
                    {alias.branch && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 font-mono text-[10px] text-indigo-700 max-w-full [overflow-wrap:anywhere]">
                        branch:{alias.branch}
                      </span>
                    )}
                  </div>
                  {alias.url && (
                    <a
                      href={alias.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-mono text-neutral-600 hover:text-neutral-950 max-w-full min-w-0 [overflow-wrap:anywhere]"
                    >
                      <span className="min-w-0 [overflow-wrap:anywhere]">{alias.url}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 max-w-full">
                  <select
                    aria-label={`Promote preview for ${alias.slug}`}
                    value={alias.targetPreviewId || ""}
                    disabled={!canManageAliases || busyId === alias.id}
                    onChange={(e) => handlePromoteAlias(alias.id, e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-white border border-neutral-200 rounded-md text-neutral-800 max-w-full min-w-0"
                  >
                    <option value="">Unassigned</option>
                    {previews.map((p) => (
                      <option key={p.id} value={p.id}>
                        PR #{p.prNumber} ({p.status})
                      </option>
                    ))}
                  </select>

                  {canManageAliases && (
                    <button
                      type="button"
                      aria-label={`Delete alias ${alias.slug}`}
                      onClick={() => handleDeleteAlias(alias.id)}
                      disabled={busyId === alias.id}
                      className="p-1.5 text-neutral-400 hover:text-red-600 hover:bg-red-50 border border-transparent hover:border-red-100 rounded-md transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
