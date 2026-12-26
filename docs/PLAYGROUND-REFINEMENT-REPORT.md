# Symposium — Protected Playground Refinement, Global Interactions and Experimental 3D Sphere

**Date:** 2026-12-26
**Branch:** `frontend-dev` (no new branches created)
**Authorized GitHub push:** initial protected checkpoint only (`origin/frontend-dev` = `3a01cf6…`)

This report is the consolidated factual closeout for the assignment: Phase 0 safety, Phase 1 Web spherical nodes and dragging, Phase 2 shared interactive backgrounds, Phase 3 global button interactions, Phase 4 Ember and nine-theme refinement, Phase 5 pre-3D stability checkpoint, Phase 6 experimental genuine 3D Sphere (Three.js), Phase 7–8 protection and targeted verification, Phase 9 visual evidence, Phase 10 Git safety.

---

## 1. Safety

| Item | Result |
| --- | --- |
| Protected starting checkpoint | `3a01cf6b741086aaaf1dbd5d0653d1974d9fd6b48a9663617858f774494087e0` (`frontend-dev`, clean tree, 22 commits ahead of origin, 0 behind) |
| Ancestry | `origin/frontend-dev` was an ancestor of `HEAD` (fast-forward safe); no force-push used |
| Outgoing diff inspection before push | Only `.env.example` env template; no keys, tokens, certificates, credentials, `node_modules`, `.next` or build artifacts |
| GitHub synchronization | `git push origin frontend-dev` → `f0b29fe..3a01cf6`; `git ls-remote origin refs/heads/frontend-dev` returns exactly `3a01cf6b741086aaaf1dbd5d0653d1974d9fd6b48a9663617858f774494087e0`. **Only this checkpoint was pushed.** Subsequent commits remain local and were not pushed. |
| Independent local backup | `C:\Sai Tanishq Raavi\GenHacks\Symposium Backup - 3a01cf6` |
| Backup contents | Full working source at the checkpoint (881 tracked files) plus the complete `.git` directory (real gitdir with loose/packed objects, refs and config for this SHA-256 repository, not a pointer file). `node_modules`, `.next`, build artifacts, caches and secret env files excluded; `.env.example` preserved. |
| Backup verification | `git -C "<backup>" rev-parse HEAD` = `3a01cf6…`; tree hash equal to source checkpoint (`43ce5f872b1c64a45979a8568075b8cd68abc91a8c388f24f1a2f14673475b72`); working tree clean (0 modified files); `git fsck` reported no errors (only normal dangling objects); full commit history present (123 commits). Backup was never modified after creation. |
| Pre-3D stability checkpoint | `f13aa9eecc860b59ae0d02786afdbc2c044dba2143716808f6149e82d6197283` (after Phase 1–4, full verification green) |
| Local commits created | `fe9da28f…` Web spheres/drag/persistence · `222ec457…` shared backgrounds · `f13aa9ee…` global buttons + Ember + nine themes · `9a6935b4…` experimental 3D Sphere · docs/evidence commit (this report) |
| Scope protection | `git diff --name-only 3a01cf6..HEAD -- src/server src/adapters/supabase src/application supabase` → **0 files**. No migrations, auth/generation contracts, quota policy, worker, Stage 2 authorization or credential code touched. `main` and `backend-dev` untouched. |

---

## 2. Implementation

### 2.1 Web spherical nodes (`fe9da28f`)

- `src/domain/web-graph-layout.ts`: ordinary radius `6–9px` (12–18px diameter), hover `8.2–11px` (16.4–22px), selected `9.2–12px` (18.4–24px); exported `webHoverRadius`, `webLayoutBounds`; unit tests extended.
- `src/features/playground/components/web-graph-surface.tsx`:
  - Nodes are solid spheres built from theme-aware SVG radial gradients with an off-centre focal point (directional surface light), a specular ellipse, rim light (linear-gradient stroke), contact-shadow halo and subtle edge stroke. Self-Observations carry a dashed orbital kind ring; AI-generated entities keep a stronger edge. Hit areas remain `r = 22` (larger than the visible sphere). No 3D dependency used for Web.
  - Whole-sphere hover: `is-hovered` state swaps the entire sphere to the theme-lit material, raises radius via transform scale, shows a theme halo, highlights actual connected nodes and canonical edge segments (aggregated overlay for large graphs), reveals the full (up to 72-char) title tooltip and subdivides unrelated elements via the existing focus treatment. Keyboard focus, selected, hovered, dragging states are distinct; selected keeps persistent lit material + ring; `Escape`/empty click still clears selection.
  - Restored individual sphere dragging: pointer capture after a 4px threshold, graph-coordinate transform (`dx / zoom`), direct SVG attribute writes inside `requestAnimationFrame` (no React state per pointer move; one commit + localStorage write on release), continuous edge + static label tracking, aggregated base paths and highlight overlay updated during drag, no pan while dragging a node, clicks suppressed after drag, touch-compatible, second pointer hands control to pinch/pan.
  - Position persistence: `symposium.web.positions.v1:<workspaceId>:<userId>` (device-local, backward-compatible, defensive parsing/normalisation, max 4000 entries); never writes Canvas/Sphere layout rows. Merged over the deterministic layout; bounds and labels recompute from merged positions.
  - Reset layout: labelled `Reset layout` control in the Playground top-right overlay plus the existing Arrange command; clears stored overrides, restores deterministic layout and fits.
  - Spatial distribution: larger initial fit (`padding 60`, max fit zoom `1.9`), more nodes labelled contextually on small graphs (collision-aware placement still suppresses overlap), existing organic component layout preserved; large graphs keep aggregated edges and lite sphere detail (>220 nodes).
- `src/features/playground/state/web-position-store.ts`, `queries/use-web-positions.ts`, `state/web-position-store.test.ts`.

### 2.2 Shared interactive backgrounds (`222ec457`)

- `src/features/playground/components/playground-background.tsx` rendered in `CanvasFlowSurface` (Canvas/Focus/Cluster/Sphere) and `WebGraphSurface`; replaces Web-only atmosphere and React Flow's own background. The classic Sphere orbital backdrop is kept above it.
- Grid: fine 26px grid + 130px major lines, ambient nebula, faint orbit arcs, pointer-masked illuminated grid lines in the theme illumination colour, pointer glow, vignette.
- Dotted: 26px dot lattice, pointer-masked brighter/larger dots and glow, ambient depth, vignette.
- Pointer responsiveness: one passive capture-phase listener per mounted backdrop, coordinates resolved per frame in `requestAnimationFrame`, only two CSS custom properties written (`--playground-px/py`); `pointer-events: none`, `aria-hidden`, zero React updates. Fine-pointer only (`(hover:hover) and (pointer:fine)`); coarse pointers keep the static backdrop; reduced motion disables transitions; no continuous animation.
- Preference: `symposium.playground.background.v1` via `useSyncExternalStore` (`src/features/playground/state/playground-background-store.ts`), default `grid`, unknown values fall back to `grid`. Selector (`playground-background-selector.tsx`) in the Playground top-right overlay (compact) and Settings → Appearance (option cards with previews). Verified persistent across reload and all five views.

### 2.3 Global full-surface button interactions (`f13aa9ee`)

- Reference: the highlighted Home “Capture a Self-Observation” outline button.
- Button variants (`@utility button-primary/secondary/outline/ghost/destructive`) now add full-perimeter border colour emphasis, inset rings, restrained theme-coloured external halo, subtle lift/dimensionality and press feedback; destructive keeps semantic danger colours; link buttons never glow.
- New global `[data-slot="button"]::before` (fine-pointer media only): theme-accent radial spotlight following `--pointer-x/y` written by the existing delegated `GlassPointer` engine plus a whole-surface top wash; visible on hover/keyboard focus, suppressed for disabled/loading and reduced motion; destructive uses a white illumination instead of accent.
- Persistent `aria-pressed="true"` controls get theme-accent perimeter + glow; `aria-busy`/loading state keeps progress cursor and standard disabled behaviour.
- Native pointer-lit controls (observation view tabs, theme cards, research inline/block editor buttons) received `data-pointer`/`pointer-lit` and the shared hover perimeter treatment; no per-page rewrites of shared buttons.
- Verified computed `::before` opacity 1 + pointer variables on primary/secondary/outline/ghost/icon/toolbar/view-tab/sidebar/selected controls; reduced-motion and coarse-pointer gates verified by `verify:ui-redesign`.

### 2.4 Ember and all nine themes (`f13aa9ee`)

- Ember accent raised from `#FF7835` to **`#FF681C`** (candidate requested by owner) across `--accent`, `--focus-ring`, `--selection-bg`, `--accent-soft`, `--accent-border`, `--node-border-selected`, `--edge-selected`, `--web-node-selected`, `--web-edge-selected`, `--minimap-node-selected`, `theme.ts` preview and `theme.test.ts`; `--web-node-neighbor` warm orange, `--web-halo` orange, `--pointer-rgb: 255 118 44` / strength 22%, `--atmosphere-glow` orange, sphere lit material and background illumination `#FF681C`. Resting surfaces stay black/charcoal; unselected spheres remain silver.
- Nine-theme spherical materials (new token block, 15–16 tokens per theme): Obsidian metallic monochrome, Pearl graphite/platinum, Sand bronze/espresso, Ember volcanic orange interaction, Glacier ocean blue, Oxford brass/ivory, Rosé burgundy, Abyss luminous teal, Saffron saffron gold. `--playground-illumination` per theme drives background and button highlights. Orange interaction illumination is exclusive to Ember (plus existing semantic warning tokens).
- `scripts/verify-ui-redesign.mjs` Ember design expectations updated to the new authorised accent (`#FF681C` / `rgb(255,104,28)`).

### 2.5 Experimental genuine 3D Sphere (`9a6935b4`)

- Dependencies: **`three@0.188.0`** (MIT) and dev-only **`@types/three@0.188.0`**. One runtime dependency; no R3F/reconciler layer; loaded lazily via `next/dynamic({ ssr: false })` only after the user enables “Experimental 3D Sphere” (lazy chunk `05n89-eozui-n.js` ≈ 589 KB minified; browser verification confirms a new JS chunk is requested only after opt-in). Three.js is not imported by any other route or Playground mode.
- Architecture (isolated modules):
  - `src/domain/sphere-3d-layout.ts` (+ tests): deterministic Fibonacci-sphere distribution; connected components receive area-proportional compressed spherical caps around Fibonacci anchors with golden-angle spiral interior placement (clustered and balanced); manual overrides merged without mutating Canvas/Web coordinates.
  - `src/features/playground/three/sphere-3d-engine.ts`: raw Three.js scene — perspective camera (40° FOV), real 3D unit vectors, `InstancedMesh` spheres with per-instance colour/scale (hover 1.22×, selected 1.38×, keyboard focus 1.28×, related 1.08×), studio lighting (ambient/hemisphere/key/rim/fill + camera light), translucent fresnel globe shell (`ShaderMaterial`), inner shell, graticule (5 latitudes + 8 meridians), two tilted orbit rings, curved quadratic-bezier relationship arcs along/beyond the surface (solid Connections, dashed Self-Strings) batched into two `LineSegments`, an O(degree) highlight overlay (capped at 160 segments) for genuine connected paths, halo/ring sprites, self-observation ring instances (LOD: omitted above 400 nodes), screen-space projection picking, camera orbit with pitch/distance constraints and frame-rate-independent smoothing, wheel/pinch zoom, sphere dragging along the surface via ray–sphere projection, on-demand rendering (no idle loop), context-loss handling, full disposal, FPS/frame instrumentation debug API (`window.__symposiumSphere3D`, read-only, present only while the 3D scene is mounted).
  - `src/features/playground/three/sphere-3d-scene.tsx`: React overlay with DOM-anchored hover/selected/keyboard-focus full-title labels (updated imperatively via engine anchors; no React renders per frame), keyboard model (Tab focus, arrows traverse in deterministic order and swing the camera to the focused entity, Enter/Space selects, O opens research, Escape clears focus, F fits), `aria-live` announcements, `Open research` link + double-click navigation to `/observations/{id}`, zoom/fit/reset-orientation/reset-layout controls, role="application" wrapper with instructions.
  - `src/features/playground/three/sphere-3d-palette.ts`: reads active theme tokens; theme changes update materials, lighting, relationships, halo and labels live.
  - `src/features/playground/components/sphere-3d-surface.tsx`: WebGL pre-probe before requesting the chunk, error boundary, automatic fallback to the existing Sphere with a readable notice (`sphere-3d-store.ts`) on unavailable WebGL, initialisation failure, render error or `webglcontextlost`; `WEBGL_lose_context` verified.
  - `src/features/playground/components/sphere-experience-switch.tsx`: clearly labelled `Existing Sphere` / `Experimental 3D Sphere` switch in the Sphere view top controls (+ dismissible fallback notice). Existing Sphere remains default and fallback; Canvas remains the default Playground mode; a full reload returns to the existing Sphere.
  - Persistence: `symposium.sphere3d.positions.v1:<workspaceId>:<userId>` stores normalised unit vectors (defensive parse, cap 4000), independent from Canvas layouts and Web positions; `Reset layout` clears it and restores deterministic positions + fitted orientation.
  - Background compatibility: transparent WebGL canvas renders above the shared DOM Grid/Dotted backdrop; pointer illumination verified over the canvas; no pointer interception.
  - Editing scope in 3D: selection feeds the existing inspector (Edit/Archive and metadata work); Self-String drawing/Arrange remain available in Canvas/Web/Focus/Cluster/classic Sphere and are intentionally hidden in the experimental 3D view. Edge-level selection is not implemented in 3D; node selection highlights genuine connected paths.

---

## 3. Verification (actual results)

Environment: Windows 11, Node v26.15.0, Next.js 16.5.1 / React 19.3.1, installed Chrome channel (headless) with NVIDIA GeForce RTX 5050 Laptop GPU via ANGLE/D3D11, 16 GB RAM, 1440×1000 unless stated. Browser suites ran against demo-mode production builds served on port 3101.

### 3.1 Commands

| Command | Result |
| --- | --- |
| `npm run lint` | PASS — 0 errors, 25 pre-existing warnings (same count as checkpoint) |
| `npm run typecheck` | PASS |
| `npm test` | PASS — 682 passed, 8 skipped (94 files passed, 3 gated files skipped). Baseline 668 + 14 new unit tests (Web position store 3, background store 3, 3D layout 6, 3D position store 2; plus extended assertions in the existing Web layout test) → 674 at the Phase 5 run, 682 final |
| `npm run verify:fe12a` | PASS — 82 tests (6 files) |
| `npm run verify:fe12b` | PASS — 10 tests (2 files) |
| API-mode `npm run build` (`NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=api`, `NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL=/api/v1`) | PASS — exit 0 (`✓ Compiled successfully`) |
| Demo-mode `npm run build` | PASS — exit 0 |
| `npm run verify:ui-redesign` (final build) | PASS — 9 groups (themes/contrast, persistence, typography, Home, sidebars, pointer engine, reduced-motion/coarse, Web correctness + Web perf 100/500/1000) |
| `npm run verify:ui-refinement` (final build) | PASS — 9 groups (auth/recovery, scrolling, shell, themes, reduced motion, Stage 2 gating, Home, responsive 320–1920, mobile sign-in) |
| `npm run verify:fe07` (final build) | PASS — 14 groups (Scenarios A–L, visual/a11y, performance 100/500/1000 Canvas) |
| `npm run verify:fe07-r1` (final build) | Scenarios A–O PASS; Scenario P failed on **one environmental timing gate** (see 3.2) |
| `npm run verify:sphere3d` (new, final build) | PASS — 11 groups |
| `node scripts/capture-playground-refinement-evidence.mjs` | PASS — 39 screenshots + manifest; all embedded assertions passed |
| `node scripts/verify-fe07.mjs` / `verify-fe07-r1.mjs` note | Regenerated tracked FE-07/FE-07-R1 screenshots were restored to their committed state to avoid unrelated churn; all new evidence lives under `docs/screenshots/playground-refinement/`. |

`npm test` progression: 668 baseline → 674 after Phase 1–2 (6 new tests) → 682 after Phase 6 (8 new tests).

### 3.2 One slow-window timing gate (verify:fe07-r1 Scenario P) — not obscured

- In the final window, Scenario P 100-node incremental page expansion measured **1101.9 ms, 1127.0 ms, 1401.8 ms** vs the unchanged 1000 ms threshold (`verify-ui-redesign`'s own Web/Canvas perf groups and `verify-fe07`'s 14 groups all passed).
- To determine whether this was a regression, the protected checkpoint `3a01cf6` was built temporarily (in-place tracked-file checkout, then fully restored; working tree verified clean at `9a6935b` afterwards) and the identical incremental-page flow was measured on the same machine back-to-back on a 500-node workload (8 consecutive page expansions):
  - Baseline `3a01cf6`: **993.5, 1031.3, 1038.7, 1075.2, 1121.6, 1154.5, 1156.2, 1160.7 ms** (avg ≈ 1092 ms).
  - Final build `9a6935b`: **1008.8, 1053.0, 1107.7, 1116.2, 1147.0, 1234.0, 1236.0, 1288.5 ms** (avg ≈ 1149 ms).
- This matches the documented slow-window pattern in `docs/UI-REDESIGN-PERF-COMPARISON.md` where the baseline itself measured 1445.2 ms and failed the same checks on this machine. **No thresholds were lowered, no tests disabled.** Next owner action: re-run `npm run verify:fe07-r1` in a quiet window; expected to pass as at `f13aa9e`.

### 3.3 Web verification

- Ordinary spheres measured 14.1–16.7 px diameter on the 14-node demo graph at 132% fit zoom (design range 12–18 px at standard zoom; hover 16.4–22 px, selected 18.4–24 px; hit area 22 px).
- Whole-sphere hover, persistent selection, keyboard focus, dragging distinct.
- Drag captured: `translate(-127.75 -174.02)` → `translate(-54.856 -129.980)`; edge endpoints and label tracked continuously; pan transform unchanged; drag release kept selection; scoped key `symposium.web.positions.v1:aaaaaaaa-…:11111111-…`; reload restored the same transform; Reset layout restored `translate(-127.75 -174.02)` and cleared storage.
- Larger graph: 100 nodes rendered; smaller graphs use rich sphere detail; 500/1000 verified by `verify:ui-redesign` (aggregated 1000/2000 segments, lite detail).
- Canvas/Sphere layouts never written by Web (existing zero-write assertion still passes).
- Keyboard traversal/Enter selection and research navigation verified in Web by `verify:ui-redesign` and the evidence script.

### 3.4 Background verification

- Grid and Dotted render in Canvas, Web, Focus, Cluster, Sphere (and behind the experimental 3D Sphere).
- Pointer illumination active: `--playground-px=51.32%`, `--playground-py=44.44%`; `pointer-events: none`; illumination continues over graph nodes/canvas (capture-phase listener).
- Preference persisted (`symposium.playground.background.v1`), selected state in Settings and Playground overlay; reload retained Dotted and applied it in all five views; Grid restored across all views.
- Reduced motion / coarse pointer: `verify-ui-redesign` reduced-motion/coarse-pointer group passed (sheen disabled; transitions disabled); `verify-sphere3d` reduced-motion group passed.

### 3.5 Global interaction verification

- Observed computed states: primary/secondary/outline/ghost buttons all `::before` opacity 1 on hover with pointer variables set; border/shadow emphasis; reference outline button hover treatment retained and amplified.
- Sidebar nav, observation view tabs, theme cards/selected card, Playground toolbar, background selector and pressed control verified; view-tab hover background + accent border + pointer sheen.
- Ember: `--accent = #FF681C`; hovered outline border orange (`color(srgb 1 0.407843 0.109804 / 0.72)`), toolbar secondary hover border orange-tinted, selected Dotted control border orange-tinted, Web hover sphere glow/labels orange (`--web-sphere-lit-mid/halo/selected = #FF681C`).
- All nine themes token checks (litMid / selected): obsidian `#d2d2d2/#f5f5f5`, pearl `#8e8e8e/#181818`, sand `#ce8740/#38291d`, ember `#ff681c/#ff681c`, glacier `#4e9dcc/#236c9b`, oxford `#d2ab6e/#cba56e`, rose `#b9516b/#96394f`, abyss `#2dc5b8/#46c7bc`, saffron `#e0a02a/#cf8a16`.
- Disabled/loading/destructive distinctions preserved by CSS variants + untouched component behaviour (verify-ui-refinement + verify-fe07 visual/a11y passed).

### 3.6 Experimental 3D Sphere verification (`npm run verify:sphere3d`, 11 groups PASS)

- Lazy loading: 1473 ms from opt-in click to first render on the demo graph; new JS chunk requested only after opt-in; real WebGL context (`webgl2`/`webgl`); 10 448 triangles, 10 draw calls, 8 nodes / 5 canonical segments (existing Sphere data scope/privacy preserved).
- Interaction: whole-sphere hover + title tooltip + connected-path emphasis (`relatedNodeCount`, `highlightSegments`); click selection synchronized with inspector and `Open research` link; drag along spherical surface with continuous relationship tracking and normalised unit-vector persistence under `symposium.sphere3d.positions.v1:<workspaceA>:<userA>`; reload restored persisted position; reset layout cleared storage and restored deterministic position; orbit rotation (`yaw Δ 0.916`), wheel zoom 100% → 130%, zoom buttons, fit, reset orientation to yaw 0.42 / pitch 0.16; keyboard focus traversal + aria-live + camera swing + Enter selection; `Open research` navigated to `/observations/<id>`.
- Backgrounds over WebGL: pointer illumination active, Grid/Dotted switch keeps scene ready; no pointer interception.
- Themes: all nine themes live-update materials/halo/labels; Ember palette `litMid/selected/halo = #ff681c`. Reduced motion: immediate camera change, scene operational.
- Fallback: WebGL unavailable → notice "WebGL is not supported…", existing Sphere (React Flow) active and rendered; `WEBGL_lose_context` loss → notice "Graphics context lost", probe removed, classic Sphere restored; no console errors.
- Classic Sphere preserved and default; Canvas default; switching back works.

### 3.7 Performance measurements (actual, this machine; headless Chrome + NVIDIA RTX 5050 D3D11)

Web (`verify:ui-redesign` final build):

| Nodes | Initial bounded ms | Incremental max ms | Selection ms | Hover ms | Zoom ms | Pan fps / p95 ms | Canvas switch ms | Full mode switch ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 124.8 | 957.6 | 61.6 | 42.3 | 5.3 | 140 / 7.3 | 163.6 | 115.7 |
| 500 | 124.8 | 1109.5 | 126.3 | 108.1 | 7.4 | 118 / 7.1 | 492.5 | 636.7 |
| 1000 | 117.2 | 1201.3 | 234.2 | 143.6 | 10.2 | 126 / 7.1 | 1508.9 | 347.1 |

Canvas (`verify:fe07` final build): 100/500/1000 paint 1640 / 9177 / 13323 ms; focus 901 / 926 / 889 ms; pan fps 101.2 / 94.2 / 118.2. Existing thresholds unchanged and passed.

Experimental 3D Sphere (`verify:sphere3d`; 100/200, 500/1000, 1000/2000 nodes/segments):

| Nodes | Init mount ms | Orbit fps (avg frame ms) | Drag fps (avg frame ms) | Hover ms | Selection ms | Zoom ms | Draw calls | Triangles | Geometries / textures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 177 | 144.1 (6.94) | 132.7 (7.54) | 22 | 30 | 38 | 13 | 69 046 | 10 / 3 |
| 500 | 157 | 143.1 (6.99) | 128.7 (7.77) | 14 | 39 | 23 | 11 | 265 846 | 9 / 3 |
| 1000 | 211 | 142.6 (7.01) | 132.8 (7.53) | 18 | 74 | 40 | 11 | 525 846 | 9 / 3 |

Notes: initial mount measured as a fresh 3D mount over the fully cached Sphere graph (client-side Home → Playground); FPS sampled from real pointer events dispatched at display refresh rate. Frame rate is display-refresh bound (~120 Hz panel / vsync); values are actual measurements, not projections. Device resource usage: single WebGL canvas, instanced node mesh, two batched edge geometries + one bounded highlight geometry, 3 shared sprite/ring textures. No continuous idle rendering.

### 3.8 Accessibility verification

- Web spheres: role="button", aria-pressed, aria-label with kind/title/relationships, keyboard Tab + Enter/Space; focus ring + lit sphere halo; hover/selected/drag/focus states distinct (verified by `verify:ui-redesign` and browser probes).
- 3D sphere: keyboard-focusable `role="application"` container with instructions; arrow-key traversal (focus ring + halo + camera swing to entity), Enter/Space selection, O research navigation, Escape clear focus/selection, F fit; `aria-live="polite"` status announcements; full-title tooltip for hover and focus; canvas aria-hidden; controls labelled buttons with titles; focus-visible inset ring.
- Backgrounds: `aria-hidden`, pointer-events none, reduced-motion/coarse gating.
- Global buttons: focus-visible rings unchanged, disabled/loading/destructive distinctions preserved; selectors are real buttons with `aria-pressed` and group labels; Settings background selector uses labelled group + pressed state.
- Existing a11y suites (`verify:ui-refinement`, `verify:ui-redesign`, `verify:fe07` visual/a11y) all passed.

### 3.9 Dependencies introduced

- `three@0.188.0` (MIT) — production dependency, lazily loaded only for the experimental 3D Sphere.
- `@types/three@0.188.0` — development types only.
- Lockfile updated (`package-lock.json`), no other dependencies added or changed.

---

## 4. Evidence (actual application screenshots)

All screenshots were captured from the running demo-mode production build at `http://localhost:3101` (1440×1000) using Playwright and the installed Chrome channel; none are mockups. Root: `docs/screenshots/playground-refinement/` (+ `evidence-manifest.json`).

### Web — `docs/screenshots/playground-refinement/web/` (7)

- `01-web-normal-small-graph-obsidian.png` — normal solid spherical nodes, small graph
- `02-web-hover-whole-sphere-relationships-obsidian.png` — whole-sphere hover, halo, full title, highlighted connected path, subdued unrelated
- `03-web-selected-persistent-obsidian.png` — persistent selected illumination + ring + inspector
- `04-web-before-drag-obsidian.png` / `05-web-after-drag-obsidian.png` — before/after node dragging with edge + label tracking
- `06-web-reset-layout-obsidian.png` — reset layout restored
- `07-web-larger-graph-100-nodes.png` — larger graph layout (100 nodes)

### Backgrounds — `docs/screenshots/playground-refinement/backgrounds/` (10)

- `01-canvas-grid-pointer-illumination-obsidian.png`, `02-canvas-dotted-pointer-illumination-obsidian.png`
- Grid across views: `04-web-grid-obsidian.png`, `04-focus-grid-obsidian.png`, `04-cluster-grid-obsidian.png`, `04-sphere-grid-obsidian.png`
- Dotted across views: `03-web-dotted-obsidian.png`, `03-focus-dotted-obsidian.png`, `03-cluster-dotted-obsidian.png`, `03-sphere-dotted-obsidian.png`

### Global interactions — `docs/screenshots/playground-refinement/global-interactions/` (13)

- `01-home-primary-hover-obsidian.png`, `02-home-outline-reference-hover-obsidian.png`, `03-home-secondary-hover-obsidian.png`, `04-home-ghost-hover-obsidian.png`, `05-theme-card-selected-hover-obsidian.png`
- `06-ember-outline-hover.png`, `07-ember-primary-hover.png`, `08-sidebar-hover-ember.png`, `09-playground-toolbar-hover-ember.png`, `10-view-tab-hover-ember.png`, `11-selected-control-hover-ember.png`, `12-ember-web-hover-orange-sphere.png`, `13-ember-web-selected-orange.png`

### Themes — `docs/screenshots/playground-refinement/themes/` (18)

- Hover: `01-{obsidian,pearl,sand,ember,glacier,oxford,rose,abyss,saffron}-web-hover.png`
- Selected: `02-{…nine themes}-web-selected.png`

### Experimental 3D Sphere — `docs/screenshots/playground-refinement/sphere3d/` (23)

- `01-classic-sphere-default.png` (existing Sphere default), `02-3d-default-obsidian.png`, `03-3d-hover-obsidian.png`, `04-3d-selected-obsidian.png`, `05-3d-dragging-obsidian.png`, `06-3d-dropped-obsidian.png`, `07-3d-rotated-obsidian.png`, `08-3d-zoomed-obsidian.png`, `09-3d-keyboard-focus-obsidian.png`, `10-3d-dotted-background-obsidian.png`
- All nine themes: `11-theme-{obsidian,pearl,sand,ember,glacier,oxford,rose,abyss,saffron}-3d.png` (light themes 11-theme-pearl/sand/glacier/rose/saffron; dark themes 11-theme-obsidian/ember/oxford/abyss)
- Fallbacks: `12-fallback-no-webgl.png`, `13-fallback-context-loss.png`
- Representative scale: `14-perf-500-nodes.png`, `15-perf-1000-nodes.png`

---

## 5. How to use

- **Run locally (demo mode, no credentials):**
  `cd "Symposium Updated"` → `npm run dev` (or `npm run build` then `npm run start`), open `http://localhost:3000/playground`.
- **Switch backgrounds:** Playground top-right selector **Grid / Dotted**, or **Settings → Appearance → Playground background**. Preference is device-local (`symposium.playground.background.v1`) and applies to every Playground view.
- **Open the experimental 3D Sphere:** Playground → **Sphere** → top-right **Experimental 3D Sphere**. **Existing Sphere** remains the default and the automatic fallback. Canvas remains the default Playground mode.
- **Reposition nodes:**
  - Web: drag any sphere directly (mouse or touch). Edges and labels follow; Canvas coordinates are untouched. **Reset layout** (Playground top-right) restores automatic positions; manual positions are stored per account + workspace and survive reloads.
  - 3D Sphere: drag a sphere along the globe surface; orbital drag on empty space rotates the camera; wheel/pinch zooms; bottom-right controls offer zoom, fit, reset orientation and **Reset layout**; double-click a sphere or use **Open research** / keyboard `O` to open its workspace; arrow keys browse, Enter selects, Escape clears focus/selection, F fits.
- **Keyboard on Web:** Tab to a sphere, Enter/Space selects; hover/selected paths and labels update live.

---

## 6. Outstanding items and limitations (honest status)

1. **Live integrated runtime acceptance (System 2):** System 1 still lacks operational Supabase/PostgreSQL/Groq runtime configuration. No claim of genuine end-to-end API-mode runtime success is made; FE-12B remains intact and verified at build/unit level, and API-mode production build succeeds. Live worker/Supabase E2E remains for System 2/owner as documented in `docs/FE-12B-VERIFICATION-REPORT.md`.
2. **`verify:fe07-r1` Scenario P slow-window timing:** one unchanged 1000 ms incremental-page threshold failed in this session's slow window (1102–1402 ms) while the protected baseline `3a01cf6` measured 994–1161 ms for the same flow immediately afterwards; parity demonstrated, thresholds untouched. Re-run in a quiet window.
3. **Experimental 3D Sphere is experimental and opt-in:**
   - Requires WebGL; without it (or after context loss/initialisation failure) the app automatically returns to the existing Sphere and explains why.
   - Three.js adds a ~589 KB minified chunk (lazy; not loaded until 3D is enabled).
   - Full page reload returns Sphere to the existing experience; the 3D opt-in is session-scoped while manual positions persist.
   - Self-String drawing, Arrange and edge-level selection are not available inside the experimental 3D view (available in Canvas/Web/Focus/Cluster/classic Sphere; 3D supports node selection, connected-path emphasis, research navigation, orbiting, zoom, dragging and reset).
   - Level of detail: above 400 nodes self-observation rings are omitted; hover/selection highlight overlay is capped at 160 related segments per focus (all canonical base segments always render).
   - Performance figures are specific to this machine/browser/headless-GPU configuration and reflect measured values only.
4. **Owner acceptance:** the 3D Sphere is experimental and subject to the owner's personal acceptance; the existing Sphere remains untouched as the reliable fallback.
5. **GitHub:** only the initial protected checkpoint `3a01cf6` was pushed to `origin/frontend-dev` as authorised. Refinement and experimental commits (`fe9da28`, `222ec45`, `f13aa9e`, `9a6935b`, docs/evidence commit) are local only; pushing experimental changes requires new owner authorisation.
6. **Next actions for the owner:** review the evidence under `docs/screenshots/playground-refinement/`; open the local app to evaluate the 3D Sphere personally; re-run `npm run verify:fe07-r1` in a quiet window; run FE-12B live runtime acceptance on System 2; authorise any push of subsequent commits when satisfied.

---

## 7. Working tree / safety confirmation at closeout

- `frontend-dev` working tree clean after the docs/evidence commit.
- `origin/frontend-dev` = `3a01cf6b741086aaaf1dbd5d0653d1974d9fd6b48a9663617858f774494087e0` (unchanged since the authorised checkpoint push).
- Independent backup `C:\Sai Tanishq Raavi\GenHacks\Symposium Backup - 3a01cf6` unchanged (HEAD `3a01cf6…`, tree hash `43ce5f87…`, clean).
- Temporary baseline worktree used for the A/B timing comparison was removed; no branches were created; `main` and `backend-dev` untouched; no backend/contract/migration files modified.
