# Rehearsal: PreviewFlow Stageshow Showcase

## 1. PreviewHeroStage
- Gold: `linear` + `hero-demo` (real `Window` `sidebar` + `toolbar`, single `chrome="terminal"` satellite on lower-right margin, anchored `Toast` instead of stacked twin satellites, `data-crop` filler rows bleeding past bottom)
- Beats: 1 Queued + PR push -> 2 Building (`Roll` + `Count` timer) -> 3 Healthy (`Chart` sparkline + terminal complete) -> 4 Cursor clicks `Copy URL` (`States` -> `Copied` + `Toast` confirmation), loop ~5.5s active + 2.2s hold
- Compact: `358 × 396` dedicated mobile layout (single-column workspace + bottom runner terminal)

## 2. PreviewFeatureBento
- Gold: `ruled-bento` + `bento` (1px ruled container, mixed `2+1` / `1+2` / `3` spans, `Window` chrome once on Tile 1 only, contrasting tile kinds across neighbors, `ResizeObserver`-measured `Stage` per UI/diagram tile)
- Tiles:
  1. `2×1` Hero UI (`Window chrome="terminal"` + `Meter` + `Count` 14/14)
  2. `1×1` Stat (`512 MB` non-root cap with `Count`)
  3. `1×1` Diagram (`Connector` step routes from `PR Event` -> `HMAC Check` -> `Container`)
  4. `2×1` Component (`GET /healthz` card + `Roll` + `Count` latency + `Chart` sparkline, no window chrome)
  5. `3×1` Collection (supported framework/runtime pills)

## Verification & Gaps
- Build/Lint/Tests: `vite build`, `eslint .`, and `vitest run` (12 files / 63 tests) passed after edits.
- Not checked: `scripts/film.mjs --gate` headless Chrome contact sheets and `scripts/layout.mjs` (`playwright-core` / `film.mjs` not installed in workspace).
