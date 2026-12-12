# Symposium development log

Status: Frontend Phase 01 complete — premium monochromatic foundation and
permanent application shell. No backend, database, authentication, AI provider
or graph engine is implemented.

## Current milestone

Frontend Phase 01 (visual foundation + application shell, dossier Phases 01–02)
— **done and verified**, including the FE-01b glass-control iteration. No data
core (M01), authentication, AI provider, graph engine or secondary feature has
been started. Next decision point: proceed to the data core (M01) or a Phase 03
playground spike (see "Next task").

---

## 2026-12-12 — FE-01b: achromatic glass controls and pointer interactions

- **Task ID:** FE-01b (visual iteration on the Phase 01 shell; not a new
  milestone)
- **Objective:** restyle every interactive control with the glass material shown
  in the reference ("liquid glass" pills, stack, tabs, split confirm), using the
  existing greyscale sequence and adding no new colours; add hover, press,
  focus and pointer-tracked light interactions.

### Files changed

```text
src/app/globals.css                            glass tokens + 8 utilities + focus-ring
src/components/ui/button.tsx                   glass pill variants, pill sizes, outline focus
src/components/ui/glass-pointer.tsx            NEW: rAF pointer -> --glass-x/--glass-y
src/components/ui/input.tsx                    recessed glass search field
src/components/ui/badge.tsx                    glass pills
src/components/ui/kbd.tsx                      recessed glass keycaps
src/components/ui/tooltip.tsx                  floating glass panel
src/components/ui/sheet.tsx                    floating glass overlay + glass close
src/components/ui/empty-state.tsx              glass icon tile
src/features/shell/components/app-shell.tsx    mounts <GlassPointer/>
src/features/shell/components/app-sidebar.tsx  glass collapse/expand + glass footer well
src/features/shell/components/brand-mark.tsx   glass mark tile
src/features/shell/components/sidebar-nav.tsx  flat -> glass nav rows, glass active pill
src/features/shell/components/view-switcher.tsx liquid segmented control (sliding thumb)
src/features/shell/components/app-toolbar.tsx  glass icon controls
src/features/shell/components/toolbar-action.tsx glass icon control
src/features/shell/components/inspector-content.tsx glass wells + glass buttons
src/features/playground/components/playground-canvas.tsx glass canvas marker
next.config.ts                                 agentRules/agentUpgrade disabled (see below)
docs/adr/0002-achromatic-glass-material.md     NEW: material decision
README.md                                      design-system rules updated
```

### Material implementation

- `--glass-*` tokens for dark and light: fill, hover fill, pressed fill, line,
  strong line, sheen, soft sheen, three shadow stacks, primary (light) fills,
  track fill, thumb fill and inset fill. Every stop is achromatic.
- Utilities: `glass`, `glass-interactive`, `glass-primary`,
  `glass-primary-interactive`, `glass-nav`, `glass-inset`, `glass-panel`,
  `glass-track`, `glass-thumb`, plus `focus-ring`.
- `GlassPointer` writes `--glass-x`/`--glass-y` into the hovered `[data-glass]`
  element inside a single `requestAnimationFrame`, so the specular highlight
  follows the cursor without React renders.
- `backdrop-filter` is restricted to floating surfaces (tooltips, sheets);
  buttons use gradients and inset shadows only.
- Focus moved from `box-shadow` rings to a monochrome 2px `outline` so it never
  collides with the glass shadow stack.

### Commands run and actual results

1. `npm run lint` → **exit 0**; `npm run typecheck` → **exit 0**;
   `npm run build` → **exit 0** (routes `/`, `/_not-found`, `/checklist`,
   `/icon.svg`, `/notes`, `/playground`, `/profile`, `/settings`; all static).
2. Chrome DevTools Protocol, production build, 1440×900:

   | Check | Observed |
   | --- | --- |
   | Glass button rest | radial + linear sheen, 1px rim, inset top/bottom shading |
   | Hover (button) | `transform: matrix(1.012, 0, 0, 1.012, 0, -1)` (lift + scale), stronger shadow |
   | Press (button) | `transform: matrix(0.97, 0, 0, 0.97, 0, 0)`, pressed fill `lab(17.64 0 0 / 0.7)` |
   | Pointer specular | `--glass-x` / `--glass-y` written on hover (e.g. `50%`, `51.79%`) |
   | Nav hover | `translateX(1px)`, glass-nav fill `lab(18.8 0 0 / 0.42)` |
   | Tab hover | `translate: 0px -1px`, label brightened |
   | Tab press | `scale: 0.95` |
   | Tab click | thumb `translateX(60.5px)`, `aria-pressed` moves to Focus, canvas label "Focus · One-hop neighbourhood" |
   | Reduced motion | hover transform resolves to `none` under `prefers-reduced-motion: reduce` |
   | Keyboard focus | real Tab traversal yields `:focus-visible` with `outline: solid 2px` at 2px offset on nav links, search input and tabs |

3. Layout regression re-checked with screenshots at 1024 and 1440 px. The first
   pass squeezed the four view labels into each other; the track was widened to
   `252px` and the labels now fit around the sliding thumb.

### Decisions / ADR references

- **ADR 0002 — achromatic glass material.** Gradients are now allowed *only* as
  alpha-only specular shading inside the glass utilities; the palette rule from
  ADR 0001 is unchanged. No hue was added; every glass stop is derived from
  white/black alpha or an existing neutral token.
- Focus rings use `outline` rather than `box-shadow` because glass owns
  `box-shadow`; verified with real keyboard traversal.
- `next.config.ts` now sets `agentRules: false` and
  `experimental.agentUpgrade: false`. `next dev` was appending generated Next.js
  sections to the repository's canonical `AGENTS.md`; generation is disabled and
  the file was restored from the development kit.

### Blockers / risks / known failures

- Glass adds compositing work on hover. Only transform-type properties animate
  and blur is limited to floating panels, but the cost should be profiled once
  the graph renders many controls.
- Disabled glass controls (Filter, Layout, Create, Open workspace) keep the
  material at 60% opacity; they remain placeholders for later phases.
- Light-mode glass tokens exist but are not exercised while the shell is
  dark-only.
- Programmatic focus does not trigger `:focus-visible` in Chromium; keyboard
  checks must use real Tab key events.

### Next task

Unchanged from FE-01: an owner decision between M01 (identity/relational core)
and a Phase 03 playground spike. No data, auth or AI work has begun.

---

## 2026-12-12 — FE-01: monochromatic foundation and permanent shell

- **Date / task ID:** 2026-12-12 / FE-01 (frontend-first Phase 01)
- **Branch / PR:** `main` (local repository initialised in this working copy); no
  PR raised — review before merge per `AGENTS.md`.
- **Objective:** build a premium, strictly monochromatic frontend foundation and
  a permanent application shell: tokens, reusable primitives, collapsible
  sidebar, main toolbar, routed surfaces (Playground, Notes, Checklist, Profile,
  Settings), empty Playground canvas, collapsible right inspector and responsive
  layouts. No AI, backend, graph interaction or secondary features.

### Files changed

```text
package.json                                   scripts, pinned deps
components.json                                shadcn/ui configuration
src/app/globals.css                            tokens, theme bindings, base, utilities
src/app/layout.tsx                             Geist Sans/Mono, metadata, dark html
src/app/page.tsx                               redirect to /playground
src/app/not-found.tsx                          monochrome 404
src/app/icon.svg                               monochrome app mark
src/app/(workstation)/layout.tsx               TooltipProvider + ShellProvider + AppShell
src/app/(workstation)/playground/page.tsx      routed canvas surface
src/app/(workstation)/notes/page.tsx           scaffolded destination
src/app/(workstation)/checklist/page.tsx       scaffolded destination
src/app/(workstation)/profile/page.tsx         scaffolded destination
src/app/(workstation)/settings/page.tsx        scaffolded destination
src/components/ui/button.tsx                   shadcn-convention primitive
src/components/ui/input.tsx                    shadcn-convention primitive
src/components/ui/separator.tsx                shadcn-convention primitive
src/components/ui/tooltip.tsx                  shadcn-convention primitive
src/components/ui/sheet.tsx                    overlay panels (mobile nav/inspector)
src/components/ui/kbd.tsx                      shortcut legend
src/components/ui/badge.tsx                    mono status/metadata badge
src/components/ui/empty-state.tsx              shared empty state
src/components/layout/page-placeholder.tsx     scaffold for unbuilt routes
src/config/site.ts                             product identity and copy
src/config/navigation.ts                       five primary destinations
src/config/views.ts                            graph view union + labels
src/features/shell/shell-provider.tsx          layout state (useSyncExternalStore)
src/features/shell/hooks/use-shell-shortcuts.ts  `[` and `]` shell shortcuts
src/features/shell/components/app-shell.tsx    shell composition + skip link
src/features/shell/components/app-sidebar.tsx  collapsible desktop sidebar
src/features/shell/components/sidebar-nav.tsx  shared nav (rail, desktop, sheet)
src/features/shell/components/brand-mark.tsx   SVG mark
src/features/shell/components/app-toolbar.tsx  main toolbar
src/features/shell/components/command-search.tsx  search field + Cmd-K focus
src/features/shell/components/view-switcher.tsx   Canvas/Focus/Cluster/Sphere
src/features/shell/components/toolbar-action.tsx  icon action + tooltip legend
src/features/shell/components/inspector-content.tsx  inspector body
src/features/shell/components/inspector-panel.tsx    collapsible inline panel
src/features/shell/components/mobile-nav-sheet.tsx   overlay navigation
src/features/shell/components/mobile-inspector-sheet.tsx  overlay inspector
src/features/playground/components/playground-canvas.tsx  empty canvas
src/lib/utils.ts                               cn()
README.md                                      setup, structure, design rules
docs/DEVELOPMENT_LOG.md                        this entry
docs/adr/0001-monochrome-visual-system.md      palette decision
AGENTS.md, CLAUDE.md, docs/*                   copied from the development kit
```

### Migrations / contracts affected

None. No database, API route, browser-safe DTO or shared contract exists yet.
Nothing in this milestone constrains the later schema.

### Commands run and actual results

1. `npx create-next-app@latest . --ts --tailwind --eslint --app --src-dir
   --import-alias "@/*" --use-npm --empty --no-agent-feedback --yes`
   - First attempt inside `Symposium Updated` failed: *npm naming restrictions*
     (folder name contains a space and capitals). Scaffolded into a temporary
     `symposium-tmp` directory with the same flags, then moved every artifact
     (including `.git`, `node_modules`, `.next`) into the target directory and
     renamed the package to `symposium`.
   - Resulting versions: Next 16.5.1, React 19.3.1, Tailwind CSS 4.3.3 via
     `@tailwindcss/turbopack`, ESLint 10, TypeScript 5 (strict).
2. `npm install geist clsx tailwind-merge class-variance-authority lucide-react
   tw-animate-css @radix-ui/react-slot @radix-ui/react-tooltip
   @radix-ui/react-dialog @radix-ui/react-separator`
   - Succeeded, `found 0 vulnerabilities`.
3. `npx shadcn@latest init -b radix -y --no-monorepo`
   - **Did not complete:** the CLI stalled on an interactive prompt and never
     wrote `components.json` (killed after ~2 minutes; no files changed). The
     primitives were therefore written by hand against the shadcn/ui
     "new-york" conventions (cva variants, `data-slot`, `cn()`, Radix
     primitives, committed `components.json`) so a future
     `npx shadcn add <component>` targets the same structure.
4. `npm run lint` → **exit 0**.
   - First run failed with one `react-hooks/set-state-in-effect` error in
     `shell-provider.tsx` (localStorage restore inside `useEffect`). Fixed by
     moving shell preferences to a module-level external store consumed through
     `useSyncExternalStore` (server snapshot = defaults, client snapshot =
     persisted values), which also removes the post-mount cascading render.
5. `npm run typecheck` (`tsc --noEmit`) → **exit 0**.
6. `npm run build` (`next build`, Turbopack) → **exit 0**.
   - First build failed with `@utility cannot be nested` because the utility
     block was inserted before the closing brace of `@layer base`; the CSS was
     restructured and the build re-ran clean.
   - Static routes: `/`, `/_not-found`, `/checklist`, `/icon.svg`, `/notes`,
     `/playground`, `/profile`, `/settings`.
7. Production smoke test (`next start -p 3101`, `Invoke-WebRequest`):

   | Path          | Status | Note                              |
   | ------------- | ------ | --------------------------------- |
   | `/`           | 307    | redirects to `/playground`        |
   | `/playground` | 200    | response contains "Empty canvas"  |
   | `/notes`      | 200    | scaffold rendered                 |
   | `/checklist`  | 200    | scaffold rendered                 |
   | `/profile`    | 200    | scaffold rendered                 |
   | `/settings`   | 200    | scaffold rendered                 |
   | `/nope`       | 404    | custom not-found                  |
   | `/icon.svg`   | 200    | monochrome app mark               |

8. Visual verification with headless Chrome at 500, 768, 1024, 1280 and 1440 px
   widths (screenshots, not committed).
   - Chromium clamps its window to a 500 px minimum, so a requested 390 px
     capture rendered a 500 px layout and was cropped; mobile behaviour was
     therefore verified at 500 px.
   - Two issues found and fixed: the sidebar tagline truncated behind the
     collapse control (replaced with a short `WORKSTATION` mono caption), and
     the 768–1023 px toolbar was overcrowded (view switcher moved to `lg`,
     Filter/Layout/Create moved to `xl`, search widened).
   - Re-verified at 768/1024/1280/1440: no clipping, no horizontal overflow,
     collapse affordances present at the correct breakpoints.

9. Interaction verification against the production build through the Chrome
   DevTools Protocol (`Runtime.evaluate`, headless Chrome, `next start -p 3103`):

   | Check | Observed |
   | --- | --- |
   | Initial shell state | 5 nav links, active route `/playground`, inspector `open`, canvas label "Canvas · Full unified network" |
   | Collapse sidebar | `data-collapsed="true"`, width 248 → **64 px**, 5 accessible labels retained in rail |
   | Persistence | `localStorage["symposium.shell.v1"] = {"sidebarCollapsed":true,"inspectorOpen":true,"view":"canvas"}` |
   | Expand sidebar | `data-collapsed="false"`, width **248 px** |
   | Hide inspector | `data-state="closed"`, width **0 px**, content unmounted (no hidden focus targets) |
   | Show inspector | `data-state="open"`, width **320 px**, Properties section present |
   | Switch view to Focus | `aria-pressed` moves to Focus, canvas label becomes "Focus · One-hop neighbourhood", stored `"view":"focus"` |
   | Client navigation | click Notes → `/notes`, `aria-current="/notes"`, toolbar "Notes", heading "Research notebook" |
   | Search shortcut target | `input[aria-label="Search workspace"]` receives focus programmatically (the ⌘K handler calls the same element) |

10. Narrow-viewport overlay verification (headless Chrome at a 500 px window,
    production build, CDP):

    | Check | Observed |
    | --- | --- |
    | Desktop sidebar hidden below `lg` | `display: none` |
    | Mobile navigation sheet | opens as `role="dialog"`, title "Symposium", 5 nav links |
    | Sheet navigation | click Notes → `/notes`, sheet unmounts, heading "Research notebook" |
    | Mobile inspector sheet | opens, contains Properties, 320 px wide |
    | Escape key | closes the inspector sheet (Radix focus management intact) |
    | Horizontal overflow | `scrollWidth === clientWidth === 500` — none |



### Acceptance criteria checked

| Requirement | Status |
| --- | --- |
| Project initialised (Next.js, React, TypeScript, Tailwind, shadcn/ui, Lucide, Geist / Geist Mono) | Done |
| Modular folder structure (`app`, `components`, `config`, `features`, `lib`) | Done |
| Semantic design tokens, two-layer, achromatic, dark by default | Done — `globals.css`, ADR 0001 |
| Reusable UI components | Done — Button, Input, Separator, Tooltip, Sheet, Kbd, Badge, EmptyState, PagePlaceholder |
| Collapsible navigation sidebar (icon rail, persisted) | Done |
| Main application toolbar (search, view, filter, layout, create, inspector) | Done |
| Routing for Playground, Notes, Checklist, Profile, Settings | Done — route group `(workstation)` |
| Empty Playground canvas | Done — dot lattice, active view, 0 nodes / 0 edges chrome |
| Collapsible right inspector (inline at `xl`, overlay below) | Done — persisted |
| Responsive layouts | Done — sidebar `lg`, inspector `xl`, nav/inspector sheets below |
| Interaction verified in a real browser (collapse, inspector, view, client routing, persistence) | Done — CDP run recorded above |
| No AI APIs, backend, graph functionality or secondary features | Confirmed — unimplemented actions are disabled and labelled with their delivery phase |
| Build, lint, type check | All green (exit 0) |

### Decisions / ADR references

- **ADR 0001 — strictly monochromatic visual system.** The dossier and master
  plan §3.3 propose violet/blue/teal accents; the Phase 01 brief requires a
  strictly monochromatic interface. The conflict is recorded in the ADR, which
  supersedes those colour values for the frontend. Entity kinds will be
  distinguished by labels/icons, never hue alone.
- **Next.js App Router at repository root** (no pnpm workspace yet). The master
  plan sketches `apps/web` + `apps/worker`; only one runtime exists in this
  milestone, so a single app root keeps the tree honest. Introduce the workspace
  when the worker is actually created (M04), with a migration note.
- **Tailwind CSS 4 with `@tailwindcss/turbopack`.** No PostCSS config; tokens are
  declared with `@theme inline`, so utility names map onto semantic CSS
  variables (`bg-surface`, `border-hairline`, `text-subtle-foreground`).
- **shadcn/ui primitives vendored, not CLI-generated** because `shadcn init`
  hung non-interactively (see commands). `components.json` is committed so a
  later CLI add targets the same conventions.
- **Shell state** (`sidebarCollapsed`, `inspectorOpen`, `view`) lives in a small
  external store with `useSyncExternalStore` and `localStorage` persistence. No
  Zustand, no domain data in client state. Overlay and active-navigation state
  remain component state.
- **Disabled placeholders carry their phase** in tooltips (Filter/Layout →
  Phase 03, Create → Phase 04, Open workspace → Phase 03) instead of pretending
  to work.
- **No new service dependencies**: runtime additions are Radix primitives
  (slot, tooltip, dialog, separator), cva/clsx/tailwind-merge, lucide-react,
  tw-animate-css and geist. No state, chart, icon or animation framework beyond
  what the UI uses.

### Blockers / risks / known failures

- `npx shadcn@latest init` cannot run non-interactively in this environment; it
  stalls before writing config. Workaround recorded above. Revisit if a future
  component should be pulled from the registry.
- No automated tests exist yet (no unit/component runner was configured in this
  milestone and none was specified). Verification is lint + typecheck + build +
  route smoke test + headless screenshots. Vitest/Playwright arrive with the
  data and graph milestones.
- Headless Chromium cannot emulate a viewport narrower than 500 px on this
  platform; sub-500 px behaviour is driven by standard Tailwind breakpoints and
  was reviewed in code. A real device check is recommended before beta.
- The light token set is defined but not selectable; appearance settings are a
  later milestone.
- `--destructive` is a grey placeholder until destructive flows add iconography
  and confirmation copy (see ADR 0001).
- `localStorage` stores layout preferences only. Private payload caching remains
  unimplemented and must follow the master plan when introduced.

### Next task

Dossier Phase 02 (shell) is folded into this milestone. The next coherent slice
is a product-owner choice between:

1. **M01 — identity and relational core** (Supabase auth, workspace membership,
   RLS, graph schema), which the master plan recommends before graph UI; or
2. **Phase 03 — Playground foundation** (React Flow canvas, node and edge
   primitives, pan/zoom, selection) using synthetic fixtures while AI stays off.

Recommendation: M01 first if real data is the priority; otherwise run a Phase 03
canvas spike with fixture nodes to validate the interaction model, keeping every
new surface on the tokens defined here. Do not begin either without an owner
decision.

