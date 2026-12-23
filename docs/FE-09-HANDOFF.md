# FE-09 — Checklist: Handoff

Branch: `frontend-dev` · Starting baseline: `419eb40` · Implementation checkpoint commit: `4872303` · Status: implementation and targeted verification complete; independent acceptance pending. No push or merge.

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
- Tests/verification: `src/adapters/mock/indexeddb/mock-checklist-repository.test.ts`, `src/features/checklist/checklist-model.test.ts`, `src/adapters/mock/indexeddb/fe08-fe09-migration.test.ts`, `scripts/verify-fe09.mjs`.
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
| `npm test` | 392 passed / 67 files; 1 gated PostgreSQL test skipped (393 tests / 68 files) |
| `npm run build` | Passed production build, 39 routes |
| `npm run verify:fe09` | 12 groups passed, 0 console/page errors |
| `npm run verify:fe04-r1` | 18 checks passed |
| `npm run verify:fe05` | 21 groups passed |
| `npm run verify:regression` | 18 checks passed across all themes |

FE-09 browser groups: empty state; checklist + 3 items with derived progress, priorities/status/overdue labels, entity links and local->UTC due dates; complete/undo/reopen/re-complete; edit + reorder persistence across reload; all filters; removal progress 100% + link preservation + reopen 50% across reload; header edit; create failure + idempotent retry; two-tab item edit and reorder conflict protection; workspace backlinks + archive previews + detail/list archive/restore; isolation/cache/read recovery; themes, 390px layout, keyboard and reduced motion.

## 7. Known limitations and integration gates

- Mock adapter implements the accepted BE-05 Checklist contracts; HTTP adapter wiring is reserved for the later integration milestone.
- Checklist groups are lifecycle groups; no BE-05 group entity exists, and none was invented.
- Browser verification exercises persistence through IndexedDB; no live PostgreSQL connection or backend migration change was made.
- PostgreSQL shared-contract execution on System 2, Node 22 GitHub CI, independent acceptance and owner-authorized push/merge remain outstanding.
