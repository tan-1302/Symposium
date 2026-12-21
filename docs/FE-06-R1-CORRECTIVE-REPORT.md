# FE-06-R1 Corrective Report — Simulated Quotas, Cache-Hit Behaviour & FE-05 Verification Corrections

> **Superseded in part by FE-06-R2 (2026-12-20):** Independent review of FE-06-R1 (`2b03b5f`) reproduced a quota-reset defect (`allowance 1 / used 2` after resetting with an outstanding reservation). FE-06-R2 corrects the reset semantics (reset now rejects transactionally while reservations are outstanding), hardens cache canonical identity, verifies attachment bytes through the populated v5→v6 migration and strengthens FE-05 query-cache population verification. Historical R1 evidence below is preserved; see [`docs/FE-06-R2-CORRECTIVE-REPORT.md`](FE-06-R2-CORRECTIVE-REPORT.md) for the final authoritative behaviour and results.

**Milestone:** FE-06-R1 (focused corrective milestone; no FE-07)
**Branch:** `frontend-dev` (not pushed or merged; awaiting targeted independent re-review)
**Reviewed baseline:** `a2089b0d1e1d64e86d0224fad25def2f777a46de9919916b7e82e517313cfd23` (checkpoint `383b52b`)
**Pre-work checkpoint:** branch `backup/frontend-dev-pre-fe06-r1-a2089b0`, tag `backup-pre-fe06-r1-a2089b0`
**Runtime:** local Node `v26.15.0` / npm `11.21.3`; CI workflow (`on push/PR` to `main`, `frontend-dev`, `backend-dev`) confirms Node `22` with `npm ci`, lint, typecheck, test, build. Node 22 is not installed on this System 1 machine, so Node 22 execution is **blocked/unavailable locally**; no dependency or runtime changes were made.
**Dependencies:** none added or upgraded; `package-lock.json` unchanged.
**Backend:** no modifications to migrations, RLS, auth, PostgreSQL repositories or HTTP composition; BE-05 left untouched for System 2.

---

## 1. Original independent review finding

Independent Codex acceptance review of FE-06 (`a2089b0`) confirmed 289 passing automated tests, 49 passing test files, one skipped gated PostgreSQL test, 161 passing browser checks/groups, all ten FE-06 integrity scenarios A–J, successful lint/typecheck/build, populated IndexedDB v4→v5 migration, independent two-tab publication concurrency tests, no Critical/High defects and correct spoiler protection. Acceptance was **blocked** because quota simulation and cache-hit behaviour were explicitly required by `SYMPOSIUM_FRONTEND_GUIDE.md` lines 78–80 but unimplemented and incorrectly described as optional in `docs/FE-06-HANDOFF.md`.

Two localized FE-05 verification weaknesses were also identified:
1. `scripts/verify-fe05.mjs` Scenario F could log a passing query-cache check when instrumentation was unavailable.
2. `scripts/verify-fe05.mjs` Scenario D asserted preservation of historical revisions/snapshots/sources/reveals against an empty fixture (seeded Connection had zero revisions/snapshots/reveals).

---

## 2. Approved quota and cache requirements

From the approved frontend guide and master plan (lines 78–80, §7, acceptance T12; DB D08/D09):
- **Quota simulation:** mock provider controls are developer-only/labelled simulated; no real AI tokens/credits/billing; status/retry/cancel/failure UI; quota simulation and cache-hit acceptance.
- **Flow:** validate/dedupe → private cache-hit branch (attach authorized result) → otherwise reserve quota + create job + enqueue in one transaction → worker/validation → atomic publication of immutable stages, sources, entity pointer, cache and quota settlement; failures leave no partial artifact; quota settled appropriately.
- **Cache:** workspace-scoped, keyed by generation identity (workspace/operation/normalized input/input versions/language/options/schema/prompt/fixture versions; no title-only keys); validated reuse; cache hit does not reveal Stage 2; copying to a new entity creates its own revision/reference mapping with no copied reveal state; explicit regeneration bypass/versioned key; no stale reuse after relevant input changes.
- **No commercial invention:** guides specify no allowance values or billing policy → synthetic, clearly documented demo allowance and accounting decisions (below), never presented as production policy.
- **Preserve** FE-06 A–J, spoiler protections, concurrency/publication guarantees and approved visual identity; correct both FE-05 verification weaknesses.

---

## 3. Simulated quota architecture

- **Domain:** `src/domain/quota.ts` defines strict safe `GenerationQuotaDTO` (`scope: "simulated-actor-period"`, `simulated: true`, `period: "utc-day"`, `periodKey`, `allowance`, `used`, `reserved`, `remaining`, `workspaceUsed`, `workspaceReserved`, `canGenerate`, `state: "available" | "approaching" | "exhausted"`, `resetsAt`, `updatedAt`), state classifier and typed error helper. No billing/money fields exist in the DTO.
- **Port/service:** `GenerationRepository.getQuota()` and `KnowledgeServiceApi.getGenerationQuota()`; TanStack Query `useGenerationQuota` keyed by workspace/user and invalidated on job state/mutation changes.
- **Storage:** IndexedDB schema **v6** additive `generationQuota` store (key `userId:periodKey`, indexes `by-user`, `by-user-period`) storing `{workspaceUsage: {workspaceId: {used, reserved}}, allowance, used, reserved, resetsAt, timestamps}`. Existing v5 jobs/entities/layouts/research/revisions/reveals/sources/attachments/idempotency are untouched.
- **Synthetic allowance:** default **5 units per actor per UTC day** (synthetic configurable demo value; `MockGenerationRepositoryOptions.quotaAllowance` and demo `setAllowance(n)` for tests). The persisted period bucket allowance is authoritative across reload; reload cannot refill consumed allowance. Reset occurs at the next UTC midnight; old buckets remain only to release/settle periods already in flight. Demo-only reset recreates the current period bucket with configured allowance.
- **Scope decisions:** Bucket is actor-period scoped with per-workspace attribution. Switching actors yields an independent bucket (no transfer). The same actor switching workspaces shares the applicable actor allowance (workspace switch cannot bypass it), while `workspaceUsed/workspaceReserved` keep attribution. This is documented as demo policy; future server quota buckets/reservations follow DB D09 (user + global budgets, row locks, expiry).
- **State thresholds:** full remaining → `available`; `exhausted` at 0; `approaching` when consumed/reserved and remaining ≤ `max(1, ceil(allowance * 0.2))`.

### Accounting semantics (demo policy, replaceable)

| Event | Quota effect |
| --- | --- |
| Idempotency replay / active-job dedupe | No new reserve/consume |
| Cache hit (no explicit refresh) | 0 units reserved/consumed (`quotaUnits: 0`, `quotaState: "none"`); allowed even when exhausted |
| Cache miss / bypass / invalidated / incompatible / unavailable | Reserve 1 unit atomically with job creation (`quotaState: "reserved"`); reject with typed `rate_limited` before any job write if remaining is 0 |
| Successful publication | Move 1 reserved → used in the same revision transaction (`quotaState: "consumed"`) |
| Validation/transient/publication failure, stale/archived/cache-unavailable failure, cancellation, retry-exhaustion | Release reservation (`quotaState: "released"`); no consumption |
| Retry | Atomic quota recheck + fresh reservation before re-queue; retry rejected with typed quota error if allowance exhausted |
| Publication transaction failure after staged writes | Transaction rollback reverts staged quota/cache/revision/entity writes; failure handler releases the still-held reservation |
| Demo reset | Recreate current actor-period bucket at configured allowance; demo-only, absent from API composition |

Typed rejection: `SymposiumError("rate_limited", message, {fieldErrors: {quota: ["simulated_quota_exhausted"]}})`, detectable via `isSimulatedQuotaExhaustedError`. It creates no job, revision, cache entry or idempotency record.

---

## 4. Simulated cache architecture

- **Storage:** IndexedDB v6 additive `generationCache` store (primary key `workspaceId:userId:cacheKey`, indexes `by-scope`, `by-scope-fixture`) holding safe metadata (`cacheKey`, workspace, requestedBy, entityType, operation, schemaVersion, policyVersion, fixtureVersion, fixtureKey, displayTitle, hitCount, lastHitAt, timestamps) and validated template document (Stage 1 + Stage 2 + fixture source definitions + simulated provenance). Raw cache content never leaves the adapter except through normal validated publication; jobs/learning projections expose only `cacheStatus`.
- **Statuses:** `miss`, `hit`, `bypass`, `invalidated`, `incompatible`, `unavailable` carried as additive optional `cacheStatus` on `GenerationJobDTO` and `data-job-cache-status`/badge UI. Existing v5 job records without the field remain valid.
- **Helpers:** `src/adapters/mock/indexeddb/generation-cache.ts` builds/validates records, reconstructs `SimulatedResearchFixture`, validates via approved Zod/source/spoiler rules, and tracks hit metadata.
- **Lifecycle:** hit jobs skip `retrieving`/`generating` (`queued → validating → publishing → succeeded`); miss/bypass paths keep the full lifecycle. Validation failure/corruption is classified `unavailable`; schema/policy/fixture mismatch is `incompatible`; both are treated as misses, fresh validated fixtures are generated and the cache entry is repaired atomically on publication. `refresh` always bypasses cache reads and writes the fresh result under the current identity.

### Cache identity and invalidation

Canonical identity hashed by `buildSimulatedCacheKey` (schema `1`, policy `fe06-r1.1`, fixture policy version, workspace, requesting actor, entity type/operation, fixture key, fixture generator version, language default `default`, and relevant inputs):
- **Observation:** conservative `NFKC + trim + lowercase + whitespace-collapse` title; entity id/summary are not inputs (allows reuse for a new entity with identical normalized topic).
- **Connection:** ordered array of `{memberObservationId, normalizedTitle, memberVersion}` in canonical membership order. Membership order changes, membership replacement, or member version edits change the key.
- Cache records are workspace + actor scoped (no cross-actor/cross-workspace reuse); a record with mismatched scope/metadata is `incompatible`.
- Missing entry with a prior job for the same target using a different cache key → `invalidated`. Old entries remain for their old inputs but cannot become current after change.
- The demo hash is a deterministic non-cryptographic 128-bit FNV-style combination of canonical JSON; documented for replacement by production cryptographic hashing.

### Cache-hit publication and quota interaction

- Cache hit validates the cached document again at validating and inside the publication transaction; it then allocates fresh revision-local source UUIDs, remaps every content/source reference, re-validates, and publishes a **new immutable revision** for the target with `provenance.cacheStatus = "hit"`, fresh revision-local sources, locked Stage 2 and zero copied reveal records. `hitCount/lastHitAt` update in the same transaction.
- **Quota policy:** master-plan flow places the cache-hit branch before quota reservation; therefore cache hits are **free** of simulated quota and succeed with exhausted allowance, while explicit regeneration (`refresh`) and all miss paths consume quota. Concurrency: cache hit vs miss final allowance is serialized by IndexedDB readwrite transactions; concurrent hit publications increment `hitCount` exactly once each; failed/cancelled/archived/stale hit publications roll back cache metadata and publish nothing.

---

## 5. UI integration and visual preservation

- `GenerationPanel` adds a compact glass quota strip: “Simulated demo quota” badge, remaining/allowance, approaching/exhausted states, used/reserved counts, UTC reset time, explicit statement that no real AI credits/provider balances/money are used, and demo-only “Reset simulated quota (demo)” recovery control. Quota exhaustion shows accessible status text; fresh generation/regeneration/retry are blocked at repository + UI, while Generate remains available for a possible cache hit.
- Cache status badge (`Cache hit · reused validated result`, `Cache miss`, `Cache bypassed · regeneration`, `Cache invalidated · inputs changed`, `Cached result incompatible/unavailable · fresh generation`) and skipped-phase lifecycle copy; success text clarifies cached revision has fresh sources/locked Stage 2.
- Create & generate: entity creation and generation are separate idempotent mutations; a quota rejection after entity creation closes the drawer and opens the new workspace as a safe draft (no duplicate entity, no job/revision) where quota status and recovery are shown.
- Workspaces resolve active revision from the loaded entity pointer (null means no active revision) rather than a stale learning cache fallback, so membership/input changes correctly return the panel to Generate and trigger cache invalidation status.
- Obsidian (`#000000`/`#FFFFFF`), Pearl (`#FFFFFF`/`#000000`), Sand, glass/editorial styling, motion/reduced-motion, mobile wrapping, keyboard/focus and hydration determinism preserved. New captures: `docs/screenshots/fe-06-r1/{quota-approaching,quota-exhausted,cache-hit-exhausted-quota}.png`; FE-06 theme screenshots refreshed with the quota strip.

---

## 6. Concurrency and spoiler guarantees

- Quota reservation/settlement/release, job creation/update, revision/source publication, cache write/touch and entity pointer updates are transactional over overlapping IndexedDB stores; concurrent final-allowance requests from two tabs/repositories produce one job/revision and one typed rejection with `used ≤ allowance`.
- Freshness guards remain: archived entities, stale Observation versions, Connection membership/member-version changes and cancellation prevent publication from both miss and cache-hit paths; cache hit publication still validates source mapping and content inside the transaction.
- Locked cached Stage 2 and post-reveal source metadata remain absent from job DTOs/records, progress UI, quota info, rendered HTML, hidden DOM, real TanStack Query cache, Playground search, Connection member/related previews, locked sources and revision summaries (Scenario O + unit tests). Reveal records remain per actor/workspace/entity/revision and never transfer on cache reuse. Raw simulated IndexedDB remains explicitly a demo boundary, not production authorization; no production debug global is introduced (`__SYMPOSIUM_DEMO__` remains demo-composition-only).

---

## 7. FE-05 verification corrections

1. **Scenario F (query cache):** replaced conditional `__SYMPOSIUM_QUERY_CLIENT__` logging with approved instrumentation lookup (`__SYMPOSIUM_DEMO__.queryCache()` first, dev-only client fallback for non-production), requiring a non-empty real entry list. Missing/empty instrumentation throws a BLOCKED assertion (verification cannot pass). Verified run inspected **12 real TanStack Query entries** and found no private/locked canaries.
2. **Scenario D (historical preservation):** before membership mutation, Scenario D now uses supported FE-06 Connection generation → reveal → regeneration on `lightMusic` and asserts **nonempty** fixture categories: **2 historical revisions, 2 ordered membership snapshots, 4 revision-specific source links (plus manual source link), 1 reveal record, 1 personal research entry**, and a non-null active revision. After the raw membership mutation/reload it asserts exact JSON preservation of all revisions (including stages/snapshots), all source links, reveal records and research entries; active revision is cleared, status `draft`, version increments and member order changes. Corrected suite result: **21/21 groups PASS**.

---

## 8. IndexedDB migration verification

- Schema version `DEMO_DB_VERSION = 6`; `migrateDemoDatabase` adds `generationQuota` and `generationCache` only when absent; all prior migration blocks unchanged.
- Automated test opens a **populated v5 database** containing observations, layouts, research, revisions, reveals, sources, source links, attachments, idempotency and generationJobs records, upgrades via `DemoDatabase` to v6, and asserts every legacy record is byte-identical/equal, v6 stores/indexes exist, and new quota API works while the preserved job record is untouched. Existing v4→v5 behavior remains intact.

---

## 9. Automated test evidence

- New tests (24 total):
  - `src/domain/quota.test.ts` — 5 (UTC period/reset, state classification, strict DTO, typed error, safe cacheStatus/job DTO).
  - `src/adapters/mock/indexeddb/generation-cache.test.ts` — 4 (normalized input identity, Connection order/member-version identity, scope/policy/schema validation, malformed payload + hit metadata).
  - `src/adapters/mock/indexeddb/mock-generation-quota-cache.test.ts` — 14 (quota lifecycle/states, reload persistence/reset/period rollover, actor/workspace scoping, idempotent accounting, concurrent final allowance, failure/cancel/retry accounting, miss/hit free quota + fresh sources/locked reveal, exhausted cache hit vs miss rejection, corrupt/incompatible cache repair, observation/connection invalidation, regeneration bypass, cached Stage 2 canary isolation, duplicate/failed/race cache publication, cross-actor/workspace cache rejection).
  - `src/adapters/mock/indexeddb/indexeddb-storage.test.ts` — +1 populated v5→v6 migration test.
- Full `npm test`: **52 test files passed + 1 skipped (53 total); 313 tests passed + 1 skipped (314 total)**. Skipped file: gated PostgreSQL integration suite (environment unavailable on System 1; deferred). All 289 previously passing tests remain passing with no weakened assertions.

---

## 10. Browser verification evidence

All runs on the actual production build (`npx next build` / `next start -p 3100`), disposable browser profiles, zero console/page/hydration errors.

### FE-06-R1 Scenarios K–P (`npm run verify:fe06-r1`) — 6/6 PASS

| Scenario | Actual result |
| --- | --- |
| K — Quota lifecycle | Passed: synthetic allowance 2 configured/persisted; generate Music (miss) → persisted allowance 2/used 1/reserved 0, UI approaching; generate Evolution → exhaust used 2/remaining 0 UI exhausted; Signal generate rejected typed quota error with no job/revision/cache write; existing Music Stage 1, personal research and Stage 2 reveal remain accessible while exhausted; reload preserves exhausted persisted bucket/allowance/personal research; demo reset restores allowance 2/used 0 |
| L — Concurrent quota enforcement | Passed: allowance 1 persisted/reset; two tabs simultaneously generated Signal Processing and Wave Phenomena; exactly one succeeded with one job and one revision, the other received typed quota rejection; persisted quota `allowance 1/used 1/reserved 0`, one workspace usage entry, loser has zero jobs/revisions, cap not exceeded |
| M — Cache miss and cache hit | Passed: first Light (cache miss) ran retrieving/generating phases, consumed 1/1 allowance, persisted cache entry `obs:light` (policy `fe06-r1.1`, hitCount 0); revealed rev1; second `"  LIGHT  "` Create & generate got cache hit while allowance exhausted, skipped retrieving/generating (`queued/validating/publishing/succeeded`), badge/text hit metadata, job `cacheStatus: hit`, quotaUnits 0/quotaState none, quota unchanged used 1, cache hitCount 1/lastHitAt set, new revision 1 for entity 2 with disjoint fresh source IDs, locked Stage 2 and zero copied reveals; third Create & generate cache-miss entity creation under exhausted quota safely produced one draft (version 1, no job/revision) and repeat click did not duplicate entity |
| N — Cache invalidation | Passed: Music generated miss/revealed? (rev1) then title changed to Wave Phenomena → regeneration produced fresh `obs:wave phenomena` revision 2 (bypass), old rev1/cache preserved; new Connection [Fourier Analysis, Signal Processing] miss → membership reorder [Signal Processing, Fourier Analysis] cleared active pointer → Generate reported `cacheStatus: "invalidated"`, badge “Cache invalidated”, revision 2 snapshot matches [Signal Processing, Fourier Analysis], old revision preserved, 2 cache identities for fixture, Stage 2 locked |
| O — Cached Stage 2 isolation | Passed: seeded unique Stage 2 canary + hidden post-reveal source title/meta/citation into cached document before cache-hit generation; raw persisted revision/cache contained canaries; before reveal canaries were absent from HTML, hidden/aria-hidden/display:none DOM, real TanStack Query cache, job records/DTOs, quota info, visible Stage 2 text, sources list, revision summaries, Playground search and Connection member/related previews; after exact-revision reveal Stage 2 canary and source title/meta appeared; reveal records scoped only to second entity (first entity zero) |
| P — Quota/cache recovery | Passed: validation failure released reservation (used 0/reserved 0, no cache/revision), retry attempt 2 succeeded once (used 1); publication failure on regeneration rolled back staged cache/quota/revision writes (used 1/reserved 0, rev1/cache document unchanged, reveal preserved), retry published rev2 once (used 2); held cancellation released reservation (used 2/reserved 0, reserved 1 before cancel, 2 revisions preserved, job quotaState released, no publish after release); held regeneration reloaded at `publishing` resumed same persisted job → succeeded once, used 3/reserved 0, revision 3 only, rev1/rev2/cache document exact, zero duplicate publication, personal research byte-identical |

### Full browser gate results

| Gate | Result |
| --- | --- |
| `verify:fe03b` | 22 checks PASS (one initial run hit a transient 15s wait timeout; immediate rerun and final run passed 22/22) |
| `verify:fe03c` | 14 checks PASS |
| `verify:fe03d` | 24 checks PASS |
| `verify:regression` | 18 checks PASS |
| `verify:fe04` | 20 checks PASS |
| `verify:fe04-r1` | 18 checks PASS |
| `verify:fe04-r2` | 8 groups PASS |
| `verify:fe05` | 21 groups PASS (corrected Scenario D/F) |
| `verify:fe06` | 16 groups PASS (original Scenarios A–J + 6 additional groups preserved) |
| `verify:fe06-r1` | 6 groups PASS (K–P) |
| **Total** | **167 passing browser checks/groups** |

`npm run lint`: 0 errors (23 pre-existing script warnings, unchanged baseline). `npm run typecheck`: exit 0. `npm run build`: production build 31 routes.

---

## 11. Shared-contract additions (C09)

Updated `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` C09 with:
- Simulated quota DTO/scope/period/synthetic allowance/accounting/rejection/recovery contract and explicit demo-policy labelling.
- Simulated cache identity, pure lookup/statuses, validation, hit lifecycle/publication semantics, freshness/invalidation, free-hit policy, privacy/spoiler and concurrency rules.
- Additive `GenerationJobDTO.cacheStatus`; internal `cacheKey`/quota fields documented.
- Extended future server requirements: DB D08/D09 durable cache/quota reservation/settlement, cryptographic canonical hashing, real provider/model/prompt provenance, server billing limits; no demo fixtures/globals in production.

---

## 12. Backend and future AI implications

- No backend/RLS/migration/HTTP changes; BE-05 independent and untouched; frontend remains on IndexedDB demo adapter.
- Future real provider implementation must implement `GenerationRepository` (including `getQuota`), durable job/worker lifecycle, server-side quota reservations/settlement with user/global locks, production cache (workspace/audience scoped, canonical cryptographic key, typed artifact links, no cross-user reuse), and preserve all spoiler/concurrency semantics. Demo allowance 5/UTC-day, free cache-hit policy, non-cryptographic local hash and client reset are explicitly demo decisions, not production billing/security policy.

---

## 13. Remaining limitations

- Simulated/local-only quotas and cache; no real provider credits, billing, money or production caching/worker; no provider quota management.
- Demo default allowance (5/UTC-day) and cache-hit-free accounting are synthetic decisions; server policy may define different limits/charge models.
- Cache key hash is deterministic non-cryptographic demo code; production requires cryptographic hashing/canonicalization.
- Raw IndexedDB/cache and demo instrumentation (`__SYMPOSIUM_DEMO__`) are not production security boundaries and are absent from API composition.
- Gated PostgreSQL integration test remains skipped/deferred on System 1.
- Node 22 execution not locally verified (unavailable runtime); CI configuration confirmed Node 22 and code uses standard Node 20+/browser APIs.
- Optional self-enrichment/string analysis/suggestions and private-preview consent remain legitimately deferred under C09; FE-07 not started.
- Browser performance checks remain machine-dependent (all passed on this machine; historical FE-03C/FE-03D/orbital thresholds unchanged).
