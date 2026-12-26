# Symposium

**Learning Across Dimensions.** A private, cross-dimensional learning workstation
for observations, relationships and research.

> **Milestone status:** Frontend **FE-10 (Profile and Settings) and FE-11
> (Administrative interface)** were implemented on `frontend-dev` (local
> checkpoints `0e50840` and `70b5d34`, closure `914d025`). Independent acceptance
> identified two P1 security defects (locked Stage 2 source leakage through
> export; disabled accounts retaining protected access). **R1 security closure**
> is now implemented on `frontend-dev` (corrective commit HEAD; not pushed or
> merged; awaiting corrective independent acceptance): export reuses the
> centralized authorized research projection for preview and downloaded bytes,
> and every protected mock repository transaction enforces persisted active
> account/workspace/role status in the same IndexedDB transaction, with session
> epoch invalidation, authoritative restoration and explicit re-authentication
> after re-enable. See
> [`docs/FE-10-FE-11-R1-SECURITY-CORRECTIVE-REPORT.md`](docs/FE-10-FE-11-R1-SECURITY-CORRECTIVE-REPORT.md). FE-10 delivers the
> persisted profile editor, real workspace statistics, safe recent activity,
> collections, versioned settings/preferences, write-only simulated BYOK
> credential metadata, honest usage/sponsorship views and the mock
> authentication/account experience. FE-11 delivers the protected `/admin`
> area (overview, bounded/revision-consistent user management, sponsored Groq
> provider metadata, sponsorship grants with confirmation and policy
> ceilings, validated usage policies, redacted generation monitoring and
> append-only safe audit) with repository/service authorization as well as
> route guards. Both milestones preserve the accepted FE-08/FE-09 R3 dataset
> revisions and IndexedDB v9 schema without a migration. **467 automated tests
> pass (1 gated PostgreSQL suite skipped)**; FE-10 (17 groups), FE-11
> (17 groups), FE-08 (13), FE-09 (15), FE-03C (14) and `verify:regression` (18)
> pass on the production build (plus R1 FE-04 20, FE-05 21, FE-06 16). The frontend remains on the IndexedDB demo
> adapter: no live Supabase/HTTP/provider integration, real credentials,
> billing or server-side authorization is activated yet (FE-12). See
> [`docs/FE-10-FE-11-REQUIREMENTS-MATRIX.md`](docs/FE-10-FE-11-REQUIREMENTS-MATRIX.md),
> [`docs/FE-10-HANDOFF.md`](docs/FE-10-HANDOFF.md),
> [`docs/FE-11-HANDOFF.md`](docs/FE-11-HANDOFF.md),
> [`docs/FE-10-FE-11-VERIFICATION-REPORT.md`](docs/FE-10-FE-11-VERIFICATION-REPORT.md)
> and [`docs/DEVELOPMENT_LOG.md`](docs/DEVELOPMENT_LOG.md).

## Requirements

- Node.js 20.9+ (developed on Node 26 / npm 11)
- npm (a lockfile is committed; run `npm ci` for reproducible installs)

## Getting started

```bash
npm install        # or: npm ci
npm run dev        # http://localhost:3000 → Intro (first visit) or /home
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
| `npm run verify:fe03d` | Entry flow, Home, cinematic canvas, Arrange, reduced motion, mobile + screenshots |
| `npm run verify:regression` | Final FE-03 regression: three themes × navigation, motion, entity management, console/hydration audit |
| `npm run verify:fe04` | FE-04 Observation/Self-Observation workspaces, personal research editor, math, Stage 2 protection, themes + screenshots |
| `npm run verify:fe04-r1` | FE-04-R1 integrity regressions: nested editing, stale drafts, structured self edit, sources, attachments, autosave, unsupported isolation, keyboard, recovery |
| `npm run verify:fe04-r2` | FE-04-R2 recovery regressions: autosave identity, interrupted creation, racing saves, attachment finalization, stale drafts |
| `npm run verify:fe05` | FE-05 Connection/Self-String workspaces, autosave identity, membership history, spoiler protection, themes + screenshots |
| `npm run verify:fe06` | FE-06 simulated generation lifecycle, all ten integrity scenarios, reveal protection, revision history, sources, themes, mobile, keyboard, reduced motion + screenshots |
| `npm run verify:fe06-r1` | FE-06-R1 simulated quotas (K quota lifecycle, L concurrent allowance), cache miss/hit (M), invalidation (N), cached Stage 2 isolation (O), recovery accounting (P) + screenshots |
| `npm run verify:fe06-r2` | FE-06-R2 reset with outstanding reservation (Q) and cache concurrency/recovery (R); Scenario S attachment-byte migration is covered by the automated migration test |
| `npm run verify:fe10` | FE-10 profile editing/statistics/collections/activity, settings/themes/preferences/conflict recovery, write-only BYOK canaries, usage/sponsorship, export, deletion reset, auth/account isolation/cross-tab/mobile + screenshots |
| `npm run verify:fe11` | FE-11 protected admin route/overview, bounded user management, sponsored provider configuration/conflicts, sponsorship confirmation/reflection, validated usage policies, redacted job monitoring/audit, keyboard/mobile + screenshots |
| `npm run db:*` | Local Supabase/PostgreSQL (BE-01): start/stop/reset/test/types/verify/concurrency |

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
workspace; its visual assertions are re-baselined to the FE-03D contract.
`npm run verify:fe03d` covers the first-visit Intro and persisted entry flow
(server 307, localStorage fallback, `/intro` replay), the Home dashboard
(metrics, starting points, quick capture, sticky header, parallax, scroll
reveal), all three palettes and screenshots under `docs/screenshots/fe-03d/`,
Playground readability, hover-expanded labels, CN-01 label lift, the 380px
inspector and 500px drawer, seeded pan/drag frame sampling, the Arrange
confirmation grid persisting across reload, reduced motion, keyboard and 390px
mobile flows. `npm run verify:fe04` exercises direct workspace URLs, Stage 1/Stage 2 locks and explicit reveal, related-entity navigation, inspector Open workspace, personal research creation/editing/drafts/idempotent retry/conflict recovery/versioned deletion, exact original content preservation, KaTeX rendering/copy, session isolation, 390px mobile, reduced motion, console/hydration errors and captures all three themes under `docs/screenshots/fe-04/`. `npm run verify:regression` is the consolidated final FE-03 gate:
for each of Obsidian, Pearl and Sand it loads the Intro, Enter → Home, every
primary navigation destination, the returning-visitor 307, `/intro` replay, and
an Observation create → edit → archive round-trip, asserting the motion layer
(choreography, orbital sphere, route transition, parallax, scroll reveal) and
failing on any browser console error, page error or hydration message.
`npm run verify:fe06` covers the complete FE-06 heuristic learning journey on
the production build: Observation and multi-member Connection simulated
generation, lifecycle progress, Create & generate, Stage 1 investigation and
copyable questions, explicit revision-scoped reveal and cancel safety, personal
research preservation, regeneration, revision-pinned historical navigation,
source visibility, duplicate prevention, membership-change race,
validation/publication rollback + retry, cancellation, unsupported-fixture demo
state, reload persistence, actor/workspace isolation, locked Stage 2 canary
audits (including the real TanStack Query cache), all three themes, mobile
390px, keyboard/focus, reduced motion and console/hydration checks. It writes
screenshots to `docs/screenshots/fe-06/`. `npm run verify:fe06-r1` adds the
quota/cache corrective gates K–P: persisted simulated quota lifecycle and demo
reset, two-tab final-allowance race, cache miss vs free cache hit under
exhausted quota, Create & generate quota-rejection draft safety, input/membership
cache invalidation, cached Stage 2/source canary protection across real DOM/query
cache/job data/search/previews, and validation/publication/cancel/interrupted
reload accounting. It writes captures to `docs/screenshots/fe-06-r1/`.
`npm run verify:fe06-r2` adds Scenarios Q (quota reset rejected across tabs
while a reservation is outstanding, allowance never exceeded, reset restored
after completion, reload persistence) and R (concurrent cache-hit publications,
cancellation, cache corruption between lookup and publication with repair, and
reload recovery with source/revision/personal-research integrity); it writes
`docs/screenshots/fe-06-r2/`.

## Structure

```text
src/
  proxy.ts                       # entry-route cookie check → pre-paint 307 /home
  app/
    globals.css                  # design tokens + base layer + utilities + motion
    layout.tsx                   # Geist fonts, metadata, theme bootstrap
    page.tsx                     # first visit → cinematic Intro; seen → 307 /home
    intro/page.tsx               # explicit Intro replay (never auto-redirects)
    not-found.tsx
    (workstation)/               # authenticated shell route group
      layout.tsx                 # TooltipProvider → ShellProvider → AppShell
      template.tsx               # 320ms route transition wrapper
      home/page.tsx              # Home dashboard overview
      playground/page.tsx
      notes/page.tsx
      checklist/page.tsx
      profile/page.tsx
      settings/page.tsx
  components/
    ui/                          # shadcn/ui primitives incl. themed dialog
    layout/page-placeholder.tsx  # shared scaffold for unbuilt destinations
    motion/                      # ScrollReveal + bounded useParallax
  config/                        # site identity, navigation (Home first), graph views
  domain/                        # canonical Zod contracts + projection
  application/                   # ports and application services
  adapters/mock/                 # IndexedDB demo database, fixtures, runtime
  components/content/            # shared rich-block and KaTeX renderers
  features/
    demo/                        # demo providers and controls
    entry/                       # Intro screen, knowledge sphere, entry-state helpers
    home/                        # Home dashboard + safe snapshot metrics
    knowledge/                   # FE-03B create/edit/archive UI, forms, queries
    shell/                       # sidebar, toolbar, inspector, shell provider
    playground/                  # canvas, entities, adapter, queries, layout helpers
    observations/                # FE-04/FE-05/FE-06 Observation/Connection workspaces, sections, reveal
    research/                    # personal research editor, documents, drafts, queries
    generation/                  # FE-06 generation model, queries and generation panel
    theme/                       # theme registry, provider, accessible selector
  lib/utils.ts                   # cn()
  server/                        # server-only: config, DB types, row->DTO mappers
scripts/verify-fe03b.mjs         # FE-03B Playwright browser acceptance
scripts/verify-fe03c.mjs         # FE-03C theme/glass/motion/perf browser checks
scripts/verify-fe03d.mjs         # FE-03D entry/Home/canvas/motion/mobile checks
scripts/verify-fe04.mjs          # FE-04 workspace/editor/math/reveal/theme/mobile checks
scripts/verify-fe04-r1.mjs       # FE-04-R1 integrity regressions
scripts/verify-fe04-r2.mjs       # FE-04-R2 recovery regressions
scripts/verify-fe05.mjs          # FE-05 Connection/Self-String workspaces + integrity scenarios
scripts/verify-fe06.mjs          # FE-06 simulated generation + heuristic learning integrity scenarios
scripts/verify-fe06-r1.mjs       # FE-06-R1 simulated quotas + cache-hit integrity scenarios K–P
scripts/verify-fe06-r2.mjs       # FE-06-R2 quota reset integrity + cache concurrency scenarios Q–R
scripts/db/                      # local database runners (psql, types, verification)
supabase/                        # local migrations, seed and pgTAP suites (BE-01)
docs/screenshots/fe-03c/         # FE-03C Playground, drawer and inspector themes
docs/screenshots/fe-03d/         # Intro, Home, Playground, Arrange, mobile captures
docs/screenshots/fe-04/         # FE-04 workspaces in Obsidian/Pearl/Sand + mobile captures
docs/screenshots/fe-04-r1/      # FE-04-R1 research integrity captures
docs/screenshots/fe-05/         # FE-05 Connection/Self-String captures
docs/screenshots/fe-06/         # FE-06 generation, investigation, reveal, revision history + mobile captures
docs/screenshots/fe-06-r1/      # FE-06-R1 quota approaching/exhausted + cache-hit captures
docs/screenshots/fe-06-r2/      # FE-06-R2 quota reset unavailable capture
docs/                            # dossier, master plan, guides, log, ADRs
AGENTS.md                        # repository instructions for coding agents
```

## Runtime composition

- **demo** (default, development only): `DemoApplicationProvider` composes the
  versioned IndexedDB adapter. `AppProviders` is the composition root; feature
  hooks depend on the adapter-neutral `ApplicationRuntime`, never on
  `DemoRuntime`/IndexedDB modules.
- **api**: `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=api` requires
  `NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL` and composes the FE-12A HTTP/Supabase
  service ports (`ApiApplicationProvider`/`ApiRuntime`) against the accepted
  `/api/v1` contracts. Missing URL is an error; there is no demo fallback.
  Unavailable backend capabilities (graph cursor/focus, export/delete, manual
  source listing, generation/clusters/suggestions, aggregate admin panels, etc.)
  fail explicitly with typed errors. See `docs/FE-12A-HANDOFF.md` and
  `docs/FE-12A-CONTRACT-COMPATIBILITY.md`; live BE-06/PostgreSQL verification is
  still pending System 2.
- `SYMPOSIUM_DEPLOYMENT=production` with demo mode fails closed. A
  production-optimised `next build` is not a production deployment config.
- Create operations require an idempotency key scoped by workspace, actor and
  operation; research deletion requires `expectedVersion`. See
  `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` C08.

## Local database and authentication (BE-01 / BE-02)

The PostgreSQL and Supabase Auth foundation lives in `supabase/` and is **not**
connected to the running frontend: the Playground still uses the IndexedDB demo
adapter, and API mode fails closed rather than falling back. BE-01/BE-01-R1,
BE-02/BE-02-R1, BE-03/BE-03-R1, BE-04/BE-04-R1/BE-04-R2, BE-05/BE-05-R1 and
BE-06 (20 forward-only migration files, deterministic seed, 19 pgTAP suites /
731 assertions, generated types, server-side mapping and Supabase Auth SSR) are
implemented; BE-01 … BE-05 and their review corrections are merged into `main`
(BE-05/BE-05-R1 independently ACCEPTED and integrated 2026-12-21). BE-06 is
implemented and locally verified on `backend-dev`, pending independent
acceptance.

```powershell
npm run db:start        # local Supabase stack (PostgreSQL 17.12) — needs Docker
npm run db:reset        # apply the 20 migrations + the deterministic seed
npm run db:test         # pgTAP: 19 suites / 731 assertions
npm run db:types        # regenerate src/server/database/types.generated.ts
npm run db:types:check  # clean-schema type drift check (no test artifacts)
npm run db:verify       # C03 mapping, DTO key-set, Stage 2 and BE-03..BE-06 security checks
npm run db:concurrency  # nineteen two-session races (provisioning, graph, research, workspace, attachments, BE-06 credentials/sponsorship)
npm run verify:be02     # authenticated auth/isolation/stage-2 acceptance (needs running api-mode server)
npm run verify:be03     # authenticated graph HTTP acceptance (needs running api-mode server)
npm run verify:be04     # authenticated research/learning HTTP acceptance (needs running api-mode server)
npm run verify:be05     # BE-05 notes/checklists/collections/attachments HTTP + Storage acceptance (api-mode server + secret env)
npm run verify:be06     # BE-06 profile/settings/credentials/sponsorship/admin/audit HTTP + PostgreSQL acceptance (api-mode server + credential encryption env)
npm run verify:fe12a    # FE-12A focused HTTP client/runtime/adapter contract tests (authorized HTTP test double; no live backend)
npm run db:contracts    # gated: shared contracts against PostgreSQL (SYMPOSIUM_DB_CONTRACTS=1, local stack)
npm run db:perf         # rollback-safe performance fixtures + EXPLAIN (ANALYZE)
```

BE-06 server-only encryption configuration (see `.env.example`; never
`NEXT_PUBLIC_*`, never committed): `CREDENTIAL_ENCRYPTION_KEYS` (JSON map of
positive integer version → base64 32-byte key) and
`CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION`. Use isolated test keys for local
verification. See [`docs/BE-06-HANDOFF.md`](docs/BE-06-HANDOFF.md) for the
FE-10/FE-11 integration reference.

- `public` holds scoped resources (profiles, workspaces, observations,
  connections, connection_members, research_entries, layouts) and is read-only
  for `authenticated`, filtered by RLS (self profile columns are updateable).
- `private` holds membership, revisions, sources, reveals and the idempotency
  ledger. It is never in `api.schemas` and has no browser grants. The broad `api`
  schema (all business RPCs) is deliberately **not** exposed either: only the
  narrow `auth_api` schema with `get_session_context` and `bootstrap_account` is
  reachable through PostgREST.
- `api` holds the security-definer RPCs. BE-02 added `auth_api` as the only
  exposed RPC schema (BE-02-R1) so the server can call session bootstrap with the
  verified user JWT; anonymous execute is revoked and every function derives the
  actor from `auth.uid()` and verifies workspace membership.
- Supabase Auth uses email/password with email confirmation (local Mailpit at
  `http://127.0.0.1:54324`), PKCE SSR cookies (HttpOnly, SameSite=Lax, Secure in
  production), and server-side `getUser()` verification. See
  [`docs/BE-02-AUTHENTICATION.md`](docs/BE-02-AUTHENTICATION.md) and
  [`docs/BE-02-HANDOFF.md`](docs/BE-02-HANDOFF.md).

Schema, RPC and security reference: [`docs/BE-01-DATABASE_SCHEMA.md`](docs/BE-01-DATABASE_SCHEMA.md).
Executed compatibility spike: [`docs/BE-01-POSTGRES-COMPATIBILITY.md`](docs/BE-01-POSTGRES-COMPATIBILITY.md).
Auth architecture: [`docs/BE-02-AUTHENTICATION.md`](docs/BE-02-AUTHENTICATION.md).

## Design system

- **Three complete themes.** `<html data-theme="obsidian|pearl|sand">` selects
  **Obsidian** (default, pure-black `#000000` canvas, white text), **Pearl**
  (pure-white `#FFFFFF` canvas, black text) or **Sand** (rich warm `#E5D3B8`
  canvas, espresso text and ivory `#FFF9EF` surfaces — the owner-approved
  warm-neutral exception). The selector lives on the Intro, in the sidebar (and
  mobile navigation sheet), on Home as preview cards and in Settings; it
  persists in `localStorage["symposium.theme.v1"]`. An inline script in `<head>`
  applies the stored theme before first paint so there is no wrong-theme flash.
  Every component references semantic tokens only; kind and state are still
  communicated with labels, icons, shape and borders, never hue alone.
- **Liquid glass material.** Reusable utilities cover shell chrome
  (`glass-chrome` for sidebar/toolbar/inspector), floating panels
  (`glass-floating`/`glass-panel` for search, menus, tooltips and
  notifications), drawers (`glass-drawer`), dialogs (`glass-dialog`), floating
  canvas controls and minimap (`glass-float`), controls (`glass`,
  `glass-interactive`, `glass-primary`), wells (`glass-inset`) and segmented
  tracks (`glass-track`, `glass-thumb`). Blur is applied only to panel-level
  surfaces — never graph nodes or ordinary buttons — and opaque fallbacks cover
  browsers without `backdrop-filter` and `prefers-reduced-transparency`. See
  ADR 0006 (amended by ADR 0007).
- **Typography scale.** CSS tokens run from 13px captions through 15–17px
  interface text, 18px graph node titles, 18px research prose, 28px section
  headings and 40px display headings. Geist Sans is the interface face, Geist
  Mono is used for labels/identifiers/numerics, and a `--font-serif` stack
  beginning with Source Serif 4 is reserved for long-form research content.
  Standard controls are 44–56px high with visible 2px focus rings.
- **Tactile motion.** Spring-timed hover lift (`translateY(-2px) scale(1.015)`),
  90ms press compression (`scale(0.965)`) and restrained return, sliding
  segmented thumbs, 220ms popovers/tooltips, 320ms drawers and route transitions
  and a 320ms one-shot theme transition. The Intro adds staggered rise/mark
  choreography and a procedural orbital knowledge sphere (paused offscreen or
  when the tab is hidden); Home adds IntersectionObserver scroll reveals and
  rAF-throttled parallax capped at 42px. Only transform/opacity animate; graph
  nodes are never animated during drag or pan. `prefers-reduced-motion` removes
  transforms, transitions and keyframes while keeping content visible and
  drawers functional.
- **Graph entities without colour.** Observations are rectangular 320×150 solid
  cards with 18px titles; Self-Observations are rounded dashed cards; 11px
  visible connection anchors sit on each side; Connections are solid stepped
  edges at 2.5px; Self-Strings are dashed curved edges whose weight 1–4 maps to
  2.25–3.75px strokes. Relationship labels show full titles at working zoom and
  collapse to their mono identifier below 0.72 zoom, expanding on hover or
  selection; horizontal labels lift into the row gap above the nodes. The dot
  grid, selection, minimap and focus colours follow the active theme; the 380px
  inspector and floating controls use translucent glass with opaque fallbacks.
  An explicit **Arrange** action confirms a centred 5×3 grid for the seeded
  graph and persists through the layout write queue.

## Routed surfaces

| Route         | State in this milestone                            |
| ------------- | -------------------------------------------------- |
| `/`           | First visit: cinematic Intro (Enter/Skip, themes). Seen: server 307 → `/home` |
| `/intro`      | Explicit Intro replay; Enter returns to `/home`    |
| `/home`       | Home overview: metrics, starting points, quick capture, themes, Replay intro |
| `/playground` | Interactive canvas, Arrange layout, manual create/edit/archive, search, persisted layouts |
| `/notes`      | Scaffold: empty state and planned scope            |
| `/checklist`  | Scaffold                                           |
| `/profile`    | Scaffold                                           |
| `/settings`   | Scaffold with working Appearance theme cards       |

Shell keyboard behaviour: `[` collapses the sidebar, `]` toggles the inspector,
`⌘K` / `Ctrl K` focuses workspace search. Search results support `↑`/`↓` and
`Enter` to focus an entity in the Playground. Playground behaviour: `F` fits the
graph to the screen, `Escape` clears the selection. React Flow nodes and edges
are keyboard-focusable; `Enter` selects a focused entity. The inspector's
position pad is a keyboard alternative to pointer dragging. Entry flow:
completing the Intro writes a one-year first-party cookie plus a localStorage
mirror; the cookie is checked at the request boundary (`src/proxy.ts`) for a
real 307 to `/home`, while the localStorage fallback covers cookie-restricted
browsers.

## Out of scope for FE-06 / FE-06-R1 / FE-06-R2

Groq is the sole supported AI generation provider; external retrieval
providers are not supported and model output is never presented as externally
verified. Production persistence, authentication, hosted Supabase, real
provider quotas/billing or production caching/workers, the notes
application/checklist/collections (BE-05), clusters and graph intelligence
(FE-07) and secondary features. IndexedDB is development-only demo persistence,
not a security boundary or a production shadow database. FE-06 adds clearly
labelled deterministic simulated generation with simulated quota buckets and a
local validated cache; self-enrichment, string analysis, suggestions and
private-preview consent remain deferred under C09.

## Documentation

- [`AGENTS.md`](AGENTS.md) — engineering rules and workflow
- [`docs/SYMPOSIUM_MASTER_PLAN.md`](docs/SYMPOSIUM_MASTER_PLAN.md) — specification
- [`docs/PRODUCT_DOSSIER.html`](docs/PRODUCT_DOSSIER.html) — product vision
- [`docs/DEVELOPMENT_LOG.md`](docs/DEVELOPMENT_LOG.md) — milestone status and results
- [`docs/adr/`](docs/adr) — architecture decision records
