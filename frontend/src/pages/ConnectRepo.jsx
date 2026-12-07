import React, { useEffect, useState } from "react";
import axios from "axios";
import api from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";
import Toast from "../components/Toast.jsx";
import { Github, Search, Loader2, ArrowRight, Layout, ArrowLeft, Lock, Zap, CheckCircle2 } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { formatCount, pluralize } from "../lib/formatters.js";

const TIER_LIMITS = {
  FREE: { projects: 1, allowWebhook: false },
  HOBBY: { projects: 2, allowWebhook: false },
  PRO: { projects: Infinity, allowWebhook: true },
  ENTERPRISE: { projects: Infinity, allowWebhook: true }
};

export default function ConnectRepo() {
  const [repos, setRepos] = useState([]);
  const [existingProjects, setExistingProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [connectingId, setConnectingId] = useState(null);
  const [toast, setToast] = useState(null);
  const { tier: userTier } = useAuth();
  const safeTier = userTier || "FREE";

  const navigate = useNavigate();

  const fetchReposData = React.useCallback((signal) => {
    const token = localStorage.getItem("token");
    if (!token) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);

    // Fetch Repos & Projects using central api client
    Promise.all([
      api.get("/api/repos", { signal }),
      api.get("/api/projects", { signal })
    ]).then(([reposRes, projectsRes]) => {
      setRepos(Array.isArray(reposRes.data) ? reposRes.data : []);
      setExistingProjects(Array.isArray(projectsRes.data) ? projectsRes.data : []);
      setLoading(false);
    }).catch(err => {
      if (!axios.isCancel(err)) {
        console.error(err);
        setLoadError(
          err?.response?.data?.message ||
            err?.response?.data?.error ||
            "Failed to load GitHub repositories."
        );
        setLoading(false);
      }
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchReposData(controller.signal);
    return () => controller.abort();
  }, [fetchReposData]);

  const handleConnect = async (r) => {
    const currentLimits = TIER_LIMITS[safeTier] || TIER_LIMITS.FREE;

    if (existingProjects.length >= currentLimits.projects) {
      setToast({
        message: `Project Limit Reached! The ${safeTier} tier allows only ${formatCount(currentLimits.projects, "0")} connected ${pluralize(currentLimits.projects, "project")}.`,
        type: "warning"
      });
      return;
    }

    setConnectingId(r.fullName);

    try {
      const res = await api.post("/api/connect-repo", {
        repoOwner: r.owner,
        repoName: r.name
      });

      const projectId = res.data.project.id;

      if (currentLimits.allowWebhook) {
        await api.post("/api/create-webhook", { projectId });
      }

      setToast({ message: `${r.name} connected successfully!`, type: "success" });
      setTimeout(() => navigate("/dashboard"), 800);

    } catch (err) {
      console.error(err);
      setToast({
        message: err.response?.data?.error || err.response?.data?.message || "Connection failed. Please try again.",
        type: "error"
      });
    } finally {
      setConnectingId(null);
    }
  };

  const filteredRepos = repos.filter(r => r.fullName.toLowerCase().includes(searchQuery.toLowerCase()));
  const limits = TIER_LIMITS[safeTier] || TIER_LIMITS.FREE;
  const isLimitReached = existingProjects.length >= limits.projects;

  return (
    <div className="h-svh bg-[#fafafa] text-gray-900 font-sans relative overflow-hidden flex flex-col">
      <div className="absolute inset-0 z-0 opacity-[0.4] pointer-events-none" style={{ backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)', backgroundSize: '24px 24px' }}></div>

      <div className="relative z-10 w-full max-w-3xl mx-auto h-full flex flex-col p-6 md:p-12">

        <div className="shrink-0">
            <button onClick={() => navigate('/dashboard')} className="group flex items-center gap-2 text-sm font-medium text-gray-500 hover:text-black transition-colors duration-150 mb-8 pl-1 w-fit active:scale-[0.97]">
              <div className="p-1 bg-white border border-gray-200 rounded-lg group-hover:border-gray-300 shadow-sm transition-colors duration-150"><ArrowLeft size={16} /></div>
              Back to Dashboard
            </button>

            <div className="mb-8 text-center">
              <div className="w-12 h-12 bg-white border border-gray-200 rounded-xl shadow-sm flex items-center justify-center mx-auto mb-4"><Layout className="w-6 h-6 text-black" /></div>
              <h1 className="text-3xl font-bold tracking-tight text-gray-900 mb-2">Import a Repository</h1>
              
              <div className="flex flex-wrap items-center justify-center gap-2 mt-3">
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase border bg-gray-100 text-gray-600 border-gray-200 whitespace-nowrap`}>
                  {safeTier} PLAN
                </span>
                <span className={`text-sm tabular-nums ${isLimitReached ? 'text-red-500 font-semibold' : 'text-gray-500'}`}>
                  {formatCount(existingProjects.length, "0")} / {limits.projects === Infinity ? '∞' : formatCount(limits.projects, "0")} {pluralize(limits.projects === Infinity ? existingProjects.length : limits.projects, "Project")}
                </span>
              </div>
            </div>

            <div className="min-h-[72px] mb-4 flex items-center">
              {isLimitReached ? (
                <div className="w-full p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-amber-100 rounded-full text-amber-600 shrink-0"><Lock size={16} /></div>
                    <div>
                      <p className="text-sm font-semibold text-gray-900">Project Limit Reached</p>
                      <p className="text-xs text-gray-600">Upgrade to PRO to connect more repositories.</p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="w-full px-4 py-3 bg-white/80 border border-gray-200/80 rounded-xl flex items-center justify-between text-xs text-gray-500">
                  <span>Pick a GitHub repository below to enable automatic PR previews.</span>
                  <span className="font-mono tabular-nums text-gray-700">
                    {formatCount(existingProjects.length, "0")} / {limits.projects === Infinity ? "∞" : formatCount(limits.projects, "0")} used
                  </span>
                </div>
              )}
            </div>

            <div className="relative mb-6">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none"><Search className="h-4 w-4 text-gray-400" /></div>
              <input type="text" className="block w-full pl-10 pr-3 py-3 border border-gray-200 rounded-xl leading-5 bg-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-black/5 focus:border-gray-400 sm:text-sm shadow-sm transition-[border-color,box-shadow] duration-150"
                placeholder="Search repositories..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            </div>
        </div>

        <div className="flex-1 min-h-0 bg-white border border-gray-200 rounded-2xl shadow-sm flex flex-col overflow-hidden mb-6">
          {loading ? (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-400"><Loader2 className="w-8 h-8 animate-spin mb-3" /><span className="text-sm font-medium">Fetching repositories...</span></div>
          ) : loadError ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-12 text-center">
              <p className="text-sm font-medium text-red-700 [overflow-wrap:anywhere]">{loadError}</p>
              <button
                type="button"
                onClick={() => fetchReposData()}
                className="px-4 py-1.5 text-xs font-medium bg-white border border-red-200 text-red-700 hover:bg-red-50 rounded-md"
              >
                Retry
              </button>
            </div>
          ) : filteredRepos.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-gray-500 p-12 text-center">
              <p className="min-w-0 [overflow-wrap:anywhere]">
                {searchQuery.trim()
                  ? `No repositories found matching "${searchQuery}"`
                  : "No repositories available."}
              </p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto overscroll-contain custom-scrollbar divide-y divide-gray-100">
              {filteredRepos.map((r) => {
                const isConnecting = connectingId === r.fullName;
                const isAlreadyConnected = existingProjects.some(p => p.repoName === r.name && p.repoOwner === r.owner);
                const isDisabled = isConnecting || (isLimitReached && !isAlreadyConnected);

                return (
                  <div key={r.fullName} className={`group p-4 flex items-center justify-between gap-3 hover:bg-gray-50 transition-colors duration-150 ${isDisabled && !isAlreadyConnected ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
                    <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                      <div className="p-2 bg-gray-100 rounded-lg border border-transparent group-hover:border-gray-200 shrink-0"><Github className="w-5 h-5 text-gray-700" /></div>
                      <div className="flex flex-col min-w-0 flex-1">
                        <span title={r.name} className="font-mono text-sm font-semibold text-gray-900 truncate">{r.name}</span>
                        <span title={r.fullName} className="text-xs text-gray-500 mt-0.5 truncate">{r.fullName}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => !isDisabled && !isAlreadyConnected && handleConnect(r)}
                      disabled={isDisabled || isAlreadyConnected}
                      className={`border flex items-center justify-center gap-2 px-4 py-2 rounded-full text-xs font-semibold shrink-0 whitespace-nowrap transition-[transform,background-color,border-color,color,box-shadow] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97]
                        ${isAlreadyConnected ? 'bg-green-100 text-green-700 border-green-200' :
                          isDisabled ? 'bg-gray-100 text-gray-400 border-gray-200' :
                          'bg-black text-white border-transparent group-hover:bg-gray-800 group-hover:shadow-md'}
                      `}
                    >
                      {isConnecting ? <><Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /><span className="pf-reserve" data-reserve="Importing...">Importing...</span></> :
                       isAlreadyConnected ? <><CheckCircle2 className="w-3.5 h-3.5 shrink-0" /><span className="pf-reserve" data-reserve="Importing...">Connected</span></> :
                       isLimitReached ? <><Lock className="w-3.5 h-3.5 shrink-0" /><span className="pf-reserve" data-reserve="Importing...">Limit</span></> :
                       <><ArrowRight className="w-3.5 h-3.5 opacity-60 shrink-0" /><span className="pf-reserve" data-reserve="Importing...">Import</span></>}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="shrink-0 min-h-[24px] text-center pb-2 flex items-center justify-center gap-2 text-xs text-amber-600">
          {!limits.allowWebhook && (
            <>
              <Zap size={12} className="fill-amber-600 shrink-0" />
              <span>Auto-deployments are disabled on {safeTier} tier.</span>
            </>
          )}
        </div>
      </div>

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      <style>{`.custom-scrollbar::-webkit-scrollbar { width: 6px; } .custom-scrollbar::-webkit-scrollbar-track { background: transparent; } .custom-scrollbar::-webkit-scrollbar-thumb { background-color: #e5e7eb; border-radius: 20px; } .custom-scrollbar::-webkit-scrollbar-thumb:hover { background-color: #d1d5db; }`}</style>
    </div>
  );
}
