# FE-12B + Web Improvement — Verification Report

Environment: System 1, Windows, Node v26.15.0, `frontend-dev`.
Branch checkpoints verified: `524db4a` (FE-12B implementation) and `a3dc2db`
(Web graph improvement), plus the final documentation/worker-env commit.

> Mocked/deterministic tests and demo-mode browser verification do **not**
> establish genuine live runtime success. Live infrastructure tests that could
> not be executed on System 1 are listed separately in §7.

## 1. Automated repository checks (final tree)

| Command | Result |
| --- | --- |
| `npm run lint` | PASS — 0 errors, 25 pre-existing warnings (unused variables in historical scripts) |
| `npm run typecheck` (`tsc --noEmit`) | PASS |
| `npm test` | PASS — 90 test files passed, 3 gated files skipped; **668 tests passed, 8 skipped** |
| `npm run verify:fe12a` | PASS — 6 files, **82 tests passed** |
| `npm run verify:fe12b` | PASS — 2 files, **10 tests passed** |
| `npm run build` (API mode) | PASS (exit 0) with `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=api`, `NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL=/api/v1`, dummy local Supabase URL/key/database env |
| `npm run build` (demo mode) | PASS (exit 0) with `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=demo` |

Skipped tests (all gated, not disabled):
- `src/tests/unit/ai/live-groq-verification.test.ts` (5) — requires
  `SYMPOSIUM_LIVE_GROQ=1` and a real personal Groq connection.
- `src/tests/integration/postgres-contracts.test.ts` (1) — requires
  `SYMPOSIUM_DB_CONTRACTS=1`.
- `src/tests/integration/postgres-ai-generation.test.ts` (2) — requires
  `SYMPOSIUM_DB_CONTRACTS=1` + operational Supabase/Postgres + service role key.

## 2. FE-12B deterministic coverage added

`src/adapters/http/fe12b-generation.test.ts` (8 tests):
- Authoritative AI availability (provider, source, personal configured,
  usage-policy limits, `liveUsageAvailable: false`, worker unobservable).
- Sponsored-only access never converts into generation availability
  (`sponsored_generation_unavailable`); no silent switch.
- Personal credential required; unauthenticated availability fails closed.
- Durable job creation sends `Idempotency-Key` and prompt/target/model/language/
  providerMode; duplicate idempotency returns the same job; job detail/list
  responses never contain prompt text or Stage 2 canary.
- Unsupported operations and explicit sponsored requests reject without provider
  or backend dispatch; missing prompt fails local validation.
- Cancel → retry → failed transient → retryable → attempt limit exhaustion
  (conflict).
- Cache-hit response (`cacheStatus: hit`) only for reusable operations; explicit
  `refresh` bypasses cache and queues a fresh job.
- Learning projection hides the Stage 2 canary while locked and reveals it only
  after explicit reveal call.

`src/tests/unit/ai/structured-generation-fe12b.test.ts` (2 tests):
- Selected model propagates to the provider; observation Stage 2 strips null
  `relationshipDetails`.
- Connection generation attaches complete `relationshipDetails` from top-level
  fields with RichBlocks coercion.

`src/domain/web-graph-layout.test.ts` (8 tests):
- Deterministic layout independent of input order and Canvas coordinates; linear
  scale at 1,000 nodes; node/selected radius bounds; component separation;
  deterministic collision-aware label placement respecting safe bounds.

`src/adapters/http/fe12a-r1-regressions.test.ts`:
- Active-session invalid generation input now fails live-adapter validation
  without dispatching a backend request (old expectation was `unsupported` because
  no endpoint existed).

## 3. Demo-mode browser verification (real Chrome headless)

Run against the production demo build (`npm run start -- -p 3100`,
`SYMPOSIUM_URL=http://localhost:3100`).

| Script | Result |
| --- | --- |
| `npm run verify:ui-redesign` | PASS — 9 groups, 0 console errors |
| `npm run verify:ui-refinement` | PASS — 9 groups |
| `npm run verify:fe06` | PASS (run after FE-12B implementation, before Web-only changes) |
| `npm run verify:fe06-r1` | PASS (quota/cache browser flow retained) |

`verify:ui-redesign` Web group confirms:
- 14 nodes / 13 canonical segments, no fabricated edges, no backend `viewKey: web`.
- Ordinary radii 5–9px, selected radii 9–12px, hit radius 22, contextual labels.
- Hover connected-path emphasis + unrelated dimming; edge selection highlights all
  canonical segments of a multi-member relationship; keyboard selection/Escape;
  pan/wheel zoom/button zoom/fit; deterministic positions across Canvas↔Web;
  zero Canvas layout writes; Ember orange restricted to selected node/label/edge.
- Reduced-motion, coarse-pointer, sidebar/mobile, theme persistence/contrast,
  typography, pointer surfaces all pass.

`verify:ui-refinement` confirms sign-in, Profile/Settings scrolling, shell
scrolling, theme tokens, reduced motion/focus/dialog, Stage 2 absent before
reveal and present after confirmation, responsive 320–1920px and mobile sign-in.

FE-06 browser checks were run after FE-12B changes and before the Web-only
changes (which touch only Web layout/surface/CSS). Demo generation panel copy,
quota/cache behaviors and reveal flows remain as verified.

## 4. Web graph improvement verification

- Before/after captures (actual production demo build, 1600×1000):
  - `docs/screenshots/web-improvement/before/` (13 images: nine themes +
    Obsidian hover/selected, Ember selected, Pearl selected).
  - `docs/screenshots/web-improvement/after/` (13 images, same set).
  - Capture script: `scripts/capture-web-improvement.mjs` (run:
    `node scripts/capture-web-improvement.mjs before|after` with
    `SYMPOSIUM_URL=http://localhost:3100`).
- All nine themes inspected after the change: Obsidian, Pearl, Sand, Ember,
  Glacier, Oxford, Rosé, Abyss, Saffron. Obsidian/Pearl/Sand remain tonal;
  Ember stays predominantly black with orange only on the selected node, its
  label, and selected relationship; the remaining themes use their established
  palettes with restrained neutral grid/orbit detail derived from `--web-edge` /
  `--web-node` tokens.
- Layout metrics (demo graph): 14 nodes, 13 edges, 6 contextual labels,
  minimum node distance 33 world units, median 53.1 world units; fit zoom 145%.
- `verify:ui-redesign` Web performance at representative 2× segment workloads
  (all thresholds unchanged and passed):

| Nodes | Segments | Initial Web | Incremental max | Selection | Hover | Zoom | Canvas switch | Full mode switch | Pan |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 200 | 68.6ms | 407.2ms | 35.0ms | 25.4ms | 6.6ms | 96.2ms | 50.2ms | 102 fps, p95 8.1ms |
| 500 | 1,000 | 63.3ms | 535.0ms | 61.7ms | 39.1ms | 7.2ms | 278.3ms | 332.3ms | 83 fps, p95 8.1ms |
| 1000 | 2,000 | 64.3ms | 465.8ms | 119.3ms | 66.8ms | 8.1ms | 534.5ms | 540.4ms | 103 fps, p95 8.1ms |

Thresholds: initial ≤2000ms, incremental ≤2000ms, switch ≤3000ms, selection
≤400ms, hover ≤150ms, pan ≥45fps / p95 ≤22ms. FE-07-R1 gate remains provisional
and was not re-measured with a new historical comparison.

## 5. Security verification

- Stage 2:
  - AI-03 job DTOs contain no prompts, provider output, Stage 1/2 content or
    stack traces (`src/server/generation/job-dto.ts`).
  - Publication stores the **complete** Stage 2 JSON in the immutable revision.
  - Locked learning projection omits content; reveal creates a per-user,
    per-revision reveal record; real-DB contract test (gated) asserts the
    locked/revealed boundary and our adapter test asserts no canary leakage.
- Generation/worker RPC authorization:
  - New forward migration revokes `EXECUTE` on generation/worker/cache/quota/
    usage/publication `account_api` functions (and
    `research_api.publish_research_revision`) from `public`, `anon` and
    `authenticated`; only `service_role` is granted.
  - Gated PostgreSQL test asserts a user-scoped Supabase client is denied
    `account_api.get_generation_job`.
  - Server services use the service-role client only after route-level session,
    workspace membership and actor authorization; all queries are workspace/
    job scoped.
- Cancellation fencing: user cancel sets `cancelled`/`cancellation_requested`
  and clears lease; publication wrapper locks job row, verifies state + lease +
  no cancellation before publishing, and finalises succeeded in the same
  transaction. Gated PostgreSQL test exercises stale-lease publish rejection.
- Credentials:
  - Worker resolves only the requesting user's personal Groq key via
    `CredentialService.resolveCredentialKey("groq")`; no global `GROQ_API_KEY`
    fallback, no sponsored fallback; keys never logged or returned in job DTOs.
  - Browser cannot call provider adapters (server-only guards preserved).
- Data isolation: all new queries are workspace-scoped; `get_generation_target`
  checks workspace; publication verifies job workspace matches requested
  workspace; job detail/list filter by verified authorized workspace.
- No secrets or env files were committed; no new runtime dependency was added
  (`tsx` is fetched via pinned `npx` in the worker script).

## 6. API-mode/demo-mode build compatibility

Previously `.env.local`-style API-mode build on backend-dev failed because
backend composition lacked the FE-12A `ApiApplicationProvider` wiring. After
integrating backend checkpoint `46ab6ec` into the redesigned frontend merge
`0416bc4`, the API-mode production build compiles and prerenders successfully.
The final build was re-verified after all FE-12B and Web changes:
- API mode: exit 0; `/api/v1/ai/availability`, `/api/v1/generation-jobs`,
  `/api/v1/generation-jobs/[id]`, `cancel`, `retry` registered in route manifest.
- Demo mode: exit 0; no Demo/IndexedDB instantiation in API mode (existing
  FE-12A runtime guard tests pass; generation availability hook is API-only and
  quota hook is demo-only).

## 7. Runtime verification NOT executed on System 1 (blocked dependencies)

System 1 has no Docker daemon, PostgreSQL/Supabase service, `.env.local`, Groq
credential, or worker runtime infrastructure. No live network calls or
provider calls were attempted. The following are therefore unverified live:

1. Applying `20261225090300_ai03_generation_runtime_bridge.sql` against existing
   PostgreSQL data (SQL statically reviewed only; gated test written).
2. Automatic worker claim → generation → publication → settlement loop.
3. Genuine Groq generation through the worker with a user's encrypted personal
   credential.
4. API-mode browser E2E against real Supabase (sign-in, generation UI, polling,
   reveal, persistence, notes/checklists/collections/profile/settings).
5. Worker auto-processing of `retry_wait` backoff and cancellation during an
   in-flight provider call.

Gated commands are documented in `docs/FE-12B-HANDOFF.md` §4.

## 8. Outstanding limitations / genuine defects

- `backend-dev` at `603d2f4` was not modified; it still lacks these merged
  frontend-dev backend corrections (services using private schema directly,
  missing wrappers, old worker, unconditional/mismatched publication call,
  Stage 2 dropped, hard-coded claim workspace in earlier checkpoint). Owner must
  synchronize backend-dev from frontend-dev.
- Sponsored generation is unimplemented in the worker; explicit request returns
  `unsupported`; availability never reports it as generation-ready.
- `/api/v1/ai/generate` is not implemented; durable job endpoints are used.
- Live usage counters and worker health are not exposed; UI displays honest
  unavailability notes.
- `603d2f4` modified already-applied migration `011`; our forward migration
  idempotently creates/repairs the wrapper and grants for existing DBs.
- Worker needs `tsx` via `npx` (pinned 4.23.16); no local dependency install.
- FE-07-R1 performance gate remains provisional (not re-run as a new historical
  comparison; Web thresholds were re-verified unchanged).
