# AI-04 Handoff — Caching, Quotas and Usage Enforcement

## Summary

AI-04 implements caching, quota enforcement, and usage accounting for
Symposium's AI generation pipeline. All tables live in the `private` schema
and are never exposed through PostgREST. Server-side enforcement with
atomic database transactions.

## Commit

Part of the AI-03/AI-04 consolidated implementation on `backend-dev`.

## Files

| File | Purpose |
|------|---------|
| `supabase/migrations/20261225090000_ai03_ai04_jobs_cache_quota_usage.sql` | Tables: `generation_cache`, `quota_reservations`, `usage_logs` |
| `supabase/migrations/20261225090200_ai04_quota_rpcs.sql` | RPCs: `reserve_quota`, `settle_quota`, `release_quota` |
| `src/server/generation/cache-service.ts` | GenerationCacheService: normalized cache identities |
| `src/server/generation/quota-service.ts` | QuotaService: atomic reservation, settlement, release |
| `src/server/generation/usage-service.ts` | UsageService: actual provider usage logging |

## Cache Design

### Cache Key Format

```
{operation}:{model}:{language}:{requestHash}
```

Where `requestHash` is SHA-256 of the canonical request (operation, model,
prompt, target entity, expected version, language, provider mode).

### Separation Dimensions

| Dimension | Included in cache key |
|-----------|----------------------|
| Workspace | Yes (row-level isolation via workspace_id FK) |
| Operation | Yes |
| Model | Yes |
| Prompt version | Yes (via request hash) |
| Schema version | Yes (implicit in prompt) |
| Language | Yes |
| Generation config | Yes (via request hash) |
| Connection membership | Yes (canonical member IDs via request) |

### Privacy Guarantees

- Private research, personal prompts and workspace-specific info never leak
  through shared cache entries (workspace-scoped rows)
- Cache hits never bypass authorization or research publication
- Stage 2 content never served from cache without reveal authorization
- No cross-account cache sharing

### Operations

| Operation | Description |
|-----------|-------------|
| `lookup(cacheKey)` | Find cached artifact by key |
| `store(cacheKey, operation, artifact)` | Upsert cache entry (idempotent) |
| `invalidate(cacheKey)` | Remove entry (explicit regeneration) |

## Quota Enforcement

### Limits

| Limit | Value | Scope |
|-------|-------|-------|
| Concurrent generations | 3 | Per user |
| Daily units | 100 | Per user |
| Monthly units | 1000 | Per user |
| Reservation expiry | 60 minutes | Per reservation |

### Atomic Reservation

1. Check concurrent reservation count (< 3)
2. Check daily usage (< 100 units)
3. Check monthly usage (< 1000 units)
4. Insert `reserved` row with expiry
5. Return reservation ID

### Settlement

- `reserved` → `settled` after provider execution
- Idempotent: only settles if state is `reserved`
- Records actual settled units

### Release

- `reserved` → `released` on cancellation/failure
- Idempotent: no-op if already settled/released/expired

### Quota RPCs

| RPC | Parameters | Returns |
|-----|-----------|---------|
| `reserve_quota` | user_id, job_id, reserved_units, expires_in_minutes | Reservation row |
| `settle_quota` | user_id, job_id, settled_units | void |
| `release_quota` | user_id, job_id | void |

## Usage Accounting

### Recorded Fields

| Field | Source | Notes |
|-------|--------|-------|
| Provider | Actual | Always "groq" (only supported provider) |
| Model | Actual | From provider response |
| Input tokens | Actual | From provider usage metadata |
| Output tokens | Actual | From provider usage metadata |
| Total tokens | Actual | From provider usage metadata |
| Estimated cost | Optional | Provider rate card |
| Charge status | pending/settled/refunded/waived | Default: pending |
| Credential category | byok/sponsored | From request |
| Actor/workspace | From verified session | Never from client |
| Job ID | From generation_jobs | Links usage to job |
| Attempt ID | From job attempt | Tracks retry usage |
| Created timestamp | Server | Immutable |

### Honesty Guarantees

- Never invents token counts or costs
- Distinguishes unavailable usage (0 tokens, null cost) from zero usage
- Accounts for failed requests (attempt-level logging)
- Prevents duplicate charging (settlement state machine)

## Verification Status

- TypeScript: PASS
- ESLint: PASS
- Unit tests: 477 passed, 1 skipped
- Live verification: Opt-in only (`SYMPOSIUM_LIVE_GROQ=1`)

## Remaining Dependencies

- Live quota enforcement testing: requires Groq credential + database
- Usage accounting validation: requires actual provider usage data
- Monthly quota limit: needs live validation with sustained usage
