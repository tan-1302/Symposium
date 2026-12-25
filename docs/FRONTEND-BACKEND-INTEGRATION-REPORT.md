# Frontend ↔ Backend Integration Report (FE-12B, frontend-dev)

Integrated backend checkpoints: `b35fc77` (merged in `0416bc4`), `46ab6ec` (merged
in `f1da2ba`), `603d2f4` (merged in `959a9c7`, confirmed latest at assignment).

## 1. Actual implemented backend surface used by the frontend

| Capability | Route / RPC | Notes |
| --- | --- | --- |
| Create generation job | `POST /api/v1/generation-jobs` | Requires `Idempotency-Key`; JSON body: `operation` (`observation`/`connection`/`refresh` supported; others rejected `unsupported`), `model`, `prompt`, `targetEntityType`, `targetEntityId`, optional `expectedEntityVersion`, `language`, `providerMode` (`byok`; `sponsored` explicitly unsupported), optional `maxAttempts` 1–5. Returns 202 safe JobDTO. |
| Job detail | `GET /api/v1/generation-jobs/:id` | Safe JobDTO only (no prompts/content). Workspace-scoped. |
| Job list (additive) | `GET /api/v1/generation-jobs?targetType=&targetId=&limit=` | Added on frontend-dev to enable refresh/navigation recovery; workspace-scoped; limit 1–100. |
| Cancel | `POST /api/v1/generation-jobs/:id/cancel` | Cooperative cancellation for queued/generating/retry_wait; returns updated safe JobDTO; rejects terminal jobs with 404. |
| Retry | `POST /api/v1/generation-jobs/:id/retry` | Failed/cancelled only, attempt < maxAttempts; reserves quota with same job reservation row and requeues; returns safe JobDTO. |
| AI availability (FE-12B additive) | `GET /api/v1/ai/availability` | Thin server route composing BE-06 `credentials.availability()` + `profile.getUsage()`; returns provider/source/reason, `generationAvailable`, `generationReason`, personalConfigured, default/supported models, usage limits, `liveUsageAvailable:false`, `worker:{observable:false,note}`. |
| Learning / Stage 2 reveal | `GET /api/v1/learning/:entityType/:id`, `POST .../reveal`, `.../revisions` | Existing BE-04 routes; unchanged; locked projection omits content; reveal creates per-user per-revision record. |
| Credentials / usage / admin / research / graph / notes / checklists / collections / profile / settings | Existing BE-04/BE-06 routes | Existing FE-12A HTTP adapters preserved. |

Backend JobDTO emitted by our routes (additive safe metadata beyond the original
contract): `id, state, operation, target, result, safeErrorCode, retryable,
updatedAt, createdAt, attempt, maxAttempts, cacheHit`. Lifecycle states used by
the durable backend: `queued`, `generating`, `retry_wait`, `succeeded`, `failed`,
`cancelled`. The frontend never fabricates demo-only states
(`retrieving`/`validating`/`publishing`) in API mode and shows no percentages.

### Reported-but-absent contract entries

- `GET /api/v1/ai/availability` was listed in the FE-12B contract but did not
  exist in backend source at `603d2f4`. Implemented as a thin server composition
  route on frontend-dev using existing BE-06 services (no duplicated policy).
- `POST /api/v1/ai/generate` (synchronous) is not implemented in backend source.
  FE-12B intentionally uses the durable AI-03 job endpoints instead of a
  synchronous provider call; no browser code calls Groq/Exa directly.
- `GET /api/v1/generation-jobs` (list) was absent; added additively together with
  its service-role RPC wrapper.

## 2. Genuine backend defects found and corrected on frontend-dev

These corrections are in migration
`supabase/migrations/20261225090300_ai03_generation_runtime_bridge.sql` and
`src/server/generation/*`, `src/server/ai/structured-generation.ts`, and the
worker. `backend-dev` itself was **not modified**.

1. **Missing schema qualification / direct private table access**
   - `GenerationJobService`, `QuotaService`, `GenerationCacheService`,
     `UsageService` called `.rpc()`/`.from()` on the default `public` schema
     while tables/functions live in `private`/`account_api`; Supabase PostgREST
     does not expose `private`.
   - Fixed by service-role `account_api` wrappers and updating services to use
     `.schema("account_api")` with service-role clients after route auth.
2. **RPC row shape mismatch**
   - Services parsed camelCase strict objects from snake_case set-returning RPC
     rows (PostgREST returns arrays). Example: `claimJobResultSchema.parse(data)`
     where `data` was an array with `job_id`.
   - Fixed with snake_case row schemas, array/or-object handling and camelCase
     mapping; `job-service.ts`, `quota-service.ts`, `cache-service.ts`,
     `usage-service.ts`.
3. **Quota reservation SQL/runtime defects**
   - `46ab6ec` `private.reserve_quota` returned `qr.*` without defining alias
     `qr` (would fail at first call) and had no serialisation guard; job
     `quota_reservations.job_id` is unique so retries could not reserve.
   - Fixed: advisory xact lock per user, upsert/reuse existing reservation row
     for retries, correct `RETURNING * INTO` composite variable, excludes current
     job from limit sums.
   - Routes now reserve with real `jobId`; POST cancels job if reservation fails;
     retry releases stale reservation before reserving; cancellation and
     final failure release quota atomically.
4. **Quota error leakage**
   - Raw DB messages included actor UUIDs; mapped to safe `rate_limited`/
     `conflict` messages with field errors (`quota: daily_limit` etc.).
5. **Lease/retry lifecycle**
   - `claim_generation_job` only claimed `state='queued'`; expired leases and
     `retry_wait` jobs were never reclaimed.
   - Fixed claim query to reclaim expired `generating` leases and due
     `retry_wait` jobs; `finalize_generation_job` handles safe failure /
     retry_wait / terminal state with lease fencing.
6. **Cancellation could not cancel an in-progress job and did not fence publication**
   - Old cancel returned false when a worker held a lease; worker never checked
     cancellation; job success could interleave.
   - Fixed: user cancel (null lease token) transitions any nonterminal job to
     `cancelled`, clears lease, sets `cancellation_requested`, releases quota;
     worker checks active state before provider/publish; publication RPC locks
     the job row and verifies state + lease + no cancellation before publishing.
7. **Wrong publication call and dropped Stage 2**
   - `603d2f4` worker called `research_api.publish_research_revision` with a
     non-existent argument shape (`p_type`, `p_content`, `p_source_metadata`) and
     passed `stage2: null`; job publication failed and Stage 2 was lost.
   - Fixed worker calls `account_api.publish_generated_research` with full
     `stage1` + complete validated `stage2`; wrapper invokes
     `private.publish_research_revision` with correct signature, stores complete
     Stage 2 in immutable revision, marks job succeeded with result entity,
     settles quota (`private.settle_quota`) and writes usage log in one
     transaction. Stage 2 remains locked by the existing reveal projection.
8. **RichBlocks vs SQL validator incompatibility**
   - `private.assert_research_stage`/`assert_rich_blocks` required raw arrays and
     rejected the authoritative `{schemaVersion:1, blocks:[...]}` shapes used by
     frontend, AI-02 output, fixtures and `postgres-contracts` helpers.
   - Forward migration replaces validators to accept authoritative RichBlocks
     (and retains legacy raw-array compatibility), validates originator/timeline/
     claim/relationshipDetails shapes, allows `originalBreakthrough` RichBlocks.
9. **Service-role authorization gap**
   - `46ab6ec` grants did not revoke default `PUBLIC` execute, so browser roles
     could call generation RPCs with arbitrary actor/workspace IDs.
   - Fixed: revoke from `public, anon, authenticated` and grant only
     `service_role` for all generation/worker/cache/quota/usage/publication
     wrappers including `research_api.publish_research_revision`.
10. **Migration 011 edited in place by 603d2f4**
    - Existing databases already applied migration 011 will not gain the new
      `research_api.publish_research_revision` wrapper by re-running it.
    - Compatibility handled forward-only: `20261225090300` creates/replaces the
      wrapper and grants on existing DBs too. Fresh reset also works.
11. **Worker runtime / credential resolution**
    - Worker imported server TS via path aliases and parameter-property classes
      that Node 26 strip-only mode cannot execute; worker now documented/scripted
      with pinned `npx --yes tsx@4.23.16`.
    - Worker supported global `GROQ_API_KEY` fallback in 603d2f4; removed to
      enforce per-user personal credential resolution and no silent sponsored
      fallback. Worker claim used a hard-coded workspace id; now claims globally
      with `p_workspace_id: null` and scopes every downstream query by job
      workspace.
12. **AI-02 structured generation gaps**
    - `StructuredGenerationOptions` had no model option; worker could not honour
      the requested model. Added optional `model`.
    - Connection prompt had ellipsized stage schemas and omitted
      `relationshipDetails`; `generateConnection` did not attach top-level
      connection fields to `relationshipDetails`. Fixed prompt with full schemas,
      deterministic normalization of top-level fields/evidence caveats to
      RichBlocks, and observation cleanup of `relationshipDetails: null`.
13. **Job list/detail safe metadata**
    - Added frontend-dev job list route + wrapper; route DTO includes
      `createdAt`/`attempt`/`maxAttempts` without exposing request prompts or
      content.

## 3. Frontend integration decisions

- **API repository composition**: `ApiRuntime` now binds
  `HttpGenerationRepository` instead of `UnsupportedGenerationRepository`
  (`src/adapters/http/api-runtime.ts`). `UnsupportedGenerationRepository` remains
  exported for unit reference only.
- **Idempotency & duplicate submission**: panel keeps an idempotency key across
  transient/internal failures, clears on validation/conflict/other non-transient
  errors; active job found from server list disables duplicate starts across
  reloads/navigation; 5-minute bounded polling with explicit refresh.
- **No fake quota in API mode**: `useGenerationQuota` is demo-only; API mode
  displays authoritative limits from `/ai/availability` and explicitly says live
  counters are unavailable. Cache-hit job responses map to `cacheStatus: "hit"`
  and invalidate learning/research queries identically to normal completion.
- **Refresh regeneration**: operation `refresh` invalidates cache key before job
  creation; worker stores new cache entry only after successful publication.
- **Prompts**: Observation workspace sends title + safe summary; Connection
  workspace sends title + summary + canonical member titles/summaries. Worker
  re-loads canonical target/member state and optimistic version from DB; mismatched
  version/archived/self/kind targets fail safely without publication.
- **Error codes**: frontend maps backend `safeErrorCode` values
  (`rate_limited`, `transient`, `credential_unavailable`, `target_unavailable`,
  `target_invalid`, `target_archived`, `target_changed`, `invalid_request`,
  `sponsored_unavailable`, `internal`, etc.) to safe user messages; raw provider
  or DB error text is never displayed.
- **Stage 2**: generation responses/job DTOs carry no content; after success,
  learning/research queries are invalidated, Stage 1 renders from projection and
  Stage 2 remains locked until explicit reveal POST; worker stores complete
  Stage 2 in the revision for later authorized reveal.

## 4. Remaining integration risks / backend-owned work

| Item | Location / impact | Required action |
| --- | --- | --- |
| Backend branch divergence | `backend-dev` `603d2f4` still contains old worker/services/migration gaps; deploying it alone breaks generation HTTP flow. | Sync/cherry-pick frontend-dev corrections (`6d6c771`, `524db4a`, worker env fix) into backend-dev after review. |
| Live migration not executed on System 1 | `20261225090300...sql` not applied/tested against PostgreSQL here. | Apply on operational Supabase or `db reset`, then run gated `postgres-ai-generation.test.ts`. |
| Automatic worker publication unconfirmed | System 2 demonstrated manual RPC transitions and Groq generation; worker loop with our rewritten worker not run live. | Start `npm run worker:generation` with service-role + encryption env; create job; confirm succeeded + settled + usage + reveal. |
| Sponsored generation | Worker intentionally cannot resolve sponsored credentials; route rejects `providerMode=sponsored`; availability reports `sponsored_generation_unavailable`. | Implement sponsored policy/usage controls in backend if desired; frontend already displays honestly. |
| `/api/v1/ai/generate` | Not present in backend; contract listed it. | Keep using durable jobs (recommended); update contract doc if owner agrees. |
| Usage counters / worker health | `liveUsageAvailable` backend value is false; no worker health endpoint. | Add backend counters/health if required; UI shows honest unavailability. |
| Migration 011 in-place edit | Backend edited an applied migration; Supabase CLI version tracking may skip it in existing DB. | Forward migration repairs; avoid future in-place edits to applied migrations. |
| Worker runtime | Needs `npx --yes tsx@4.23.16`; no local dependency added. | Ensure worker host has npm/registry access or preinstall tsx; pin version unchanged. |

## 5. Compatibility checks performed

- API-mode and demo-mode Next production builds both succeed with the integrated
  code; API mode does not compose demo/IndexedDB adapters (FE-12A runtime/guard
  tests pass).
- Frontend `backendGenerationJobSchema` matches the safe DTO emitted by our
  routes; `toGenerationJobDto` maps backend states verbatim and only falls back
  for optional additive metadata.
- Existing FE-12A 82 tests, full 668 unit tests, AI-02 deterministic tests, demo
  FE-06 UI browser flows, UI refinement/redesign browser flows all pass.
- No new runtime package dependency; npx-pinned `tsx` only for worker script.
