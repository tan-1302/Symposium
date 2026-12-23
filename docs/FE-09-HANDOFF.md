# FE-09 — Checklist: Handoff

Branch: `frontend-dev` · Starting baseline: `419eb40` · Implementation checkpoint commit: `4872303` · Reviewed closure baseline: `64de968` · R1 correction commit: `3a06904` · R2 correction commit: `4e0b7d5` · Status: implementation complete; R1 populated-boundary, R2 concurrent-mutation and R3 authoritative-revision/atomic-backlink corrections implemented and verified; independent re-acceptance pending. No push or merge.

## 1. Summary

FE-09 replaces the Checklist placeholder with a complete research-tracking checklist workspace. It reuses the shared BE-05 Checklist contracts, the mock adapter/idempotency infrastructure introduced with the FE-08 workspace data layer, safe entity metadata, the existing workspace shell/dialog/button/badge patterns, and session-scoped TanStack Query conventions.

Delivered capabilities:

- Checklist list at `/checklist`: create, active/archived groups, derived completion summary and progressbar per card, archive preview (items, completion, entity-link count), restore, loading/empty/error states.
- Checklist detail at `/checklist/[id]`: editable title/description, read-only archived state with restore, derived progress (including `0 of 0`), task creation, inline editing, complete/reopen checkbox, explicit Undo, accessible Move up/down reordering, per-item removal with confirmation, and archive/restore with item/link preview.
- Task metadata: title, description, status (`todo`/`in_progress`/`done`), priority (`low`/`normal`/`high`), due date/time in the browser's local timezone converted to UTC ISO for storage, completion timestamp managed from persisted state, optional ordered entity associations.
- Filters: status, priority, due date (`all`/`overdue`/`today`/`next 7 days`/`none`) and text search over title/description. Overdue is indicated by accessible text/badge, not color alone.
- Knowledge associations through the shared `EntityPicker`; workspace backlinks in observation/connection workspaces show checklist title, item title/status/priority/due/archived-checklist state and link to checklist detail.
- Persistence and concurrency: optimistic `expectedVersion` checks for checklist and items, reorder permutation validation across all active items in a transaction, idempotent creates (`create:checklist`, `create:checklist-item`), stale-write conflict messages preserving edit drafts, Reload latest, disabled pending actions, and simulated read/write failure recovery.
- IndexedDB v9 additive stores shared with FE-08; no separate migration or duplicate source of truth for completion. Progress is always derived from persisted items.

## 2. Responsible files

- Shared data layer (introduced in FE-08 checkpoint `4760962` for the combined workspace service/migration): `src/adapters/mock/indexeddb/mock-checklist-repository.ts`, `schema.ts`, `workspace-service.ts`, `application-runtime.ts`, query cache integration.
- FE-09 feature: `src/features/checklist/checklist-model.ts` (+ test), `queries/checklist-queries.ts`, `components/checklist-screen.tsx`, `components/checklist-detail.tsx`.
- Routes: `src/app/(workstation)/checklist/page.tsx`, `src/app/(workstation)/checklist/[id]/page.tsx`.
- Tests/verification: `src/adapters/mock/indexeddb/mock-checklist-repository.test.ts`, `src/adapters/mock/indexeddb/fe08-fe09-r1-boundary.test.ts` (101-checklist pagination, indexed/service-fallback backlinks, 115-entity search boundaries), `src/features/checklist/checklist-model.test.ts`, `src/adapters/mock/indexeddb/fe08-fe09-migration.test.ts`, `scripts/verify-fe09.mjs` (Scenario G R1 boundary assertions).
- Screenshots: `docs/screenshots/fe-09/fe09-01` … `fe09-11`.

## 3. Architecture and contract decisions

- **Repository parity:** `MockChecklistRepository` follows BE-05/R1 SQL behavior. Checklist create is idempotent (`create:checklist`); item create is idempotent (`create:checklist-item`); archived checklists reject item create/update/archive and reorder with a validation error; item create appends `max(sortOrder) + 1`; item mutations do not bump the parent checklist version (matching BE-05); reorder requires `expectedVersion` equal to the checklist version and `itemIds` to be an exact permutation of active items, bumping checklist and active item versions; item no-op updates return the current item/version; completion sets `completedAt` once and reopening clears it; archive/restore is versioned and archive is idempotent at the current version.
- **Derived progress:** No progress/completion summary is stored as a source of truth. Checklist list summaries compute `itemCount`/`doneCount` over non-archived items; detail/UI compute progress from the same active items (`done / total`, `0%` for empty). Archived checklist items are excluded from active progress while their row and entity-link records remain intact.
- **Due-date convention:** The `datetime-local` control is explicitly labelled local timezone; values are parsed as browser-local time and stored as UTC ISO strings (`toISOString()`), displayed with `Intl.DateTimeFormat` local date/time; clearing the field stores `null`. Tests assert conversion and local round-trip.
- **Ordering and stale protections:** UI move buttons compute the next active order and send full `itemIds` with the loaded checklist version. If the checklist version changed elsewhere, the mutation conflicts, no order is written, and the UI offers Reload latest. Item edit/toggle uses the loaded item version; stale writes conflict without overwriting and keep the edit draft.
- **Filters/grouping:** Checklist list groups are lifecycle groups (Active/Archived); item filters operate client-side over persisted, server-ordered items. BE-05 defines no separate checklist-group entity, so no parallel grouping model was added.
- **Associations/backlinks:** Item associations validate unique observations/connections in the same workspace inside the write transaction; `WorkspaceBacklinks` aggregates linked active items from authorized checklist reads for the entity workspace. No private note body or Stage 2 content enters checklist queries, caches or backlinks.
- **Query keys/cache:** `["workspace","checklists",workspace,user,status]` and `["workspace","checklist",workspace,user,id]`; invalidation covers list/detail/workspace checklist backlinks/activity. Session switch clears the query cache.

## 4. IndexedDB schema and migration

Shared additive v9 migration (documented in `FE-08-HANDOFF.md`): `checklists`, `checklistItems`, `checklistItemEntities` stores with workspace, checklist and entity indexes. No version change beyond 9 was introduced for FE-09. Populated v8 -> v9 migration verification (including pending generation job resume/publish and preservation of every v8 store) is in `fe08-fe09-migration.test.ts`.

## 5. Security and integrity evidence

- Workspace isolation: repository rejects cross-workspace get/update/archive/createItem/updateItem/archiveItem/reorder with not-found; browser switches to workspace B and sees the empty checklist list, no A checklist title in DOM or populated cache, a successful B query entry as positive control, and a safe not-found on direct `/checklist/<id>` navigation. No populated workspace A cache entries survive the switch (only non-success pending entries with `data: null` from hydration).
- Entity integrity: duplicate entity refs are rejected; missing or foreign-workspace entities are rejected; archived checklist items retain links; archived checklists preserve items/links and can be restored.
- Concurrency: two-tab browser scenario verifies stale item edit conflicts and keeps the draft; stale reorder after a checklist header version bump conflicts and leaves persisted order untouched; Reload latest recovers. Create failure + retry produces exactly one item via idempotency key.
- Failure recovery: `failNextWrite`/`failNextRead` demo seams verify create error retains form draft with no persisted item, retry succeeds once; checklist list read failure shows error with Retry and recovers.
- Keyboard/a11y: dialog receives focus and closes on Escape; Space toggles the focused completion checkbox; progressbar exposes min/max/now/text; overdue and status/priority are text labels not color-only. Reduced-motion disables the progress width transition (computed duration <= 0.01s).

## 6. Verification executed (actual outcomes)

| Command | Outcome |
|---|---|
| `npm run lint` | 0 errors, 25 pre-existing warnings (no new warnings) |
| `npm run typecheck` | Passed |
| `npm test` | 436 passed / 70 files passed; 1 gated PostgreSQL test skipped (437 tests / 71 files) |
| `npm run build` | Passed production build, 39 static-generation units |
| `npm run verify:fe09` | 15 groups passed, 0 console/page errors (includes Scenario G R1, Scenario H R2, Scenario I R3) |
| `node scripts/verify-fe04-r1.mjs` | 18 checks passed |
| `node scripts/verify-fe05.mjs` | 21 groups passed |
| `node scripts/verify-fe06.mjs` | 16 groups passed |
| `node scripts/verify-regression.mjs` | 18 checks passed across all themes |

FE-09 browser groups: empty state; checklist + 3 items with derived progress, priorities/status/overdue labels, entity links and local->UTC due dates; complete/undo/reopen/re-complete; edit + reorder persistence across reload; all filters; removal progress 100% + link preservation + reopen 50% across reload; header edit; create failure + idempotent retry; two-tab item edit and reorder conflict protection; workspace backlinks + archive previews + detail/list archive/restore; isolation/cache/read recovery; themes, 390px layout, keyboard and reduced motion; **R1 Scenario G** (101-checklist pagination/lifecycle grouping, backlinks beyond the old prefix with archived/unrelated exclusions, 115-entity picker task association across reload, isolation); **R2 Scenario H** (two-tab archive/restore/create, outstanding held-page mutation conflict + bounded auto-restart, accurate totals/dedupe/end state, archived grouping); **R3 Scenario I** (201 persisted checklists with later-page archive 075 + restore 125 below head timestamps, head/total unchanged; authoritative revision conflict, auto-restart to coherent 200-checklist snapshot including 125 and excluding 075).

## 6.1 R1 corrective update (populated boundary defects)

The independent combined review at `64de968` found first-page-only retrieval. Corrections and full evidence are in `FE-08-FE-09-R1-CORRECTIVE-REPORT.md`.

- Checklist list active/archived views now use bounded offset pagination (`useChecklistsList`, `limit: 50`) with canonical UUID dedupe, per-section load-more, loading/retry/end states and full-total headings. Reload remains bounded; all 101 records are reachable by ordinary interaction and archived records remain reachable in their lifecycle group.
- Entity-scoped checklist backlinks are no longer sliced from the first 50 of a 100-checklist page. `MockChecklistRepository.listItemBacklinks` uses the existing `checklistItemEntities.by-entity` index; `WorkspaceService.listEntityChecklistBacklinks` falls back to bounded paged list/detail retrieval on adapters without the optional method and propagates errors instead of showing a false empty state. Archived items are excluded; archived checklists and navigation to the exact item are preserved.
- The shared entity picker now paginates bounded graph pages and uses the existing workspace-wide safe search contract, so a checklist task can associate with an entity beyond the first graph page and the association survives reload. Query keys remain workspace/actor scoped.
- No BE-05 migration, RLS or backend service changed; no IndexedDB schema migration was added. Postgres shared-contract execution and Node 22 CI remain outstanding integration gates.

## 6.2 R2 corrective update (concurrent-mutation consistency)

Full architecture and evidence: `FE-08-FE-09-R2-CORRECTIVE-REPORT.md`.

- Checklist active/archived pages now use the shared snapshot-validated infinite hook: head/total fingerprint captured on page 1, re-verified on every continuation; mismatch never merges and performs at most one bounded auto-restart + continuation resume, otherwise shows a per-section conflict state with Reload.
- Backlink fallback (`WorkspaceService.listEntityChecklistBacklinks`) now uses two complete snapshot-validated passes and accepts only when list ordering/total and every checklist detail fingerprint (header + active items + entity links) agree. Unseen/previously-scanned checklist edits, association add/remove, item/checklist archive, and continuous mutation are covered; instability throws a recoverable `ListConsistencyError` instead of returning a false empty result, and repository errors propagate. Indexed mock lookup remains primary and matches fallback on 101 and 1,001 checklists.
- Cross-tab `BroadcastChannel` sync resets checklist list queries (and refreshes checklist-item backlinks) scoped to workspace/actor while leaving open checklist detail queries untouched so existing two-tab item-edit/reorder conflict UX and drafts keep working.
- 32 new automated consistency tests (notes/checklists/collections/tags/note-backlinks/fallback mutation matrix + outstanding request + continuous-mutation bounds + 1,001-checklist parity) and FE-09 Scenario H two-tab/held-request browser scenario pass; 428 automated tests, 14 FE-09 groups and affected regressions pass.
- No migration/RLS/backend contract change; PostgreSQL System 2 and Node 22 CI remain required gates with the exact checklist in the R2 report.

## 6.3 R3 corrective update (authoritative revisions and atomic backlink reads)

Full evidence and contract proposal: `FE-08-FE-09-R3-CORRECTIVE-REPORT.md`.

- **Revision-based pagination:** per-workspace `checklists` dataset revision in the existing `meta` store is bumped in the same readwrite IndexedDB transaction as create/update/archive/item create/update/archive/reorder (idempotent/stale failures do not bump; workspace-scoped). Mock checklist `list` reads revision + checklists + items in one read-only transaction and returns additive `revision`; continuations must match the page-1 revision and total. Removed head-fingerprint/total heuristic; legacy missing revision allows only complete single pages (multi-page throws explicit unsupported error). Hook auto-restart resets from fresh revision and resumes up to previous loaded depth + requested page, bounded once.
- **Atomic indexed backlinks:** `listItemBacklinks` now uses one read-only transaction across `checklistItemEntities`, `checklistItems`, `checklists`, checks lifecycle/workspace and verifies the requested entity appears in the item's association rows within the same snapshot. Deterministic removal/addition/archive interleavings return consistent earlier snapshots or post-commit results, never a linked task with empty/mismatched membership; indexed and preserved two-pass fallback remain deep-equal; workspace isolation holds.
- **Verification:** new R3 test file covers exact 201-checklist archive-075/restore-125 below-head-timestamp reproduction (head/total unchanged, revision 0→2, stale union retains 075/omits 125, continuation rejected, convergence 200 including 125/excluding 075), revision bump coverage, filter/workspace isolation, atomic backlink interleavings/membership/parity/isolation. FE-09 Scenario I browser covers the 201-checklist reproduction. Final: `npm test` 436 passed/70 files (1 skipped; 437 tests/71 files), lint 0 errors/25 baseline warnings, typecheck passed, build passed (39 units), `verify:fe09` 15 groups, `verify:fe08` 13 groups, FE-04-R1 18 checks, FE-05 21 groups, FE-06 16 groups, verify-regression 18 checks.
- **PostgreSQL limitation:** BE-05 checklist list RPC returns no revision; additive revision table/atomic mutation upsert/same-snapshot list response/optional indexed backlink RPC proposal is in the R3 report §5. No backend migration/RLS/service was changed; PostgreSQL and Node 22 CI remain required gates.

## 7. Known limitations and integration gates

- Mock adapter implements the accepted BE-05 Checklist contracts; HTTP adapter wiring is reserved for the later integration milestone.
- Checklist groups are lifecycle groups; no BE-05 group entity exists, and none was invented.
- Browser verification exercises persistence through IndexedDB; no live PostgreSQL connection or backend migration change was made.
- R1 limitations: BE-05/R1 has no entity-scoped checklist backlink RPC, so non-indexed adapters use the documented bounded paged fallback; the existing safe entity search is capped at 20 active results and requires two characters, while archived entities remain reachable via paginated browsing.
- R2 limitations: pagination consistency is an optimistic head+total snapshot guarantee under the existing `updatedAt desc, id` ordering and mutation timestamp/version contracts, not a database MVCC snapshot. Checklist item edits do not bump parent checklist ordering; fallback catches association changes via two-pass detail fingerprints, while list summary freshness relies on cross-tab reset/reload. Persistent concurrent mutation returns an explicit conflict state rather than a partial result.
- R3 state: mock/frontend use authoritative atomic revisions and atomic indexed backlink transactions. Legacy PostgreSQL list responses without `revision` support only complete single pages and explicitly reject multi-page pagination until the documented additive backend extension is approved/implemented and verified on System 2. No accepted migration/RLS/backend file was modified; cross-tab BroadcastChannel is complementary.
- PostgreSQL shared-contract execution on System 2, Node 22 GitHub CI, independent re-acceptance and owner-authorized push/merge remain outstanding.
