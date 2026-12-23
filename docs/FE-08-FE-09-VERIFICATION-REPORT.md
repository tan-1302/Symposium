# FE-08 + FE-09 Verification Report

Date: 2026-12-23 · Branch: `frontend-dev` · Starting baseline: `419eb40` · Implementation checkpoints: FE-08 `4760962`, FE-09 `4872303` · Independently reviewed closure baseline: `64de968570d8fcc223643f1f124c75df1c0e33aeeae8731cb8fc3608205f7791` · R1 corrective update applied on top of that baseline. The independent combined review's three populated-data retrieval defects are corrected and recorded in `FE-08-FE-09-R1-CORRECTIVE-REPORT.md`; this report reflects the final R1 verification run.

Environment: Windows, Node `v26.15.0`, npm `11.21.3` (GitHub CI on Node 22 remains a later integration gate). Verification used the production build served with the repository's established procedure:

```
npm run build
npm run start -- -p 3100
$env:SYMPOSIUM_URL="http://localhost:3100"
```

## 1. Final commands and actual outcomes

| Command | Result |
|---|---|
| `npm run lint` | Exit 0 — **0 errors, 25 warnings** (all pre-existing baseline warnings; new FE-08/FE-09/R1 files and scripts add none) |
| `npm run typecheck` | Exit 0 |
| `npm test` | **396 passed / 68 test files passed**, 1 gated PostgreSQL integration test skipped (69 files / 397 tests total). R1 adds 4 boundary tests in `fe08-fe09-r1-boundary.test.ts`. |
| `npm run build` | Exit 0 — Next.js 16.5.1 production build, 39 static-generation units |
| `npm run verify:fe08` | Exit 0 — **11 groups passed**, 0 console/page errors (includes R1 Scenario I) |
| `npm run verify:fe09` | Exit 0 — **13 groups passed**, 0 console/page errors (includes R1 Scenario G) |
| `node scripts/verify-fe04-r1.mjs` | Exit 0 — **18 browser checks passed** (one obsolete placeholder assertion updated; see §5) |
| `node scripts/verify-fe05.mjs` | Exit 0 — **21 groups passed** |
| `node scripts/verify-fe06.mjs` | Exit 0 — **16 groups passed** |
| `node scripts/verify-regression.mjs` | Exit 0 — **18 final regression checks passed** across Obsidian/Pearl/Sand |

No backend migration, RLS, server route/service or live database/provider connection was executed or modified. PostgreSQL shared-contract execution (System 2) and Node 22 GitHub CI remain outstanding integration gates and are not claimed as passed.

## 2. FE-08 browser verification (`scripts/verify-fe08.mjs`)

Passed groups:

1. **A1 — Empty state:** `/notes` renders "Research notebook", empty state and create entry with no fabricated notes.
2. **A2 — Rich text + persistence + attachments:** created note, edited title/tags, entered paragraph text with bold + safe link, exact inline LaTeX `E = mc^2`, heading, bullet list, exact block LaTeX `\frac{d}{dx}x^2 = 2x`, code block `return x  # exact`, table block; linked Observation "Fourier Analysis" and Connection "Decomposing periodic disturbance"; added a valid 1x1 PNG through the file chooser; saved; verified IndexedDB `RichDoc` contains exact values, no raw HTML, two entity link rows, two derived plain-text search fields, attachment metadata (ready, workspace A, creator A, bytes length) and byte-for-byte bytes. Reload re-verified title, LaTeX inputs, entities, ready attachment, browser-decodable preview and fetched blob bytes equal to the original PNG.
3. **A3 — Attachment rejection/removal:** `text/plain` upload rejected by existing attachment validation with alert and no new row; removal confirmation tombstoned and cleaned the attachment record and drained `attachmentCleanup` with no orphan.
4. **B — Search/filter/archive/restore:** created second note with `archive-me` tag; search `zeta` returned only main note; tag filter `signals` returned only main note; archived candidate through confirmation dialog; removed from Active, appeared under Archived, restored to Active, archived again via confirmation; persisted values verified.
5. **C — Collections:** created "Wave reading set" in Notes Collections tab; added Observation + Connection via safe metadata picker; saved ordered membership; verified IndexedDB `collectionMembers` ordinal order; reload re-opened collection, verified version 2, archived via confirmation, restored and verified status message.
6. **D — Backlinks + Stage 2 protection + copy:** verified linked note appears in Observation Fourier and Connection workspace backlinks; locked Light observation DOM absent of `STAGE2_CANARY`; note search for `STAGE2_CANARY` returned 0; revealed Fourier Stage 2; clicked "Copy revealed research to note"; new note persisted with title `Fourier Analysis — Stage 2 notes`, attribution ("Copied from revealed Stage 2 research", "Attribution: Fourier Analysis (Observation)"), exact revealed Fourier LaTeX, source link `example.org/synthetic/fourier-revealed`, tag `stage-2-copy`, and Fourier observation entity association; copy DOM still free of canary.
7. **E — Save failure / navigation guard / draft recovery:** injected next-write failure, edited title, attempted save -> error banner "draft is preserved", input retained draft, IndexedDB unchanged; clicked sidebar link -> custom leave dialog ("Stay" kept page, then "Leave without saving" navigated); reopening note showed recovered draft banner with draft title while server title unchanged; "Keep editing" + autosave persisted draft successfully.
8. **F — Two-tab conflict:** tab 1 saved title; tab 2 edited and attempted stale save -> conflict panel displayed latest saved version and retained tab 2 draft; IndexedDB remained tab 1 title; "Reload latest" recovered; second conflict resolved via "Save as new note" creating exactly one new note with draft while original stayed unchanged.
9. **G — Read recovery / isolation / cache:** injected read failure then changed status filter -> error panel "Notes could not be loaded"; Retry recovered; positive control verified populated workspace A notes cache entry contains real items and title; switched to Rowan via playground demo controls (which clears query cache) and navigated to `/notes` (SPA/full load), saw empty state, no A titles in DOM, no note cards; cache had a successful workspace B notes query entry with `items: []`, no populated workspace A entry (remaining A entries are non-success pending placeholders with `data: null` from initial hydration), no A titles in cache; direct `/notes/<mainId>` in workspace B returned safe "This note could not be opened" without title; switched back to Avery and note visible again.
10. **H — Visual/a11y/motion:** captured Obsidian, Pearl, Sand screenshots; verified theme dataset; 390px editor layout has no horizontal overflow, title and Save visible; create dialog receives focus and closes with Escape; keyboard Tab moves focus; reduced-motion fresh context created and opened a note with no errors.
11. **I — R1 boundaries:** seeded 101 active + 1 archived notes; verified bounded 50 → 100 → 101 load-more with unique canonical hrefs and end state; reload returned to bounded 50; search found the oldest `Boundary note 000` beyond the first page and opened it; tag catalog included tags from the 101st/102nd records; archived lifecycle view found the archived note; seeded 115 observations, verified picker `Load more entities` increased options without duplicate UUIDs, workspace-wide search found and selected `Boundary observation 000` beyond the first graph page, persisted the canonical `noteEntities` link, surfaced the note backlink and kept the selection checked after reload; workspace B showed no cross-workspace note/entity result and direct entity URL returned safe not-found.

Screenshots committed: `docs/screenshots/fe-08/fe08-01-notes-empty.png`, `fe08-02-editor-rich.png`, `fe08-03-collections.png`, `fe08-04-conflict.png`, `fe08-05-obsidian.png`, `fe08-06-pearl.png`, `fe08-07-sand.png`, `fe08-08-mobile.png`.

## 3. FE-09 browser verification (`scripts/verify-fe09.mjs`)

Passed groups:

1. **A1 — Empty state:** `/checklist` renders "Research tracking", empty state and New checklist entry.
2. **A2 — Create/progress/due/links:** created checklist, verified empty detail (`No items yet`, `0%`); created 3 items with description, priority/status, local-timezone due dates (future and past) and entity links; verified progress `0 of 1`, `0 of 2`, `0 of 3`; verified IndexedDB status/priority/sortOrder/completedAt=`null`, dueAt exactly equal to JS local->UTC conversion ending in `Z`, entity link rows, table labels (High/Low priority, In progress, Overdue) and safe linked entity title.
3. **A3 — Completion/undo/reopen:** toggled item complete -> progress `1 of 3` / `33%`, checkbox `aria-checked=true`, persisted `status=done`, non-null `completedAt`, version 2; clicked Undo -> `0 of 3`, status todo, `completedAt=null`, version 3; reopened/re-completed -> progress consistent.
4. **A4 — Edit/reorder/reload:** edited item 2 title, status done, priority high and added Wave Phenomena link -> progress `2 of 3` / `67%`, persisted values; moved item 3 up with accessible button -> persisted sortOrder order and checklist version 2; reloaded page -> visible order, progress and item count stable.
5. **A5 — Filters:** done status filter returns two done items; priority high returns two; overdue returns only past-due item; next 7 days returns future-due item; search `practice` returns edited item; Clear filters restores all three.
6. **A6 — Removal/reopen/reload:** removed item 3 via confirmation -> excluded from active progress (`2 of 2`, `100%`); archived row preserved with entity link row; reopened item 2 -> `1 of 2`, `50%`; reload confirmed two items and 50%.
7. **A7 — Header edit:** checklist title/description saved; IndexedDB title updated and version 3.
8. **B — Create error + idempotent retry:** injected write failure; Add task showed simulated save failure alert, retained form title, persisted no new item; retry created exactly one item and progress `1 of 3`.
9. **C — Two-tab stale conflicts:** tab 2 opened edit form; tab 1 completed same item; tab 2 saved stale edit -> "modified elsewhere" alert, stale title retained in form, IndexedDB title/status preserved; Reload latest exited edit and showed fresh state. Then tab 1 saved checklist header (version bump); tab 2 stale Move down -> "changed elsewhere" alert, persisted order unchanged; Reload latest recovered.
10. **D — Backlinks + archive lifecycle:** Observation Fourier backlink showed "Re-read convolution notes" and checklist title; Observation Wave backlink showed "Write three practice problems"; links navigated to detail. Detail archive dialog preview showed `3 items`, `2 complete`, `2 linked entities`; archived -> list showed Active empty, Archived card; archived detail read-only with disabled checkbox and no Add task; restored. List card archive preview showed `3 items` and `2 entity links`; archive then Restore from list worked.
11. **E — Isolation/cache/read recovery:** positive control confirmed populated workspace A checklist list cache with real items and title; switch to Rowan (playground) -> `/checklist` empty state, 0 cards, no A title in DOM; successful workspace B checklist cache entry with `items: []`; no populated A cache entries; direct `/checklist/<id>` in B returned safe "This checklist could not be opened" without title; switched back to Avery, injected read failure, client-navigated to `/checklist`, saw "Checklists could not be loaded", Retry loaded the checklist.
12. **F — Visual/a11y/motion:** captured Obsidian/Pearl/Sand list and detail screenshots; 390px detail had no horizontal overflow with progress visible; create dialog focus + Escape; Space toggled focused item checkbox and reversed it; reduced-motion fresh context progress bar transition computed <= 0.01s.
13. **G — R1 boundaries:** seeded 101 active + 1 archived checklists; verified bounded 50 → 100 → 101 active pagination with unique ids and end state, bounded reload, and archived lifecycle group directly reachable; the linked task in the oldest checklist (`Boundary checklist 000`) appeared in the Fourier entity workspace, opened the exact checklist/item, survived reload, while the archived task was excluded and an unrelated wave task appeared only for its own entity; seeded 115 observations, selected `Boundary observation 000` beyond the first graph page via picker search to create a task, verified the persisted canonical link, reloaded and confirmed the edit-form selection, and surfaced the task backlink from the target entity; workspace B isolation and direct URL denial passed.

Screenshots committed: `docs/screenshots/fe-09/fe09-01-checklist-empty.png`, `fe09-02-checklist-detail-empty.png`, `fe09-03-items.png`, `fe09-04-progress.png`, `fe09-05-archive-preview.png`, `fe09-06-archived-list.png`, `fe09-07-obsidian.png`, `fe09-08-pearl.png`, `fe09-09-sand.png`, `fe09-10-detail-obsidian.png`, `fe09-11-mobile.png`.

## 4. Automated test coverage added

- `src/adapters/mock/indexeddb/mock-notes-repository.test.ts` (4 tests): rich content/LaTeX/tags/entities across reopen; derived plain-text search/tags/entity filter; archive idempotency/restore; stale version/idempotency replay/conflict/dangling association/cross-workspace entity; workspace isolation.
- `src/adapters/mock/indexeddb/mock-collection-repository.test.ts` (2 tests): ordered membership, safe metadata, idempotency, activity events, archive/restore, workspace isolation, foreign members rejected.
- `src/adapters/mock/indexeddb/mock-checklist-repository.test.ts` (4 tests): progress derivation, completedAt, reopen, no-op version stability; reorder + stale/invalid permutation; duplicate create idempotency/repeated archive/archived-parent restrictions/restore; workspace isolation and foreign entities.
- `src/adapters/mock/indexeddb/mock-workspace-attachments.test.ts` (4 tests): ticket upload/finalize/read/list/persistence across reopen with bytes; creator scope and cross-workspace parent denial; invalid size/signature rejection and failed-intent cleanup; removed/expired intents never become ready and cleanup purges metadata.
- `src/adapters/mock/indexeddb/fe08-fe09-migration.test.ts` (1 test): populated v8 -> v9 preservation of every store, attachment bytes preserved, pending generation job resumes and publishes through `MockGenerationRepository` to `succeeded` with revision id, new v9 repositories work.
- `src/features/notes/notes-model.test.ts` (3 tests): Stage 2 copy conversion with attribution/exact inline+block LaTeX/code/safe source link, structured entity references, tag normalization and local draft round-trip.
- `src/features/checklist/checklist-model.test.ts` (4 tests): progress including empty/archived; local<->UTC due date round-trip; filter semantics/overdue; deterministic reorder helpers/validation.
- `src/adapters/mock/indexeddb/fe08-fe09-r1-boundary.test.ts` (4 tests): 101-note bounded offset pages/dedupe/search/tag/entity backlinks/reopen/isolation; 101-checklist pages and indexed backlinks beyond the old prefix with archived/unrelated/workspace isolation; service fallback across 101 checklists with error propagation; 115-observation graph paging and workspace-wide search retrieval/isolation.

Existing tests updated only for the additive schema version: three migration/storage suites expect final version 9 instead of 8 and still pass (including pending generation recovery tests).

## 5. Affected regressions and evidence notes

- **FE-04-R1** passed 18 checks, including the Notes & activity section navigation/focus check. Its one historical assertion that required literal "Notes and activity are not implemented in FE-04" was updated to assert the FE-08 "Notes and tasks" section and its "Linked notes"/"Linked checklist tasks" subsections; hash navigation, focus and scrolling assertions were unchanged. This is the only pre-existing assertion modified.
- **FE-05** passed all 21 groups (connection workspace, membership/history, attachment concurrency, Stage 2 spoilers, drafts, navigation, mobile/themes/reduced motion).
- **FE-06** passed all 16 groups (generation/reveal/revision flows, spoiler canaries, concurrency, failure/retry, isolation, reload, themes/mobile/keyboard/reduced motion), confirming the additive shared-editor changes did not regress research workspaces.
- **verify-regression** passed 18 checks across all three themes (navigation reaches `/notes` "Research notebook" and `/checklist` "Research tracking", no console/hydration errors, entity management, home/intro).
- **FE-03B/C/D, FE-04/FE-04-R2, FE-06-R1/R2, FE-07/FE-07-R1** were not rerun: no graph layout, graph interaction, layout persistence, performance threshold, generation engine or historical FE-04/FE-06 milestone logic was changed. The single shared navigation paths and FE-07 graph integration were covered by unit tests (`npm test`), `verify-regression`, FE-05 and FE-06. No performance threshold was lowered or performance claim re-measured.
- Known verification-harness nuance: `verify-fe08`/`verify-fe09` use auto-save-safe save helpers because the Notes editor autosaves after 1.2s; buttons were never force-clicked and no click was forced through `force: true`.

## 6. Defects found and fixed during verification

- **R1 independent-review defects (`64de968`):** (A) first-page-only Notes (50) and Checklist (100) lists, tag catalog from the first 100 notes, and Collections first-100 retrieval — corrected with bounded offset infinite pages, canonical UUID dedupe, load-more/loading/retry/end states and paged tag catalog; (B) entity picker limited to the first 100-node graph page and local-array search — corrected with bounded cursor pages plus existing workspace-wide safe entity search merged by canonical UUID; (C) entity workspace checklist backlinks sliced from the first 50 of a 100-checklist page and swallowed detail errors, and note backlinks capped at 100 — corrected with an additive optional indexed `listItemBacklinks` (mock `checklistItemEntities.by-entity`) and an error-propagating bounded paged service fallback, plus continued note backlinks. Boundary fixtures: 101 notes, 101 checklists, linked task beyond the old boundary, and 115 eligible entities. Full root causes, contract notes and evidence: `FE-08-FE-09-R1-CORRECTIVE-REPORT.md`.
- `MockAttachmentService.upload` initially awaited `Blob.arrayBuffer()` inside an IndexedDB read-write transaction; browser upload verification exposed an auto-commit race that left the intent pending. Bytes are now read before opening the transaction; browser byte-integrity checks pass.
- Prerender checks rejected `crypto.randomUUID()` in `useRef` initializers on statically prerendered pages; client keys are now generated lazily in event handlers. Dynamic detail routes also set `instant = false` like existing entity pages.
- Lint cleanup removed unused imports/locals in the new verification scripts; final lint has 0 errors and only the 25 pre-existing warnings.

## 7. Remaining limitations / gates

- Independent acceptance for FE-08 and FE-09 is pending re-review after the R1 corrections; this report does not claim independent acceptance.
- PostgreSQL shared-contract execution on System 2 and Node 22 GitHub CI are outstanding integration gates.
- Future HTTP adapter must bind the shared workspace ports, idempotency operations and BE-05/R1 attachment semantics; no live backend was connected. BE-05/R1 has no entity-scoped checklist backlink RPC; non-indexed adapters use the documented bounded paged fallback (smallest future additive RPC proposal is in the R1 corrective report).
- Existing `knowledge.search` is bounded to 20 active results and requires at least two characters; archived entities remain reachable via paginated graph browsing, and no search contract was widened.
- No push or merge performed; changes remain local on `frontend-dev`.
