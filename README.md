# Symposium

**Learning Across Dimensions.** A private, cross-dimensional learning workstation
for observations, relationships and research.

> **Milestone status:** Frontend Phase 03B-R1 — FE-03B corrections complete.
> Manual Observation, Self-Observation, Connection and Self-String management
> preserves original Self-Observation RichDoc content on metadata edits, refreshes
> Self-String styling immediately, retains retryable layout writes for explicit
> recovery, and is covered by researched-history contract fixtures. Persistence
> remains the versioned IndexedDB demo; no production backend, authentication or
> AI provider is wired up. See
> [`docs/DEVELOPMENT_LOG.md`](docs/DEVELOPMENT_LOG.md).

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

CI (`.github/workflows/ci.yml`) runs `npm ci`, lint, typecheck, tests and the
production build on Node.js 22. All gates (`lint`, `typecheck`, `test`, `build`
and a browser interaction run) are executed for each milestone; results are
recorded in the development log.

`npm run verify:fe03b` drives an installed Chrome (`channel: "chrome"`) against a
running production server, so run `npm run build`, then
`npm run start -- -p 3100`, then the verification script. It never uses a real
backend or provider.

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
  lib/utils.ts                   # cn()
  server/                        # server-only: config, DB types, row->DTO mappers
scripts/db/                      # local database runners (psql, types, verification)
scripts/verify-fe03b.mjs         # Playwright browser acceptance
supabase/                        # local migrations, seed and pgTAP suites (BE-01)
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

## Local database and authentication (BE-01 / BE-02)

The PostgreSQL and Supabase Auth foundation lives in `supabase/` and is **not**
connected to the running frontend: the Playground still uses the IndexedDB demo
adapter, and API mode fails closed rather than falling back.

```powershell
npm run db:start        # local Supabase stack (PostgreSQL 17.12) — needs Docker
npm run db:reset        # apply the 8 migrations + the deterministic seed
npm run db:test         # pgTAP: 9 suites / 287 assertions
npm run db:types        # regenerate src/server/database/types.generated.ts
npm run db:types:check  # clean-schema type drift check (no test artifacts)
npm run db:verify       # C03 mapping, DTO key-set, Stage 2 and FE-03B compatibility checks
npm run db:concurrency  # five two-session races (incl. concurrent provisioning)
npm run verify:be02     # authenticated auth/isolation/stage-2 acceptance (needs running api-mode server)
```

* `public` holds scoped resources (profiles, workspaces, observations,
  connections, connection_members, research_entries, layouts) and is read-only
  for `authenticated`, filtered by RLS (self profile columns are updateable).
* `private` holds membership, revisions, sources, reveals and the idempotency
  ledger. It is never in `api.schemas` and has no browser grants. The broad `api`
schema (all business RPCs) is deliberately **not** exposed either: only the
narrow `auth_api` schema with `get_session_context` and `bootstrap_account` is
reachable through PostgREST.
* `api` holds the narrow security-definer RPCs. BE-02 exposes the `api` schema
  to PostgREST so the server can call RPCs with the verified user JWT; anonymous
  execute is revoked and every function derives the actor from `auth.uid()` and
  verifies workspace membership.
* Supabase Auth uses email/password with email confirmation (local Mailpit at
  `http://127.0.0.1:54324`), PKCE SSR cookies (HttpOnly, SameSite=Lax, Secure in
  production), and server-side `getUser()` verification. See
  [`docs/BE-02-AUTHENTICATION.md`](docs/BE-02-AUTHENTICATION.md) and
  [`docs/BE-02-HANDOFF.md`](docs/BE-02-HANDOFF.md).

Schema, RPC and security reference: [`docs/BE-01-DATABASE_SCHEMA.md`](docs/BE-01-DATABASE_SCHEMA.md).
Executed compatibility spike: [`docs/BE-01-POSTGRES-COMPATIBILITY.md`](docs/BE-01-POSTGRES-COMPATIBILITY.md).
Auth architecture: [`docs/BE-02-AUTHENTICATION.md`](docs/BE-02-AUTHENTICATION.md).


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
- **Graph entities without colour.** Observations are rectangular with a solid
  border; Self-Observations are rounded with a dashed border; Connections are
  solid stepped edges; Self-Strings are dashed curved edges. Every relationship
  label carries its own mono identifier (`CN-01`, `SS-01`). At overview zoom
  labels collapse to that identifier so the fitted graph stays legible; the full
  title returns on zoom or selection.

## Routed surfaces

| Route         | State in this milestone                            |
| ------------- | -------------------------------------------------- |
| `/`           | 307 redirect to `/playground`                      |
| `/playground` | Interactive canvas, manual create/edit/archive, search, persisted layouts |
| `/notes`      | Scaffold: empty state and planned scope            |
| `/checklist`  | Scaffold                                           |
| `/profile`    | Scaffold                                           |
| `/settings`   | Scaffold                                           |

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
