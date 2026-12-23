# FE-08 + FE-09 R1 Corrective Report

Date: 2026-12-23 · Branch: `frontend-dev` · Reviewed baseline: `64de968570d8fcc223643f1f124c75df1c0e33aeeae8731cb8fc3608205f7791`

Scope: correct only the three P2 populated-data retrieval defects identified by the independent combined FE-08/FE-09 acceptance review (`../Symposium-verification-evidence/fe08-fe09-independent/ACCEPTANCE-REVIEW.md`). No milestone restart, no backend/server migration change, no push, merge or FE-10 work.

## 1. Original reproductions

- **Defect A — Notes and Checklist lists:** 101 persisted notes produced only 50 visible cards; 101 persisted checklists produced only 100 visible cards. Neither screen had a continuation path. Tag filter options were derived from only the first 100 notes, and the Collections list requested only its first 100 records.
- **Defect B — Entity association picker:** 115 eligible persisted entities produced only 100 picker nodes. `Boundary observation 014` existed in IndexedDB but searching the picker's loaded array could not reach it, so it could not be associated with a note, checklist task or collection.
- **Defect C — Entity workspace backlinks:** a valid linked task in the oldest of 101 checklists opened directly but was missing from its entity workspace, which displayed "No checklist tasks are linked to this entity yet." The query sliced the first 50 checklists (from a first 100 checklist page) before resolving links and swallowed per-checklist detail errors. The note backlink query had the same first-100 completeness limit.

## 2. Root causes

- **A:** `NotesScreen` called `useNotesList({ limit: 50 })` and rendered only `notes.data.items`; `useChecklistsList` called `listChecklists({ status, limit: 100 })`; neither used `offset` or continuation. `useAllNoteTags` and `useCollectionsList` also used single first-page queries.
- **B:** `useWorkspaceEntityOptions` fetched one `getPlaygroundData({ limit: 100 })` graph page, and `EntityPicker` filtered only that loaded array. It never used the graph keyset cursor or the existing workspace-wide safe entity search contract.
- **C:** `useEntityChecklistItems` requested 100 checklist summaries, sliced `items.slice(0, 50)`, resolved only those details, and caught/ignored per-checklist errors. No entity-scoped backlink lookup used the existing `checklistItemEntities` `by-entity` index. `useEntityNotes` requested only `limit: 100`.

## 3. Implemented corrections

- **Bounded list pagination (A):**
  - Notes use TanStack `useInfiniteQuery` with validated offset pages (`limit: 50`, repository schema max 100), canonical UUID deduplication, explicit `Load more notes`, loading-more, retry and end-of-results states. Query keys include workspace, actor and search/tag/status filters so filter changes reset pages and session switches cannot mix caches.
  - The tag filter catalog is built from bounded pages (`limit: 100`) across all statuses instead of only the first 100 notes.
  - Checklist active and archived views use offset-page infinite queries (`limit: 50`), deduplicated by checklist UUID, with per-section continuation, retry, loading and end-of-results states and full totals in headings.
  - Collections use offset-page infinite queries (`limit: 50`) with continuation, retry and end states.
- **Entity picker completeness (B):**
  - `useWorkspaceEntityOptions` now consumes the established bounded graph keyset cursor (`getGraph`/`getPlaygroundData` with `GRAPH_PAGE_DEFAULT_LIMIT = 50`) through `useInfiniteQuery`, merges pages by canonical entity UUID (observation/connection), and exposes `Load more entities`, loading, retry and end states.
  - `EntityPicker` keeps local filtering of loaded pages but, for search terms of at least two characters, also calls the existing workspace-wide `knowledge.search` contract (`KNOWLEDGE_SEARCH_LIMIT = 20`, safe metadata only, active entities) and merges/deduplicates those results, so searching is not restricted to loaded graph pages. One-character input shows the contract's minimum-length hint. Selected chips resolve titles from search results as well as loaded pages.
  - Eligibility (all observation and connection kinds), canonical UUIDs, workspace/actor-scoped query keys and existing Notes/Checklist/Collection associations are preserved.
- **Complete backlinks (C):**
  - Added an additive optional `ChecklistRepository.listItemBacklinks?(entityRef, signal)` port method returning active linked items across all checklists. `MockChecklistRepository` implements it via the existing `checklistItemEntities` `by-entity` workspace index and verifies workspace ownership and active-item visibility; archived items are excluded while archived checklists remain visible.
  - `WorkspaceService.listEntityChecklistBacklinks` delegates to the indexed method when available and otherwise performs bounded paged retrieval over `list({ status: "all", limit: 100, offset })` and `getChecklist`, propagating errors instead of returning a false empty/partial list. Existing adapters remain source-compatible because the method is optional.
  - `useEntityChecklistItems` now calls the service operation. `useEntityNotes` uses bounded offset pages (`limit: 50`) with explicit continuation so note backlinks are not truncated at 100.

## 4. Boundary-case verification

- **Automated (`src/adapters/mock/indexeddb/fe08-fe09-r1-boundary.test.ts`, 4 tests):** 101 persisted notes paged 50/50/1 with 101 unique ids, search/tag/entity-filter discovery of the oldest note, offset-100 entity backlinks, workspace B isolation and reopen persistence; 101 persisted checklists paged 50/50/1 with indexed backlink to the oldest checklist, archived-item exclusion, unrelated-entity separation and workspace B empty backlinks; service fallback across all 101 checklists finds the oldest linked task and propagates a simulated transient error; 115 persisted boundary observations are excluded from the first 100-node graph page, all pages contain the canonical target once, workspace-wide search returns the target, and cross-workspace search/list isolation holds.
- **Browser FE-08 Scenario I:** 101 active notes + 1 archived note; 50 → 100 → 101 cards via `Load more notes`, unique hrefs, end state, reload returns to a bounded 50-card first page, search finds `Boundary note 000` beyond the first page, tag options include tags from the 101st/102nd records, archived lifecycle view finds the archived note, and opening the oldest note works. With 115 seeded observations, picker pagination increases options without duplicate ids, searching `Boundary observation 000` (outside the first graph page) finds and selects it, the association persists in `noteEntities`, appears as an entity backlink, and remains checked after reload; workspace B shows no cross-workspace note/entity result and direct entity URL is not found.
- **Browser FE-09 Scenario G:** 101 active checklists + 1 archived checklist; active pagination 50 → 100 → 101 with unique ids and end state, reload repeats bounded loading, archived group remains directly reachable. The linked task in the oldest checklist appears in the Fourier entity workspace, opens the correct checklist/item, survives reload, excludes the archived item, and an unrelated wave task appears only for its own entity. A checklist task created with the 115-entity picker search selects `Boundary observation 000`, persists the canonical link, remains checked after reload in the edit form, and is surfaced back from the target entity workspace. Workspace B checklist/entity isolation and direct URL denial passed.

## 5. Shared contract compatibility

- Existing BE-05 contracts already accept `limit ≤ 100` and non-negative `offset` for notes, checklists and collections (`workspace_api.list_notes`, `list_checklists`, `list_collections`), and `list_notes` already supports entity filtering. No migration or RLS change was required.
- Existing graph pagination (`getGraph` cursor/limit) and local safe knowledge search contracts were reused unchanged. No unrestricted fetch-all or raised hard cap was introduced.
- The mock IndexedDB `checklistItemEntities.by-entity` index already existed at schema v9; no IndexedDB schema migration was added.
- **Known Postgres contract limitation:** BE-05/R1 exposes no entity-scoped checklist-item backlink RPC. The service fallback works on the existing `list_checklists`/`get_checklist` contracts with bounded pages (N+1 details in the worst case). The smallest compatible future proposal, requiring owner approval, is an additive read-only `workspace_api` RPC that joins `checklist_item_entities` to active `checklist_items`/`checklists` by workspace and entity ref; it would not change the data model. No accepted migration, RLS policy or backend service was modified.

## 6. Actual final verification results

Environment: Windows, Node `v26.15.0`, npm `11.21.3`, production server `npm run start -- -p 3100` with `SYMPOSIUM_URL=http://localhost:3100`.

| Command | Result |
|---|---|
| `npm run lint` | Exit 0 — 0 errors, 25 pre-existing warnings |
| `npm run typecheck` | Exit 0 |
| `npm test` | Exit 0 — 396 passed tests / 68 passed files; 1 gated PostgreSQL test skipped (69 files / 397 tests) |
| `npm run build` | Exit 0 — production build, 39 static-generation units |
| `npm run verify:fe08` | Exit 0 — 11 groups passed, 0 console/page errors (includes Scenario I R1 boundaries) |
| `npm run verify:fe09` | Exit 0 — 13 groups passed, 0 console/page errors (includes Scenario G R1 boundaries) |
| `node scripts/verify-fe04-r1.mjs` | Exit 0 — 18 browser checks passed |
| `node scripts/verify-fe05.mjs` | Exit 0 — 21 groups passed |
| `node scripts/verify-fe06.mjs` | Exit 0 — 16 groups passed |
| `node scripts/verify-regression.mjs` | Exit 0 — 18 checks passed across Obsidian/Pearl/Sand |

Screenshots regenerated by the browser scripts were restored to the reviewed tracked versions; no temporary runner or screenshot diff was committed.

## 7. Remaining limitations

- `knowledge.search` remains bounded to 20 results and requires at least two characters by the existing contract; archived entities are discoverable through paginated browsing but excluded from search results (unchanged contract).
- Backlink retrieval on a future HTTP/PostgreSQL adapter is complete via the paged fallback but may require a dedicated indexed RPC for large workspaces; no incompatible parallel model was introduced.
- PostgreSQL shared-contract execution on System 2 and Node 22 GitHub CI remain subsequent integration gates, not claimed as passed.
- No independent acceptance yet; no push, merge or FE-10 work performed.
