# FE-06-R2 Corrective Report — Quota Reset Integrity & Final Verification

**Milestone:** FE-06-R2 (focused corrective milestone; final FE-06 readiness)
**Branch:** `frontend-dev` (independent final review complete; GitHub integration pending Node 22 CI gate)
**Accepted implementation commit:** `62764ba84192d2210954e81834db428f628023c48bb41e6d89b68c62679ad8b2` (FE-06 + FE-06-R1 + FE-06-R2)
**Reviewed baseline:** `2b03b5fe15da44e735d2e60a7e238d304ce7a3d8209ead1b1346fd49d1bcc49f`
**Pre-work checkpoint:** branch `backup/frontend-dev-pre-fe06-r2-2b03b5f`, tag `backup-pre-fe06-r2-2b03b5f`
**Runtime:** local Node `v26.15.0` / npm `11.21.3`; GitHub CI workflow confirmed `node-version: "22"` with lint/typecheck/test/build. Node 22 is not installed on this System 1 machine — **blocked/unavailable locally**; no dependency or runtime changes.
**Backend:** no migration/RLS/auth/PostgreSQL/HTTP changes; BE-05 untouched; frontend remains on IndexedDB demo adapter (schema v6).

> **Final independent review closure (2026-12-20):** Final focused independent review returned **CONDITIONALLY ACCEPTED** — implementation satisfactory; no Critical, High, Medium or Low implementation findings remain. The reviewed and accepted commit is `62764ba84192d2210954e81834db428f628023c48bb41e6d89b68c62679ad8b2`. The original quota reset defect is resolved (transactional rejection while reservations are outstanding, no clamping, invariant-preserving accounting); cache identity and concurrency verification, attachment-byte v5→v6 migration verification and FE-05 populated query-cache verification are confirmed complete. Independent results: 334 passing automated tests across 53 passing test files (1 skipped gated PostgreSQL test), 169 passing browser checks/groups, all nineteen integrity scenarios A–S passed, zero lint errors (23 pre-existing warnings), successful typecheck and production build, no dependency or backend changes. The only remaining integration gate is **Node.js 22 GitHub Actions CI**; merge is contingent on it passing. Sections 1–17 below retain the R2 implementation/verification record as historical evidence.

---

## 1. Codex's exact reproduced defect

Independent review of FE-06-R1 reproduced a Medium-severity quota reset defect:
1. Configure simulated allowance of 1 unit.
2. Create job A; A reserves the only unit.
3. Reset simulated quota while A remains pending.
4. Create job B.
5. Allow both to publish.
6. Persisted quota became `allowance: 1, used: 2, reserved: 0` — violating `used + reserved <= allowance`.

Before any correction, this was reproduced with a disposable test against the reviewed implementation; the pre-fix persisted DTO was:

```json
{"scope":"simulated-actor-period","simulated":true,"period":"utc-day","periodKey":"2026-12-20","allowance":1,"used":2,"reserved":0,"remaining":0,"workspaceUsed":2,"workspaceReserved":0,"canGenerate":false,"state":"exhausted","resetsAt":"2026-12-21T00:00:00.000Z"}
```

## 2. Root cause

`MockGenerationRepository.resetQuota()` unconditionally replaced the current actor-period bucket with a fresh bucket (`used: 0, reserved: 0`) without inspecting outstanding reservations. Pending job A still referenced `quotaState: "reserved"` and `quotaPeriodKey`. On publication, `settleQuotaConsumptionInTx` found the replacement bucket and applied subtraction (`Math.max(0, reserved - units)` swapped to used increment), moving A's obligation into `used`; job B then also reserved/settled in the replacement bucket, yielding `used: 2` for `allowance: 1`. The `Math.max` clamp hid missing reserved units instead of detecting inconsistency.

## 3. Chosen reset semantics and justification

Preferred approach from the assignment, permitted by the approved contract and smallest robust fix: **reject simulated quota reset while outstanding reservations exist for the affected actor-period bucket.**

- `resetQuota()` runs in one readwrite transaction over `generationJobs` + `generationQuota`:
  - reads the current actor-period bucket;
  - scans persisted jobs for `requestedBy === userId`, originating period (`quotaPeriodKey ?? period(createdAt)`) equal to the current UTC-day period, `quotaState === "reserved"` and `quotaUnits > 0`;
  - rejects with typed `SymposiumError("conflict", message, {fieldErrors: {quota: ["simulated_quota_reset_blocked"]}})` if any outstanding reservation exists in the bucket counter or reserved jobs.
- The rejection occurs inside the authoritative repository transaction; no bucket/job/revision write occurs.
- Only when no reservations exist does reset write a fresh bucket with the configured allowance and zero used/reserved/workspace usage. Repeated resets without reservations are safe/idempotent.
- Reservations belonging to an **older UTC period** live in a separate bucket; they do not block or get reset by the current-period operation and settle/release against their originating period bucket.
- Cache-hit jobs (`quotaUnits: 0`, `quotaState: "none"`) have no reservation and do not block reset; their publication remains free.
- Reducing configured allowance below outstanding obligations is rejected while reservations exist (the persisted bucket allowance remains authoritative); after all reservations resolve, reset applies the new configured allowance to a fresh bucket.

Justification: avoids an accounting-epoch/lock architecture, keeps the demo behaviour deterministic and replaceable by future server grant-reset operations, preserves pending jobs, and never discards or double-counts obligations.

## 4. Repository transaction boundaries and accounting invariants

- **Reset:** readwrite tx `generationJobs` + `generationQuota`; atomic scan/check/fresh-bucket write. Concurrent tabs/resets/job creation/settlement/cancellation serialize on overlapping stores.
- **Reserve (job creation):** tx includes jobs/idempotency/entities/revisions/quota/cache; invariant check before/after `reserved + 1`.
- **Settlement (publication success):** same publication tx over jobs/entities/revisions/sources/sourceLinks/quota/cache; validates bucket/workspace reservation units, moves exactly `reserved - units` and `used + units` (no clamping); origin period from `quotaPeriodKey`; after cache/quota/revision/source staging, injected failure aborts the whole transaction and failure handling releases the reservation once.
- **Release (failure/cancel/retry-exhaustion):** tx includes jobs/quota; validates bucket/workspace reservation units, subtracts exactly; at most once per reservation (`quotaState` transitions `reserved → released` only in the same tx; terminal/idempotent re-entry is a no-op/conflict).
- **Retry:** tx checks re-reservation against the current bucket; quota rejection leaves job failed without consuming; old reservation must already have been released.
- **Invariant helper `assertQuotaInvariant`:** integer, nonnegative `allowance/used/reserved` and `used + reserved <= allowance` plus nonnegative integer workspace usage; bucket missing/reservation units missing during release/settle now throws `internal` instead of clamping/repairing silently.
- Existing research/personal documents/attachments/revisions are never touched by reset or rejection.

## 5. Original defect regression result (after correction)

Permanent test `reproduces and prevents the Codex allowance-one reset/settlement defect`:
- allowance 1; job A created → persisted bucket `{allowance:1, used:0, reserved:1}`.
- `resetQuota()` rejects with `isSimulatedQuotaResetBlockedError`; persisted bucket unchanged.
- Job B request rejects with typed `simulated_quota_exhausted`; no second job/revision/idempotency record.
- Complete A → `{allowance:1, used:1, reserved:0}` invariant holds.
- Reset now succeeds → `{allowance:1, used:0, reserved:0, remaining:1}`.
- Job B succeeds → final `{allowance:1, used:1, reserved:0}`; both entities have exactly one revision.
- **Result: PASS — defect no longer reproducible.**

## 6. Reset regression tests A–N (actual results)

All 15 tests in `src/adapters/mock/indexeddb/mock-generation-reset.test.ts` pass:

| Case | Result | Persisted evidence highlights |
| --- | --- | --- |
| Defect regression | PASS | See §5 |
| A — no reservations / repeat reset | PASS | `{allowance:2,used:0,reserved:0}` twice, invariant |
| B — reservation held | PASS | Typed conflict; bucket and job byte-identical before/after |
| C — post-publication | PASS | Reset clears used only; job stays `succeeded/consumed`; revisions unchanged |
| D — post-cancellation | PASS | Reset rejected while held; cancel releases; reset succeeds; `quotaState: released`; no revision |
| E — post-failure | PASS | Validation failure releases; reset succeeds; cache empty; job remains failed/released |
| F — reset vs new job race | PASS | `Promise.allSettled`: job always created/reserved once; reset either succeeds or rejects blocked; invariant; cancel then reset+create safe |
| G — reset vs publication settlement race | PASS | Publication always succeeds once; reset either succeeds (final used0/reserved0) or rejects blocked (final used1/reserved0); invariant; one revision/active pointer |
| H — reset vs cancellation race | PASS | Cancel always succeeds; reset succeeds or rejects blocked; after release final used0/reserved0; no revision; job cancelled |
| I — simultaneous resets (two repo/tab instances) | PASS | Both succeed with no reservations; both reject blocked when reservation exists; bucket invariant |
| J — pending zero-unit cache hit | PASS | Reset allowed while hit job at publishing; hit still publishes free; final used0/reserved0; one revision |
| K — retry_wait | PASS | Reset allowed after transient failure released reservation; retry re-reserves and succeeds once; final used1/reserved0 |
| L — UTC rollover with old-period reservation | PASS | Old period bucket stays `{used:0,reserved:1}` through current-day reset; old job settles old bucket to used1; new job settles new period to used1; both invariants |
| M — actor/workspace isolation | PASS | Actor B reset independent; actor A reservation untouched; same actor in other workspace cannot reset while reserved; after cancel reset via other workspace affects only actor A bucket; B unchanged |
| N — reduced allowance below obligations | PASS | Allowance 2→1 config with two reservations: reset rejected; cancel one still rejected; cancel both then reset succeeds with allowance1; next job consumes last unit; further job rejected |

## 7. Additional concurrency / cache probes (actual results)

Added to `mock-generation-quota-cache.test.ts` (now 18 tests) and `generation-cache.test.ts` (now 5 tests):
- **Corrupt cache between lookup and publication:** hit job held at publishing; cache payload corrupted in IndexedDB; release → publication re-validates inside transaction and fails `cache_unavailable` (non-retryable); no revision, active pointer null, no source links/orphans, hitCount unchanged, quota unchanged. Next request sees `unavailable`, regenerates fresh, repairs cache (`schemaVersion 1`, canonical identity present), consumes one unit, creates valid revision/sources. PASS.
- **Reload recovery during cache-hit publication:** new repository instance while hit job held at publishing resumes and publishes exactly one revision; fresh disjoint revision-local sources; active pointer set; quota unchanged (hit free); hitCount 1; zero reveals. PASS.
- **Duplicate active/replayed cache-hit requests:** active dedupe and idempotent replay return same job/revision; one revision; hitCount increments once. PASS.
- **Legacy missing canonical identity:** cache record stripped of `canonicalIdentity` → next job `incompatible`, fresh content generated (stored canary not reused), cache repaired with identity. PASS.
- Existing R1 tests continue passing for two-tab final allowance, concurrent hit publications for different entities, cache hit vs cancellation, membership change race, archival during generation, publication failure/retry, cross-actor/workspace reuse rejection, Stage 2 canary isolation, free exhausted-quota hit, regeneration bypass and rollback.

## 8. Cache identity hardening decision

Implemented as a small backward-compatible safeguard (schema remains v6; field additive):
- `buildSimulatedCacheIdentity(input)` returns full canonical identity JSON; `buildSimulatedCacheKey` hashes that object.
- `GenerationCacheRecord.canonicalIdentity` stores it; job record retains internal `cacheIdentity` for the in-flight request (never exposed in DTO).
- Lookup/publication validation requires exact `record.canonicalIdentity === expected.canonicalIdentity` in addition to key hash, workspace/actor scope, entity/fixture keys, schema/policy/fixture versions and payload validation.
- Missing legacy identity or a hash match with differing canonical inputs is rejected conservatively (`incompatible`; legacy hit jobs at publication fail `cache_unavailable`); fresh generation repairs the entry. Cache writes are skipped for legacy pending jobs lacking identity so unverifiable records are not created.
- Tested with intentional same-key/different-canonical-input record and legacy missing identity. No cryptographic infrastructure added; production still should use SHA-256/canonical input comparison.

## 9. Attachment migration verification (Scenario S via automated test)

New test in `src/adapters/mock/indexeddb/indexeddb-storage.test.ts` builds a disposable populated **v5** database with actual v5 stores/indexes, seed records, a ready PNG attachment metadata record with real nonempty non-UTF8 bytes, parent entity association, a personal research entry containing a TipTap image node referencing `attachmentId`, and a pending legacy `publishing` generation job without R1 quota/cache fields. The actual v6 migration then verifies:
- All populated stores/counts survive; `generationQuota`/`generationCache` added empty.
- Raw attachment metadata/association preserved; `ArrayBuffer` bytes byte-for-byte equal; `MockAttachmentRepository.listAttachments` returns metadata and `readAttachment` Blob bytes equal with `image/png`.
- `MockResearchRepository.listEntriesWithStatus` shows zero unavailable entries, entry valid, image attachment reference preserved.
- Legacy job is present unchanged before completion; `advanceJob` completes it → one succeeded revision, provenance simulated-demo without cacheStatus, generated revision source links, observation active pointer/status/version updated, job quotaState `"none"` (no legacy corruption), quota/cache stores remain empty, attachment bytes and research still intact afterward.
- Result: PASS. This automated test supplies mandatory Scenario S evidence (executes actual migration + full binary verification).

## 10. FE-05 Query-cache population verification correction

`scripts/verify-fe05.mjs` Scenario F now:
- reads real entries via `__SYMPOSIUM_DEMO__.queryCache()` (dev fallback only), including `status`/`fetchStatus`/`data`;
- filters successfully populated entries (`status === "success"`, non-null non-empty data) whose query key references the tested Connection;
- requires at least one relevant populated entry AND asserts expected permitted fixture strings are present (`"Connection with Locked Stage 2"` entity data and `"Pre-reveal Source"` Stage 1 pre-reveal source data);
- asserts all protected/private canaries absent from every entry;
- throws a BLOCKED assertion if instrumentation/data is missing/empty rather than logging pass.
- Actual corrected run: **6 relevant populated entries with expected fixture data; 8 populated total of 12 entries; no canaries found. 21/21 FE-05 groups PASS.**
- FE-05 Scenario D nonempty historical preservation fixture from R1 remains intact and passing (2 revisions, 2 snapshots, 4 revision-specific source links, 1 reveal, 1 personal research; exact preservation).

## 11. Browser Scenarios Q–S (actual results)

All browser runs on actual production build (`next build` / `next start -p 3100`), disposable profiles, zero console/page/hydration errors.

- **Scenario Q — Reset with outstanding reservation:** PASS. Configured allowance 1 persisted; job A held at publishing with `quotaState: reserved/quotaUnits 1`; UI reset button disabled with `aria-describedby="quota-reset-unavailable"` and accessible reason “Complete or cancel pending generation first”; second tab repository reset rejected `conflict / simulated_quota_reset_blocked / reservations are pending`; job B attempt rejected with typed quota error, zero extra job/revision/cache; completing A settled used1/reserved0 and restored reset availability; reset succeeded and persisted across reload; job B then consumed the single unit; final persisted accounting `allowance 1 / used 1 / reserved 0`, invariant holds; both revisions active pointers valid; personal research unchanged; reload rechecked. Screenshot: `docs/screenshots/fe-06-r2/quota-reset-unavailable.png`.
- **Scenario R — Cache concurrency and recovery:** PASS. Seeded cache miss + personal note; cache-hit publication held then cancelled left no revision/links/active pointer, hitCount 0, quota unchanged; two-tab concurrent cache-hit publications both succeeded with hitCount 2, free quota (used 1 unchanged), separate revisions/active pointers, pairwise-disjoint revision-local source IDs, zero reveals; cache corruption between lookup/publication caused `cache_unavailable` failure with no revision/links/orphans/hitCount/quota changes; next Generate reported `unavailable`, regenerated fresh (consuming one unit), repaired cache and published valid sources without corrupt canary; cached hit held at publishing survived page reload to publish exactly one revision, hitCount 3, quota unchanged; no orphan source links; historical revision and personal research preserved.
- **Scenario S — Attachment migration integrity:** PASS via automated migration test (§9) executing actual v6 migration and byte-level verification.

## 12. Full verification results (final production build)

| Command / suite | Actual result |
| --- | --- |
| `npm run lint` | PASS — 0 errors, 23 pre-existing warnings (baseline unchanged) |
| `npm run typecheck` | PASS |
| `npm test` | **53 passed test files + 1 skipped (54 total); 334 passed tests + 1 skipped (335 total)**; skipped = gated PostgreSQL integration (deferred) |
| `npm run build` | PASS (Next.js 16.5.1, 31 routes) |
| `verify:fe03b` | 22/22 PASS (one transient initial reload timing timeout; immediate rerun and final passed 22/22) |
| `verify:fe03c` | 14/14 PASS |
| `verify:fe03d` | 24/24 PASS |
| `verify:regression` | 18/18 PASS |
| `verify:fe04` | 20/20 PASS |
| `verify:fe04-r1` | 18/18 PASS |
| `verify:fe04-r2` | 8/8 PASS |
| `verify:fe05` | 21/21 PASS (corrected populated cache + nonempty historical fixture) |
| `verify:fe06` | 16/16 PASS (A–J + 6 additional) |
| `verify:fe06-r1` | 6/6 PASS (K–P) |
| `verify:fe06-r2` | 2/2 PASS (Q, R) |
| **Browser total** | **169 passing browser checks/groups** |

New automated tests vs R1 baseline (313): +21 tests — reset suite 15, cache identity +1, quota/cache concurrency +4, attachment migration +1 = 334 passed (+1 skipped unchanged). No existing assertions or performance thresholds weakened.

## 13. Preserved scenarios and functionality

All sixteen integrity scenarios A–P pass unchanged on the final build (FE-06 16 groups + FE-06-R1 6 groups). Generation lifecycle, Observation/Connection fixtures, canonical multi-member identity, quotas, cache reuse/invalidation, publication atomicity, idempotency, bounded retry, cancellation, Stage 1 investigation, explicit revision-scoped Stage 2 reveal, historical navigation, personal research, attachments, exact LaTeX, actor/workspace isolation, Obsidian/Pearl/Sand themes, reduced motion and accessibility remain preserved. Account guarantees independently verified by Codex (final allowance race, idempotent replay, duplicate active jobs, simultaneous retry, exhaustion between failure/retry, cancellation vs publication, UTC rollover/period settlement/release, free cache hit, bypass regeneration, rollback) continue passing via the existing suites + new reset tests.

## 14. Node.js 22 status

GitHub CI workflow confirmed `node-version: "22"`. Local System 1 has Node `v26.15.0` only; no nvm/fnm/volta or Node 22 binary found. Node 22 local execution is **blocked/unavailable** and is not claimed as passed. No dependencies were changed; implementation uses standard browser/Node 20+ APIs.

## 15. Shared-contract updates

C09 in `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` updated with R2 reset semantics (typed blocked rejection, old-period isolation, invariants, no clamping, transaction boundaries, allowance reduction), canonical identity verification (`canonicalIdentity`/`cacheIdentity`, conservative legacy handling, schema v6 additive), and future server requirements (full canonical comparison, server-side admin reset only with outstanding reservations handled). No breaking changes; schema v6 unchanged.

## 16. Remaining limitations

- Demo-only simulated quotas/cache; no real provider credits/billing/quotas, production caching/worker, or external AI providers.
- Demo cache key hash is non-cryptographic, now mitigated by exact canonical identity comparison; production should use cryptographic hashing.
- Reset recovery is demo-only (`__SYMPOSIUM_DEMO__`/demo panel) and rejected while reservations are outstanding; no production client reset exists.
- Gated PostgreSQL integration test remains skipped/deferred; Node 22 local execution unavailable.
- Historical browser screenshots restored to accepted baseline; FE-06/FE-06-R1 evidence refreshed and R2 captures added.
- Optional self-enrichment/string analysis/suggestions remain legitimately deferred under C09; FE-07 not started.

## 17. Readiness

All FE-06-R2 corrective requirements are implemented, tested and verified on the final production build. Ready for final focused independent acceptance review. Stop after FE-06-R2.
