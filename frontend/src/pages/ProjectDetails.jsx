import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  ExternalLink,
  GitBranch,
  Globe,
  History,
  KeyRound,
  Layers,
  RefreshCw,
  Settings,
  Users,
  Webhook
} from "lucide-react";
import api from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";
import Logs from "./Logs.jsx";
import Toast from "../components/Toast.jsx";
import NotificationCenter from "../components/notifications/NotificationCenter.jsx";
import FrameworkBadge from "../components/dashboard/FrameworkBadge.jsx";
import { SafeTextMorph } from "../components/ui/text-morph.jsx";
import ProjectBuildHistory from "../components/project/ProjectBuildHistory.jsx";
import ProjectGeneralSection from "../components/project/ProjectGeneralSection.jsx";
import ProjectBuildSettingsSection from "../components/project/ProjectBuildSettingsSection.jsx";
import ProjectGitHubSection from "../components/project/ProjectGitHubSection.jsx";
import ProjectEnvVarsSection from "../components/project/ProjectEnvVarsSection.jsx";
import ProjectTeamSection from "../components/project/ProjectTeamSection.jsx";
import ProjectDomainsSection from "../components/project/ProjectDomainsSection.jsx";
import ProjectEnvironmentsSection from "../components/project/ProjectEnvironmentsSection.jsx";
import ProjectDangerZone from "../components/project/ProjectDangerZone.jsx";

function ProjectWorkspaceSkeleton() {
  return (
    <div className="min-h-svh bg-[#fafafa] text-neutral-900 font-sans" aria-busy="true">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 md:px-10 py-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="h-8 w-28 bg-neutral-200 rounded-lg animate-pulse" />
              <div className="h-6 w-48 bg-neutral-200 rounded animate-pulse" />
            </div>
            <div className="h-9 w-72 bg-neutral-100 rounded-lg animate-pulse" />
          </div>
          <div className="flex items-center gap-3 pt-2 border-t border-neutral-100">
            <div className="h-5 w-20 bg-neutral-200 rounded animate-pulse" />
            <div className="h-5 w-28 bg-neutral-100 rounded animate-pulse" />
          </div>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-6 md:px-10 py-8 space-y-6">
        <div className="bg-white border border-neutral-200 rounded-xl shadow-xs p-6 space-y-4">
          <div className="h-5 w-40 bg-neutral-200 rounded animate-pulse" />
          <div className="h-10 w-full bg-neutral-100 rounded-lg animate-pulse" />
          <div className="h-44 w-full bg-neutral-100 rounded-lg animate-pulse" />
        </div>
      </main>
    </div>
  );
}

export default function ProjectDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { tier: userTier } = useAuth();

  const tabParam = searchParams.get("tab");
  const activeTab =
    tabParam === "settings"
      ? "settings"
      : tabParam === "team"
        ? "team"
        : tabParam === "domains"
          ? "domains"
          : tabParam === "environments"
            ? "environments"
            : "builds";

  const [project, setProject] = useState(null);
  const [previews, setPreviews] = useState([]);
  const [envVarCount, setEnvVarCount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeLogId, setActiveLogId] = useState(null);
  const [toast, setToast] = useState(null);

  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const showToast = useCallback((message, type = "info") => {
    setToast({ message, type });
  }, []);

  const fetchProject = useCallback(async () => {
    if (!id) {
      setLoading(false);
      setError("Project ID is missing.");
      return;
    }

    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);

    try {
      const res = await api.get(`/api/projects/${id}`);
      if (!mountedRef.current || seq !== requestSeqRef.current) return;

      const data = res.data || {};
      if (!data.project) {
        setProject(null);
        setPreviews([]);
        setEnvVarCount(null);
        setError("Project could not be found.");
        return;
      }

      setProject(data.project);
      setPreviews(Array.isArray(data.previews) ? data.previews : []);
      setEnvVarCount(typeof data.envVarCount === "number" ? data.envVarCount : null);
    } catch (err) {
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      setError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          err?.message ||
          "Unable to load project details."
      );
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [id]);

  useEffect(() => {
    setActiveLogId(null);
    fetchProject();
  }, [fetchProject]);

  useEffect(() => {
    if (!activeLogId) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setActiveLogId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeLogId]);

  const handleTabChange = useCallback(
    (tab) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", tab);
        return next;
      });
    },
    [setSearchParams]
  );

  const handleProjectUpdated = useCallback((updatedProject) => {
    if (!updatedProject) return;
    setProject((prev) => ({ ...(prev || {}), ...updatedProject }));
  }, []);

  const handleProjectDeleted = useCallback(() => {
    navigate("/dashboard", { replace: true });
  }, [navigate]);

  if (loading && !project) {
    return <ProjectWorkspaceSkeleton />;
  }

  if (error && !project) {
    return (
      <div className="min-h-svh bg-[#fafafa] text-neutral-900 font-sans">
        <header className="bg-white border-b border-neutral-200">
          <div className="max-w-6xl mx-auto px-6 md:px-10 py-4">
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Dashboard
            </button>
          </div>
        </header>

        <main className="max-w-6xl mx-auto px-6 md:px-10 py-14">
          <div
            role="alert"
            className="bg-white border border-red-200 rounded-xl p-10 text-center max-w-xl mx-auto shadow-sm space-y-4"
          >
            <div className="w-11 h-11 rounded-full bg-red-50 border border-red-100 flex items-center justify-center mx-auto">
              <AlertCircle className="w-5 h-5 text-red-600" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-neutral-950">Could not load project</h1>
              <p className="text-sm text-neutral-600 mt-1">{error}</p>
            </div>
            <div className="flex justify-center gap-3">
              <button
                type="button"
                onClick={fetchProject}
                className="px-4 py-2 text-sm font-medium bg-neutral-950 hover:bg-black text-white rounded-lg inline-flex items-center gap-2 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                Retry
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const isArchived = Boolean(project?.isArchived);
  const displayTitle = project?.name || project?.repoName || "Project";
  const repoSlug =
    project?.repoOwner && project?.repoName ? `${project.repoOwner}/${project.repoName}` : "";
  const activePreviewCount = isArchived
    ? 0
    : previews.filter((pre) => String(pre.status || "").toLowerCase() !== "deleted").length;

  return (
    <div className="min-h-svh bg-[#fafafa] text-neutral-900 font-sans relative overflow-x-clip">
      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}

      {/* Workspace Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 md:px-10 py-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => navigate("/dashboard")}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 text-neutral-700 rounded-lg inline-flex items-center gap-1.5 transition-[transform,background-color,border-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Dashboard
              </button>

              <div className="h-6 w-px bg-neutral-200 shrink-0 hidden sm:block" aria-hidden="true" />

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <h1
                    title={displayTitle}
                    className="text-lg sm:text-xl font-semibold tracking-tight text-neutral-950 truncate min-w-0"
                  >
                    {displayTitle}
                  </h1>
                  {isArchived && (
                    <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-medium">
                      <Archive className="w-3 h-3 shrink-0" />
                      Archived
                    </span>
                  )}
                </div>

                {repoSlug && (
                  <a
                    href={`https://github.com/${repoSlug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={repoSlug}
                    className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-mono text-neutral-500 hover:text-neutral-900 transition-colors max-w-full min-w-0"
                  >
                    <span className="truncate min-w-0">{repoSlug}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                )}
              </div>
            </div>

            {/* Section Tabs & Notification Center */}
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <NotificationCenter showToast={showToast} fetchOnOpenOnly />

              <div
                role="group"
                aria-label="Project sections"
                className="inline-flex flex-wrap bg-neutral-200/70 p-0.5 rounded-lg text-xs"
              >
                {[
                  { key: "builds", label: "Build History", icon: History },
                  { key: "domains", label: "Domains", icon: Globe },
                  { key: "environments", label: "Environments", icon: Layers },
                  { key: "team", label: "Team", icon: Users },
                  { key: "settings", label: "Settings", icon: Settings }
                ].map((tabItem) => {
                  const Icon = tabItem.icon;
                  const isActive = activeTab === tabItem.key;
                  return (
                    <button
                      key={tabItem.key}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleTabChange(tabItem.key)}
                      className={`relative z-10 px-3 py-1.5 rounded-md font-medium inline-flex items-center gap-1.5 transition-colors ${
                        isActive ? "text-white" : "text-neutral-600 hover:text-neutral-950"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="project-tab-pill"
                          transition={{ type: "spring", duration: 0.22, bounce: 0 }}
                          className="absolute inset-0 bg-neutral-900 rounded-md -z-10"
                        />
                      )}
                      <Icon className="w-3.5 h-3.5" />
                      {tabItem.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Project Metadata Strip */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2 border-t border-neutral-100 text-[11px] text-neutral-600">
            <FrameworkBadge framework={project?.framework} />

            {project?.defaultBranch && (
              <span
                title={project.defaultBranch}
                className="inline-flex items-center gap-1 font-mono text-neutral-700 min-w-0 max-w-[260px]"
              >
                <GitBranch className="w-3 h-3 text-neutral-400 shrink-0" />
                <span className="truncate">{project.defaultBranch}</span>
              </span>
            )}

            {project?.rootDirectory && (
              <span
                title={`root: ${project.rootDirectory}`}
                className="inline-flex items-center gap-1 font-mono text-neutral-600 min-w-0 max-w-[260px]"
              >
                <span className="text-neutral-300 shrink-0">·</span>
                <span className="truncate">root: {project.rootDirectory}</span>
              </span>
            )}

            <span className="inline-flex items-center gap-1 text-neutral-600">
              <span className="text-neutral-300">·</span>
              <Webhook className="w-3 h-3 text-neutral-400" />
              {project?.hasWebhook ? "Webhook active" : "Manual sync"}
            </span>

            {typeof envVarCount === "number" && (
              <span className="inline-flex items-center gap-1 font-mono text-neutral-700 tabular-nums">
                <span className="text-neutral-300">·</span>
                <KeyRound className="w-3 h-3 text-neutral-400" />
                {envVarCount} {envVarCount === 1 ? "env var" : "env vars"}
              </span>
            )}

            {activePreviewCount > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 font-medium text-emerald-700 ml-auto tabular-nums">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                <SafeTextMorph numbers>
                  {`${activePreviewCount} active ${activePreviewCount === 1 ? "preview" : "previews"}`}
                </SafeTextMorph>
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Workspace Body */}
      <main className="max-w-6xl mx-auto px-6 md:px-10 py-8">
        <div>
          {activeTab === "builds" ? (
            <ProjectBuildHistory
              projectId={project.id}
              isArchived={isArchived}
              onViewLogs={(previewId) => setActiveLogId(previewId)}
              showToast={showToast}
            />
          ) : activeTab === "domains" ? (
            <ProjectDomainsSection
              projectId={project.id}
              previews={previews}
              currentUserRole={project.currentUserRole || "VIEWER"}
              showToast={showToast}
            />
          ) : activeTab === "environments" ? (
            <ProjectEnvironmentsSection
              projectId={project.id}
              currentUserRole={project.currentUserRole || "VIEWER"}
              showToast={showToast}
            />
          ) : activeTab === "team" ? (
            <ProjectTeamSection
              projectId={project.id}
              currentUserRole={project.currentUserRole || "VIEWER"}
              showToast={showToast}
            />
          ) : (
            <div className="space-y-6">
              <ProjectGeneralSection
                project={project}
                onUpdated={handleProjectUpdated}
                showToast={showToast}
              />
              <ProjectBuildSettingsSection
                project={project}
                onUpdated={handleProjectUpdated}
                showToast={showToast}
              />
              <ProjectGitHubSection
                project={project}
                userTier={userTier}
                onUpdated={handleProjectUpdated}
                showToast={showToast}
              />
              <ProjectEnvVarsSection projectId={project.id} showToast={showToast} />
              <ProjectDangerZone
                project={project}
                onArchivedChange={handleProjectUpdated}
                onDeleted={handleProjectDeleted}
                showToast={showToast}
              />
            </div>
          )}
        </div>
      </main>

      {/* Logs Slide-Over Drawer */}
      <div
        className={`fixed inset-0 bg-neutral-900/20 backdrop-blur-[2px] z-40 transition-opacity duration-200 [transition-timing-function:var(--ease-out)] motion-reduce:transition-none ${
          activeLogId ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        onClick={() => setActiveLogId(null)}
        aria-hidden="true"
      />
      <div
        className={`fixed top-0 right-0 h-dvh pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] w-full md:w-[650px] lg:w-[900px] bg-white border-l border-neutral-200 shadow-2xl z-50 transform transition-transform duration-300 [transition-timing-function:var(--ease-drawer)] motion-reduce:transition-none ${
          activeLogId ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {activeLogId && <Logs previewId={activeLogId} onClose={() => setActiveLogId(null)} />}
      </div>
    </div>
  );
}
