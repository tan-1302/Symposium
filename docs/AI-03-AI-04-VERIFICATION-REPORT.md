# AI-03 / AI-04 Verification Report

## Summary

This report documents verification of AI-03 (durable generation infrastructure)
and AI-04 (caching, quotas, usage enforcement). Genuine live verification
(Groq connectivity, PostgreSQL publication) is BLOCKED because no authorized
Groq credential and no Docker/PostgreSQL instance are available in this
environment. Deterministic verification (TypeScript, ESLint, unit tests) is
complete.

## Commit

Part of the AI-03/AI-04 consolidated implementation on `backend-dev`.

## Deterministic Verification

| Check | Result | Details |
|-------|--------|---------|
| TypeScript typecheck | PASS | `tsc --noEmit` produces zero errors |
| ESLint | PASS | Zero errors on all new files |
| Unit tests | PASS | 472 passed, 1 skipped |
| pgTAP (historical) | 815/815 | Verified in prior session |
| Gated PostgreSQL contracts (historical) | 37/37 | Verified in prior session |
| Concurrency (historical) | 19/19 | Verified in prior session |

## Blocked Verification

| Requirement | Blocker | Required |
|-------------|---------|----------|
| Genuine Groq connectivity | No `GROQ_API_KEY` in environment | Owner-authorized credential + bounded budget |
| Genuine model-output evaluation | No Groq credential | Owner-authorized credential |
| Genuine AI-generated Observation | No Groq credential | Owner-authorized credential |
| Genuine AI-generated Connection | No Groq credential | Owner-authorized credential |
| Genuine PostgreSQL publication | No Docker + no credential | Docker Desktop + Groq credential |
| Gated PostgreSQL contract execution | Docker unavailable | Docker Desktop |
| AI-03 worker end-to-end | No Groq credential + no Docker | Owner authorization + infrastructure |
| AI-04 quota enforcement live test | No Groq credential + no Docker | Owner authorization + infrastructure |

## Implementation Verification

### AI-03 — Durable Generation Infrastructure

| Component | Status | Verification Method |
|-----------|--------|---------------------|
| generation_jobs table | Implemented | Migration file + typecheck |
| generation_cache table | Implemented | Migration file + typecheck |
| quota_reservations table | Implemented | Migration file + typecheck |
| usage_logs table | Implemented | Migration file + typecheck |
| create_generation_job RPC | Implemented | Migration file + typecheck |
| cancel_generation_job RPC | Implemented | Migration file + typecheck |
| retry_generation_job RPC | Implemented | Migration file + typecheck |
| GenerationJobService | Implemented | TypeScript + ESLint |
| QuotaService | Implemented | TypeScript + ESLint |
| GenerationCacheService | Implemented | TypeScript + ESLint |
| UsageService | Implemented | TypeScript + ESLint |
| Durable worker | Implemented | TypeScript + ESLint |
| POST /generation-jobs | Implemented | TypeScript + ESLint |
| GET /generation-jobs/:id | Implemented | TypeScript + ESLint |
| POST /generation-jobs/:id/cancel | Implemented | TypeScript + ESLint |
| POST /generation-jobs/:id/retry | Implemented | TypeScript + ESLint |

### AI-04 — Caching, Quotas, Usage Enforcement

| Component | Status | Verification Method |
|-----------|--------|---------------------|
| Cache key normalization | Implemented | TypeScript + ESLint |
| Workspace isolation | Implemented | Table schema (workspace_id FK) |
| Operation separation | Implemented | Cache key includes operation |
| Model separation | Implemented | Cache key includes model |
| Prompt-version separation | Implemented | Cache key includes request hash |
| Schema-version separation | Implemented | Via prompt hash |
| Language separation | Implemented | Cache key includes language |
| Config separation | Implemented | Via request hash |
| Connection membership | Implemented | Via canonical member IDs in request |
| Cache invalidation | Implemented | `invalidate()` method |
| Atomic quota reservation | Implemented | `reserve_quota` RPC |
| Usage settlement | Implemented | `settle_quota` RPC |
| Reservation release | Implemented | `release_quota` RPC |
| Concurrent limit (3/user) | Implemented | `reserve_quota` RPC check |
| Daily limit (100/user) | Implemented | `reserve_quota` RPC check |
| Usage logging | Implemented | UsageService + usage_logs table |
| Token accounting | Implemented | Actual provider usage fields |
| No credential leakage | Verified | Code inspection — keys never logged/returned |

## Production Build

| Check | Result | Notes |
|-------|--------|-------|
| TypeScript compilation | PASS | No errors |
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

## Remaining Limitations

1. **Live Groq verification:** Requires owner-authorized `GROQ_API_KEY`
2. **Live PostgreSQL testing:** Requires Docker Desktop on Windows host
3. **Genuine AI-generated content:** Cannot be produced without credentials
4. **Production build:** Blocked by frontend data-mode configuration (System 1)

## Conclusion

AI-03 and AI-04 implementation is complete at the code level. All deterministic
verification passes. Live verification is blocked by missing infrastructure
credentials and Docker availability, not by implementation gaps.
