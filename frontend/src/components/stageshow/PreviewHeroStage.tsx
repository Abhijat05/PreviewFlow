import React from "react";
import {
  Avatar,
  Badge,
  Bar,
  BrandMark,
  Button,
  Caret,
  Chart,
  Count,
  Divider,
  Icon,
  Meter,
  Prompt,
  Roll,
  Stage,
  States,
  Text,
  Toast,
  Window,
  type Act,
} from "./kit";
import "./PreviewHeroStage.css";

type BuildStatus = "Queued" | "Building" | "Healthy";

type HeroState = {
  status: BuildStatus;
  termStep: number;
  durationSec: number;
  cpuPct: number;
  copied: boolean;
  healthy: boolean;
};

const INITIAL: HeroState = {
  status: "Queued",
  termStep: 1,
  durationSec: 0,
  cpuPct: 0,
  copied: false,
  healthy: false,
};

const POSTER: HeroState = {
  status: "Healthy",
  termStep: 4,
  durationSec: 14,
  cpuPct: 14,
  copied: false,
  healthy: true,
};

const CPU_SERIES = [18, 26, 22, 34, 21, 16, 14];

const REST = {
  wide: { x: 460, y: 185 },
  compact: { x: 265, y: 170 },
};

async function script(a: Act<HeroState>) {
  await a.wait(550);

  // Beat 1: Signed webhook received -> container build starts
  await a.set({ status: "Building", termStep: 2, durationSec: 6 });
  await a.wait(750);

  // Beat 2: Vite template detected & sandbox running
  await a.set({ termStep: 3, durationSec: 11 });
  await a.wait(850);

  // Beat 3: Health probe passes, telemetry sparkline draws, GitHub PR commented
  await a.set({
    status: "Healthy",
    termStep: 4,
    durationSec: 14,
    cpuPct: 14,
    healthy: true,
  });
  await a.wait(650);

  // Beat 4: Cursor moves to Copy URL on PR #142 and clicks
  await a.move("copy-btn");
  await a.wait(280);
  await a.click();
  await a.set({ copied: true });
  await a.move("rest");
  await a.wait(2200);

  // Reset cleanly with no jump at seam
  await a.set({ copied: false });
  await a.wait(280);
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
      width={920}
      height={430}
      compact={{ below: 640, width: 358, height: 396 }}
      initial={INITIAL}
      poster={POSTER}
      script={script}
      cursor={{ at: REST, style: "arrow", ripple: true }}
      className="pf-hero-stage"
    >
      {(s, _rect, layout) => (
        <>
          <Window
            title="Pull requests"
            url="app.previewflow.dev/web-app"
            urlShape="pill"
            sidebarWidth={layout === "wide" ? 168 : undefined}
            sidebar={
              layout === "wide" ? (
                <div className="pf-side">
                  <div className="pf-side-brand">
                    <BrandMark brand="github" size={16} tile={false} />
                    <Text className="pf-side-repo">web-app</Text>
                  </div>

                  <div className="pf-side-nav">
                    <div className="pf-side-active">
                      <span>Previews</span>
                      <Badge tone="neutral">2</Badge>
                    </div>
                    <div className="pf-side-item">
                      <Bar w={12} h={12} r={3} tone={3} />
                      <Bar w={68} h={6} tone={2} />
                    </div>
                    <div className="pf-side-item">
                      <Bar w={12} h={12} r={3} tone={3} />
                      <Bar w={54} h={6} tone={2} />
                    </div>
                    <div className="pf-side-item">
                      <Bar w={12} h={12} r={3} tone={3} />
                      <Bar w={60} h={6} tone={2} />
                    </div>
                  </div>

                  <div className="pf-side-quota">
                    <div className="pf-side-quota-row">
                      <span>Build slots</span>
                      <span style={{ fontFamily: "var(--ss-mono)" }}>2 / 3</span>
                    </div>
                    <Meter value={s.status === "Building" ? 1 : 0.66} tone="accent" />
                  </div>
                </div>
              ) : undefined
            }
            toolbar={
              layout === "wide" ? (
                <div className="pf-toolbar-meta">
                  <Badge tone="neutral">Vite · node:18-alpine</Badge>
                </div>
              ) : undefined
            }
            className="pf-window"
          >
            <div className="pf-main">
              <div className="pf-subhead">
                <span className="pf-subhead-label">
                  Isolated 512MB sandboxes · HMAC-SHA256 webhooks
                </span>
                {layout === "wide" && (
                  <span className="pf-subhead-label" style={{ fontFamily: "var(--ss-mono)" }}>
                    2 active
                  </span>
                )}
              </div>

              <div className="pf-list">
                {/* Focal PR #142 */}
                <div className="pf-row-card" data-focal="true" data-target="pr-row">
                  <div className="pf-row-top">
                    <div className="pf-row-left">
                      <Avatar name="Abhijat" tone="accent" size={22} />
                      <div className="pf-row-title">
                        <span className="pf-pr-num">PR #142</span>
                        <span className="pf-branch">feat/roobert-type</span>
                      </div>
                    </div>

                    <div className="pf-row-right">
                      <Badge tone={statusTone(s.status)} dot>
                        <Roll>{s.status}</Roll>
                      </Badge>
                      <Button
                        variant={s.copied ? "primary" : "secondary"}
                        size="small"
                        data-target="copy-btn"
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

                  <div className="pf-row-sub">
                    <div className="pf-row-metrics">
                      <span>a1b2c3d</span>
                      <Divider vertical inset={2} />
                      <span>
                        <Count value={s.durationSec} duration={500} />s
                      </span>
                      {layout === "wide" && (
                        <>
                          <Divider vertical inset={2} />
                          <div className="pf-spark-wrap">
                            <span>
                              CPU <Count value={s.cpuPct} duration={500} />%
                            </span>
                            <Chart
                              data={CPU_SERIES}
                              width={52}
                              height={16}
                              show={s.healthy}
                              area
                              dot
                            />
                          </div>
                        </>
                      )}
                    </div>

                    <span className="pf-url-pill">pr-142.previewflow.app</span>
                  </div>
                </div>

                {/* Neighbor real rows so the pane is populated cleanly */}
                <div className="pf-row-card">
                  <div className="pf-row-top">
                    <div className="pf-row-left">
                      <Avatar name="Maya" size={22} />
                      <div className="pf-row-title">
                        <span className="pf-pr-num">PR #139</span>
                        <span className="pf-branch">fix/webhook-hmac</span>
                      </div>
                    </div>
                    <div className="pf-row-right">
                      <Badge tone="success" dot>
                        Healthy
                      </Badge>
                    </div>
                  </div>
                </div>

                {/* Cropped filler rows under the lower-right satellite */}
                {layout === "wide" && (
                  <div className="pf-row-card" data-crop>
                    <div className="pf-row-top">
                      <div className="pf-row-left">
                        <Bar w={22} h={22} r={11} tone={2} />
                        <Bar w={52} h={8} tone={3} />
                        <Bar w={104} h={16} r={5} tone={2} />
                      </div>
                      <Bar w={58} h={18} r={9} tone={2} />
                    </div>
                  </div>
                )}

                {layout === "wide" && (
                  <div className="pf-row-card" data-crop>
                    <div className="pf-row-top">
                      <div className="pf-row-left">
                        <Bar w={22} h={22} r={11} tone={2} />
                        <Bar w={48} h={8} tone={3} />
                        <Bar w={86} h={16} r={5} tone={2} />
                      </div>
                      <Bar w={58} h={18} r={9} tone={2} />
                    </div>
                  </div>
                )}
              </div>

              {/* Anchored Toast confirmation when URL is copied */}
              {layout === "wide" && (
                <div className="pf-toast-slot">
                  <Toast show={s.copied} icon={<Icon name="check" size={13} />}>
                    Preview URL copied for PR #142
                  </Toast>
                </div>
              )}
            </div>
          </Window>

          {/* Single Satellite: Docker Build Terminal straddling lower-right margin */}
          <Window
            chrome="terminal"
            title={layout === "wide" ? "previewflow-runner — docker" : "runner — docker"}
            className="pf-terminal"
          >
            <div className="pf-terminal-body">
              <Prompt path="~/web-app">git push origin feat/roobert-type</Prompt>
              <div className="pf-term-line dim" data-show={s.termStep >= 1}>
                remote: HMAC-SHA256 signature verified
              </div>
              <div className="pf-term-line" data-show={s.termStep >= 2}>
                ▸ Detected Vite · 512MB / 1 vCPU sandbox
              </div>
              {layout === "wide" && (
                <div className="pf-term-line" data-show={s.termStep >= 3}>
                  ▸ Streaming stdout via Socket.IO...
                </div>
              )}
              <div className="pf-term-line ok" data-show={s.termStep >= 4}>
                ✓ Healthy on :4173 · PR #142 commented
                <Caret />
              </div>
            </div>
          </Window>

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
