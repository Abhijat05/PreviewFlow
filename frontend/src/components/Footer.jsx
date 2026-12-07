import React, { useState } from "react";
import { Github, Twitter, Linkedin, Layout, ShieldCheck } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";

export default function Footer() {
  const currentYear = new Date().getFullYear();
  const location = useLocation();
  const navigate = useNavigate();
  const [showSecurityNote, setShowSecurityNote] = useState(false);

  const handleSectionNav = (e, sectionId) => {
    e.preventDefault();
    if (location.pathname === "/") {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: "smooth" });
    } else {
      navigate("/");
      setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: "smooth" });
      }, 120);
    }
  };

  return (
    <footer className="bg-white pt-20 pb-12 w-full border-t border-neutral-200">
      <div className="max-w-6xl mx-auto px-6 sm:px-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-10 mb-14">
          {/* Brand Column */}
          <div className="sm:col-span-2">
            <Link
              to="/"
              className="inline-flex items-center gap-2 font-bold text-neutral-950 mb-4 text-lg tracking-tight select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 rounded-lg"
              aria-label="PreviewFlow home"
            >
              <div className="p-1.5 bg-neutral-950 text-white rounded-lg shadow-xs">
                <Layout size={16} strokeWidth={2.5} />
              </div>
              <span>PreviewFlow</span>
            </Link>
            <p className="text-sm text-neutral-600 mb-6 max-w-xs leading-relaxed font-normal">
              Automated Docker preview environments for GitHub pull requests, with live Socket.IO build logs and automatic PR teardown.
            </p>
            <div className="flex gap-3">
              <SocialLink
                icon={<Github size={17} />}
                href="https://github.com/AbhijatSinha05/pr-review"
                label="PreviewFlow on GitHub"
              />
              <SocialLink
                icon={<Twitter size={17} />}
                href="https://x.com"
                label="PreviewFlow on X"
              />
              <SocialLink
                icon={<Linkedin size={17} />}
                href="https://linkedin.com"
                label="PreviewFlow on LinkedIn"
              />
            </div>
          </div>

          {/* Product Links */}
          <div className="flex flex-col gap-3.5">
            <h4 className="font-semibold text-neutral-950 text-sm tracking-tight">
              Product
            </h4>
            <ul className="flex flex-col gap-2.5 text-sm text-neutral-600">
              <li>
                <a
                  href="/#features"
                  onClick={(e) => handleSectionNav(e, "features")}
                  className="hover:text-neutral-950 transition-colors duration-200"
                >
                  Features
                </a>
              </li>
              <li>
                <Link
                  to="/pricing"
                  className="hover:text-neutral-950 transition-colors duration-200"
                >
                  Pricing
                </Link>
              </li>
              <li>
                <a
                  href="/#workflow"
                  onClick={(e) => handleSectionNav(e, "workflow")}
                  className="hover:text-neutral-950 transition-colors duration-200"
                >
                  How it works
                </a>
              </li>
              <li>
                <a
                  href="mailto:sales@previewflow.app?subject=PreviewFlow Enterprise Inquiry"
                  className="hover:text-neutral-950 transition-colors duration-200"
                >
                  Enterprise
                </a>
              </li>
            </ul>
          </div>

          {/* Resources Links */}
          <div className="flex flex-col gap-3.5">
            <h4 className="font-semibold text-neutral-950 text-sm tracking-tight">
              Resources
            </h4>
            <ul className="flex flex-col gap-2.5 text-sm text-neutral-600">
              <li>
                <a
                  href="/#workflow"
                  onClick={(e) => handleSectionNav(e, "workflow")}
                  className="hover:text-neutral-950 transition-colors duration-200"
                >
                  Pipeline Overview
                </a>
              </li>
              <li>
                <a
                  href="mailto:support@previewflow.app"
                  className="hover:text-neutral-950 transition-colors duration-200"
                >
                  Contact Support
                </a>
              </li>
              <li>
                <a
                  href="https://github.com/AbhijatSinha05/pr-review"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-neutral-950 transition-colors duration-200"
                >
                  GitHub Repository
                </a>
              </li>
              <li>
                <a
                  href="mailto:sales@previewflow.app"
                  className="hover:text-neutral-950 transition-colors duration-200"
                >
                  Talk to Sales
                </a>
              </li>
            </ul>
          </div>

          {/* Security & Architecture */}
          <div className="flex flex-col gap-3.5">
            <h4 className="font-semibold text-neutral-950 text-sm tracking-tight">
              Security
            </h4>
            <ul className="flex flex-col gap-2.5 text-sm text-neutral-600">
              <li>
                <button
                  type="button"
                  onClick={() => setShowSecurityNote((prev) => !prev)}
                  className="hover:text-neutral-950 transition-colors duration-200 text-left"
                >
                  Sandbox Architecture
                </button>
              </li>
              <li className="text-neutral-500 text-xs">
                HMAC-SHA256 Webhooks
              </li>
              <li className="text-neutral-500 text-xs">
                Non-root 512MB Containers
              </li>
              <li className="text-neutral-500 text-xs">
                Auto-Cleanup on PR Close
              </li>
            </ul>
          </div>
        </div>

        {showSecurityNote && (
          <div className="mb-8 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-xs text-neutral-700 flex items-start gap-2.5">
            <ShieldCheck size={15} className="text-emerald-600 mt-0.5 shrink-0" />
            <span>
              PreviewFlow verifies incoming GitHub webhook payloads with per-project HMAC-SHA256 secrets and runs preview containers with dropped Linux capabilities, non-root isolation, 512MB memory limits, and automatic teardown on PR close.
            </span>
          </div>
        )}

        {/* Bottom Bar */}
        <div className="border-t border-neutral-200 pt-8 flex flex-col md:flex-row justify-between items-center gap-4 text-xs font-medium text-neutral-500">
          <p>© {currentYear} PreviewFlow. All rights reserved.</p>

          <div className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 md:gap-6">
            <span>Isolated Docker Sandboxes</span>
            <span aria-hidden="true" className="text-neutral-300 hidden sm:inline">·</span>
            <span>HMAC-SHA256 Verified Webhooks</span>
          </div>
        </div>
      </div>
    </footer>
  );
}

// --- SUBCOMPONENTS ---

function SocialLink({ icon, href, label }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-neutral-50 border border-neutral-200 text-neutral-600 hover:bg-neutral-950 hover:border-neutral-950 hover:text-white transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950"
    >
      {icon}
    </a>
  );
}
