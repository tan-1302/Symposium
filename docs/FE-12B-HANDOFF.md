# FE-12B — Integration Handoff (Autonomous Overnight Closure)

Status date: 2026-12-26 (System 1, frontend-dev)

## 1. What is complete

- FE-12B durable AI generation integration is implemented on `frontend-dev`:
  - `HttpGenerationRepository` replaces the unsupported API-mode generation stub.
  - Live generation jobs use the real AI-03 durable endpoints:
    `POST/GET /api/v1/generation-jobs`, `GET /api/v1/generation-jobs/:id`,
    `POST .../:id/cancel`, `POST .../:id/retry`.
  - Mode-aware `GenerationPanel` submits personal-credential (BYOK) jobs, polls
    bounded (1.5s, 5-minute cap with explicit refresh), supports refresh recovery
    through the job list, duplicate-submission prevention with idempotency keys,
    cancellation, retry, cache-hit handling, and never fabricates progress
    percentages in API mode.
  - `GET /api/v1/ai/availability` composes BE-06 credential availability, personal
    credential status and usage-policy limits; sponsored-only access is reported
    honestly as not generation-available (no silent fallback).
  - Observation and structured Connection workspaces send canonical prompt
    context; Connection jobs load canonical members and produce validated
    `relationshipDetails`.
  - Worker rewritten: service-role `account_api` RPCs only, lease heartbeat,
    cancellation checks, target/version validation, personal Groq credential
    resolution, validated Stage 1 + complete Stage 2 generation, atomic
    publication + job completion + quota settlement + usage logging, retry_wait
    backoff, cache update, safe error codes and safe logging.
  - Forward migration `20261225090300_ai03_generation_runtime_bridge.sql` repairs
    the integrated backend checkpoints: RichBlocks publication validation,
    quota reservation SQL/serialisation, lease/retry reclaim, cooperative
    cancellation fencing, atomic finalisation, missing service-role wrappers,
    and browser-role revocation of generation/worker RPCs.
  - Demo mode, all nine themes, completed UI, authentication/session restoration,
    research/personal notes/checklists/collections, Profile/Settings, credential
    management, usage/settings and stage 2 reveal were preserved.
- Web graph visual improvement is complete as a separate checkpoint commit
  (`a3dc2db`) with before/after screenshots in
  `docs/screenshots/web-improvement/{before,after}/` covering all nine themes.

## 2. Latest integrated backend

- Confirmed latest backend checkpoint from the assignment:
  `603d2f461d5d94eafc7bd1cbb4abb3d076c84870c8a0551f2c9dbe42712130f0`.
- Integrated on `frontend-dev` via merge commit `959a9c7` (verified descendant of
  `b35fc77`; includes `46ab6ec` worker/RPC changes).
- No later unreviewed backend commits were merged.
- Latest confirmed backend environment (System 2) had migrations applied, worker
  startup and genuine Groq generation demonstrated, but automatic worker
  publication remained unconfirmed. Our forward migration and worker rewrite
  address the confirmed publication/runtime defects on `frontend-dev`; these
  corrections have **not** been written to `backend-dev`.

## 3. Local checkpoints (frontend-dev)

- `94cff7e` — skip live Groq suite when opt-in env is absent.
- `f1da2ba` — merge backend-dev `46ab6ec` (AI-03 worker/RPC fixes).
- `6d6c771` — forward AI-03 runtime bridge migration.
- `959a9c7` — merge backend-dev `603d2f4` (credential resolution / publication wrapper).
- `524db4a` — FE-12B durable generation lifecycle, availability and Stage 2 publication bridge.
- `a3dc2db` — Web graph constellation visual/layout/label improvement.
- Final documentation/worker-env commit follows this file (see `git log -1`).

## 4. Exact commands

### Install and demo mode (default)

```powershell
npm install
# .env.local can stay absent for demo mode (defaults to demo/development).
npm run dev
# or production build/start:
npm run build
npm run start
```

### API mode

Set server/browser env (see `.env.example` for descriptions; never commit values):

```powershell
$env:NEXT_PUBLIC_SYMPOSIUM_DATA_MODE='api'
$env:NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL='/api/v1'   # or https origin in production
$env:SYMPOSIUM_DEPLOYMENT='development'             # 'production' requires APP_ORIGIN
$env:SYMPOSIUM_DATABASE_URL='postgresql://...'
$env:SYMPOSIUM_SUPABASE_URL='http://127.0.0.1:54321'
$env:SYMPOSIUM_SERVICE_ROLE_KEY='<server-only service role key>'
$env:NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:54321'
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='<publishable key>'
$env:SUPABASE_SECRET_KEY='<server-only secret key>'
$env:APP_ORIGIN='http://localhost:3000'
$env:CREDENTIAL_ENCRYPTION_KEYS='{"1":"<base64 32-byte key>"}'
$env:CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION='1'
npm run build
npm run start
```

### Database migrations

Apply the forward migration to the operational Supabase database (after a
backup/verification, or via local reset):

```powershell
npx --yes supabase@3.6.0 db reset
# or, against an existing local stack, apply/repair via your normal migration flow;
# the new migration is forward-only: supabase/migrations/20261225090300_ai03_generation_runtime_bridge.sql
```

The operational database already had migrations through `20261225090200`.
`20261225090300` creates/replaces the forward-compatible `research_api.publish_research_revision`
wrapper and all missing `account_api` wrappers, so it works on both existing and
fresh databases.

### Generation worker

```powershell
# Requires SHELL env or .env.local values:
# SYMPOSIUM_SUPABASE_URL (or SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL)
# SYMPOSIUM_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_ROLE_KEY/SUPABASE_SECRET_KEY)
# CREDENTIAL_ENCRYPTION_KEYS, CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION
npm run worker:generation
# expands to: npx --yes tsx@4.23.16 src/server/generation/worker/index.mjs
```

The worker resolves only the requesting user's **personal** Groq credential via
`CredentialService`. Do not set a global `GROQ_API_KEY`; it is intentionally not
used. Sponsored generation is rejected until usage controls support it.

### Live verification (requires operational Supabase/Postgres + service role key)

```powershell
$env:SYMPOSIUM_DB_CONTRACTS='1'
$env:SYMPOSIUM_SUPABASE_URL='http://127.0.0.1:54321'
$env:SYMPOSIUM_SUPABASE_PUBLISHABLE_KEY='<publishable key>'
$env:SYMPOSIUM_SUPABASE_SERVICE_ROLE_KEY='<service role key>'
$env:SYMPOSIUM_DB_CONTAINER='supabase_db_symposium'
npx vitest run src/tests/integration/postgres-ai-generation.test.ts
```

This gated test creates an isolated actor/workspace and proves RichBlocks
publication, job success + quota settlement + usage logging, browser-role denial,
cancellation lease fencing and locked-vs-revealed Stage 2 against real Postgres.

## 5. What the owner must do next (priority order)

1. **Sync backend corrections**: review `frontend-dev` commits `6d6c771`,
   `524db4a` (server/generation, migration, worker) and merge/cherry-pick them
   into `backend-dev` (or fast-forward `backend-dev` from the reviewed
   `frontend-dev` checkpoint). `backend-dev` at `603d2f4` still contains the old
   worker and broken service/RLS access paths.
2. **Apply migration** `20261225090300_ai03_generation_runtime_bridge.sql` to the
   operational Supabase database (or `db reset` local) and run the gated test above.
3. **Run the worker** in the operational environment with service-role and
   credential-encryption env; create a job from the UI, verify it moves
   `queued → generating → succeeded`, publishes Stage 1 + complete Stage 2,
   settles quota, writes usage, and stays locked until explicit reveal. This is
   the first genuine end-to-end check of automatic worker processing.
4. **Configure a personal Groq credential** in Settings for a user and verify
   `GET /api/v1/ai/availability` shows `generationAvailable: true`.
5. Run final API-mode browser smoke test against real Supabase (`npm run build`
   with API env, `npm run start`), confirming Research/Notes/Checklists/
   Collections/Profile/Settings/sign-in/reveal/autosave and generation flow.
6. Keep `main` untouched; push `frontend-dev` only after review/authorization.

## 6. Known blockers / genuine defects

See `docs/FRONTEND-BACKEND-INTEGRATION-REPORT.md` and
`docs/FE-12B-VERIFICATION-REPORT.md`. Summary:

- System 1 has no Docker/PostgreSQL/Supabase/Groq credentials/worker runtime, so
  live DB/worker/browser API-mode tests are **not executed**; all deterministic
  tests/builds/browser demo verifications pass. Gated live tests are ready for
  System 2/owner.
- 603d2f4 edited already-applied migration `011`; our forward migration repairs
  wrapper compatibility for existing databases. No destructive DB change made.
- Sponsored generation is not implemented in the worker; UI/API report this
  honestly and never silently switch credentials.
- `/api/v1/ai/generate` (synchronous) from the contract is not implemented by the
  backend; frontend intentionally uses durable job endpoints instead.
- Live usage counters and worker health are not exposed by backend APIs;
  availability UI reports `liveUsageAvailable: false` and worker status
  unobservable instead of fabricating values.
- Worker requires `tsx` to run server TypeScript modules (pinned via `npx` in
  `npm run worker:generation`); Node's strip-only TS loader cannot load path
  aliases/parameter properties.
- No real database migration execution was possible on System 1; SQL was
  statically reviewed and exercised only by the gated test definition.
