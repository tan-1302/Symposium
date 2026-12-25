# Web Graph Visual Improvement — Report (frontend-dev `a3dc2db`)

## 1. Creative direction implemented

The Web view remains an optional view (Canvas stays default) and now renders as a
restrained scientific constellation rather than a conventional network diagram.

- **Organic layout** (`src/domain/web-graph-layout.ts`):
  - Connected components remain deterministic radial webs, but each first-level
    BFS branch receives a deterministic radial scale (0.84–1.16), phase, angular
    warp and depth-proportional spiral drift, breaking symmetrical star rings into
    organic lobes and tendrils.
  - Components are packed with a deterministic phyllotaxis/circle-packing pass
    (gap 30, bounded to 36 packed components; remaining populations fall back to
    an O(C) dust spiral) instead of sparse shelf rows, so small constellations sit
    near the main body.
  - Coordinates remain a pure function of canonical node ids + edge endpoints
    (sorted/stable, independent of Canvas layout and input ordering). Cost stays
    linear-ish (`O(V + E + V log V)`); no force simulation, no quadratic expansion.
- **Nodes** (`web-graph-surface.tsx`, `globals.css`):
  - Small circular nodes remain 10–18px ordinary / 18–24px selected at standard
    zoom; hit target stays 22px radius (44px diameter).
  - Subtle radial-gradient bead fill from theme `--node-surface` / `--web-node`
    tokens, refined strokes, selected ring with restrained theme glow.
  - Self entities remain dashed; AI-generated observations receive a slightly
    stronger stroke; relationship count still governs radius; selected ring and
    focus-visible ring preserved.
- **Relationships**:
  - Fine neutral lines (theme `--web-edge`), self-strings dashed; hover/selection
    dims unrelated nodes/edges and highlights the genuine connected path and all
    canonical segments of the selected relationship; related neighbors use the
    theme neighbor token without introducing accent color in Ember.
  - Ember uses orange only on the selected node, selected label and selected
    relationship path; unselected elements stay silver/charcoal.
- **Atmosphere** (CSS-only, static; no continuous animation):
  - Theme-neutral nebula derived from `color-mix` of `--web-node`/`--web-edge`
    and existing `--atmosphere-glow`; fine scientific grid with radial mask;
    subtle concentric orbital rings and offset ellipse; restrained vignette.
  - Ember reduces nebula/orbit opacity and stays predominantly black; all nine
    themes retain their identities (no new themes).
- **Labels**:
  - New collision-aware placement (`placeWebLabels`, `webLabelBounds`): labels
    stay outside their node, avoid other labels/nodes, prefer outward sides, and
    are constrained to padded graph bounds to avoid viewport/inspector clipping;
    selected label is placed first and always visible; lower-priority overlapping
    labels are skipped contextually.
  - Hover label is viewport-aware and avoids static labels; label scaling stays
    screen-crisp on zoom; selected label uses theme selected color; improved
    font weight/halo/geometric precision.
- **Fit**: initial fit padding increased to 88 and max fit zoom raised to 1.6 (demo
  14-node graph fits at 145% instead of 125%), improving presence without changing
  performance budgets.
- **Preserved**: Canvas default, Focus/Cluster/Sphere, personal Self-String
  creation, grid/space tests, all interaction controls, keyboard/touch access,
  deterministic positions, zero Canvas layout row writes, no backend `viewKey:web`.

## 2. Verification

- `npm run verify:ui-redesign`: PASS (9 groups), including Web correctness,
  hover/selection/edge/keyboard, pan/zoom/fit, deterministic switching, zero
  Canvas layout writes, Ember orange restraint, and performance at 100/500/1000
  nodes (thresholds unchanged). See `docs/FE-12B-VERIFICATION-REPORT.md` §4.
- `npm run verify:ui-refinement`: PASS (9 groups).
- `src/domain/web-graph-layout.test.ts`: 8 tests pass (determinism, 1000-node
  scaling, radii, component separation, label placement/bounds).
- `npx tsc --noEmit`: PASS; lint: 0 errors.

## 3. Screenshots (actual before/after production demo captures)

Directories:
- `docs/screenshots/web-improvement/before/`
- `docs/screenshots/web-improvement/after/`

Each contains:
- `web-{obsidian,pearl,sand,ember,glacier,oxford,rose,abyss,saffron}.png`
- `web-obsidian-hover.png`, `web-obsidian-selected.png`
- `web-ember-selected.png`, `web-pearl-selected.png`

Capture script: `scripts/capture-web-improvement.mjs`
(`SYMPOSIUM_URL=http://localhost:3100 node scripts/capture-web-improvement.mjs before|after`).

All nine after themes were inspected: tonal identities retained; atmosphere
restrained relative to nodes; labels readable without overlap/clipping in the
selected examples; Ember selected state uses orange only on the selected path.

## 4. Limitations

- No additional 3D Sphere implementation (out of scope).
- Web labels are world-space labels that clip naturally when the user pans nodes
  off-screen; the initial fit and selected/hover placement keep labels clear at
  default view.
- Screenshots are from deterministic demo data (14 nodes / 13 segments); 100/500/
  1000-node behavior verified through the existing performance harness rather
  than visual review.
