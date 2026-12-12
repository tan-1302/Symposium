# Symposium

**Learning Across Dimensions.** A private, cross-dimensional learning workstation
for observations, relationships and research.

> **Milestone status:** Frontend Phase 01 — monochromatic visual foundation and
> permanent application shell. No backend, no AI providers and no graph engine
> are wired up yet. See [`docs/DEVELOPMENT_LOG.md`](docs/DEVELOPMENT_LOG.md).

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

All four gates (`lint`, `typecheck`, `build`, and a route smoke test) were run
for this milestone; results are recorded in the development log.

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
  features/
    shell/                       # sidebar, toolbar, inspector, shell provider
    playground/                  # empty canvas surface
  lib/utils.ts                   # cn()
docs/                            # dossier, master plan, log, ADRs
AGENTS.md                        # repository instructions for coding agents
```

## Design system

- **Strictly monochromatic.** Every colour token has OKLCH chroma `0`; there are
  no hues, accents or glow. Kind and state are communicated with labels, icons
  and borders, never colour alone.
- **Achromatic glass.** Interactive controls use a glass material built only from
  white/black alpha layers: translucent fill, cursor-tracked specular highlight,
  lit top bevel and shaded bottom (see ADR 0002). Gradients are permitted solely
  as these specular layers inside the `glass-*` utilities.
- **Tactile interactions.** Glass controls lift on hover (`translateY(-1px)`,
  subtle scale, brighter fill and rim) and squash on press; navigation rows turn
  glass on hover, and the graph view switcher is a liquid segmented control with
  a sliding thumb. All transforms are disabled under `prefers-reduced-motion`.
- **Dark by default.** `<html class="dark">`; a light token set exists in
  `globals.css` for future appearance settings but is not exposed in the UI.
- **Two-layer tokens.** A raw neutral ramp (`--neutral-*`, never referenced by
  components) feeds semantic tokens (`--canvas`, `--surface`, `--surface-raised`,
  `--hairline`, `--foreground`, `--muted-foreground`, `--subtle-foreground`,
  `--focus-ring`). The shadcn/ui names (`--background`, `--primary`, `--border`,
  …) are bridged onto the semantic layer.
- **Typography.** Geist Sans for UI, Geist Mono for micro-labels, identifiers and
  numerics (`label-mono`, `numeric` utilities). Tight display tracking, tabular
  figures, 13px dense UI baseline.
- **Surfaces and lines.** 1px hairlines separate sidebar, toolbar, canvas and
  inspector; the canvas is a dot lattice, not a gradient.

## Routed surfaces

| Route         | State in this milestone                          |
| ------------- | ------------------------------------------------ |
| `/`           | 307 redirect to `/playground`                    |
| `/playground` | Permanent shell + empty canvas + inspector       |
| `/notes`      | Scaffold: empty state and planned scope          |
| `/checklist`  | Scaffold                                         |
| `/profile`    | Scaffold                                         |
| `/settings`   | Scaffold                                         |

Shell keyboard behaviour: `[` collapses the sidebar, `]` toggles the inspector,
`⌘K` / `Ctrl K` focuses workspace search.

## Out of scope for this milestone

AI providers, backend/persistence, authentication, graph rendering and
interaction, notes editor, task management, secondary features. Toolbar actions
that belong to later phases are rendered disabled and labelled with the phase
that delivers them.

## Documentation

- [`AGENTS.md`](AGENTS.md) — engineering rules and workflow
- [`docs/SYMPOSIUM_MASTER_PLAN.md`](docs/SYMPOSIUM_MASTER_PLAN.md) — specification
- [`docs/PRODUCT_DOSSIER.html`](docs/PRODUCT_DOSSIER.html) — product vision
- [`docs/DEVELOPMENT_LOG.md`](docs/DEVELOPMENT_LOG.md) — milestone status and results
- [`docs/adr/`](docs/adr) — architecture decision records
