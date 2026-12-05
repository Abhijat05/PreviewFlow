import React, { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import {
  Badge,
  BrandMark,
  Button,
  Caret,
  Check,
  Connector,
  Count,
  Divider,
  Meter,
  Prompt,
  Roll,
  Stage,
  States,
  Window,
} from "./kit";
import { SafeTextMorph } from "../ui/text-morph.jsx";
import "./PreviewWorkflowShowcase.css";

const STEPS = [
  {
    id: 1,
    code: "01",
    title: "Open or update a PR",
    desc: "GitHub sends a signed webhook to PreviewFlow whenever a pull request opens or receives a commit.",
    tag: "HMAC-SHA256 verified",
    anchorProgress: 0.05,
  },
  {
    id: 2,
    code: "02",
    title: "Build in an isolated container",
    desc: "PreviewFlow detects your framework, builds inside a 512MB non-root Docker sandbox, and streams stdout live.",
    tag: "512MB · 1 vCPU sandbox",
    anchorProgress: 0.5,
  },
  {
    id: 3,
    code: "03",
    title: "Review on a live URL",
    desc: "Our bot posts the live URL on your pull request. When the PR merges or closes, the container tears down automatically.",
    tag: "Auto-cleanup armed",
    anchorProgress: 0.9,
  },
];

const STICKY_TOP = 64;

function stepFromProgress(p) {
  if (p >= 0.66) return 3;
  if (p >= 0.33) return 2;
  return 1;
}

export default function PreviewWorkflowShowcase({ onCopyUrl }) {
  const trackRef = useRef(null);
  const stickyRef = useRef(null);

  const [activeStep, setActiveStep] = useState(1);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const updateFromScroll = () => {
      const track = trackRef.current;
      const sticky = stickyRef.current;
      if (!track || !sticky) return;

      // Only drive by sticky runway progress on desktop (>= 1024px)
      if (window.innerWidth < 1024) return;

      const trackRect = track.getBoundingClientRect();
      const stickyRect = sticky.getBoundingClientRect();
      const travel = Math.max(1, trackRect.height - stickyRect.height);
      const raw = (STICKY_TOP - trackRect.top) / travel;
      const clamped = Math.max(0, Math.min(1, raw));

      setScrollProgress(clamped);
      setActiveStep(stepFromProgress(clamped));
    };

    updateFromScroll();
    window.addEventListener("scroll", updateFromScroll, { passive: true });
    window.addEventListener("resize", updateFromScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateFromScroll);
      window.removeEventListener("resize", updateFromScroll);
    };
  }, []);

  const handleSelectStep = (step) => {
    setActiveStep(step.id);

    const track = trackRef.current;
    const sticky = stickyRef.current;
    if (track && sticky && window.innerWidth >= 1024) {
      const trackRect = track.getBoundingClientRect();
      const stickyRect = sticky.getBoundingClientRect();
      const travel = Math.max(1, trackRect.height - stickyRect.height);
      const targetTop =
        window.scrollY + trackRect.top - STICKY_TOP + travel * step.anchorProgress;
      window.scrollTo({ top: targetTop, behavior: "smooth" });
    }
  };

  const handleCopy = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText("https://pr-204.previewflow.app");
    }
    setCopied(true);
    onCopyUrl?.();
    setTimeout(() => setCopied(false), 1800);
  };

  const activeMeta = STEPS.find((s) => s.id === activeStep) || STEPS[0];

  return (
    <div ref={trackRef} className="lg:min-h-[145vh] relative">
      <div
        ref={stickyRef}
        className="lg:sticky lg:top-16 lg:min-h-[calc(100vh-4rem)] lg:flex lg:flex-col lg:justify-center lg:py-6"
      >
        <div className="mb-8 max-w-2xl">
          <p className="text-[11px] font-mono font-semibold uppercase tracking-widest text-neutral-500 mb-2.5">
            How it works
          </p>
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-neutral-950 mb-2.5">
            From git push to a live preview
          </h2>
          <p className="text-neutral-600 text-base md:text-lg leading-relaxed">
            Scroll through the pipeline or select a stage to trace from webhook verification to container teardown.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left: Scroll-Driven Pipeline Steps */}
        <div className="lg:col-span-5 flex flex-col gap-3">
          {STEPS.map((step) => {
            const isActive = activeStep === step.id;
            const isComplete = activeStep > step.id;

            // Progress bar inside the active card during desktop scroll
            const bandStart = (step.id - 1) / 3;
            const bandFill = Math.max(
              0,
              Math.min(1, (scrollProgress - bandStart) * 3)
            );

            return (
              <button
                key={step.id}
                type="button"
                onClick={() => handleSelectStep(step)}
                aria-pressed={isActive}
                className={`w-full text-left rounded-2xl p-5 border transition-all duration-200 relative overflow-hidden ${
                  isActive
                    ? "bg-white border-neutral-900/20 shadow-md"
                    : "bg-white/60 border-neutral-200/80 hover:bg-white hover:border-neutral-300"
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-mono font-bold shrink-0 transition-colors ${
                      isActive
                        ? "bg-neutral-950 text-white"
                        : isComplete
                          ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                          : "bg-neutral-100 text-neutral-600"
                    }`}
                  >
                    {step.code}
                  </span>

                  <div className="min-w-0 flex-1">
                    <h3
                      className={`text-base font-bold tracking-tight transition-colors ${
                        isActive ? "text-neutral-950" : "text-neutral-800"
                      }`}
                    >
                      {step.title}
                    </h3>
                    <p className="text-sm text-neutral-600 leading-relaxed mt-1.5">
                      {step.desc}
                    </p>
                  </div>
                </div>

                {isActive && (
                  <div
                    aria-hidden="true"
                    className="hidden lg:block absolute bottom-0 left-0 right-0 h-0.5 bg-neutral-100"
                  >
                    <div
                      className="h-full bg-neutral-950 transition-[width] duration-150"
                      style={{ width: `${Math.max(12, Math.round(bandFill * 100))}%` }}
                    />
                  </div>
                )}
              </button>
            );
          })}

          {/* Scroll Status & Quick Jump */}
          <div className="flex items-center justify-between px-1 pt-2 text-xs text-neutral-500">
            <div className="flex items-center gap-2 font-mono">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <SafeTextMorph>{activeMeta.tag}</SafeTextMorph>
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden lg:inline font-mono text-[11px] text-neutral-400">
                Scroll to advance
              </span>
              {activeStep > 1 && (
                <button
                  type="button"
                  onClick={() => handleSelectStep(STEPS[0])}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300 hover:text-neutral-950 transition-colors font-medium"
                  title="Return to step 01"
                >
                  <RotateCcw size={11} />
                  <span>Step 01</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Synchronized Stageshow Canvas */}
        <div className="lg:col-span-7">
          <Stage
            width={640}
            height={420}
            compact={{ below: 580, width: 358, height: 470 }}
            className="pf-wf-stage"
          >
            {(_s, rect, layout) => {
              const compact = layout === "compact";
              const r1 = rect("wf-pr");
              const r2 = rect("wf-build");
              const r3 = rect("wf-bot");
              const ready = r1.width > 0 && r2.width > 0 && r3.width > 0;

              const c1From = compact
                ? { x: r1.x + r1.width / 2, y: r1.y + r1.height + 4 }
                : { x: r1.x + r1.width + 4, y: r1.y + r1.height / 2 };
              const c1To = compact
                ? { x: r1.x + r1.width / 2, y: r2.y - 4 }
                : { x: r2.x - 4, y: r1.y + r1.height / 2 };

              const c2X = r2.x + r2.width / 2;
              const c2From = { x: c2X, y: r2.y + r2.height + 4 };
              const c2To = { x: c2X, y: r3.y - 4 };

              return (
                <>
                  {ready && (
                    <>
                      <Connector
                        from={c1From}
                        to={c1To}
                        route="straight"
                        arrow
                        dots="none"
                        show={activeStep >= 2}
                      />
                      <Connector
                        from={c2From}
                        to={c2To}
                        route="straight"
                        arrow
                        dots="none"
                        show={activeStep >= 3}
                        label={compact ? undefined : "URL Posted"}
                        labelAt={0.5}
                      />
                    </>
                  )}

                  {/* Node 1: GitHub PR Event */}
                  <div
                    className="pf-wf-pr"
                    data-target="wf-pr"
                    data-active={activeStep === 1}
                  >
                    <div className="pf-wf-pr-head">
                      <div className="pf-wf-pr-brand">
                        <BrandMark brand="github" size={14} tile={false} />
                        <span>PR #204</span>
                      </div>
                      <Badge tone="success">Open</Badge>
                    </div>

                    <div className="pf-wf-pr-title">
                      feat: checkout drawer states
                    </div>

                    <div className="pf-wf-branches">
                      <span className="pf-wf-chip">feat/drawer</span>
                      <span>→</span>
                      <span className="pf-wf-chip">main</span>
                    </div>

                    <div className="pf-wf-hmac">
                      <span>X-Hub-Signature-256</span>
                      <Check state="on" size={14} />
                    </div>
                  </div>

                  {/* Node 2: Isolated Docker Runner */}
                  <Window
                    chrome="terminal"
                    lights="grey"
                    title="docker — 512m / 1 vCPU"
                    className="pf-wf-build"
                    data-target="wf-build"
                    data-in={activeStep >= 2}
                  >
                    <div className="pf-wf-term-body">
                      <Prompt path="~/web-app">git fetch origin pull/204/head</Prompt>
                      <div className="dim">▸ Detected Vite · node:18-alpine</div>
                      <div className="pf-wf-meter-row">
                        <span className="dim">Build</span>
                        <Meter
                          className="pf-wf-meter"
                          value={activeStep >= 2 ? 1 : 0}
                          tone="success"
                        />
                        <span>
                          <Count value={activeStep >= 2 ? 14 : 0} duration={700} />
                          <span className="dim">/14</span>
                        </span>
                      </div>
                      <div className="ok">
                        {activeStep >= 2 ? "✓ Healthy on :4173" : "Waiting for webhook..."}
                        <Caret />
                      </div>
                    </div>
                  </Window>

                  {/* Node 3: Bot Comment Payoff */}
                  <div
                    className="pf-wf-bot"
                    data-target="wf-bot"
                    data-in={activeStep >= 3}
                  >
                    <div className="pf-wf-bot-top">
                      <div className="pf-wf-bot-meta">
                        <BrandMark brand="github" size={15} tile={false} />
                        <span>PreviewFlow Bot</span>
                        {!compact && (
                          <>
                            <Divider vertical inset={2} />
                            <span className="pf-wf-bot-sub">
                              commit c4d9e1a · auto-teardown armed
                            </span>
                          </>
                        )}
                      </div>
                      <Badge tone={activeStep >= 3 ? "success" : "neutral"} dot>
                        <Roll>{activeStep >= 3 ? "Live" : "Pending"}</Roll>
                      </Badge>
                    </div>

                    <div className="pf-wf-bot-bar">
                      <span className="pf-wf-bot-url">
                        https://pr-204.previewflow.app
                      </span>
                      <Button
                        variant={copied ? "primary" : "secondary"}
                        size="small"
                        onClick={handleCopy}
                      >
                        <States
                          value={copied ? "copied" : "copy"}
                          states={{
                            copy: "Copy URL",
                            copied: "Copied",
                          }}
                        />
                      </Button>
                    </div>
                  </div>
                </>
              );
            }}
          </Stage>
        </div>
        </div>
      </div>
    </div>
  );
}
