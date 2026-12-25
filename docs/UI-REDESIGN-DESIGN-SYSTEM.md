# Symposium — UI Redesign Design System

- **Date:** 2026-12-25
- **Branch:** `frontend-ui-redesign` (local only; not pushed or merged)
- **Implementation checkpoints:** `bfd03f4` (pause checkpoint), `956e8dd` (nine-theme redesign, Web constellation, verification suite), plus the documentation/verification closeout commit on top.
- **Scope:** Frontend presentation and Web graph visualisation only. No backend routes, contracts, schemas, migrations, AI providers or FE-12B work were changed.

## 1. Creative direction

Symposium is an intellectual workstation, not a SaaS dashboard or chatbot. The redesign combines scientific manuscripts, astronomical observatories, celestial knowledge maps, editorial publications and precision instruments:

- **Editorial manuscript** composition for research, notes and home: expressive serif display titles, numbered chapters, mono metadata, marginal annotations, comfortable 65–80ch reading measures.
- **Observatory / instrument** language for navigation and the Playground: fine orbital geometry, restrained atmospheric fields, hairline dividers, small accent signals, liquid recessed tracks with filled raised thumbs.
- **Restraint:** no rainbow palettes, neon glows, glassmorphism walls, pill-shaped everything, generic card grids or fabricated metrics/activity. Colour is accent, not decoration.
- **Distinct pages, one system:** every page shares tokens, typography, buttons, focus rings and surfaces while keeping its own composition.

## 2. Token architecture

All colours, surfaces, shadows, graph tokens, motion and geometry live in `src/app/globals.css`. Components reference only semantic tokens; raw palette values exist only inside `:root, [data-theme="obsidian"]` and `[data-theme="<value>"]` blocks.

Token groups per theme:

| Group | Examples |
|---|---|
| Surfaces | `--canvas`, `--surface-recessed`, `--surface`, `--surface-raised`, `--surface-hover`, `--surface-active`, `--tint`, `--overlay` |
| Lines / text | `--hairline`, `--hairline-strong`, `--foreground`, `--muted-foreground`, `--subtle-foreground`, `--inverse-foreground` |
| Instrumentation | `--canvas-grid`, `--canvas-grid-size`, `--focus-ring`, `--selection-bg`, `--accent`, `--accent-strong`, `--accent-ink`, `--accent-soft`, `--accent-border`, `--on-accent` |
| Atmosphere | `--atmosphere-glow`, `--atmosphere-orbit`, `--atmosphere-sheen`, `--pointer-rgb`, `--pointer-strength` |
| Status | `--success*`, `--warning*`, `--danger*`, `--personal-marker` |
| Glass controls | `--glass-fill*`, `--glass-line*`, `--glass-sheen*`, `--glass-shadow*`, `--glass-primary-*`, `--glass-track-*`, `--glass-thumb-*`, `--glass-inset-*`, `--glass-chrome-*`, `--glass-floating-*`, `--glass-drawer-*`, `--glass-popover-*`, `--glass-float-*` |
| Filled buttons | `--button-primary-*`, `--button-secondary-*`, `--button-ghost-*`, `--button-outline-*`, `--button-destructive-*` |
| Graph entities | `--node-surface*`, `--node-border*`, `--node-ring`, `--node-shadow*`, `--label-*`, `--edge-muted`, `--edge-stroke`, `--edge-strong`, `--edge-selected`, `--selection-border` |
| Web graph | `--web-node`, `--web-node-selected`, `--web-node-neighbor`, `--web-node-dim`, `--web-edge`, `--web-edge-selected`, `--web-edge-dim`, `--web-label*`, `--web-label-bg`, `--web-label-border`, `--web-halo` |
| Minimap / shadcn bridge | `--minimap-*`, `--background`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--border`, `--ring` |

Shared geometry/motion tokens: `--radius: 0.625rem`, `--glass-blur-*`, `--motion-press: 90ms`, `--motion-hover: 160ms`, `--motion-menu: 220ms`, `--motion-panel/route/theme: 320ms`, `--ease-standard`, `--ease-out-soft`, `--ease-spring`.

**Important fix:** the shadcn bridge previously reassigned `--accent: var(--surface-hover)`, which clobbered the restrained theme accent. The bridge now maps only `--accent-foreground: var(--on-accent)`; `--accent` is owned by the theme block. Tailwind colour bindings (`--color-accent-ink`, `--color-accent-restrained`, etc.) expose the restrained accent utilities.

## 3. Nine-theme collection

Defined in `src/features/theme/theme.ts` and rendered by `ThemeSwitcher` (`segmented`, `rail`, `cards`).

| # | Theme | Scheme | Canvas | Surface | Accent | Identity |
|---|---|---|---|---|---|---|
| 1 | Obsidian | dark | `#000000` | `#101010` | `#E8E8E8` | Pure black, white and silver; zero colour accents |
| 2 | Pearl | light | `#FFFFFF` | `#F7F7F7` | `#111111` | Pure white, black, platinum |
| 3 | Sand | light | `#E5D3B8` | `#F5E8D5` | `#38291D` | Beige, ivory, espresso |
| 4 | Ember | dark | `#080808` | `#191919` | `#FF7835` | Black precision workstation + restrained burnt orange |
| 5 | Glacier | light | `#F3F7F9` | `#E1EBF0` | `#236C9B` | Ice white + deep ocean blue |
| 6 | Oxford | dark | `#101C30` | `#1B2B42` | `#CBA56E` | Deep navy, warm ivory, restrained brass |
| 7 | Rosé | light | `#FCF6F2` | `#F0E1DF` | `#96394F` | Warm porcelain + deep burgundy |
| 8 | Abyss | dark | `#080F12` | `#152125` | `#46C7BC` | Near-black petroleum + subtle teal |
| 9 | Saffron | light | `#F8F3E7` | `#ECE5D5` | `#CF8A16` | Warm cream, ink, restrained golden yellow |

- **Ember composition:** canvas/surfaces stay black/charcoal, primary buttons remain silver (`#E4E4E4`), secondary buttons charcoal (`#242424`). Orange is limited to active-nav indicators, selected view underline, selected node outlines, selected graph paths, progress fills, focus rings and small directional details. Verified with Web selection screenshots.
- **Starting palettes** were treated as starting tokens; text/secondary values were darkened or lightened where needed for accessible contrast (e.g. Glacier muted `#476071`, Rosé muted `#714F57`, Saffron muted `#555146`).
- **Preview cards** in Settings/Home are real theme miniatures rendered through nested `data-theme`: editorial title, accent rule, canonical mini constellation, filled action chip and palette strip. Each card has `aria-pressed`, a label-first accessible name and a visible top accent bar when active.
- **Persistence:** `localStorage["symposium.theme.v1"]`; `themeInitScript` in `layout.tsx` applies the stored theme and `colorScheme` before first paint, with safe fallback to Obsidian. Unsupported values are never sent anywhere: the theme system is device-local and makes no backend call.
- **Future backend integration:** persisting the selected theme to a user account requires a documented backend preference contract update (the accepted endpoint/schema only supports the original theme values). Until then, no unsupported theme value is sent to existing endpoints.

## 4. Typography

| Role | Family | Source / licence | Notes |
|---|---|---|---|
| Editorial serif | **Fraunces** | `next/font/google`, SIL Open Font License 1.1 | Roman + italic, variable; display titles, manuscript chapter titles, reading paragraphs, italic annotations; self-hosted at build time |
| Interface sans | **Geist Sans** | `geist` npm package (bundled locally), SIL Open Font License 1.1 | Navigation, UI labels, buttons, graph labels, forms |
| Scientific mono | **IBM Plex Mono** | `next/font/google`, SIL Open Font License 1.1 | Metadata, overlines, identifiers, numerics, chart/page annotations; weights 400/500/600 |

`layout.tsx` loads Fraunces and IBM Plex Mono at build time via `next/font` (no runtime third-party font request) alongside local `GeistSans`/`GeistMono` variables. `--font-serif` no longer references the retired Source Serif 4 variable. Utilities: `font-editorial`, `editorial-italic`, `label-mono`, `chapter-overline`, `reading-measure`. KaTeX rendering is untouched; mathematical expressions remain exact.

## 5. Filled button system

`src/components/ui/button.tsx` + CSS utilities `button-primary`, `button-secondary`, `button-outline`, `button-ghost`, `button-destructive`:

- **Variants:** default (filled primary), secondary (filled elevated surface), outline (calm filled-outline for dense toolbars), destructive (filled danger), ghost (quiet tertiary), link (inline text).
- **Sizes:** `sm` 36px, `default` 44px, `lg` 48px, `icon` 44px, `icon-sm` 36px; CTA examples use 46–50px.
- **Radii:** 9–10px (`rounded-[9px]`/`rounded-[10px]`) — deliberately not pill-shaped.
- **States:** genuine loading (`loading` prop shows spinner + `aria-busy`, keeps dimensions), disabled (`pointer-events-none`, opacity), `:focus-visible` ring via `focus-ring`, hover translateY(-1px) + scale(1.015), pressed scale(0.965), reduced-motion disables transforms and pointer sheen. Destructive states use accessible contrast tokens.
- **Pointer response:** every Button carries `data-pointer`; localized reflection + directional sheen via CSS pseudo-element.
- **Inputs/Textarea:** 10px radius, 44px height, recessed `glass-inset`, accent focus border, calm (no pointer sheen).
- **Dialog/Sheet:** 16px dialog radius; filled secondary close buttons (40px, 9px radius); scroll ownership and motion contracts unchanged.
- **Badge:** rectangular 6px radius tone variants (neutral/outline/solid/success/warning/danger) replacing pill default.
- **EmptyState:** editorial tile with accent icon chip, chapter overline, serif title, factual copy and optional action.

## 6. Pointer-responsive surfaces

`src/components/ui/glass-pointer.tsx` is a single delegated engine:

- One passive `pointermove` listener on `window`, batched in `requestAnimationFrame`; zero React state updates per movement.
- Writes `--glass-x`/`--glass-y` (percent) and `--pointer-x`/`--pointer-y`/`--pointer-dx`/`--pointer-dy` on the nearest `[data-pointer]` or `[data-glass]` surface, resetting the previous surface.
- CSS `[data-pointer]::after` (only under `(hover: hover) and (pointer: fine)`) paints a localized 240px radial gradient at `--pointer-x/y` plus a directional linear sheen offset by `--pointer-dx`. `z-index: -1` inside the surface's stacking context (`pointer-lit`/`surface-card`/`relative`) keeps content above it.
- **Calm surfaces:** inputs, textareas, selects and contenteditable are excluded (no specular movement); graph nodes/edges are excluded from pointer illumination (graph hover emphasis is handled by its own renderer without blur or full rerenders).
- **Gating:** touch events ignored; coarse-pointer devices hide the pseudo-element; `prefers-reduced-motion: reduce` disables hover transforms and pointer sheen.
- Applied to: buttons, sidebar nav rows, theme cards/swatches, home featured/capture cards, surface cards, settings sections, inputs (calm), HUD controls, web controls.

## 7. Shell and sidebar

- Expanded width 300px; compact width 84px — unchanged, persisted, keyboard-toggleable (`[`), with existing tooltips/Kbd hints.
- Refined brand mark (orbital glyph with accent observation point), Fraunces wordmark + mono tagline, workspace chapter label, `Workspace` section overline, 6 nav links (+ admin for admins) with filled active state, left accent indicator (horizontal underline in compact), pointer-lit hover, icons 21px / 1.65 stroke.
- Footer contains the nine-theme segmented grid (3×3), a private-workspace plate with `Account` link; compact mode uses a 2-column dot rail with tooltips and 9 theme buttons. Mobile navigation sheet reuses the same `SidebarNav`/`ThemeSwitcher`.
- ViewSwitcher: five filled views (Canvas, Web, Focus, Cluster, Sphere) with sliding raised thumb and accent underline; mobile uses the existing toolbar `<select>` populated from `graphViews` (Web included).

## 8. Page compositions

- **Intro (`/`, `/intro`):** full-height observatory entry — atmospheric grid/glow, orbital ring field, asymmetric 2-column hero with Fraunces `SYMPOSIUM`, italic accent tagline, field-instrument plate, primary `Enter Symposium` + Sign in + Create account + Skip intro, three-column practice chapters (Observe/Connect/Research), footer with nine-theme selector and `Choose a theme, then begin`. All `.intro-rise`/`.intro-mark`/sphere/orbit/test contracts preserved. Entry is instant/skippable (Escape works).
- **Auth (login/register/reset):** sticky editorial library wall (left) with sphere watermark, brand, philosophy, numbered pillars, theme switcher and replay link; right column with chapter overline, Fraunces title, explicit demo notice, demo account chooser, filled primary submit, password visibility control, mode badge, responsive theme switcher.
- **Home:** curiosity-centred workspace: chapter overline, `Welcome back, {firstName}.` hero, serif `What are you curious about?`, functional curiosity composer pre-filling Observation/Self-Observation creation (with `seedTitle` support in the editor store/panel), `Explore the Playground` CTA, Create Observation, Capture Self-Observation, Replay intro; knowledge-sphere hero with parallax hook + real `14 entities · 13 relationships` `.glass-float` pill; workspace summary ledger (4 real metrics); three-chapter practice band; "Starting points" ranked real featured list (6); Quick capture 4 buttons; knowledge-universe mini constellation with `Web constellation` shortcut; recent notes / open checklists / curated collections real-data panels; shortcuts; theme cards. Sticky header switches to glass on scroll with one `Open Playground` link. Empty/error/loading states are factual and functional.
- **Playground Canvas:** existing React Flow geometry/behaviour preserved (320px nodes, 18px titles, 8 handles, 2.5px solid connection strokes, ≥2.25px dashed self-strings, minimap, viewport/persistence, Focus/Cluster/Sphere). Node card radius tightened to 10px (self-observation remains 26px dashed), selected/edge tokens theme-aware. HUD grouped into floating glass controls (counts/status/load-more, Capture, Self-String, Filters, Clusters, Suggestions, List, Arrange). View bars restyled; Arrange web-safe.
- **Playground Web:** dedicated SVG constellation surface — see §9.
- **Research workspace:** chapter overline + manuscript header with small-caps metadata strip (updated/revision/identifier), large Fraunces title, serif summary, section overline/serif headings, Stage 1 framed manuscript panel with `ResearchSubsection` accent rules, bordered investigation-question callouts, historical-period plate, notebook-style personal research (surface card, accent left rule, `Original thought · preserved exactly` strip, hypothesis/entry cards), refined locked Stage 2 card (accent lock tile, filled `Reveal Stage 2`, 3-step explanation) and revealed banner/card. Stage 2 remains only fetched/presented after the existing explicit authorized reveal; no preloading/CSS-hiding security was touched.
- **Notes:** editorial header (`Notebook · Vol. II`), 10px-radius cards with pointer illumination, accent tab underline, refined editor/dialog/input styling; all existing note, collection, backlink and draft-recovery behaviour preserved.
- **Checklists:** editorial header, accent progress fill derived from real completion counts, pointer-lit checklist cards, preserved item/order/due behaviour.
- **Collections:** Notes tab panel shares surface/typography refresh, 14px cards, preserved membership/permissions.
- **Profile:** chapter header/atmosphere; existing real metrics, activity, account info and collections panels now use shared surfaces; `PageScroll`/`profile-scroll` scrolling untouched.
- **Settings:** chapter header, nine representative theme cards in a responsive 3-column grid, explicit device-local persistence note + future backend contract note; sections/controls preserved (`settings-scroll` untouched).
- **Admin:** inherits theme tokens, typography, surfaces and buttons; no unsupported features or metrics added.

## 9. Web graph implementation

> **Owner closeout note (2026-12-25):** The owner completed visual inspection and **deferred further Web graph aesthetic improvements**. The existing rectangular-node **Canvas remains the default graph experience**; Web remains an optional selectable view. No further visual redesign was undertaken after this decision; the notes below describe the preserved implementation as-is.

Files: `src/config/views.ts`, `src/domain/web-graph-layout.ts` (+ unit tests), `src/features/playground/components/web-graph-surface.tsx`, Playground integration in `playground-canvas.tsx` / `use-playground-view.ts` / `inspector-content.tsx` / `entity-actions.tsx`.

**Data boundary**
- `web` is a UI-only `GraphView` value. `toPersistedViewKey("web") -> "canvas"`.
- Web reads the canonical Canvas snapshot via the existing bounded query; it never requests `viewKey=web`, never loads Web/Canvas-specific layout rows, and never persists coordinates. Query cache is checked in verification to contain no `web` viewKey.
- Edges are exactly `projection.edges` from the accepted `buildGraphProjection`: each relationship has a bounded anchored star (members − 1 segments); no pairwise clique and no fabricated edges. Multi-member Connections are rendered as multiple segments sharing the anchor; selecting any segment inspects/emphasizes the whole canonical relationship.

**Layout** (`computeWebLayout`)
- Deterministic, independent of Canvas node positions and input array order.
- Connected components → BFS tree from the highest-degree root (ties by id) → subtree-weight angular sectors → level rings widened by level population (min gap 62, per-node 15, max radius 5400) with small deterministic FNV-hash jitter for organic web feel.
- Components packed with a single shelf pass (no quadratic collision checks), then centered on bounds. Complexity O((V + E) + V log V); 1,000-node unit workload measured well under 1,500 ms bound (actual layout compute is tens of ms).
- No iterative force simulation; no 3D/WebGL dependencies.

**Rendering & interaction**
- SVG inside a full-viewport surface: `<g class="web-graph-viewport">` transformed via CSS `translate(...) scale(...)` on the compositor; `applyViewport` skips zoom-dependent attribute writes during panning to avoid subtree style invalidation.
- Nodes: `<g data-web-node-id transform=translate(x y)>` with an invisible hit circle `r=22` (44px), a visible circle `r = webNodeRadius(degree)` clamped 5–9px (10–18px diameter; selected `webSelectedRadius` 9–12px = 18–24px), selected ring, dashed self-observation kind, focus/selected stroke. Labels live beside the node (outward anchored) in `<text>` not inside circles.
- Labels: bounded priority set (≤ 6 labels for ≤30 nodes, 14 for ≤140, top 56 hubs above; selected node + up to 14 neighbours always included), hidden when zoom < 0.58 except selected; hovered non-labelled nodes show a single imperative hover label; selected/hover labels counter-scale with zoom to stay crisp.
- Hover: pointer enter/leave on node groups toggles `web-graph--focusing` + `is-related` on the hovered node, actual neighbours and incident canonical segments (O(degree) DOM operations, no React render); unrelated nodes/edges dim through the parent class. Hover label suppressed when selected/priority label is already visible.
- Selection: click or Enter/Space selects a node and updates the canonical `graph-selection-store` (inspector displays real entity metadata; workspace button navigates). Edges are clickable when segment hit lines are enabled (≤ 900 segments) and select the canonical relationship; edge selection emphasizes every segment of that relationship. Escape clears selection; pointer focus/blur tracks hover emphasis.
- Pan/zoom: pointer capture drag, wheel zoom to cursor, two-pointer pinch, `+`/`−`/Fit buttons (`Zoom out`, `Current zoom`, `Zoom in`, `Fit graph to screen`), `F` fits active view, animated fit only when not reduced motion. Viewport state is local (no Canvas/Sphere layout writes).
- Accessibility: nodes are `role="button"`, focusable, `aria-pressed`, descriptive `aria-label` (title, kind, dimension, relationship count); SVG has `role="application"` with usage instructions; hit targets 44px; keyboard selection/blur states; existing accessible Graph list sheet remains for large graphs.
- Scale: above 450 segments base edges aggregate into two `<path>` elements (solid + dashed) drawing every segment; hover/selection emphasis overlays only the O(degree) related canonical segments in an imperative highlight layer. Node groups use 2 circles (hit + visible), focus ring via CSS stroke. At 1,000 nodes / 2,000 rendered segments the view renders 1,000 node groups, 2 aggregated edge paths and bounded labels.

## 10. Accessibility, responsive & performance

- Preserved `PageScroll`, Profile/Settings scrolling, dialog scroll containment/restoration, sidebar modes, mobile navigation and sign-in accessibility (labels, visibility toggles, explicit demo notice, demo account chooser).
- Focus-visible rings use `--focus-ring` in every theme; reduced-motion disables route transitions, button transforms, pointer sheen and Web edge/node transitions; coarse pointers hide pointer sheen.
- Responsive: verified 390px mobile captures for intro/login/home/nav sheet/notes/checklist/canvas/web/profile/settings and 1440px desktop; existing FE-07-R1 responsive checks cover additional widths (M/N/O passed; Q not reached due to Scenario P failure — see verification report). Layouts use wrapping/bounded widths and no horizontal overflow was observed in captured and verified views.
- Performance: CSS-variable pointer engine and imperative Web viewport/highlight updates avoid React re-renders on pointer movement; graph hover uses O(degree) class writes; Canvas edge merge preserves unchanged edge object references on page expansion. No thresholds were reduced; existing FE-07-R1 thresholds are untouched. Web thresholds added in `verify-ui-redesign.mjs` are documented in the verification report.
- Theme switching adds a brief transition attribute removed after the theme transition; tests wait for `data-theme-transition` removal.

## 11. Files of interest

- Tokens/themes: `src/app/globals.css`, `src/features/theme/theme.ts`, `theme-provider.tsx`, `theme-switcher.tsx`, `layout.tsx`.
- Primitives: `src/components/ui/{button,input,textarea,badge,dialog,sheet,empty-state,glass-pointer}.tsx`.
- Shell: `src/features/shell/components/{app-sidebar,sidebar-nav,view-switcher,inspector-content,brand-mark}.tsx`.
- Pages: `src/features/{entry,auth,home,observations,notes,checklist,profile,settings}/components/*`.
- Playground/Web: `src/config/views.ts`, `src/domain/web-graph-layout.ts`, `src/features/playground/components/{playground-canvas,web-graph-surface,entity-node-frame}.tsx`, `queries/use-playground-view.ts`.
- Verification: `scripts/verify-ui-redesign.mjs`, `scripts/verify-ui-refinement.mjs`, updated `verify-fe03c.mjs` / `verify-fe03d.mjs` (9 theme cards) / `verify-fe07-r1.mjs` (wait for Focus status HUD before paginating).
