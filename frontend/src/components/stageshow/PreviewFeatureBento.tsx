import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Box, Code2, Cpu, FileCode2, Server, Zap } from "lucide-react";
import {
  Badge,
  BrandMark,
  Caret,
  Chart,
  Connector,
  Count,
  Meter,
  Prompt,
  Roll,
  Stage,
  Window,
  useReducedMotion,
  type Act,
} from "./kit";
import "./PreviewFeatureBento.css";

const LEAD = 360;
type Beat = { on: boolean; fill?: boolean };
const BEFORE: Beat = { on: false, fill: false };
const AFTER: Beat = { on: true, fill: true };

function usePictureWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      if (node.clientWidth > 0) setWidth(node.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
}

function useInViewOnce(delay = 250) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    let timer = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        timer = window.setTimeout(() => setSeen(true), delay);
      },
      { threshold: 0.35 }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(timer);
    };
  }, [delay]);

  return [ref, seen] as const;
}

/* --- Tile 1: Hero Terminal Build --- */
const buildScript = async (a: Act<Beat>) => {
  await a.wait(LEAD);
  await a.set({ on: true });
  await a.wait(650);
  await a.set({ on: true, fill: true });
};

function BuildTile() {
  const [ref, width] = usePictureWidth();
  const compact = width < 460;

  return (
    <section className="pf-cell pf-cell--hero">
      <p className="pf-copy">
        <b>Isolated container builds.</b> PreviewFlow fetches your PR ref, compiles inside Docker, and streams logs live.
      </p>
      <div ref={ref} className="pf-picture">
        <Stage<Beat>
          width={width}
          height={230}
          initial={BEFORE}
          poster={AFTER}
          play="once"
          script={buildScript}
          className="pf-stage"
        >
          {(s) => (
            <Window
              chrome="terminal"
              lights="grey"
              title={compact ? "runner" : "previewflow-runner — zsh"}
              className="pf-term-win"
              data-on={s.on || undefined}
            >
              <div className="pf-term-body">
                <Prompt path="~/api-service">git fetch origin pull/148/head</Prompt>
                <div className="pf-term-line" style={{ transitionDelay: "80ms" }}>
                  <span className="dim">Steps</span>
                  <Meter className="pf-term-meter" value={s.fill ? 1 : 0} tone="success" />
                  <span>
                    <Count value={s.fill ? 14 : 0} duration={900} />
                    <span className="dim">/14</span>
                  </span>
                </div>
                <div className="pf-term-line ok" style={{ transitionDelay: "200ms" }}>
                  <span>✓ Healthy in 14s</span>
                  <span className="dim">
                    {compact ? "pr-148.previewflow.app" : "https://pr-148.previewflow.app"}
                  </span>
                  <Caret />
                </div>
              </div>
            </Window>
          )}
        </Stage>
      </div>
    </section>
  );
}

/* --- Tile 2: Container Sandbox Stat --- */
function SandboxStatTile() {
  const reduced = useReducedMotion();
  const [ref, seen] = useInViewOnce(220);

  return (
    <section className="pf-cell pf-cell--stat">
      <p className="pf-copy">
        <b>Predictable sandboxes.</b> Hard container caps keep noisy PR builds isolated from other previews.
      </p>
      <div ref={ref} className="pf-stat-box">
        <span className="pf-stat-lead">Non-root memory limit</span>
        <div className="pf-stat-num">
          <Count value={seen || reduced ? 512 : 0} duration={1100} />
          <span className="pf-stat-unit">MB</span>
        </div>
        <span className="pf-stat-meta">1.0 vCPU · 100 PIDs · cap-drop ALL</span>
      </div>
    </section>
  );
}

/* --- Tile 3: Webhook to Sandbox Diagram --- */
const diagramScript = async (a: Act<Beat>) => {
  await a.wait(LEAD + 120);
  await a.set({ on: true });
  await a.wait(500);
  await a.set({ on: true, fill: true });
};

function WebhookDiagramTile() {
  const [ref, width] = usePictureWidth();

  return (
    <section className="pf-cell pf-cell--diagram">
      <p className="pf-copy">
        <b>Signed webhooks.</b> Every GitHub event verifies with per-project HMAC-SHA256 secrets.
      </p>
      <div ref={ref} className="pf-picture">
        <Stage<Beat>
          width={width}
          height={212}
          initial={BEFORE}
          poster={AFTER}
          play="once"
          script={diagramScript}
          className="pf-stage"
        >
          {(s, rect) => {
            const r1 = rect("diag-pr");
            const r2 = rect("diag-hmac");
            const r3 = rect("diag-box");
            const ready = r1.width > 0 && r2.width > 0 && r3.width > 0;

            const c1From = { x: r1.x + r1.width + 4, y: r1.y + r1.height / 2 };
            const c1To = { x: r2.x - 4, y: r2.y + r2.height / 2 };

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
                      show={s.on}
                    />
                    <Connector
                      from={c2From}
                      to={c2To}
                      route="straight"
                      arrow
                      dots="none"
                      show={Boolean(s.fill)}
                      label="Verified"
                      labelAt={0.5}
                    />
                  </>
                )}

                <div
                  className="pf-diag-node"
                  data-target="diag-pr"
                  data-lit={s.on}
                  style={{ left: 26, top: 30 }}
                >
                  <BrandMark brand="github" size={14} tile={false} />
                  <span>PR Event</span>
                </div>

                <div
                  className="pf-diag-node pf-diag-node--col"
                  data-target="diag-hmac"
                  data-lit={s.on}
                  style={{ right: 26, top: 30 }}
                >
                  <span>HMAC-SHA256</span>
                </div>

                <div
                  className="pf-diag-node pf-diag-node--col"
                  data-target="diag-box"
                  data-lit={Boolean(s.fill)}
                  style={{ right: 26, top: 146 }}
                >
                  <span>Container</span>
                  <span className="pf-diag-sub">:4173</span>
                </div>
              </>
            );
          }}
        </Stage>
      </div>
    </section>
  );
}

/* --- Tile 4: Live Health Probes Component --- */
const healthScript = async (a: Act<Beat>) => {
  await a.wait(LEAD + 200);
  await a.set({ on: true });
  await a.wait(700);
  await a.set({ on: true, fill: true });
};

const LATENCY_SERIES = [42, 36, 31, 29, 25, 27, 24, 22, 24];

function HealthProbeTile() {
  const [ref, width] = usePictureWidth();
  const compact = width < 440;
  const chartWidth = compact ? 110 : 196;

  return (
    <section className="pf-cell pf-cell--health">
      <p className="pf-copy">
        <b>Self-healing previews.</b> Continuous HTTP health probes restart crashed containers automatically.
      </p>
      <div ref={ref} className="pf-picture">
        <Stage<Beat>
          width={width}
          height={212}
          initial={BEFORE}
          poster={AFTER}
          play="once"
          script={healthScript}
          className="pf-stage"
        >
          {(s) => (
            <div className="pf-health-card">
              <div className="pf-health-head">
                <div className="pf-health-title">
                  <span>GET /healthz</span>
                  <span style={{ color: "var(--ss-text)", fontWeight: 500 }}>
                    storefront-pr-92
                  </span>
                </div>
                <Badge tone={s.fill ? "success" : "warning"} dot>
                  <Roll>{s.fill ? "Healthy" : "Probing"}</Roll>
                </Badge>
              </div>

              <div className="pf-health-body">
                <div className="pf-health-metric">
                  <div className="pf-health-val">
                    <Count value={s.fill ? 24 : 42} duration={650} />
                    <span style={{ fontSize: 14, fontWeight: 600, color: "var(--pf-ink-2)", marginLeft: 3 }}>
                      ms
                    </span>
                  </div>
                  <span className="pf-health-cap">Median probe latency · 0 restarts</span>
                </div>

                <Chart
                  data={LATENCY_SERIES}
                  width={chartWidth}
                  height={56}
                  show={s.on}
                  area
                  dot
                />
              </div>
            </div>
          )}
        </Stage>
      </div>
    </section>
  );
}

/* --- Tile 5: Zero-Config Framework Collection --- */
const STACKS = [
  { name: "Vite / React", port: ":80", image: "nginx:alpine", Icon: Zap },
  { name: "Next.js", port: ":3000", image: "node:18-alpine", Icon: Code2 },
  { name: "Node.js API", port: ":3000", image: "node:18-alpine", Icon: Server },
  { name: "Static SPA", port: ":80", image: "nginx:alpine", Icon: FileCode2 },
  { name: "Custom Dockerfile", port: "custom", image: "user-defined", Icon: Box },
  { name: "Resource Telemetry", port: "live", image: "CPU · RAM · I/O", Icon: Cpu },
];

function StacksTile() {
  return (
    <section className="pf-cell pf-cell--stacks">
      <p className="pf-copy">
        <b>Zero-config framework detection.</b> Inspects repository files to choose the build template, port, and container image.
      </p>
      <div className="pf-stacks-track">
        {STACKS.map(({ name, port, image, Icon: StackIcon }) => (
          <div key={name} className="pf-stack-pill">
            <StackIcon size={15} className="text-neutral-700 shrink-0" />
            <span>{name}</span>
            <span className="pf-stack-meta">{port}</span>
            <span className="pf-stack-meta">· {image}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function PreviewFeatureBento() {
  return (
    <div className="pf-bento">
      <div className="pf-grid">
        <BuildTile />
        <SandboxStatTile />
        <WebhookDiagramTile />
        <HealthProbeTile />
        <StacksTile />
      </div>
    </div>
  );
}
