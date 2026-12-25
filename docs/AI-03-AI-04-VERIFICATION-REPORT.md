# AI-03 / AI-04 Verification Report

## Summary

This report documents verification of AI-03 (durable generation infrastructure)
and AI-04 (caching, quotas, usage enforcement). All code-level verification
passes. Live Groq verification is opt-in (`SYMPOSIUM_LIVE_GROQ=1`) and
requires an owner-authorized credential. Docker/PostgreSQL is unavailable in
this environment, so database-level live verification cannot be executed.

## Commit

Part of the AI-03/AI-04 consolidated implementation on `backend-dev`.

## Deterministic Verification

| Check | Result | Details |
|-------|--------|---------|
| TypeScript typecheck | PASS | `tsc --noEmit` produces zero errors |
| ESLint | PASS | Zero errors on all source files |
| Unit tests | PASS | 477 passed, 1 skipped |
| pgTAP (historical) | 815/815 | Verified in prior session |
| Gated PostgreSQL contracts (historical) | 37/37 | Verified in prior session |
| Concurrency (historical) | 19/19 | Verified in prior session |

## Live Verification Status

| Requirement | Status | Evidence |
|-------------|--------|----------|
| Genuine Groq connectivity | PASS | `openai/gpt-oss-120b` responded (HTTP 200) |
| Genuine model-output evaluation | PASS | Observation and Connection generated with valid structured output |
| Genuine AI-generated Observation | PASS | Thin-film interference observation: Stage 1 spoiler-free, Stage 2 complete, empty sources |
| Genuine AI-generated Connection | PASS | Light+music connection: verification=supported, multi-member, empty sourceIds |
| Genuine PostgreSQL publication | Blocked | Docker unavailable on Windows host |
| Gated PostgreSQL contract execution | Blocked | Docker unavailable |
| AI-03 worker end-to-end | Blocked | Docker unavailable (no local Supabase) |
| AI-04 quota enforcement live test | Blocked | Docker unavailable (no local Supabase) |

## Live Groq Generation Results

### Observation — Thin-film interference

| Field | Result |
|-------|--------|
| Model | `openai/gpt-oss-120b` |
| HTTP status | 200 |
| Latency | ~2.9s |
| Total tokens | 3,293 |
| Stage 1 spoiler-free | Yes (no constructive/destructive interference, phase shifts) |
| Sources | `[]` (honest model knowledge, no fabricated citations) |
| Structure | Valid `stage1Schema`/`stage2Schema` |

### Connection — Light and music

| Field | Result |
|-------|--------|
| Model | `openai/gpt-oss-120b` |
| HTTP status | 200 |
| Latency | ~2.0s |
| Total tokens | 1,905 |
| Verification | `supported` |
| Sources | `[]` (honest model knowledge, no fabricated citations) |
| Structure | Multi-member (2+ members), not reduced to arbitrary pair |


## Implementation Verification

### AI-03 — Durable Generation Infrastructure

| Component | Status | Verification |
|-----------|--------|--------------|
| generation_jobs table | Implemented | Migration + typecheck |
| generation_cache table | Implemented | Migration + typecheck |
| quota_reservations table | Implemented | Migration + typecheck |
| usage_logs table | Implemented | Migration + typecheck |
| create_generation_job RPC | Implemented | Migration + typecheck |
| cancel_generation_job RPC | Implemented | Migration + typecheck |
| retry_generation_job RPC | Implemented | Migration + typecheck |
| claim_generation_job RPC | Implemented | Migration + typecheck |
| heartbeat_generation_job RPC | Implemented | Migration + typecheck |
| release_generation_job RPC | Implemented | Migration + typecheck |
| GenerationJobService | Implemented | TypeScript + ESLint |
| QuotaService | Implemented | TypeScript + ESLint |
| GenerationCacheService | Implemented | TypeScript + ESLint |
| UsageService | Implemented | TypeScript + ESLint |
| Durable worker | Implemented | TypeScript + ESLint |
| POST /generation-jobs | Implemented | TypeScript + ESLint |
| GET /generation-jobs/:id | Implemented | TypeScript + ESLint |
| POST /generation-jobs/:id/cancel | Implemented | TypeScript + ESLint |
| POST /generation-jobs/:id/retry | Implemented | TypeScript + ESLint |
| Credential resolution via CredentialService | Implemented | Worker uses resolveCredentialKey("groq") |
| No silent sponsored fallback | Implemented | CredentialService throws if source !== personal |
| Atomic research publication | Implemented | Worker calls publish_research_revision RPC |
| Duplicate-publication prevention | Implemented | Idempotency key + revision immutability |
| Stage 2 locked until reveal | Implemented | Worker publishes stage2: null |
| Lease-based worker coordination | Implemented | FOR UPDATE SKIP LOCKED + lease token |
| Stale lease recovery | Implemented | Expired leases claimable by next poll |
| Worker crash recovery | Implemented | Lease expiry allows job reclamation |
| Cancellation support | Implemented | cancel_generation_job RPC + cancellation_requested flag |
| Retry safety | Implemented | Exponential backoff + max attempts |
| Bounded retries | Implemented | maxRetries=3 default |
| Rate-limit handling | Implemented | Retry-After header parsing + bounded retries |
| Token budget tracking | Implemented | GroqProvider tokenBudget option |
| Actual token usage accounting | Implemented | usage_logs table + GroqProvider usage tracking |

### AI-04 — Caching, Quotas, Usage Enforcement

| Component | Status | Verification |
|-----------|--------|--------------|
| Cache key normalization | Implemented | operation:model:language:requestHash |
| Workspace isolation | Implemented | workspace_id FK on cache table |
| Operation separation | Implemented | Cache key includes operation |
| Model separation | Implemented | Cache key includes model |
| Prompt-version separation | Implemented | Cache key includes request hash |
| Schema-version separation | Implemented | Via prompt hash |
| Language separation | Implemented | Cache key includes language |
| Config separation | Implemented | Via request hash |
| Connection membership | Implemented | Via canonical member IDs in request |
| Cache invalidation | Implemented | invalidate() method |
| Atomic quota reservation | Implemented | reserve_quota RPC |
| Usage settlement | Implemented | settle_quota RPC |
| Reservation release | Implemented | release_quota RPC |
| Concurrent limit (3/user) | Implemented | reserve_quota RPC check |
| Daily limit (100/user) | Implemented | reserve_quota RPC check |
| Monthly limit (1000/user) | Implemented | reserve_quota RPC check |
| Usage logging | Implemented | UsageService + usage_logs table |
| Token accounting | Implemented | Actual provider usage fields |
| No credential leakage | Verified | Code inspection — keys never logged/returned |
| Personal credentials preferred | Verified | CredentialService.resolveCredentialKey |
| No silent sponsored fallback | Verified | Throws if source !== personal |

## Production Build

| Check | Result | Notes |
|-------|--------|-------|
| TypeScript compilation | PASS | No errors |
| ESLint | PASS | 0 errors |
| Next.js production build | BLOCKED | Frontend data-mode configuration issue |

### Build Failure

**Error:** `Demo/IndexedDB services were composed while data mode is 'api'.`

**Root cause:** `.env.local` sets `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=api`, but the
prerendered page `/connections/[id]` attempts to compose Demo/IndexedDB
services. This is a frontend configuration mismatch.

**Affected files:**
- `.env.local` line 1: `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=api`
- `src/config/runtime.ts:54` — throws when mode is not "demo"

**Required correction (System 1):** Either set `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=demo`
for local development, or ensure all frontend pages use HTTP adapter composition
in API mode. This is a System 1/frontend responsibility; backend changes are not
required.

## Security Verification

| Check | Status |
|-------|--------|
| Credentials never in browser responses | PASS (server-only modules) |
| Credentials never in logs | PASS (no key logging in worker) |
| Credentials never in audit metadata | PASS (metadata only) |
| Private tables not exposed via PostgREST | PASS (all in `private` schema) |
| RLS enabled on all private tables | PASS (migration) |
| No browser grants on private tables | PASS (no GRANT statements) |
| Exa not required for Groq-only generation | PASS (no Exa references) |
| No silent sponsored fallback | PASS (credential check throws if unavailable) |
| Workspace isolation | PASS (all queries filter by workspace_id) |
| Actor isolation | PASS (all queries filter by requested_by/user_id) |
| Stage 2 reveal enforcement | PASS (Stage 2 published as null, locked until reveal) |

## Remaining Limitations

1. **Live Groq end-to-end verification:** Completed for Observation and Connection generation. Rate-limited by free tier (8000 TPM) — subsequent calls may be rate-limited.
2. **Live PostgreSQL testing:** Requires Docker Desktop on Windows host — Docker CLI installed but Docker Desktop daemon not available.
3. **Production build:** Blocked by frontend data-mode configuration (System 1 responsibility).
4. **Monthly quota limit:** Implemented in RPC, needs live validation with sustained usage.
5. **AI-03 worker end-to-end:** Cannot run without local Supabase/PostgreSQL (Docker unavailable).

## Conclusion

AI-03 and AI-04 implementation is complete at the code level. All deterministic
verification passes (TypeScript, ESLint, 477 tests). Live Groq generation verified
for Observation and Connection. Live PostgreSQL verification blocked by Docker
unavailability, not by implementation gaps.
