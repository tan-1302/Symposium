# FE-08 + FE-09 R2 Corrective Report

Date: 2026-12-23 · Branch: `frontend-dev` · Starting commit: `3a06904a9b02ac582a4c163c8545b150ae46249bc89277cefd22787a0c533369` · Accepted baseline: `419eb40`

Scope: resolve the two remaining P2 defects from the R1 independent review (`R1-01` pagination inconsistency under concurrent mutations, `R1-02` backlink fallback traversal consistency), audit and correct the same class of weakness in every directly related FE-08/FE-09/R1 pagination consumer, and complete adversarial verification. Defect B (entity association picker) was accepted and remains unchanged.

## 1. Underlying root cause

All affected consumers used **offset pagination over a mutable ordered dataset** (`ORDER BY updated_at DESC, id` in BE-05 and mock repositories) with only UUID deduplication during merge. Offset positions are not stable when rows are inserted, removed, restored, archived or reordered by an `updated_at` bump:

- Removing/archiving a loaded record shifts unloaded rows back into an already-skipped position while leaving a stale archived row in previously loaded pages.
- Editing/creating/restoring a record moves it ahead of the current offset; a record can be skipped or duplicated.
- Intersecting/tag/search datasets change membership without a stable position.
- The backlink fallback walked checklist summaries and details using offsets; updating an unseen checklist moved it ahead of the traversal offset, so it could be skipped and the fallback returned a false empty result. Item/association mutations are not always reflected in the parent checklist ordering key, so list validation alone is insufficient for backlinks.

UUID deduplication only removes duplicate output; it cannot restore a skipped row or prove the dataset is unchanged.

## 2. Chosen consistency architecture

### 2.1 List pagination — snapshot-validated bounded continuation

Implemented in `src/application/services/list-consistency.ts` and `src/features/workspace/queries/use-consistent-infinite-list.ts`, using the existing BE-05/E2 list contracts unchanged:

1. Page 1 captures a canonical fingerprint of the ordered head page (`limit = pageSize`, full summary items) plus `total`.
2. Every continuation fetch requests the offset page, then re-reads the ordered head page and verifies:
   - head page content/total fingerprint equals page 1's snapshot;
   - continuation page total equals snapshot total;
   - no overlap with head IDs and no duplicate IDs;
   - page is full unless it reaches the end (`offset + items.length === total`), preventing short-page silent gaps.
3. Any mismatch throws `ListConsistencyError` (`code: "conflict"`); the unverified page is never merged and never reported complete.
4. The infinite hook performs at most **one bounded automatic restart per user continuation**: resets the query to page 1 from a fresh snapshot and resumes the requested continuation once. Persistent/changing conflicts surface an explicit recoverable state (`isConflict`) with a Reload action; retries cannot loop unbounded.
5. Pages are still bounded (notes/checklists/collections/note-backlinks 50/page, tag catalog 100/page), deduplicated by canonical UUID and merged without raising limits.

Why this detects mutations using current contracts: BE-05/R1 and mock mutations bump `updated_at` (and version/status) on notes, checklists and collections; ordering is `updated_at desc, id`. Under these data invariants every create/update/archive/restore/ordering change either changes `total` for the active/filtered view or moves the mutated summary into the ordered head page, changing the head fingerprint. A stable head+total therefore validates that a continuation belongs to the same ordered snapshot. This is an optimistic head/total consistency guarantee, not a database MVCC snapshot.

Applied to every directly related consumer:

| Consumer | Correction |
|---|---|
| Notes active/archived/all, search and tag/lifecycle filters | `useNotesInfiniteList` now uses the shared snapshot-validated infinite hook |
| Checklist active/archived lists | `useChecklistsList` uses the shared hook with per-section conflict/reload states and accurate totals |
| Collections list | `useCollectionsList` uses the shared hook |
| Note backlinks (entity-filtered `listNotes`) | `useEntityNotes` uses the shared hook; backlink list keeps loaded notes on page errors and exposes conflict reload |
| Tag catalog | `traverseConsistentList` walks bounded 100-note pages with head/total validation and bounded retry; conflict surfaces a tag-options retry state |
| Entity association picker continuation | Accepted FE-07 read-committed graph keyset pagination and R1 workspace-wide search retained unchanged |
| Cross-tab synchronization | `BroadcastChannel` (`workspace-mutation-sync.ts`) broadcasts committed note/checklist/collection mutations scoped by workspace + actor; other tabs reset list/backlink-list queries to a fresh snapshot and refresh checklist-task backlinks. Open note/checklist detail queries are intentionally **not** invalidated cross-tab so existing two-tab optimistic-concurrency conflict UX keeps its draft/conflict guarantees. |

### 2.2 Backlink fallback — stable two-pass snapshot

`collectPagedChecklistBacklinks` in `workspace-service.ts` (used only when the adapter lacks the optional indexed `listItemBacklinks`) now:

1. Traverses every checklist page with `traverseConsistentList` head/total validation.
2. Performs two complete passes; each pass records list snapshot plus a canonical fingerprint of every checklist detail (header + active items + entity associations).
3. Accepts results only when both passes agree on the ordering snapshot/total **and** every checklist detail fingerprint. This catches header/order changes, association additions/removals, item archive/restore, and unseen/seen checklist edits even when parent checklist ordering does not change.
4. On mismatch restarts the pass pair up to a fixed bound (2 pairs). Persistent instability throws `ListConsistencyError` (`conflict`) instead of returning a false empty/partial result. Repository errors propagate immediately.

The indexed mock path (`checklistItemEntities.by-entity` index) remains the primary retrieval and is deep-equal to the converged fallback on controlled datasets, including 1,001 checklists.

## 3. Original reproductions and corrections

- **R1-01 Notes/Checklist offset skip:** 101 records loaded (50 notes / 100 checklist page boundary), archive a loaded record from another tab, continue loading. Before: valid record 050 skipped, archived record remained, end state falsely claimed completion. After: cross-tab broadcast resets the list to a fresh snapshot (100/99 records); the previously skipped record 050 is reachable; archived record disappears from active and appears in archived view; end state reports the exact loaded total. When mutation arrives without a broadcast during an outstanding page request, snapshot validation rejects the page, auto-restarts once and resumes to the exact persisted total (99), or surfaces an explicit conflict/reload state when instability persists.
- **R1-02 Backlink fallback skip:** while traversal is underway, edit an unseen checklist so it moves ahead of the current offset. Before: fallback skipped it and returned empty while indexed retrieval returned the task. After: traversal detects snapshot change, restarts, converges to the updated checklist, and returns the linked task with the updated title; result equals the indexed lookup.

## 4. Concurrent-mutation verification coverage

Automated `src/adapters/mock/indexeddb/fe08-fe09-r2-consistency.test.ts` (32 tests) covers deterministic mutation timing through real IndexedDB repositories:

- Note continuation rejection for: archive loaded, archive unloaded, restore archived, create, edit unseen (ordering), change tags, tag-filter membership change, search-filter membership change, all-status ordering change.
- Note mutation during an outstanding page request (deferred gate), restart/convergence to the full persisted set, continuous-mutation bounded failure (`ListConsistencyError`, bounded call count).
- Checklist continuation rejection for: archive loaded, archive unloaded, restore, create, edit unseen, all-status archive, item-count summary change on a head checklist; restart/convergence after archive.
- Collection continuation rejection and convergence after archive.
- Tag catalog traversal under mutation (no partial catalog; new tag present after retry).
- Entity-filtered note backlinks under mutation.
- Fallback backlinks: 101-checklist indexed vs fallback equality; update unseen checklist; update previously scanned checklist; add association (no false empty); remove association; archive checklist; archive item; repository error propagation (not swallowed); continuous mutation bounded failure; indexed vs fallback equality across **1,001 checklists**.
- Existing R1 boundary tests (101 notes/checklists, 115 entities, reload/isolation) remain unchanged and passing.

Browser regression (production server):

- **FE-08 Scenario J (R2):** two tabs share 101 notes. Tab B archives loaded note 100 → tab A auto-resets via broadcast; continuing reaches all 100 unique records including record 050 (the old skip victim) and excludes 100. A held outstanding page request is then mutated directly in IndexedDB without broadcast (archive 090); release triggers snapshot conflict, bounded auto-restart/resume to accurate 99 unique records including 050/000. Tab B restores 100 → tab A shows 100 notes incl. 100; tab B creates a note → tab A reaches 101 unique notes with accurate end state; archived view shows 090. No console/page errors.
- **FE-09 Scenario H (R2):** mirrors the same cross-tab archive, outstanding held-page mutation, restore and create flows for 101 checklists; active pagination resets/conflicts/restarts to 99 then 100 then 101 unique checklists, includes 050/000, excludes 090 from active, accurate totals/end states and archived grouping.
- Existing FE-08 Scenario F (two-tab stale note save conflict) and FE-09 Scenario C (two-tab item edit/reorder conflicts) continue to pass; detail queries are deliberately not reset by cross-tab list sync.

## 5. Consistency semantics and limitations

- **Guaranteed:** a continuation page is accepted only if a re-read of the ordered head page and total matches the page-1 snapshot; rejected pages are never merged or reported complete; bounded auto-recovery produces a coherent fresh snapshot; persistent concurrent mutation produces an explicit conflict state; fallback results are a stable two-pass snapshot or a conflict error.
- **Not guaranteed:** a globally consistent database snapshot independent of the repository's ordering/mutation contract. The guarantee depends on list ordering being `updatedAt desc, id` with mutations bumping `updatedAt`/version/status. If an adapter changes ordering or mutates list-relevant fields without changing the head page or total, the head check could miss it.
- **Checklist item mutations** do not bump parent checklist ordering/version in BE-05; they cannot move a checklist row across a page boundary. Summary count changes on head checklists are detected; item-derived summary freshness for non-head loaded rows relies on cross-tab broadcast/reload for that summary field, while backlink fallback detects link changes through its two-pass detail fingerprints.
- **Cross-tab sync** is same-origin `BroadcastChannel` and scoped to matching workspace/actor; it is complementary to server-side validation, not a replacement.
- **Detail pages** intentionally retain optimistic version conflict behavior instead of live cross-tab overwrite/invalidation.
- No records can be silently skipped within the validated snapshot model; a mutation that prevents a trustworthy snapshot produces an explicit recoverable error rather than false completion or false empty.

## 6. Shared contract / PostgreSQL compatibility

- No BE-05/R1 migration, RLS policy, backend service, BE-06 work or IndexedDB schema version was changed. No new RPC or backend contract was required for the chosen head/total validation strategy.
- BE-05/R1 contracts already expose bounded `limit ≤ 100` + `offset` for notes/checklists/collections and entity-filtered notes, ordered by `updated_at DESC, id`. SQL inspection confirms `update`/`archive`/`restore`/collection-member mutations set `updated_at = pg_catalog.now()` and bump version (`20261219090000_be05_notes_and_activity.sql`, `20261219090100_be05_checklists_and_collections.sql`).
- The mock and future PostgreSQL/HTTP adapters share the same application-level validation because it sits above the repository `list` contract in `list-consistency.ts` and the workspace service. The optional indexed `listItemBacklinks` port remains additive/source-compatible; PostgreSQL adapters without it use the stable two-pass fallback.
- **Exact limitation:** BE-05/R1 has no immutable dataset revision/snapshot token and no entity-scoped checklist backlink RPC. The implementation therefore uses optimistic head+total snapshot validation and two-pass detail convergence over existing contracts rather than a server MVCC snapshot. If an immutable list revision becomes available, it can be added as an optional additive contract to strengthen validation without changing UI semantics; modifying accepted migrations/RLS/backend services requires owner approval and was not done.
- **Required System 2 / PostgreSQL verification (not executable on System 1; not claimed passed):**
  1. Run the gated `src/tests/integration/postgres-contracts.test.ts` suite against PostgreSQL with its environment configured, plus Node 22 GitHub CI.
  2. Execute `workspace_api.list_notes`, `list_checklists`, `list_collections` with `limit ≤ 100` and increasing `offset` over 101+ rows; confirm `updated_at DESC, id` ordering, totals and entity/tag/status filters.
  3. For note/checklist/collection update, archive and restore, confirm `updated_at`/version change so head/total validation detects boundary movement; run a Postgres-backed list traversal with a mutation between pages and confirm restart/conflict behavior.
  4. Exercise the workspace-service backlink fallback with `PostgresChecklistRepository` against >100 checklists (unseen update, previously scanned update, association add/remove, item/checklist archive, repository error) and compare with a BE-06 indexed operation if one becomes available; otherwise keep the bounded two-pass fallback.
  5. Confirm no BE-06 conflict with the additive optional `listItemBacklinks` port and no migration/RLS drift.

## 7. Actual final verification results

Environment: Windows, Node v26.15.0, npm 11.21.3; production server via `npm run start -- -p 3100`, `SYMPOSIUM_URL=http://localhost:3100`. Screenshots regenerated by browser suites were restored to tracked versions.

| Command | Result |
|---|---|
| `npm run lint` | Exit 0 — 0 errors, 25 pre-existing warnings (no new warnings) |
| `npm run typecheck` | Exit 0 |
| `npm test` | Exit 0 — **428 passed tests / 69 passed files**, 1 gated PostgreSQL test skipped (70 files / 429 tests); R2 adds 32 consistency tests |
| `npm run build` | Exit 0 — Next.js 16.5.1 production build, 39 static-generation units |
| `npm run verify:fe08` | Exit 0 — **12 groups passed**, 0 console/page errors (adds Scenario J R2 concurrency) |
| `npm run verify:fe09` | Exit 0 — **14 groups passed**, 0 console/page errors (adds Scenario H R2 concurrency) |
| `node scripts/verify-fe04-r1.mjs` | Exit 0 — 18 browser checks passed |
| `node scripts/verify-fe05.mjs` | Exit 0 — 21 groups passed |
| `node scripts/verify-fe06.mjs` | Exit 0 — 16 groups passed |
| `node scripts/verify-regression.mjs` | Exit 0 — 18 checks passed across Obsidian/Pearl/Sand |

## 8. Additional related defects corrected

- Collections list and note backlinks had the same offset-under-mutation weakness; both migrated to the shared validated pagination hook.
- Tag catalog traversal and entity-filtered note backlinks had the same first-page/offset traversal risk; tag catalog now uses snapshot-validated bounded traversal with retry/error state, note backlinks use validated infinite pages with conflict/reload UX.
- Backlink fallback previously only validated list order; it now validates full checklist detail/item-link stability across two passes so association edits during traversal cannot be silently missed.
- Continuation failures previously replaced the entire list with the general error panel; Notes, Checklists, Collections and note backlinks now retain loaded records and show continuation-specific retry/conflict-reload states. Tag option failure shows a retry state instead of silently dropping options.
- Cross-tab list synchronization is now explicit and workspace/actor-scoped while preserving optimistic-conflict behavior on open detail editors.
- Added a deterministic demo-only workspace list-read hold seam (`holdNextListRead`/`releaseListRead`) used only for outstanding-request verification; production behavior is unaffected.

## 9. Remaining integration gates

- Targeted independent re-acceptance of FE-08/FE-09 R2.
- PostgreSQL shared-contract execution on System 2 and Node 22 GitHub CI (see §6 itemized verification).
- Owner approval would be required before any future migration/RLS/RPC addition; none was made here.
- No push, merge, force-push, FE-10 or FE-11 work performed.
