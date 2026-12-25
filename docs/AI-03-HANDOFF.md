# AI-03 Handoff — Durable Generation Infrastructure

## Summary

AI-03 implements the complete durable generation infrastructure for Symposium:
generation jobs with lease-based worker coordination, atomic research publication,
quota reservation, and frontend-accessible HTTP operations. Groq is the only
mandatory AI provider; Exa remains optional and disabled.

## Commit

Part of the AI-03/AI-04 consolidated implementation on `backend-dev`.

## Files

| File | Purpose |
|------|---------|
| `supabase/migrations/20261225090000_ai03_ai04_jobs_cache_quota_usage.sql` | Database tables: `generation_jobs`, `generation_cache`, `quota_reservations`, `usage_logs` (all in `private` schema) with RLS |
| `supabase/migrations/20261225090100_ai03_job_rpcs.sql` | RPCs: `create_generation_job`, `cancel_generation_job`, `retry_generation_job`, `claim_generation_job`, `heartbeat_generation_job`, `release_generation_job` |
| `supabase/migrations/20261225090200_ai04_quota_rpcs.sql` | RPCs: `reserve_quota`, `settle_quota`, `release_quota` (concurrent, daily, monthly limits) |
| `src/server/generation/job-service.ts` | GenerationJobService: create, get, list, cancel, retry, heartbeat |
| `src/server/generation/quota-service.ts` | QuotaService: reserve, settle, release, get reservation |
| `src/server/generation/cache-service.ts` | GenerationCacheService: lookup, store, invalidate |
| `src/server/generation/usage-service.ts` | UsageService: log usage, list usage logs |
| `src/server/generation/worker/index.mjs` | Durable worker: claim, process, heartbeat, failure handling, atomic publication |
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
DATABASE_URL=<url> SUPABASE_SERVICE_ROLE_KEY=<key> \
  WORKER_ID=<optional> LEASE_MINUTES=30 \
  POLL_INTERVAL_MS=2000 GROQ_TOKEN_BUDGET=8000 \
  node src/server/generation/worker/index.mjs
```

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DATABASE_URL` | Yes | — | Supabase PostgreSQL connection |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | — | Service role key for admin RPC access |
| `WORKER_ID` | No | random UUID | Worker identity |
| `LEASE_MINUTES` | No | 30 | Lease duration in minutes |
| `POLL_INTERVAL_MS` | No | 2000 | Poll interval in milliseconds |
| `GROQ_TOKEN_BUDGET` | No | 8000 | Max tokens per minute (Groq free tier TPM) |

### Worker Guarantees

- Multiple workers cannot process the same job (FOR UPDATE SKIP LOCKED + lease token)
- Lease token fencing prevents stale worker writes
- Expired leases are recoverable (claimed by next poll cycle)
- Worker crashes don't permanently strand jobs (lease expiry)
- Retries cannot duplicate publication (idempotency + atomic publish)
- Cancellation respected before each provider call and publication
- Credential resolution via CredentialService (personal preferred, no silent sponsored fallback)
- API key never logged, returned, or exposed
- Actual token usage accounted to usage_logs
- Stage 2 content locked until explicit reveal authorization

## Quota Enforcement

| Limit | Value | Scope |
|-------|-------|-------|
| Concurrent generations | 3 | Per user |
| Daily units | 100 | Per user |
| Monthly units | 1000 | Per user |
| Reservation expiry | 60 minutes | Per reservation |

- Atomic reservation before provider execution
- Settlement after completion/failure
- Release on cancellation/failure
- Duplicate settlement prevented (state machine: reserved → settled/released/expired)

## Cache

- Normalized cache key: `operation:model:language:requestHash`
- Workspace isolation (workspace_id FK)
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
- Unit tests: 477 passed, 1 skipped
- Live Groq: Opt-in only (`SYMPOSIUM_LIVE_GROQ=1`), requires owner-authorized credential
- Docker/PostgreSQL: Not available in this environment

## Remaining Dependencies

- Live Groq smoke test: requires owner-authorized credential + `SYMPOSIUM_LIVE_GROQ=1`
- Genuine PostgreSQL publication: requires Docker + credentials for end-to-end test
- Monthly quota limit enforcement: implemented in RPC, needs live validation
