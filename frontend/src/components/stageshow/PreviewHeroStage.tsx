import React from "react";
import {
  Badge,
  Bar,
  BrandMark,
  Button,
  Caret,
  Divider,
  Prompt,
  Roll,
  Stage,
  States,
  Text,
  Window,
  type Act,
} from "./kit";
import "./PreviewHeroStage.css";

type BuildStatus = "Queued" | "Building" | "Healthy";

type HeroState = {
  status: BuildStatus;
  termStep: number;
  botShow: boolean;
  copied: boolean;
  sandboxMem: string;
};

const INITIAL: HeroState = {
  status: "Queued",
  termStep: 1,
  botShow: false,
  copied: false,
  sandboxMem: "512MB cap",
};

const POSTER: HeroState = {
  status: "Healthy",
  termStep: 4,
  botShow: true,
  copied: false,
  sandboxMem: "148MB / 512MB",
};

const REST = {
  wide: { x: 460, y: 205 },
  compact: { x: 255, y: 215 },
};

async function script(a: Act<HeroState>) {
  await a.wait(550);

  // Beat 1: Webhook received -> container build begins
  await a.set({ status: "Building", termStep: 2 });
  await a.wait(700);

  // Beat 2: Vite detected, sandbox running
  await a.set({ termStep: 3 });
  await a.wait(850);

  // Beat 3: Container passes health probe & bot posts URL to PR
  await a.set({
    status: "Healthy",
    termStep: 4,
    sandboxMem: "148MB / 512MB",
    botShow: true,
  });
  await a.wait(650);

  // Beat 4: Cursor moves to Copy URL on the GitHub bot comment and clicks it
  await a.move("bot-copy");
  await a.wait(280);
  await a.click();
  await a.set({ copied: true });
  await a.move("rest");
  await a.wait(2100);

  // Clean reset with no jump at loop seam
  await a.set({ botShow: false, copied: false });
  await a.wait(320);
  await a.snap(INITIAL);
}

function statusTone(status: BuildStatus) {
  if (status === "Healthy") return "success";
  if (status === "Building") return "warning";
  return "neutral";
}

export default function PreviewHeroStage() {
  return (
    <Stage
      width={880}
      height={410}
      compact={{ below: 640, width: 358, height: 390 }}
      initial={INITIAL}
      poster={POSTER}
      script={script}
      cursor={{ at: REST, style: "arrow", ripple: true }}
      className="pf-hero-stage"
    >
      {(s, _rect, layout) => (
        <>
          {/* Hero Workspace Window */}
          <Window
            url="app.previewflow.dev/projects/web-app"
            urlShape="pill"
            className="pf-window"
          >
            <div className="pf-shell">
              {layout === "wide" && (
                <aside className="pf-sidebar">
                  <div className="pf-repo">
                    <BrandMark brand="github" size={16} tile={false} />
                    <Text className="pf-repo-name">web-app</Text>
                  </div>

                  <div className="pf-nav">
                    <div className="pf-nav-active">
                      <span>Previews</span>
                      <Badge tone="neutral">2</Badge>
                    </div>
                    <div className="pf-nav-item">
                      <Bar w={12} h={12} r={3} tone={3} />
                      <Bar w={64} h={7} tone={2} />
                    </div>
                    <div className="pf-nav-item">
                      <Bar w={12} h={12} r={3} tone={3} />
                      <Bar w={52} h={7} tone={2} />
                    </div>
                  </div>

                  <div className="pf-sidebar-foot">
                    <Bar w={46} h={6} tone={2} />
                    <Bar w={86} h={6} tone={3} />
                  </div>
                </aside>
              )}

              <div className="pf-main">
                <div className="pf-main-head">
                  <div>
                    <div className="pf-main-title">Pull request previews</div>
                    <div className="pf-main-sub">
                      Isolated Docker containers · HMAC-SHA256 verified
                    </div>
                  </div>
                  {layout === "wide" && (
                    <Badge tone="neutral">Vite · node:18-alpine</Badge>
                  )}
                </div>

                <div className="pf-pr-list">
                  {/* Focal PR #142 row */}
                  <div
                    className="pf-pr-card"
                    data-active={s.status === "Healthy"}
                    data-target="pr-row"
                  >
                    <div className="pf-pr-top">
                      <div className="pf-pr-id">
                        <span className="pf-pr-num">PR #142</span>
                        <span className="pf-pr-branch">feat/roobert-type</span>
                      </div>
                      <Badge tone={statusTone(s.status)} dot>
                        <Roll>{s.status}</Roll>
                      </Badge>
                    </div>

                    <div className="pf-pr-bottom">
                      <div className="pf-pr-meta">
                        <span>a1b2c3d</span>
                        <Divider vertical inset={2} />
                        <Roll>{s.sandboxMem}</Roll>
                      </div>
                      <span className="pf-url-text" style={{ color: "var(--ss-text-strong)" }}>
                        pr-142.previewflow.app
                      </span>
                    </div>
                  </div>

                  {/* Settled context row */}
                  {layout === "wide" && (
                    <div className="pf-pr-card">
                      <div className="pf-pr-top">
                        <div className="pf-pr-id">
                          <span className="pf-pr-num">PR #139</span>
                          <span className="pf-pr-branch">fix/webhook-hmac</span>
                        </div>
                        <Badge tone="success" dot>
                          Healthy
                        </Badge>
                      </div>
                      <div className="pf-pr-bottom">
                        <div className="pf-pr-meta">
                          <span>9e4f110</span>
                          <Divider vertical inset={2} />
                          <span>112MB / 512MB</span>
                        </div>
                        <span className="pf-url-text" style={{ color: "var(--ss-text)" }}>
                          pr-139.previewflow.app
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Bottom filler row cropped cleanly by window edge */}
                  {layout === "wide" && (
                    <div className="pf-pr-card" data-crop>
                      <div className="pf-pr-top">
                        <div className="pf-pr-id">
                          <Bar w={52} h={8} tone={3} />
                          <Bar w={92} h={16} r={5} tone={2} />
                        </div>
                        <Bar w={56} h={18} r={9} tone={2} />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Window>

          {/* Satellite 1: Isolated Build Terminal (wide view) */}
          {layout === "wide" && (
            <Window
              chrome="terminal"
              title="previewflow-runner — docker"
              className="pf-terminal"
            >
              <div className="pf-terminal-body">
                <Prompt path="~/web-app">git push origin feat/roobert-type</Prompt>
                <div className="pf-term-line dim" data-show={s.termStep >= 1}>
                  remote: webhook signature verified
                </div>
                <div className="pf-term-line" data-show={s.termStep >= 2}>
                  ▸ Detected Vite · 512MB / 1 vCPU sandbox
                </div>
                <div className="pf-term-line" data-show={s.termStep >= 3}>
                  ▸ Streaming build logs via Socket.IO...
                </div>
                <div className="pf-term-line ok" data-show={s.termStep >= 4}>
                  ✓ Healthy on :4173 · comment posted
                  <Caret />
                </div>
              </div>
            </Window>
          )}

          {/* Satellite 2: Automated GitHub PR Comment */}
          <div className="pf-bot-sat" data-show={s.botShow}>
            <div className="pf-bot-head">
              <div className="pf-bot-author">
                <BrandMark brand="github" size={14} tile={false} />
                <span>PreviewFlow Bot</span>
              </div>
              <Badge tone="success">PR #142</Badge>
            </div>
            <div className="pf-bot-msg">
              Preview container is running for commit <span style={{ fontFamily: "var(--ss-mono)" }}>a1b2c3d</span>.
            </div>
            <div className="pf-bot-foot">
              <div className="pf-bot-url">https://pr-142.previewflow.app</div>
              <Button
                variant={s.copied ? "primary" : "secondary"}
                size="small"
                data-target="bot-copy"
                data-cursor="pointer"
              >
                <States
                  value={s.copied ? "copied" : "copy"}
                  states={{
                    copy: "Copy URL",
                    copied: "Copied",
                  }}
                />
              </Button>
            </div>
          </div>

          <span
            data-target="rest"
            style={{
              position: "absolute",
              left: REST[layout].x,
              top: REST[layout].y,
            }}
          />
        </>
      )}
    </Stage>
  );
}
