# AI-03 Handoff — Durable Generation Infrastructure

## Summary

AI-03 implements the complete durable generation infrastructure for Symposium:
generation jobs with lease-based worker coordination, quota reservation,
atomic research publication, and frontend-accessible HTTP operations. Groq is
the only mandatory AI provider; Exa remains optional and disabled.

## Commit

Part of the AI-03/AI-04 consolidated implementation on `backend-dev`.

## Files

| File | Purpose |
|------|---------|
| `supabase/migrations/20261225090000_ai03_ai04_jobs_cache_quota_usage.sql` | Database tables: `generation_jobs`, `generation_cache`, `quota_reservations`, `usage_logs` (all in `private` schema) |
| `supabase/migrations/20261225090100_ai03_job_rpcs.sql` | RPCs: `create_generation_job`, `cancel_generation_job`, `retry_generation_job` |
| `supabase/migrations/20261225090200_ai04_quota_rpcs.sql` | RPCs: `reserve_quota`, `settle_quota`, `release_quota` |
| `src/server/generation/job-service.ts` | GenerationJobService: create, get, list, cancel, retry, heartbeat |
| `src/server/generation/quota-service.ts` | QuotaService: reserve, settle, release, get reservation |
| `src/server/generation/cache-service.ts` | GenerationCacheService: lookup, store, invalidate |
| `src/server/generation/usage-service.ts` | UsageService: log usage, list usage logs |
| `src/server/generation/worker/index.mjs` | Durable worker: claim, process, heartbeat, failure handling |
| `src/app/api/v1/generation-jobs/route.ts` | POST /api/v1/generation-jobs — job creation |
| `src/app/api/v1/generation-jobs/[id]/route.ts` | GET /api/v1/generation-jobs/:id — job detail |
| `src/app/api/v1/generation-jobs/[id]/cancel/route.ts` | POST /api/v1/generation-jobs/:id/cancel — cancellation |
| `src/app/api/v1/generation-jobs/[id]/retry/route.ts` | POST /api/v1/generation-jobs/:id/retry — retry |

## Generation Lifecycle

### Job States

| State | Description |
|-------|-------------|
| `queued` | Job awaiting worker pickup |
| `generating` | Worker actively processing (with lease) |
| `retry_wait` | Failed, awaiting retry with backoff |
| `succeeded` | Completed and published |
| `failed` | Terminal failure |
| `cancelled` | Cooperatively cancelled |

### Happy Path

`queued → generating → publishing → succeeded`

### Failure Handling

- `rate_limited` / `transient` → `retry_wait` with exponential backoff (max 3 attempts)
- Non-retryable errors → `failed`
- Cancellation before terminal → `cancelled`, never publishes
- Stale lease recovery via `FOR UPDATE SKIP LOCKED` + lease token fencing

## Worker

### Startup

```bash
GROQ_API_KEY=<key> DATABASE_URL=<url> \
  WORKER_ID=<optional> LEASE_MINUTES=30 \
  POLL_INTERVAL_MS=2000 node src/server/generation/worker/index.mjs
```

### Worker Guarantees

- Multiple workers cannot process the same job (FOR UPDATE SKIP LOCKED)
- Lease token fencing prevents stale worker writes
- Expired leases are recoverable (claimed by next poll cycle)
- Worker crashes don't permanently strand jobs (lease expiry)
- Retries cannot duplicate publication (idempotency + atomic publish)
- Cancellation respected before each provider call and publication
- Revoked credentials block new provider execution (credential check at job start)

## Quota Enforcement

- Concurrent-generation limit: 3 per user
- Daily limit: 100 units per user
- Atomic reservation before provider execution
- Settlement after completion/failure
- Release on cancellation/failure
- Duplicate settlement prevented (state machine: reserved → settled/released/expired)

## Cache

- Normalized cache key: `operation:model:language:requestHash`
- Workspace isolation
- Cache hits never bypass authorization or publication
- Explicit regeneration invalidates cache entry

## API Contracts

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/v1/generation-jobs` | Required | Create job (202), idempotency key required |
| GET | `/api/v1/generation-jobs/:id` | Required | Get job status (safe DTO, no Stage 1/2 content) |
| POST | `/api/v1/generation-jobs/:id/cancel` | Required | Cancel job |
| POST | `/api/v1/generation-jobs/:id/retry` | Required | Retry failed/cancelled job |

## Verification Status

- TypeScript: PASS (`tsc --noEmit` clean)
- ESLint: PASS (0 errors on new files)
- Unit tests: 472 passed, 1 skipped
- Live Groq: BLOCKED (no authorized credential)
- Docker/PostgreSQL: BLOCKED (Docker unavailable on Windows host)

## Remaining Dependencies

- AI-04: Caching, quotas, usage enforcement (implemented in this commit)
- Live Groq smoke test: requires owner-authorized credential
- Genuine PostgreSQL publication: requires Docker + credentials
