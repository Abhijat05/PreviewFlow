import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Box,
  Check,
  ChevronRight,
  Code2,
  Copy,
  Github,
  GitPullRequest,
  Globe,
  HeartPulse,
  Layout,
  Mail,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import Navbar from "../components/Navbar.jsx";
import Footer from "../components/Footer.jsx";
import Toast from "../components/Toast.jsx";
import PreviewHeroStage from "../components/stageshow/PreviewHeroStage.tsx";
import { SafeTextMorph } from "../components/ui/text-morph.jsx";
import { cn } from "../lib/utils.js";
import { API_BASE_URL } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";

const DETECTED_RUNTIMES = ["Vite", "Next.js", "Node.js", "Static HTML", "Dockerfiles"];
const WORKFLOW_BUILD_STEPS = [
  "Detecting Vite config...",
  "Building 512MB container...",
  "Container healthy on :4173",
];

export default function LandingPage() {
  const navigate = useNavigate();
  const { token } = useAuth();
  const isLoggedIn = !!token;

  const [runtimeIndex, setRuntimeIndex] = useState(0);
  const [buildStepIndex, setBuildStepIndex] = useState(0);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showDocsModal, setShowDocsModal] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [contactEmail, setContactEmail] = useState("");
  const [contactMsg, setContactMsg] = useState("");
  const [toast, setToast] = useState(null);

  useEffect(() => {
    const runtimeTimer = setInterval(() => {
      setRuntimeIndex((prev) => (prev + 1) % DETECTED_RUNTIMES.length);
    }, 2600);
    const buildTimer = setInterval(() => {
      setBuildStepIndex((prev) => (prev + 1) % WORKFLOW_BUILD_STEPS.length);
    }, 2200);
    return () => {
      clearInterval(runtimeTimer);
      clearInterval(buildTimer);
    };
  }, []);

  useEffect(() => {
    if (!showDocsModal && !showContactModal) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setShowDocsModal(false);
        setShowContactModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showDocsModal, showContactModal]);

  const handlePrimaryAction = () => {
    if (isLoggedIn) {
      navigate("/dashboard");
    } else {
      window.location.href = `${API_BASE_URL}/auth/github`;
    }
  };

  const handleCopyPreviewUrl = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText("https://pr-123.previewflow.app");
    }
    setCopiedUrl(true);
    setToast({ message: "Preview URL copied to clipboard.", type: "success" });
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handleContactSubmit = (e) => {
    e.preventDefault();
    if (!contactEmail) {
      setToast({ message: "Please provide your work email address.", type: "warning" });
      return;
    }
    setShowContactModal(false);
    setContactEmail("");
    setContactMsg("");
    setToast({ message: "Inquiry received. Our team will reply shortly.", type: "success" });
  };

  return (
    <div className="min-h-screen bg-white text-neutral-900 font-sans selection:bg-neutral-950 selection:text-white relative overflow-x-hidden">
      <Navbar />

      <main className="flex flex-col items-center w-full">
        {/* --- HERO SECTION --- */}
        <section className="w-full max-w-[1400px] px-6 pt-28 pb-20 text-center relative">
          <div className="absolute inset-0 -z-10 h-full w-full bg-white bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />

          {/* Status Pill with Torph live runtime morph */}
          <div className="mb-6 flex justify-center">
            <a
              href="#workflow"
              className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white/90 backdrop-blur-sm px-3.5 py-1.5 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:text-neutral-950 shadow-xs group"
            >
              <span className="flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span>Auto-detects</span>
              <SafeTextMorph className="font-semibold text-neutral-950">
                {DETECTED_RUNTIMES[runtimeIndex]}
              </SafeTextMorph>
              <ArrowRight
                size={12}
                className="text-neutral-500 group-hover:translate-x-0.5 transition-transform"
              />
            </a>
          </div>

          <h1 className="text-5xl md:text-7xl lg:text-[5.25rem] font-bold tracking-tighter text-neutral-950 mb-6 max-w-4xl mx-auto leading-[0.96]">
            Every pull request gets its own{" "}
            <span className="text-neutral-500">live URL.</span>
          </h1>

          <p className="text-lg md:text-xl text-neutral-600 max-w-2xl mx-auto mb-9 leading-relaxed font-normal">
            Open a PR and PreviewFlow builds your branch in an isolated Docker container,
            streams logs over Socket.IO, and comments the preview link back to GitHub.
          </p>

          {/* Primary & Secondary CTAs */}
          <div className="mb-10">
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 mb-5">
              <button
                type="button"
                onClick={handlePrimaryAction}
                className="h-12 px-7 rounded-full bg-neutral-950 text-white font-medium text-sm hover:bg-neutral-800 transition-all flex items-center gap-2 shadow-lg hover:shadow-xl hover:-translate-y-0.5 active:scale-[0.98]"
              >
                {isLoggedIn ? <Layout size={17} /> : <Github size={17} />}
                {isLoggedIn ? "Open Dashboard" : "Connect GitHub Repo"}
              </button>
              <button
                type="button"
                onClick={() => setShowDocsModal(true)}
                className="h-12 px-7 rounded-full bg-white text-neutral-800 border border-neutral-200 font-medium text-sm hover:bg-neutral-50 hover:border-neutral-300 transition-all flex items-center gap-2 shadow-xs"
              >
                <BookOpen size={16} />
                Read the Quickstart
              </button>
            </div>

            <div className="flex items-center justify-center gap-3 md:gap-4 text-xs text-neutral-600 font-medium flex-wrap">
              <span className="flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-emerald-600" />
                HMAC-SHA256 signed webhooks
              </span>
              <span aria-hidden="true" className="text-neutral-300">·</span>
              <span>Non-root 512MB sandboxes</span>
              <span aria-hidden="true" className="text-neutral-300">·</span>
              <span>Auto-cleanup on PR close</span>
            </div>
          </div>

          <div className="mb-14">
            <p className="text-[11px] font-semibold text-neutral-500 mb-5 uppercase tracking-widest">
              Supported stacks
            </p>
            <div className="flex flex-wrap justify-center gap-7 md:gap-12 text-neutral-700">
              <TechBadge icon={<Github size={18} />} label="GitHub" />
              <TechBadge icon={<Zap size={18} />} label="Vite" />
              <TechBadge icon={<Code2 size={18} />} label="React & Next.js" />
              <TechBadge icon={<Server size={18} />} label="Node.js" />
              <TechBadge icon={<Box size={18} />} label="Docker" />
            </div>
          </div>

          {/* --- FLAGSHIP STAGESHOW PRODUCT DEMO --- */}
          <div className="relative mx-auto max-w-5xl text-left">
            <PreviewHeroStage />
          </div>
        </section>

        {/* --- WORKFLOW PIPELINE --- */}
        <section
          id="workflow"
          className="w-full bg-neutral-50/70 py-28 border-y border-neutral-200 relative overflow-hidden"
        >
          <div className="max-w-6xl mx-auto px-6 relative z-10">
            <div className="text-center mb-16 max-w-2xl mx-auto">
              <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-neutral-950 mb-4">
                From git push to a live preview
              </h2>
              <p className="text-neutral-600 text-lg">
                Each pull request update runs through the same three-step pipeline.
              </p>
            </div>

            <div className="flex flex-col lg:flex-row items-stretch justify-center gap-5 relative">
              <WorkflowCard
                step="01"
                title="Open or update a PR"
                desc="GitHub sends a signed webhook to PreviewFlow as soon as you open a pull request or push a new commit."
              >
                <div className="w-full h-36 bg-white rounded-xl border border-neutral-200 shadow-xs flex flex-col overflow-hidden">
                  <div className="bg-neutral-50 border-b border-neutral-100 px-3 py-2 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="bg-emerald-600 text-white p-0.5 rounded-sm">
                        <GitPullRequest size={11} />
                      </span>
                      <span className="text-[11px] font-semibold text-neutral-800">
                        Pull Request #123
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
                      Open
                    </span>
                  </div>
                  <div className="p-3.5 flex flex-col justify-between flex-1">
                    <div>
                      <p className="text-xs font-semibold text-neutral-900">
                        feat: add live resource telemetry
                      </p>
                      <p className="text-[11px] text-neutral-500 mt-0.5">
                        HMAC-SHA256 signature verified
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-neutral-600 font-mono">
                      <span className="bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded border border-blue-100 truncate">
                        feat/telemetry
                      </span>
                      <ArrowRight size={9} className="shrink-0 text-neutral-400" />
                      <span className="bg-neutral-100 text-neutral-700 px-1.5 py-0.5 rounded border border-neutral-200">
                        main
                      </span>
                    </div>
                  </div>
                </div>
              </WorkflowCard>

              <div className="hidden lg:flex flex-col justify-center text-neutral-300">
                <ChevronRight size={28} strokeWidth={1.5} />
              </div>
              <div className="flex lg:hidden justify-center text-neutral-300 py-1">
                <ChevronRight size={22} className="rotate-90" strokeWidth={1.5} />
              </div>

              <WorkflowCard
                step="02"
                title="Build in an isolated container"
                desc="PreviewFlow detects your framework, builds inside a resource-capped Docker sandbox, and streams stdout live."
              >
                <div className="w-full h-36 bg-[#111214] rounded-xl border border-neutral-800 shadow-inner flex flex-col p-3 font-mono text-[11px] overflow-hidden relative">
                  <div className="text-neutral-400 mb-2.5 flex justify-between border-b border-neutral-800 pb-1.5">
                    <span>Build #841</span>
                    <span className="text-emerald-400 flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      <SafeTextMorph>{WORKFLOW_BUILD_STEPS[buildStepIndex]}</SafeTextMorph>
                    </span>
                  </div>
                  <div className="space-y-1.5 text-[10.5px]">
                    <div className="flex gap-2 text-neutral-300">
                      <span className="text-blue-400">$</span>
                      <span>git fetch origin pull/123/head</span>
                    </div>
                    <div className="flex gap-2 text-neutral-300">
                      <span className="text-blue-400">$</span>
                      <span>docker build --memory 512m --cpus 1.0</span>
                    </div>
                    <div className="flex gap-2 text-emerald-300">
                      <span>✓</span>
                      <span>Listening on isolated port :4173</span>
                    </div>
                  </div>
                </div>
              </WorkflowCard>

              <div className="hidden lg:flex flex-col justify-center text-neutral-300">
                <ChevronRight size={28} strokeWidth={1.5} />
              </div>
              <div className="flex lg:hidden justify-center text-neutral-300 py-1">
                <ChevronRight size={22} className="rotate-90" strokeWidth={1.5} />
              </div>

              <WorkflowCard
                step="03"
                title="Review on a live URL"
                desc="Our bot comments the live URL on your pull request. When the PR merges or closes, the container is removed."
              >
                <div className="w-full h-36 bg-white rounded-xl border border-neutral-200 shadow-xs flex flex-col p-3.5 justify-between">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-neutral-950 flex items-center justify-center text-white shrink-0">
                        <Layout size={12} />
                      </div>
                      <span className="text-xs font-semibold text-neutral-900">
                        PreviewFlow Bot
                      </span>
                    </div>
                    <span className="bg-neutral-100 text-neutral-700 px-1.5 py-0.5 rounded text-[10px] font-semibold border border-neutral-200">
                      Bot
                    </span>
                  </div>

                  <p className="text-[11px] text-neutral-600 leading-snug">
                    Preview ready for commit <span className="font-mono text-neutral-800">a1b2c3d</span>.
                  </p>

                  <button
                    type="button"
                    onClick={handleCopyPreviewUrl}
                    className="w-full text-left bg-neutral-50 text-blue-700 px-2.5 py-2 rounded-lg border border-neutral-200 font-mono text-[11px] cursor-pointer hover:bg-blue-50/60 hover:border-blue-200 flex items-center justify-between gap-2 group transition-colors"
                    title="Click to copy preview URL"
                  >
                    <SafeTextMorph className="truncate">
                      {copiedUrl ? "Copied to clipboard" : "https://pr-123.previewflow.app"}
                    </SafeTextMorph>
                    {copiedUrl ? (
                      <Check size={13} className="text-emerald-600 shrink-0" />
                    ) : (
                      <Copy size={13} className="text-neutral-400 group-hover:text-blue-600 shrink-0" />
                    )}
                  </button>
                </div>
              </WorkflowCard>
            </div>
          </div>
        </section>

        {/* --- FEATURES GRID --- */}
        <section id="features" className="w-full bg-white relative z-10">
          <div className="max-w-7xl mx-auto py-24 px-6">
            <div className="mb-16 md:text-center max-w-2xl mx-auto">
              <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-neutral-950 mb-4">
                Built for pull request reviews
              </h2>
              <p className="text-neutral-600 text-lg leading-relaxed">
                Container isolation, live build telemetry, and automatic cleanup in one place.
              </p>
            </div>
            <FeaturesSectionWithHoverEffects />
          </div>
        </section>

        {/* --- CTA SECTION --- */}
        <section className="w-full bg-neutral-950 py-24 px-6 relative overflow-hidden">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[280px] bg-white/10 rounded-full blur-[100px] pointer-events-none" />
          <div className="max-w-3xl mx-auto text-center relative z-10">
            <h2 className="text-4xl md:text-5xl font-bold text-white mb-5 tracking-tighter">
              Preview your next pull request live
            </h2>
            <p className="text-neutral-300 text-lg mb-9 max-w-xl mx-auto">
              Connect a GitHub repository in under a minute. The Free plan includes 1 active project, no card required.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5">
              <button
                type="button"
                onClick={handlePrimaryAction}
                className="px-7 py-3.5 bg-white text-neutral-950 rounded-full font-semibold text-sm hover:bg-neutral-200 transition-all shadow-lg active:scale-[0.98]"
              >
                {isLoggedIn ? "Open Dashboard" : "Connect GitHub Repo"}
              </button>
              <button
                type="button"
                onClick={() => setShowContactModal(true)}
                className="px-7 py-3.5 bg-transparent border border-white/25 text-white rounded-full font-semibold text-sm hover:bg-white/10 transition-all flex items-center gap-2"
              >
                <Mail size={16} />
                Contact Sales
              </button>
            </div>
          </div>
        </section>
      </main>

      <Footer />

      {/* --- QUICKSTART / DOCS MODAL --- */}
      {showDocsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setShowDocsModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quickstart-modal-title"
            className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-neutral-200 relative animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowDocsModal(false)}
              className="absolute top-4 right-4 p-2 text-neutral-400 hover:text-neutral-950 rounded-full hover:bg-neutral-100 transition-colors"
              aria-label="Close quickstart modal"
            >
              <X size={18} />
            </button>
            <div
              id="quickstart-modal-title"
              className="flex items-center gap-2 text-neutral-950 mb-2 font-bold text-lg"
            >
              <BookOpen size={20} />
              Quickstart Guide
            </div>
            <p className="text-sm text-neutral-600 mb-5">
              Three steps to turn on automatic pull request previews for a repository.
            </p>

            <div className="space-y-3.5 mb-6">
              <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-100">
                <div className="text-xs font-bold text-neutral-900 mb-1 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white inline-flex items-center justify-center text-[10px]">
                    1
                  </span>
                  Connect Your GitHub Repository
                </div>
                <p className="text-xs text-neutral-600 pl-7">
                  Sign in with GitHub OAuth and pick a repository. PreviewFlow registers a webhook secured with an HMAC-SHA256 secret.
                </p>
              </div>

              <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-100">
                <div className="text-xs font-bold text-neutral-900 mb-1 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white inline-flex items-center justify-center text-[10px]">
                    2
                  </span>
                  Verify Detection & Environment Variables
                </div>
                <p className="text-xs text-neutral-600 pl-7">
                  PreviewFlow detects Vite, Next.js, Node.js, static sites, or Dockerfiles. Add build overrides or scoped env vars in Project Settings.
                </p>
              </div>

              <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-100">
                <div className="text-xs font-bold text-neutral-900 mb-1 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-neutral-950 text-white inline-flex items-center justify-center text-[10px]">
                    3
                  </span>
                  Open a Pull Request
                </div>
                <p className="text-xs text-neutral-600 pl-7">
                  Every PR commit builds inside a fresh container and posts the live preview link on your PR. Closing the PR removes the container.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-neutral-100 pt-4">
              <button
                type="button"
                onClick={() => {
                  setShowDocsModal(false);
                  handlePrimaryAction();
                }}
                className="px-5 py-2.5 bg-neutral-950 text-white text-xs font-semibold rounded-full hover:bg-neutral-800 transition-all flex items-center gap-1.5 shadow-sm"
              >
                <Github size={14} />
                {isLoggedIn ? "Open Dashboard" : "Connect GitHub Repo"}
              </button>
              <button
                type="button"
                onClick={() => setShowDocsModal(false)}
                className="px-4 py-2 text-xs font-medium text-neutral-600 hover:text-neutral-950"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- CONTACT SALES / ENTERPRISE MODAL --- */}
      {showContactModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setShowContactModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="contact-modal-title"
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-neutral-200 relative animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowContactModal(false)}
              className="absolute top-4 right-4 p-2 text-neutral-400 hover:text-neutral-950 rounded-full hover:bg-neutral-100 transition-colors"
              aria-label="Close contact modal"
            >
              <X size={18} />
            </button>
            <div
              id="contact-modal-title"
              className="flex items-center gap-2 text-neutral-950 mb-2 font-bold text-lg"
            >
              <Mail size={20} />
              Talk to Our Team
            </div>
            <p className="text-xs text-neutral-600 mb-4">
              Need higher build concurrency, self-hosted runners, or custom container resource limits? Share your requirements below.
            </p>

            <form onSubmit={handleContactSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  Work Email
                </label>
                <input
                  type="email"
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="alex@company.com"
                  className="w-full px-3.5 py-2 rounded-lg border border-neutral-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-950"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  Project Requirements
                </label>
                <textarea
                  rows={3}
                  value={contactMsg}
                  onChange={(e) => setContactMsg(e.target.value)}
                  placeholder="Team size, repositories, or concurrency needs..."
                  className="w-full px-3.5 py-2 rounded-lg border border-neutral-300 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-950 resize-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-between">
                <a
                  href="mailto:sales@previewflow.app?subject=PreviewFlow Enterprise Inquiry"
                  className="text-xs text-blue-600 hover:underline"
                >
                  sales@previewflow.app
                </a>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-neutral-950 text-white text-xs font-semibold rounded-full hover:bg-neutral-800 transition-all shadow-sm"
                >
                  Send Inquiry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}

// --- SUBCOMPONENTS ---

function TechBadge({ icon, label }) {
  return (
    <div className="flex items-center gap-2 text-sm font-medium text-neutral-700">
      {icon}
      <span>{label}</span>
    </div>
  );
}

function FeaturesSectionWithHoverEffects() {
  const features = [
    {
      title: "GitHub Webhooks & Bot",
      description:
        "Connect via GitHub OAuth, verify payloads with HMAC-SHA256 signatures, and post live URLs on every PR.",
      icon: <Github className="w-5 h-5" />,
    },
    {
      title: "Framework Auto-Detection",
      description:
        "Detects Vite, Next.js, Node.js, static HTML, or custom Dockerfiles and maps the right container port.",
      icon: <Zap className="w-5 h-5" />,
    },
    {
      title: "Isolated Docker Sandboxes",
      description:
        "Each preview runs inside a non-root container capped at 512MB RAM and 1 vCPU with dropped capabilities.",
      icon: <ShieldCheck className="w-5 h-5" />,
    },
    {
      title: "Live Socket.IO Build Logs",
      description:
        "Watch build stdout and stderr stream line by line in the browser terminal with ANSI formatting and search.",
      icon: <Terminal className="w-5 h-5" />,
    },
    {
      title: "Health Probes & Auto-Restart",
      description:
        "Set custom HTTP probe paths per project so failing containers restart before reviewers open the preview.",
      icon: <HeartPulse className="w-5 h-5" />,
    },
    {
      title: "Container Resource Telemetry",
      description:
        "Monitor live CPU, memory, and network I/O for every running preview container from the metrics panel.",
      icon: <Activity className="w-5 h-5" />,
    },
    {
      title: "Custom Domains & Aliases",
      description:
        "Map custom hostnames, deployment aliases, and environment-scoped variables across preview branches.",
      icon: <Globe className="w-5 h-5" />,
    },
    {
      title: "Automatic PR Cleanup",
      description:
        "Merging or closing a pull request stops the container, releases its host port, and removes temporary files.",
      icon: <Trash2 className="w-5 h-5" />,
    },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 relative z-10 border-t border-l border-neutral-200 bg-white rounded-2xl overflow-hidden shadow-xs">
      {features.map((feature, index) => (
        <Feature key={feature.title} {...feature} index={index} />
      ))}
    </div>
  );
}

const Feature = ({ title, description, icon }) => {
  return (
    <div
      className={cn(
        "flex flex-col border-b border-r border-neutral-200 py-9 relative group/feature bg-white hover:bg-neutral-50/80 transition-colors duration-200"
      )}
    >
      <div className="mb-4 relative z-10 px-8 text-neutral-600 group-hover/feature:text-neutral-950 transition-colors">
        {icon}
      </div>
      <h3 className="text-base font-bold mb-2 relative z-10 px-8 text-neutral-950 tracking-tight">
        <div className="absolute left-0 top-1/2 -translate-y-1/2 h-5 group-hover/feature:h-7 w-1 rounded-tr-full rounded-br-full bg-neutral-200 group-hover/feature:bg-neutral-950 transition-all duration-200" />
        <span className="group-hover/feature:translate-x-1.5 transition duration-200 inline-block">
          {title}
        </span>
      </h3>
      <p className="text-sm text-neutral-600 max-w-xs relative z-10 px-8 leading-relaxed">
        {description}
      </p>
    </div>
  );
};

function WorkflowCard({ step, title, desc, children }) {
  return (
    <div className="flex-1 w-full max-w-sm relative z-10 flex flex-col bg-white p-6 rounded-2xl border border-neutral-200 shadow-xs hover:shadow-md hover:border-neutral-300 transition-all duration-200">
      <div className="mb-5">{children}</div>
      <div className="flex items-center gap-2.5 mb-2.5">
        <span className="text-[11px] font-bold text-white bg-neutral-950 w-6 h-6 rounded-full flex items-center justify-center font-mono">
          {step}
        </span>
        <h3 className="text-lg font-bold text-neutral-950 tracking-tight">{title}</h3>
      </div>
      <p className="text-neutral-600 text-sm leading-relaxed">{desc}</p>
    </div>
  );
}
