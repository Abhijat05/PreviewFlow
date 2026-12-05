import React from "react";
import {
  Badge,
  Bar,
  BrandMark,
  Count,
  Meter,
  Roll,
  Stage,
  type Act,
} from "./kit";
import "./PreviewDashboardEmptyStage.css";

type EmptyState = {
  step: "Queued" | "Building" | "Live";
  progress: number;
  seconds: number;
};

const INITIAL: EmptyState = {
  step: "Queued",
  progress: 0.12,
  seconds: 0,
};

const POSTER: EmptyState = {
  step: "Live",
  progress: 1,
  seconds: 12,
};

async function script(a: Act<EmptyState>) {
  await a.wait(450);
  await a.set({ step: "Building", progress: 0.65, seconds: 7 });
  await a.wait(850);
  await a.set({ step: "Live", progress: 1, seconds: 12 });
  await a.wait(2200);
  await a.snap(INITIAL);
}

const CAN_RUN_STAGE =
  typeof window !== "undefined" &&
  typeof ResizeObserver === "function" &&
  typeof IntersectionObserver === "function";

export default function PreviewDashboardEmptyStage() {
  if (!CAN_RUN_STAGE) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-5 text-left">
        <div className="flex items-center justify-between text-xs font-semibold text-neutral-800">
          <span>acme/web-app</span>
          <span className="font-mono text-emerald-700">Webhook active</span>
        </div>
        <p className="mt-2 text-xs font-mono text-neutral-600">
          PR #1 · feat/onboarding · pr-1.previewflow.app
        </p>
      </div>
    );
  }

  return (
    <Stage
      width={620}
      height={226}
      compact={{ below: 540, width: 340, height: 220 }}
      initial={INITIAL}
      poster={POSTER}
      script={script}
      className="pf-dash-empty-stage"
    >
      {(s, _rect, layout) => (
        <div className="pf-de-card">
          <div className="pf-de-head">
            <div className="pf-de-repo">
              <BrandMark brand="github" size={15} tile={false} />
              <span>acme/web-app</span>
            </div>
            <Badge tone="neutral">Webhook active</Badge>
          </div>

          <div className="pf-de-row">
            <div className="pf-de-top">
              <div className="pf-de-pr">
                <span>PR #1</span>
                <span className="pf-de-branch">feat/onboarding</span>
              </div>
              <Badge
                tone={
                  s.step === "Live"
                    ? "success"
                    : s.step === "Building"
                      ? "warning"
                      : "neutral"
                }
                dot
              >
                <Roll>{s.step}</Roll>
              </Badge>
            </div>

            <div className="pf-de-foot">
              <div className="pf-de-meter-wrap">
                <Meter
                  className="pf-de-meter"
                  value={s.progress}
                  tone={s.step === "Live" ? "success" : "accent"}
                />
                <span>
                  <Count value={s.seconds} duration={500} />s
                </span>
              </div>
              {layout === "wide" && (
                <span className="pf-de-url">pr-1.previewflow.app</span>
              )}
            </div>
          </div>

          <div className="pf-de-filler" data-crop>
            <Bar w={132} h={7} tone={2} />
            <Bar w={58} h={16} r={8} tone={2} />
          </div>
        </div>
      )}
    </Stage>
  );
}
