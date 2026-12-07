import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  Box,
  Code2,
  Github,
  Layout,
  Mail,
  Server,
  ShieldCheck,
  X,
  Zap,
} from "lucide-react";
import Navbar from "../components/Navbar.jsx";
import Footer from "../components/Footer.jsx";
import Toast from "../components/Toast.jsx";
import PreviewHeroStage from "../components/stageshow/PreviewHeroStage.tsx";
import PreviewWorkflowShowcase from "../components/stageshow/PreviewWorkflowShowcase.tsx";
import PreviewFeatureBento from "../components/stageshow/PreviewFeatureBento.tsx";
import { SafeTextMorph } from "../components/ui/text-morph.jsx";
import { SelectionHighlight } from "../components/ui/selection-highlight.jsx";
import { API_BASE_URL } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";

const DETECTED_RUNTIMES = ["Vite", "Next.js", "Node.js", "Static HTML", "Dockerfiles"];

export default function LandingPage() {
  const navigate = useNavigate();
  const { token } = useAuth();
  const isLoggedIn = !!token;

  const [runtimeIndex, setRuntimeIndex] = useState(0);
  const [showDocsModal, setShowDocsModal] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [contactEmail, setContactEmail] = useState("");
  const [contactMsg, setContactMsg] = useState("");
  const [toast, setToast] = useState(null);

  useEffect(() => {
    const runtimeTimer = setInterval(() => {
      setRuntimeIndex((prev) => (prev + 1) % DETECTED_RUNTIMES.length);
    }, 2600);
    return () => {
      clearInterval(runtimeTimer);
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
    setToast({ message: "Preview URL copied to clipboard.", type: "success" });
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
    <div className="min-h-svh bg-white text-neutral-900 font-sans selection:bg-neutral-950 selection:text-white relative overflow-x-clip">
      <Navbar />

      <main className="relative flex flex-col items-center w-full">
        {/* Light architectural frame with continuous dotted rails below the fixed header */}
        <div className="relative w-full">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-16 bottom-0 left-1/2 -translate-x-1/2 w-full max-w-6xl z-20 hidden sm:block"
          >
            <div className="pf-dotted-rail-y absolute inset-y-0 left-0" />
            <div className="pf-dotted-rail-y absolute inset-y-0 right-0" />
          </div>

          <div
            aria-hidden="true"
            className="pf-dotted-rail-x w-full absolute top-16 left-0 right-0 z-20"
          />

          {/* --- HERO SECTION --- */}
          <section className="w-full max-w-6xl mx-auto px-6 sm:px-10 pt-28 pb-20 text-center relative">

          {/* Status Pill with Torph live runtime morph */}
          <div className="mb-6 flex justify-center">
            <a
              href="#workflow"
              className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white/90 backdrop-blur-sm px-3.5 py-1.5 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:text-neutral-950 shadow-xs group"
            >
              <span className="flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span>Auto-detects</span>
              <span className="pf-reserve font-semibold text-neutral-950" data-reserve="Dockerfiles">
                <SafeTextMorph>{DETECTED_RUNTIMES[runtimeIndex]}</SafeTextMorph>
              </span>
              <ArrowRight
                size={12}
                className="text-neutral-500 group-hover:translate-x-0.5 transition-transform"
              />
            </a>
          </div>

          <h1 className="text-5xl md:text-7xl lg:text-[5.25rem] font-bold tracking-tighter text-neutral-950 mb-6 max-w-4xl mx-auto leading-[1.06]">
            Every pull request gets its own{" "}
            <SelectionHighlight>live URL</SelectionHighlight>.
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
                className="h-12 px-7 rounded-full bg-neutral-950 text-white font-medium text-sm hover:bg-neutral-800 transition-[transform,background-color,box-shadow] duration-150 [transition-timing-function:var(--ease-out)] flex items-center gap-2 shadow-lg hover:shadow-xl hover:-translate-y-0.5 active:scale-[0.97] motion-reduce:hover:translate-y-0"
              >
                {isLoggedIn ? <Layout size={17} /> : <Github size={17} />}
                {isLoggedIn ? "Open Dashboard" : "Connect GitHub Repo"}
              </button>
              <button
                type="button"
                onClick={() => setShowDocsModal(true)}
                className="h-12 px-7 rounded-full bg-white text-neutral-800 border border-neutral-200 font-medium text-sm hover:bg-neutral-50 hover:border-neutral-300 transition-[transform,background-color,border-color] duration-150 active:scale-[0.97] flex items-center gap-2 shadow-xs"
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
        <div aria-hidden="true" className="pf-dotted-rail-x w-full relative z-20" />
        <section
          id="workflow"
          className="w-full bg-neutral-50/70 py-16 lg:py-4 relative overflow-x-clip"
        >
          <div className="max-w-6xl mx-auto px-6 sm:px-10 relative z-10">
            <PreviewWorkflowShowcase onCopyUrl={handleCopyPreviewUrl} />
          </div>
        </section>

          {/* --- FEATURES BENTO SHOWCASE --- */}
          <div aria-hidden="true" className="pf-dotted-rail-x w-full relative z-20" />
          <section id="features" className="w-full bg-white relative z-10">
            <div className="max-w-6xl mx-auto py-24 px-6 sm:px-10">
              <div className="mb-14 md:text-center max-w-2xl mx-auto">
                <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-neutral-950 mb-4">
                  Built for pull request reviews
                </h2>
                <p className="text-neutral-600 text-lg leading-relaxed">
                  Container isolation, live build telemetry, and automatic cleanup in one place.
                </p>
              </div>
              <PreviewFeatureBento />
            </div>
          </section>
        </div>

        {/* --- CTA SECTION --- */}
        <section className="w-full bg-neutral-950 py-24 px-6 sm:px-10 relative overflow-hidden">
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
                className="px-7 py-3.5 bg-white text-neutral-950 rounded-full font-semibold text-sm hover:bg-neutral-200 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] shadow-lg active:scale-[0.97]"
              >
                {isLoggedIn ? "Open Dashboard" : "Connect GitHub Repo"}
              </button>
              <button
                type="button"
                onClick={() => setShowContactModal(true)}
                className="px-7 py-3.5 bg-transparent border border-white/25 text-white rounded-full font-semibold text-sm hover:bg-white/10 transition-[transform,background-color] duration-150 active:scale-[0.97] flex items-center gap-2"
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
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm pf-backdrop-enter"
          onClick={() => setShowDocsModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quickstart-modal-title"
            className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto overscroll-contain p-6 shadow-2xl border border-neutral-200 relative pf-modal-enter"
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
              className="flex items-center gap-2 text-neutral-950 mb-2 pr-8 font-bold text-lg"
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
                className="px-5 py-2.5 bg-neutral-950 text-white text-xs font-semibold rounded-full hover:bg-neutral-800 transition-[transform,background-color] duration-150 active:scale-[0.97] flex items-center gap-1.5 shadow-sm"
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
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm pf-backdrop-enter"
          onClick={() => setShowContactModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="contact-modal-title"
            className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto overscroll-contain p-6 shadow-2xl border border-neutral-200 relative pf-modal-enter"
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
              className="flex items-center gap-2 text-neutral-950 mb-2 pr-8 font-bold text-lg"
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

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <a
                  href="mailto:sales@previewflow.app?subject=PreviewFlow Enterprise Inquiry"
                  className="text-xs text-blue-600 hover:underline min-w-0 [overflow-wrap:anywhere]"
                >
                  sales@previewflow.app
                </a>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-neutral-950 text-white text-xs font-semibold rounded-full hover:bg-neutral-800 whitespace-nowrap shrink-0 transition-[transform,background-color] duration-150 active:scale-[0.97] shadow-sm"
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
