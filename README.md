# Symposium

**Learning Across Dimensions.** A private, cross-dimensional learning workstation
for observations, relationships and research.

> **Milestone status:** Frontend Phase 03C — premium UI/UX refinement complete.
> Three application-wide liquid glass themes (Obsidian Glass default, Pearl
> Glass, Sand Glass), larger readable typography and controls, refined Playground
> nodes/edges/labels, a reusable glass material and motion system, and a
> persisted accessible theme selector. FE-03B functionality and all 107 original
> regression tests are preserved (112 tests total). Persistence remains the
> versioned IndexedDB demo; no production backend, authentication or AI provider
> is wired up. See [`docs/DEVELOPMENT_LOG.md`](docs/DEVELOPMENT_LOG.md).

## Requirements

- Node.js 20.9+ (developed on Node 26 / npm 11)
- npm (a lockfile is committed; run `npm ci` for reproducible installs)

## Getting started

```bash
npm install        # or: npm ci
npm run dev        # http://localhost:3000 → redirects to /playground
```

## Scripts

| Script              | Purpose                                        |
| ------------------- | ---------------------------------------------- |
| `npm run dev`       | Development server (Turbopack)                 |
| `npm run build`     | Production build                               |
| `npm run start`     | Serve the production build                     |
| `npm run lint`      | ESLint (flat config, `eslint-config-next`)     |
| `npm run typecheck` | `tsc --noEmit` (TypeScript strict mode)        |
| `npm test`          | Vitest unit and contract suites                |
| `npm run verify:fe03b` | Playwright browser acceptance against `npm start` on port 3100 |
| `npm run verify:fe03c` | Theme, glass, motion, accessibility and performance browser checks + screenshots |

CI (`.github/workflows/ci.yml`) runs `npm ci`, lint, typecheck, tests and the
production build on Node.js 22. All gates (`lint`, `typecheck`, `test`, `build`
and a browser interaction run) are executed for each milestone; results are
recorded in the development log.

`npm run verify:fe03b` drives an installed Chrome (`channel: "chrome"`) against a
running production server, so run `npm run build`, then
`npm run start -- -p 3100`, then the verification script. It never uses a real
backend or provider. `npm run verify:fe03c` extends the browser run with theme
persistence/no-flash checks, contrast ratios, reduced motion, keyboard focus,
390px mobile layout, screenshots under `docs/screenshots/fe-03c/` and frame
measurements on the seeded graph and a synthetic 120-node / 110-relationship
workspace.

## Structure

```text
src/
  app/
    globals.css                  # design tokens + base layer + utilities
    layout.tsx                   # Geist fonts, metadata, dark html class
    page.tsx                     # redirects to /playground
    not-found.tsx
    (workstation)/               # authenticated shell route group
      layout.tsx                 # TooltipProvider → ShellProvider → AppShell
      playground/page.tsx
      notes/page.tsx
      checklist/page.tsx
      profile/page.tsx
      settings/page.tsx
  components/
    ui/                          # shadcn/ui primitives (monochrome)
    layout/page-placeholder.tsx  # shared scaffold for unbuilt destinations
  config/                        # site identity, navigation, graph views
  domain/                        # canonical Zod contracts + projection
  application/                   # ports and application services
  adapters/mock/                 # IndexedDB demo database, fixtures, runtime
  components/content/            # shared rich-block and KaTeX renderers
  features/
    demo/                        # demo providers and controls
    knowledge/                   # FE-03B create/edit/archive UI, forms, queries
    shell/                       # sidebar, toolbar, inspector, shell provider
    playground/                  # canvas, entities, adapter, queries, store
    theme/                       # theme registry, provider, accessible selector
  lib/utils.ts                   # cn()
scripts/verify-fe03b.mjs         # FE-03B Playwright browser acceptance
scripts/verify-fe03c.mjs         # FE-03C theme/glass/motion/perf browser checks
docs/screenshots/fe-03c/         # captured Playground, drawer and inspector themes
docs/                            # dossier, master plan, guides, log, ADRs
AGENTS.md                        # repository instructions for coding agents
```

## Runtime composition

- **demo** (default, development only): `DemoApplicationProvider` composes the
  versioned IndexedDB adapter. `AppProviders` is the composition root; feature
  hooks depend on the adapter-neutral `ApplicationRuntime`, never on
  `DemoRuntime`/IndexedDB modules.
- **api**: `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=api` requires
  `NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL` and composes HTTP-backed service ports
  (future milestone). Missing URL is an error; there is no demo fallback.
- `SYMPOSIUM_DEPLOYMENT=production` with demo mode fails closed. A
  production-optimised `next build` is not a production deployment config.
- Create operations require an idempotency key scoped by workspace, actor and
  operation; research deletion requires `expectedVersion`. See
  `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` C08.


## Design system

- **Three complete themes.** `<html data-theme="obsidian|pearl|sand">` selects
  **Obsidian Glass** (default dark graphite), **Pearl Glass** (cool-neutral
  light) or **Sand Glass** (warm sand/ivory, the owner-approved warm-neutral
  exception). The selector lives in the sidebar (and the mobile navigation
  sheet) and as preview cards in Settings; it persists in
  `localStorage["symposium.theme.v1"]`. An inline script in `<head>` applies the
  stored theme before first paint so there is no wrong-theme flash. Every
  component references semantic tokens only; kind and state are still
  communicated with labels, icons, shape and borders, never hue alone.
- **Liquid glass material.** Reusable utilities cover shell chrome
  (`glass-chrome` for sidebar/toolbar/inspector), floating panels
  (`glass-floating`/`glass-panel` for search, menus, tooltips and
  notifications), drawers (`glass-drawer`), floating canvas controls and minimap
  (`glass-float`), controls (`glass`, `glass-interactive`, `glass-primary`),
  wells (`glass-inset`) and segmented tracks (`glass-track`, `glass-thumb`).
  Blur is applied only to panel-level surfaces — never graph nodes or ordinary
  buttons — and opaque fallbacks cover browsers without `backdrop-filter` and
  `prefers-reduced-transparency`. See ADR 0006.
- **Typography scale.** CSS tokens run from 13px captions through 15–16px
  interface text, 16.5px graph node titles, 17px research prose, 22px section
  headings and 32px page headings. Geist Sans is the interface face, Geist Mono
  is used for labels/identifiers/numerics, and a `--font-serif` stack beginning
  with Source Serif 4 is reserved for long-form research content. Standard
  controls are 40–44px high with visible 2px focus rings.
- **Tactile motion.** Spring-timed hover lift (`translateY(-1px) scale(1.012)`),
  100ms press compression (`scale(0.972)`) and restrained return, sliding
  segmented thumbs, 210ms popovers/tooltips, 300ms drawers and a 240ms one-shot
  theme transition. Only transform/opacity animate; graph nodes are never
  animated during drag or pan. `prefers-reduced-motion` removes transforms,
  transitions and keyframes while keeping drawers functional.
- **Graph entities without colour.** Observations are rectangular 288px solid
  cards; Self-Observations are rounded dashed cards; Connections are solid
  stepped edges at 2.25px; Self-Strings are dashed curved edges whose weight
  1–4 maps to 2–3.75px strokes. Relationship labels show full titles at working
  zoom and collapse to their mono identifier below 0.6 zoom. The dot grid,
  selection, minimap and focus colours follow the active theme; the inspector
  and floating controls use translucent glass with opaque fallbacks.

## Routed surfaces

| Route         | State in this milestone                            |
| ------------- | -------------------------------------------------- |
| `/`           | 307 redirect to `/playground`                      |
| `/playground` | Interactive canvas, manual create/edit/archive, search, persisted layouts |
| `/notes`      | Scaffold: empty state and planned scope            |
| `/checklist`  | Scaffold                                           |
| `/profile`    | Scaffold                                           |
| `/settings`   | Scaffold with working Appearance theme cards       |

Shell keyboard behaviour: `[` collapses the sidebar, `]` toggles the inspector,
`⌘K` / `Ctrl K` focuses workspace search. Search results support `↑`/`↓` and
`Enter` to focus an entity in the Playground. Playground behaviour: `F` fits the
graph to the screen, `Escape` clears the selection. React Flow nodes and edges
are keyboard-focusable; `Enter` selects a focused entity. The inspector's
position pad is a keyboard alternative to pointer dragging.

## Out of scope for this milestone

AI providers, production persistence, authentication, hosted Supabase, entity
workspace routes (FE-04/FE-05), notes editor, task management, clusters and
graph intelligence (FE-07) and secondary features. IndexedDB is development-only
demo persistence, not a security boundary or a production shadow database.
Toolbar filters/layout and the inspector's “Open workspace” control belong to
later phases and stay disabled and labelled with the milestone that delivers
them. No AI generation control is enabled; the disabled Generate control in the
observation form is a placeholder for FE-06.

## Documentation

- [`AGENTS.md`](AGENTS.md) — engineering rules and workflow
- [`docs/SYMPOSIUM_MASTER_PLAN.md`](docs/SYMPOSIUM_MASTER_PLAN.md) — specification
- [`docs/PRODUCT_DOSSIER.html`](docs/PRODUCT_DOSSIER.html) — product vision
- [`docs/DEVELOPMENT_LOG.md`](docs/DEVELOPMENT_LOG.md) — milestone status and results
- [`docs/adr/`](docs/adr) — architecture decision records
