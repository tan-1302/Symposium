# ADR 0007 — Cinematic entry experience, Home surface and canvas polish

- **Status:** Accepted (owner directive, FE-03D brief)
- **Date:** 2026-12-16
- **Scope:** frontend presentation, entry routing, motion and graph readability.
  No data, API, persistence or security contract changed.
- **Relates to:** ADR 0004 (frontend-first sequence), ADR 0006 (themed liquid
  glass design system). This ADR is the FE-03D evolution: it supersedes ADR
  0006's palette values, node/control dimensions, label zoom threshold and
  motion durations where they conflict. ADR 0006's token architecture, glass
  material model and accessibility rules remain authoritative.

## Context

FE-03C shipped three glass themes on a near-black graphite canvas. The FE-03D
brief asks for a cinematic product experience: a first-run introduction that
introduces Symposium before the Playground, a Home overview surface, larger
editorial-scale typography and controls, a genuine pure-black Obsidian /
pure-white Pearl / rich warm Sand identity, a reusable motion layer
(choreography, scroll reveal, bounded parallax, route transitions) and a
clearer Playground canvas with an explicit Arrange layout action.

## Decision

1. **Entry flow.** First visits to `/` render the cinematic Intro (large
   SYMPOSIUM wordmark, "Enter Symposium", theme selector, skip). Entering is
   immediate and skippable; nothing waits for the animation. Completing the
   intro writes `symposium_intro_seen=1` (path `/`, one year, `SameSite=Lax`) and
   mirrors `symposium.intro.seen` in `localStorage`. Returning visits get a real
   pre-paint **307 to `/home`** from `src/proxy.ts` (request-boundary cookie
   check); `src/app/page.tsx` keeps its server check as defence in depth and the
   client effect redirects when only localStorage is available (cookie-restricted
   browsers). `/intro` is an explicit replay route that never auto-redirects.
2. **Home surface.** `/home` is the first primary destination and the brand
   link target. It renders only real safe-snapshot data (entity/relationship
   counts, six ranked starting points, a synced mini graph preview), reuses the
   existing creation drawer for quick capture, offers an inline theme card
   selector and a Replay intro link, and opens a featured entity in the
   Playground with its inspector selection restored.
3. **Cross-route selection.** The Playground seeds its initial React Flow nodes
   and edges from the persisted selection store so an entity/relationship chosen
   on Home (or via workspace search from another route) stays selected and
   focused after navigation. The store still clears on Playground unmount.
4. **Visual identities.** Obsidian: `#000000` canvas, `#FFFFFF` text, layered
   charcoal glass. Pearl: `#FFFFFF` canvas, `#000000` text. Sand: `#E5D3B8`
   canvas, `#302015` text, `#FFF9EF` ivory surfaces. All values remain tokens in
   `globals.css`; kind and state are still conveyed by label, shape, border
   style and typography, never hue alone. Sand's `--edge-muted` is `#93764c` so
   secondary edges keep >=2.5:1 contrast against the canvas.
5. **Scale and canvas readability.** Interactive controls are 44–56px high and
   headings reach 40px. Observation and Self-Observation cards are 320x150 with
   18px titles; 11px visible connection anchors sit on each side; Connections
   render at 2.5px solid and Self-Strings weight 1–4 at 2.25/2.75/3/3.75px
   dashed. Relationship labels collapse to their mono identifier below 0.72
   zoom, expand on hover or selection, use 14px titles capped at ~200px, and
   horizontal (left/right) connections lift their label into the row gap above
   the nodes (flow offset -121px). Inspector width is 380px; the creation drawer
   is 500px.
6. **Motion layer.** Pure CSS/SVG with no new dependency: intro rise/mark
   choreography, a procedural orbital `KnowledgeSphere` that pauses offscreen
   and when the tab is hidden, `ScrollReveal` via IntersectionObserver (opacity
   and transform only), rAF-throttled `useParallax` capped at 42px and paused
   offscreen, a 320ms route transition from `(workstation)/template.tsx`, and
   spring-timed glass hover (`translateY(-2px) scale(1.015)`) / press
   (`scale(0.965)`). `prefers-reduced-motion: reduce` disables every animation,
   transition and transform while keeping all content visible and drawers usable.
7. **Canvas Arrange action.** An explicit "Arrange graph layout" button opens a
   confirmation dialog. Cancel/Escape leaves positions untouched; confirming
   writes a deterministic centred grid (480x320 pitch, aspect ratio 1.35 →
   5x3 for the seeded demo), persists through the existing layout write queue and
   fits the view.
8. **Verification.** `scripts/verify-fe03d.mjs` is the FE-03D browser gate.
   `scripts/verify-fe03c.mjs` is re-baselined to the approved FE-03D visual
   contract (labels, palettes, 320px nodes, 380px inspector, 0.32s drawer, zoom
   threshold, motion transforms) while keeping every behavioural, contrast,
   reduced-motion, keyboard, mobile and performance check. The 22-check FE-03B
   regression suite is unchanged and still passes. `scripts/verify-regression.mjs`
   (`npm run verify:regression`) is the consolidated FE-03 closeout gate: for
   each of Obsidian, Pearl and Sand it loads the Intro, Enter → Home, every
   primary navigation destination, the returning-visitor 307, `/intro` replay and
   an Observation create → edit → archive round-trip, asserts the motion layer
   (choreography, orbital sphere, route transition, bounded parallax, scroll
   reveal) and fails on any console error, page error or hydration message.

- **Deterministic SVG geometry (FE-03D-R1).** Computed `KnowledgeSphere`
  coordinates (`Math.cos`/`Math.sin` outputs, orbit dimensions/tilts, rotations
  and transforms) are normalized to three decimal places via
  `normalizeSphereCoordinate()` before rendering, so SSR HTML and hydration
  produce byte-identical SVG attributes across JS engines. Initial
  `data-paused="false"` is deterministic; pause/visibility updates begin only in
  the post-hydration effect. No hydration warnings are suppressed for this and
  SSR remains enabled.

## Consequences

- ADR 0006's concrete palette hex values, 288px/16.5px node metrics, 2.25px
  connection stroke, 0.6 label threshold, 360px inspector, 40–44px controls and
  300ms drawer timing are superseded by the values above.
- The entry route now depends on `src/proxy.ts` for its HTTP 307; the page-level
  redirect remains for edge cases and direct RSC requests.
- A client-side navigation keeps the previous route mounted but hidden in the
  DOM (Next.js route retention), so verification queries are scoped to the
  active surface container.
- Larger 320px cards and labels reduce synthetic 120-node frame rate relative to
  FE-03C (measured 73.4 FPS pan / 44.5 FPS drag in headless Chrome, still above
  the 30 FPS gate); the 14-node demo graph stays at ~138–144 FPS.
- No database, repository, IndexedDB schema, UUID, idempotency, concurrency,
  research schema or Stage 2 contract changed. No dependency was added.
