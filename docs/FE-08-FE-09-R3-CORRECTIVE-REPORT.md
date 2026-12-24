# FE-08 + FE-09 R3 Corrective Report

Date: 2026-12-23 · Branch: `frontend-dev` · Starting commit: `4e0b7d55b2aac364884154485c21f865f6acbc7bc2bb57833ab3c88e22425747` · Accepted baseline: `419eb40`

Scope: structurally replace the insufficient first-page-fingerprint/total-count pagination check with an authoritative dataset revision mechanism, make indexed checklist backlink retrieval a single consistent read-only transaction, and complete deterministic adversarial verification and contract documentation. The accepted R1 entity association picker and the verified R2 two-pass fallback traversal are preserved.

## 1. Why the previous approach failed

R2 validated continuations by re-reading the ordered head page and comparing a canonical head fingerprint plus `total` to page 1. The independent R2 review demonstrated that later-page archive and restore mutations can leave **both** the head page and total count unchanged:

- Row 075 (active → archived) with an increased mutation timestamp still below the head timestamps.
- Row 125 (archived → active) with an increased mutation timestamp still below the head timestamps.
- Head page and total remained identical, so R2 accepted the stale continuation, retained archived 075, omitted active 125, and falsely reported completion.

Head fingerprints, total counts, maximum timestamps, UUID dedupe and BroadcastChannel cannot prove dataset consistency. A workspace-dataset-scoped revision that is bumped atomically with every relevant mutation and read in the same snapshot as list pages is required.

## 2. Authoritative consistency mechanism

### 2.1 Dataset revisions

Implemented per `(workspaceId, dataset)` for datasets `notes`, `checklists`, `collections`.

- **Storage (mock):** existing generic `meta` key-value store, key `dataset-revision:<workspaceId>:<dataset>`, value `{ kind: "dataset-revision", workspaceId, dataset, revision, updatedAt }`. No IndexedDB schema-version migration was required (schema remains v9).
- **Atomic mutation bump:** every relevant mock readwrite transaction includes the `meta` store and calls `bumpDatasetRevision(...)` inside that same transaction as the data writes. IndexedDB commits or aborts the data and revision together; a failed/stale/idempotent-no-op mutation does not bump.
- **Atomic page read:** mock `list` methods open one read-only transaction spanning the dataset stores, association stores and `meta`, read the revision, records, items and links within that single snapshot, and return `{ items, total, revision }`. A concurrent mutation is either visible together with its incremented revision or not visible at all.
- **DTO extension:** `noteListSchema`, `checklistListSchema` and `collectionListSchema` accept an additive optional `revision` (`datasetRevisionSchema = nonnegative int`). Mock repositories always return it. Legacy BE-05 responses may omit it for single-page compatibility.
- **Continuation validation:** `list-consistency.ts` captures page 1's authoritative revision and total; every continuation page must return the exact same revision and total, unique IDs and valid page length. Any mismatch throws `ListConsistencyError` (`conflict`); the page is never merged and completion is never reported.
- **Legacy missing revision:** a single complete page (`total <= items.length`) may be shown; a multi-page result without revisions throws `ListConsistencyUnavailableError` (`unsupported`) explaining that the additive dataset revision contract is required. No heuristic fallback is used.
- **Bounded recovery:** the infinite hook performs at most one automatic restart per user continuation, resetting to page 1 from a fresh revision and resuming pages up to the previously loaded page depth plus the requested continuation. Persistent mutation surfaces the explicit conflict/reload state. Continuous mutation cannot loop unbounded.
- The previous head-page fingerprint, total-only validation, and extra head re-read on every continuation were removed from `list-consistency.ts`; the shared traversal helper and tag catalog use the same revision check.

Applied to Notes (active/archived/all/search/tag/entity backlinks), Checklists (active/archived), Collections, tag catalog and entity-filtered note backlinks. The accepted entity picker keeps FE-07 graph keyset pagination plus workspace-wide search. Cross-tab `BroadcastChannel` list resets remain as a complementary refresh; correctness no longer depends on them.

### 2.2 Atomic mutation coverage

| Dataset | Mutations bumping revision inside the data transaction |
|---|---|
| `notes` | `create`, `update`, `archive` (including tag, entity-link, text and status changes) |
| `checklists` | `create`, `update`, `archive`, `createItem`, `updateItem`, `archiveItem`, `reorder` (item/association/summary changes included) |
| `collections` | `create`, `update`, `setMembers`, `archive` |

Idempotent replays and stale-version/validation failures return/reject without mutating data or revision. Idempotency records and activity events remain in the same transactions. Revision keys are workspace-scoped; a workspace B mutation never changes workspace A's revision. All relevant fields (title, tags, associations, status, items, members, ordering) are covered because they live in these transactions.

### 2.3 Atomic indexed checklist backlinks

`MockChecklistRepository.listItemBacklinks` now opens **one read-only IndexedDB transaction** spanning `checklistItemEntities`, `checklistItems` and `checklists`:

1. Reads the `checklistItemEntities.by-entity` index for `[workspaceId, entityType, entityId]`.
2. For each linked item within the same snapshot: reads the item, rejects archived items, reads its `by-item` association rows, and verifies the requested canonical entity is actually present in the returned item's entity array.
3. Reads the parent checklist, verifies workspace ownership, and returns the backlink only when lifecycle and membership match.
4. IndexedDB serializes overlapping read-only/read-write transactions, so a concurrent association removal/addition/archive either commits before the read (fresh result) or waits until after it (complete earlier snapshot). A returned task with empty/missing requested membership is impossible; a valid earlier snapshot includes the requested entity consistently.

The verified R2 two-pass checklist backlink fallback in `WorkspaceService` is preserved and now also consumes revision-validated pages; it remains bounded (2 pass pairs) with full detail fingerprint equality and immediate repository-error propagation.

## 3. Original defect reproductions and corrections

### 3.1 Pagination (R2-01)

Deterministic fixture: 201 persisted records (200 active indices `0..200` excluding 125, plus archived 125), timestamps `index * 1s`; head page indices `200..151`. Pages 1–3 were loaded (150 records, including 075); then:

- Archive 075 with updatedAt `75.5s` (strictly increased from `75s`, below head minimum `151s`).
- Restore 125 with updatedAt `125.5s` (strictly increased from `125s`, below head minimum `151s`, greater than `75.5s`).

Asserted pre/post mutation: head items `(id, updatedAt, version, status)` identical, total active 200 unchanged, mutation timestamps monotonic and below head; revision changed `0 → 2`. The stale union of loaded pages plus raw page 4 retains 075 and omits 125 (the exact R2 failure). The new continuation check rejects with `ListConsistencyError`; restart converges to the persisted 200 active records containing 125 and excluding 075. Implemented for **both Notes and Checklists** in automated tests and browser Scenarios K (FE-08) and I (FE-09).

### 3.2 Indexed backlinks (R2-02)

Deterministic test seam (`afterBacklinkIndexRead`) starts a mutation immediately after the association index read inside the active read-only transaction:

- Removal of Fourier (replacing with Wave) during lookup: returned entry is the consistent pre-removal snapshot with `item.entities === [Fourier]` (never empty); fresh lookups return Fourier empty and Wave with `[Wave]`.
- Association addition during lookup: returned pre-add snapshot is empty; fresh lookup returns the item with `[Fourier]`.
- Item archive during lookup: returned pre-archive snapshot has active item with `[Fourier]`; fresh lookup excludes it.
- Exact membership with two entities returns canonical sorted entities for both lookups; indexed and two-pass fallback are deep-equal; workspace B always returns empty.

## 4. Verification summary

Environment: Windows, Node v26.15.0, npm 11.21.3; production server `npm run start -- -p 3100`, `SYMPOSIUM_URL=http://localhost:3100`. Screenshots regenerated during browser runs were restored to tracked versions.

| Command | Result |
|---|---|
| `npm run lint` | Exit 0 — 0 errors, 25 pre-existing warnings (no new warnings) |
| `npm run typecheck` | Exit 0 |
| `npm test` | Exit 0 — **436 passed tests / 70 passed files**, 1 gated PostgreSQL test skipped (71 files / 437 tests) |
| `npm run build` | Exit 0 — production build, 39 static-generation units |
| `npm run verify:fe08` | Exit 0 — **13 groups passed**, 0 console/page errors (adds Scenario K R3) |
| `npm run verify:fe09` | Exit 0 — **15 groups passed**, 0 console/page errors (adds Scenario I R3) |
| `node scripts/verify-fe04-r1.mjs` | Exit 0 — 18 browser checks passed |
| `node scripts/verify-fe05.mjs` | Exit 0 — 21 groups passed |
| `node scripts/verify-fe06.mjs` | Exit 0 — 16 groups passed |
| `node scripts/verify-regression.mjs` | Exit 0 — 18 checks passed across Obsidian/Pearl/Sand |

New `fe08-fe09-r3-authoritative-consistency.test.ts` (8 tests) covers atomic revision increments for every notes/checklists/collections mutation, idempotent/stale no-bump, workspace isolation, exact 201-note and 201-checklist R2-01 reproductions including unchanged head/total and below-head increasing timestamps, filtered-list invalidation on out-of-filter mutation with workspace isolation, deterministic indexed-backlink removal/addition/archive interleavings, exact membership, indexed/fallback equivalence and cross-workspace isolation. Existing R1 (4 tests) and R2 (32 tests) suites remain passing, including 1,001-checklist indexed/fallback parity, continuous-mutation bounds and R2 browser Scenarios J/H.

## 5. Required shared-contract extension for PostgreSQL

The mock/frontend implementation is authoritative for the demo adapter. Existing BE-05/R1 PostgreSQL list RPCs return only `{items,total}` and have no dataset revision; a reliable PostgreSQL implementation cannot be built from the existing contract and no heuristic fallback is provided. **No migration, RLS or backend file was modified. Owner approval is required before System 2 implements the following additive extension.**

1. **Table (new migration, additive):** `workspace_dataset_revisions(workspace_id uuid not null references workspaces(id) on delete cascade, dataset text not null check (dataset in ('notes','checklists','collections')), revision bigint not null default 0 check (revision >= 0), updated_at timestamptz not null default now(), primary key (workspace_id, dataset))`. Enable RLS with no direct client policies/privileges; access only through `workspace_api` security-definer RPCs following BE-05 conventions.
2. **Atomic mutation bump:** every mutating RPC (notes create/update/archive; checklist create/update/archive; checklist item create/update/archive/reorder; collection create/update/set-members/archive) executes an upsert `INSERT ... ON CONFLICT (workspace_id, dataset) DO UPDATE SET revision = workspace_dataset_revisions.revision + 1, updated_at = now() RETURNING revision` inside the same database transaction after authorization/validation and alongside data writes. The row lock serializes concurrent mutators; transaction rollback reverts data and revision together; idempotent replays and stale-version failures must not bump.
3. **List response DTO:** add `revision bigint` to `workspace_api.list_notes`, `list_checklists`, `list_collections` JSON responses (`{ items, total, revision }`; JSON number safe range or decimal string parsed by the adapter — contract currently models `revision` as a non-negative integer). The filtered list and revision must be read in the **same statement snapshot** as `items`/`total` (single SQL statement/CTE or REPEATABLE READ) so a page and its revision can never represent different states. Filters (`status`, `tag`, `q`, entity backlinks) return the same workspace-dataset revision.
4. **HTTP/PostgreSQL adapter mapping:** preserve `revision` from the RPC response through the existing `noteListSchema`/`checklistListSchema`/`collectionListSchema` (already optional for compatibility). Legacy responses without `revision` continue to work only for complete single pages; multi-page lists intentionally fail with `ListConsistencyUnavailableError` until the backend extension ships.
5. **Backlink operation:** the optional entity-scoped `listItemBacklinks` port can later be backed by a read-only RPC joining `checklist_item_entities`/`checklist_items`/`checklists` in one statement snapshot; until then the PostgreSQL adapter uses the preserved two-pass fallback, which now requires revision-bearing list pages for multi-page traversal. Coordinate operation naming with BE-06.
6. **Required System 2 tests (not executable here; not claimed passed):** migration table/RLS/privilege checks; atomic increment on all covered mutations including item/reorder and collection members; rollback and idempotent replay do not bump; concurrent mutations serialize monotonic revisions; single statement list page+revision consistency under concurrent commit; 201-row later-page archive-075/restore-125 reproduction over Postgres; fallback traversal through `PostgresChecklistRepository` with >100 checklists and mutations between pages/items; indexed-vs-fallback parity across 1,001 checklists; Node 22 GitHub CI.

## 6. Limitations and integration gates

- Mock IndexedDB execution is authoritative and fully verified; PostgreSQL correctness depends on the backend extension above and is not claimed.
- Legacy adapters without `revision` cannot paginate beyond one complete page; they return an explicit unsupported state rather than an unreliable heuristic.
- Cross-tab list reset via BroadcastChannel remains complementary; revision validation works without it. Open note/checklist detail queries remain intentionally untouched cross-tab to preserve existing conflict/draft UX.
- Attachment protections, Stage 2 spoiler protection, query-cache scoping, actor/workspace isolation, rich-text/migration behavior and accepted entity picker behavior remain preserved and verified.
- No push, merge, force-push, BE-06 modification or FE-10/FE-11 work was performed.
