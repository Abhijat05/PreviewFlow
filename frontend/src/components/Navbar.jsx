import React, { useState, useEffect } from "react";
import { Layout, Menu, X, ArrowRight, Github } from "lucide-react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { API_BASE_URL } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";

export default function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { token } = useAuth();
  const isLoggedIn = !!token;
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const handleAuthAction = () => {
    if (isLoggedIn) {
      navigate("/dashboard");
    } else {
      window.location.href = `${API_BASE_URL}/auth/github`;
    }
  };

  const isLandingPage = location.pathname === "/";

  const handleLogoClick = (e) => {
    if (isLandingPage) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleSectionLink = (e, sectionId) => {
    setMobileMenuOpen(false);
    if (isLandingPage) {
      e.preventDefault();
      const el = document.getElementById(sectionId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth" });
      }
    } else {
      e.preventDefault();
      navigate("/");
      setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: "smooth" });
      }, 120);
    }
  };

  return (
    <nav
      aria-label="Main navigation"
      className={`fixed top-0 z-50 w-full pt-[env(safe-area-inset-top,0px)] transition-[background-color,border-color,box-shadow] duration-200 [transition-timing-function:var(--ease-out)] ${
        isScrolled || mobileMenuOpen
          ? "bg-white/90 backdrop-blur-xl border-b border-neutral-200/80 shadow-xs supports-[backdrop-filter]:bg-white/75"
          : "bg-transparent border-b border-transparent"
      }`}
    >
      <div className="max-w-6xl mx-auto px-[max(1.5rem,env(safe-area-inset-left,0px))] sm:px-10 h-16 flex items-center justify-between">
        <Link
          to="/"
          onClick={handleLogoClick}
          aria-label="PreviewFlow homepage"
          className="flex items-center gap-2.5 font-bold text-lg tracking-tight text-neutral-950 select-none group focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 rounded-lg"
        >
          <div className="p-1.5 bg-neutral-950 text-white rounded-lg shadow-xs group-hover:bg-neutral-800 transition-colors shrink-0">
            <Layout size={16} strokeWidth={2.5} />
          </div>
          <span className="whitespace-nowrap">PreviewFlow</span>
        </Link>

        {/* Desktop Navigation */}
        <div className="hidden sm:flex items-center gap-8">
          <a
            href="/#features"
            onClick={(e) => handleSectionLink(e, "features")}
            className="text-sm font-medium text-neutral-600 hover:text-neutral-950 transition-colors"
          >
            Features
          </a>
          <a
            href="/#workflow"
            onClick={(e) => handleSectionLink(e, "workflow")}
            className="text-sm font-medium text-neutral-600 hover:text-neutral-950 transition-colors"
          >
            How it works
          </a>
          <Link
            to="/pricing"
            className={`text-sm font-medium transition-colors ${
              location.pathname === "/pricing"
                ? "text-neutral-950"
                : "text-neutral-600 hover:text-neutral-950"
            }`}
          >
            Pricing
          </Link>
        </div>

        {/* Desktop CTA & Mobile Toggle */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleAuthAction}
            className="hidden sm:inline-flex items-center gap-2 text-sm font-medium px-5 py-2 bg-neutral-950 text-white rounded-full hover:bg-neutral-800 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] shadow-xs active:scale-[0.97] whitespace-nowrap shrink-0"
          >
            {isLoggedIn ? "Open Dashboard" : "Log In"}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileMenuOpen}
            className="sm:hidden p-2 text-neutral-700 hover:text-neutral-950 hover:bg-neutral-100 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950"
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="sm:hidden border-b border-neutral-200 bg-white/95 backdrop-blur-xl px-6 pt-3 pb-6 pf-modal-enter shadow-xl">
          <div className="flex flex-col gap-2">
            <a
              href="/#features"
              onClick={(e) => handleSectionLink(e, "features")}
              className="px-3 py-2.5 rounded-lg text-sm font-medium text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 flex items-center justify-between"
            >
              <span>Features</span>
              <ArrowRight size={14} className="text-neutral-400" />
            </a>
            <a
              href="/#workflow"
              onClick={(e) => handleSectionLink(e, "workflow")}
              className="px-3 py-2.5 rounded-lg text-sm font-medium text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 flex items-center justify-between"
            >
              <span>How it works</span>
              <ArrowRight size={14} className="text-neutral-400" />
            </a>
            <Link
              to="/pricing"
              onClick={() => setMobileMenuOpen(false)}
              className={`px-3 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between ${
                location.pathname === "/pricing"
                  ? "bg-neutral-100 text-neutral-950"
                  : "text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950"
              }`}
            >
              <span>Pricing</span>
              <ArrowRight size={14} className="text-neutral-400" />
            </Link>

            <div className="h-px bg-neutral-200 my-1.5" />

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleAuthAction();
              }}
              className="w-full py-3 bg-neutral-950 text-white text-sm font-medium rounded-full shadow-sm hover:bg-neutral-800 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] active:scale-[0.97] flex items-center justify-center gap-2"
            >
              {isLoggedIn ? <Layout size={16} /> : <Github size={16} />}
              {isLoggedIn ? "Open Dashboard" : "Log In with GitHub"}
            </button>
          </div>
        </div>
      )}
    </nav>
  );
}
