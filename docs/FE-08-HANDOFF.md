# FE-08 — Notes: Handoff

Branch: `frontend-dev` · Starting baseline: `419eb40` (origin/main, PR #7 merge) · Implementation checkpoint commit: `4760962` · Reviewed closure baseline: `64de968` · R1 correction commit: `3a06904` · R2 correction commit: `4e0b7d5` · Status: implementation complete; R1 populated-boundary, R2 concurrent-mutation and R3 authoritative-revision/atomic-backlink corrections implemented and verified; independent re-acceptance pending. No push or merge.

## 1. Summary

FE-08 replaces the Notes placeholder with a complete local Notes workspace backed by shared application ports and the existing IndexedDB demo adapter. It reuses the accepted structured rich-text editor (`ResearchBlockEditor`/`InlineEditor` and `RichDoc`), the graph's safe entity metadata, the workspace shell and design tokens, and BE-05/R1 Notes, Collections and Attachment contracts. Checklist data-layer scaffolding needed by the shared workspace service and the additive v9 migration is included here; the Checklist interface, tests and browser verification are recorded separately in `FE-09-HANDOFF.md` (commit `4872303`).

Delivered capabilities:

- Notes list at `/notes` with search (derived persisted plain text), tag/status filters, tags, empty/filter-empty/loading/error states, and archive/restore with confirmation.
- Notes editor at `/notes/[id]` with title/tags, structured rich text, exact inline and block LaTeX, headings, paragraphs, lists, formatting, safe links, code blocks, tables, entity reference insertion, and image attachment blocks.
- Knowledge associations picker using safe graph metadata (no Stage 2 data) with canonical observation/connection UUIDs; backlinks shown in observation and connection workspaces ("Notes and tasks").
- Explicit "Copy revealed research to note" action on revealed Stage 2 content, creating an attributed note with source links, exact revealed LaTeX and an entity association. Locked Stage 2 content is never read or copied.
- Collections tab inside Notes using BE-05 entity collections: create/edit, ordered membership with safe metadata, archive/restore and conflict messages.
- Private note attachments using the BE-05/R1 lifecycle: upload intent with expiry and quotas, ticket upload, authoritative finalize validation (size, MIME signature, parent, state, expiry), failure marking, creator-scoped reads and tombstone removal with durable cleanup. Actual bytes persist across reload and feed revocable preview URLs.
- Debounced autosave and manual Save with visible status, timestamp and retry; conflict panel with `Reload latest` and `Save as new note`; local draft recovery keyed by workspace/user/note; `beforeunload` and in-app navigation guard; simulated write/read failure seams for recovery verification.
- Query keys scoped by workspace and user; session switch clears populated cache; cross-workspace direct URLs return safe not-found; attachments are creator-scoped.

## 2. Responsible files

- Domain/shared contracts: `src/domain/contracts.ts` (BE-05 idempotency operation union), `src/application/ports/workspace-repositories.ts` (optional `upload?`/`readBytes?` seams), `src/application/services/workspace-service.ts` (new adapter-neutral service), `src/application/runtime/application-runtime.ts`, `src/application/runtime/application-provider.test.tsx`.
- IndexedDB/mock adapters: `src/adapters/mock/indexeddb/schema.ts` (v9 additive migration), `mock-notes-repository.ts`, `mock-collection-repository.ts` (+ `MockActivityRepository`), `mock-checklist-repository.ts` (shared data layer), `mock-workspace-attachment-service.ts`, `mock-workspace-support.ts`, `attachments-mappers.ts`; `demo-runtime.ts`, `demo-application-provider.tsx`.
- Feature UI/state: `src/features/notes/**`, `src/features/workspace/**`, `src/features/research/components/research-block-editor.tsx` (widened structural image attachment prop + optional entity reference add control), `src/features/observations/components/observation-workspace.tsx`, `connection-workspace.tsx`, `workspace-sections.tsx`.
- Routes: `src/app/(workstation)/notes/page.tsx`, `src/app/(workstation)/notes/[id]/page.tsx`.
- Tests/verification: `mock-notes-repository.test.ts`, `mock-collection-repository.test.ts`, `mock-workspace-attachments.test.ts`, `fe08-fe09-migration.test.ts`, `fe08-fe09-r1-boundary.test.ts` (101-note, 101-checklist, 115-entity and backlink boundaries), `src/features/notes/notes-model.test.ts`, `scripts/verify-fe08.mjs` (Scenario I R1 boundary assertions), `scripts/verify-fe04-r1.mjs` (one obsolete placeholder assertion updated — see below).
- Screenshots: `docs/screenshots/fe-08/fe08-01` … `fe08-08`.

## 3. Architecture and contract decisions

- **Service boundary:** `WorkspaceService` wraps existing `NotesRepository`, `CollectionRepository`, `ActivityRepository`, `ChecklistRepository` and `AttachmentService` ports. No UI component touches IndexedDB directly; domain remains framework-free.
- **Rich text:** Notes persist `RichDoc` (`schemaVersion: 1`) only. No raw HTML, second editor or second content schema. Document conversion for Stage 2 copy produces validated TipTap nodes through existing `blocksToRichDoc`/`parseRichDoc`.
- **State/query scope:** TanStack Query keys include workspace and user. Query invalidation covers notes, note detail, backlinks, collections and activity. Unsaved note drafts live in `localStorage` under `symposium.notes.draft.v1:<workspace>:<user>:<noteId>` and never overwrite saved content without explicit resolution.
- **Mutations:** `create:note`, `create:collection` use the BE-05 idempotency scope and request-hash replay behavior. Note update/archive and collection update/membership/archive use optimistic `expectedVersion`; archive is idempotent at the current version, matching BE-05 SQL.
- **Notes lifecycle:** BE-05 DELETE archives. Restore calls versioned `update(status: "active")`. Tag normalization trims and de-duplicates case-insensitively while preserving first spelling. Search matches trimmed literal case-insensitive substrings across title, derived plain text and tags.
- **Collections:** Reused BE-05 observations/connections collections. Ordered membership stores ordinal, resolves safe kind/title/safeSummary/archived metadata only, and rejects duplicate/missing/cross-workspace entities. No note-collection table was invented.
- **Attachments:** The existing `attachments` IndexedDB store is widened additively for note/research parents (`entityRef` optional for FE-04 compatibility; `state` may be `deleting`; optional `storagePath`/`expiresAt`). Existing FE-04 `MockAttachmentRepository` behavior is unchanged and its tests pass. The new `MockAttachmentService` mirrors BE-05/R1: 15-minute intent expiry, workspace/actor quotas (500 active, 20 pending), creator-scoped access, parent existence re-check at finalize/read, size and byte-signature validation, removal tombstone, and a durable `attachmentCleanup` queue. A transaction-safe upload fix reads Blob bytes before opening the IndexedDB write transaction.
- **Stage 2 copy:** Only rendered inside revealed Stage 2 views. Attribution includes entity label/type, revision number, copy timestamp and attributed source list; inline/block LaTeX and code are copied exact; citations become safe http(s) links; image blocks become text placeholders rather than cross-parent attachment references. No automatic copy or AI call occurs.
- **Backlinks:** Observation/connection "Notes & activity" now renders linked notes and checklist tasks from contract queries. Safe note metadata (title, preview, tags, status) only; private note bodies are not indexed into entity endpoints. The single historical placeholder assertion in `scripts/verify-fe04-r1.mjs` was updated to assert the new section content; section navigation/focus assertions were retained.

## 4. IndexedDB schema and migration

`DEMO_DB_VERSION` is now **9** (was 8). The v9 upgrade is additive:

- New stores: `notes`, `noteEntities`, `checklists`, `checklistItems`, `checklistItemEntities`, `collections`, `collectionMembers`, `activityEvents`, `attachmentCleanup`.
- New indexes: workspace scoping, note/item links, workspace-entity lookups, collection membership, activity workspace/entity, cleanup workspace/attachment.
- No existing store is deleted or rewritten; no record is normalized or migrated. `fe07-migration.test.ts`, `fe07-r1-migration-recovery.test.ts` and `indexeddb-storage.test.ts` were updated from the old final version 8 to 9 and still pass.
- `fe08-fe09-migration.test.ts` builds a populated v8 database containing seed graph data, a pending generation job and ready attachment bytes, snapshots every v8 store, reopens at v9, asserts the new stores exist and all prior v8 records are equal, verifies attachment bytes, then resumes and advances the pending generation job through `MockGenerationRepository` to `succeeded` with a published revision id. It also exercises new v9 repositories against the migrated database.

## 5. Security and integrity evidence

- Workspace isolation: repository reads/writes reject records outside the actor's workspace; browser Scenario G switches from workspace A to B, confirms empty B list and no A titles in DOM, checks populated cache control before switch, then verifies no populated A cache entry survives (only non-success pending entries with `data: null` from initial hydration are allowed), verifies a successful B query entry, and confirms direct `/notes/<id>` returns safe not-found.
- Attachment creator scope: same-workspace and cross-workspace peers cannot list/read/finalize/remove another creator's attachment (unit test); cross-workspace parent upload intent is rejected.
- Stage 2 protection: locked observation canary is absent from workspace DOM, note search/results and copied content; only explicit reveal exposes copy; exact revealed content is copied with attribution.
- Integrity: attachment finalize rejects wrong size, wrong MIME signature, expired intent, failed/deleting states and missing parents; repeated finalize is idempotent; remove during upload cannot be resurrected; cleanup drains queue and removes metadata/bytes (unit tests); browser verifies persisted and fetched preview bytes equal uploaded PNG.
- Concurrency: two-tab browser test verifies stale save conflict does not overwrite newer title, draft stays in UI, `Reload latest` and `Save as new note` both work; simulated write failure preserves draft and local recovery restores it after explicit navigation.

## 6. Verification executed (actual outcomes)

| Command | Outcome |
|---|---|
| `npm run lint` | 0 errors, 25 pre-existing warnings (no new warnings) |
| `npm run typecheck` | Passed |
| `npm test` | 436 passed tests / 70 passed files; 1 gated PostgreSQL test skipped (71 files, 437 tests) — includes R1 boundary, R2 concurrency and R3 authoritative-revision tests |
| `npm run build` | Passed production build, 39 static-generation units |
| `npm run verify:fe08` | 13 groups passed, 0 console/page errors (includes Scenario I R1, Scenario J R2, Scenario K R3) |
| `node scripts/verify-fe04-r1.mjs` | 18 browser checks passed |
| `node scripts/verify-fe05.mjs` | 21 groups passed |
| `node scripts/verify-fe06.mjs` | 16 groups passed |
| `node scripts/verify-regression.mjs` | 18 checks passed across Obsidian/Pearl/Sand |

FE-08 browser groups: empty state; rich editor + exact LaTeX/code/table/link/entity/attachment bytes after reload; invalid MIME/removal cleanup; search/tags/status/archive/restore; collections lifecycle; backlinks + locked-canary protection + revealed copy; save failure/draft recovery/navigation guard; two-tab conflict resolution; read recovery + isolation/cache; themes/mobile/keyboard/reduced motion; **R1 Scenario I** (101-note paginated browsing/search/tag/archive discovery, bounded reload, 115-entity picker continuation/search association across reload, workspace isolation); **R2 Scenario J** (two-tab archive/restore/create, outstanding held-page mutation conflict + bounded auto-restart, accurate totals/dedupe/end state, archived lifecycle view); **R3 Scenario K** (201 persisted notes with later-page archive 075 + restore 125 below head timestamps, head/total unchanged; authoritative revision conflict, auto-restart to coherent 200-note snapshot including 125 and excluding 075).

## 6.1 R1 corrective update (populated boundary defects)

The independent combined review at `64de968` found incomplete first-page-only retrieval. Corrections and full evidence are in `FE-08-FE-09-R1-CORRECTIVE-REPORT.md`.

- Notes list now uses bounded offset pagination (`useNotesInfiniteList`, page size 50) with canonical UUID dedupe, load-more, loading/retry/end states and filter-reset query keys. The tag filter catalog pages all notes/statuses (`limit: 100` per request) instead of the first 100. Collections use bounded offset pagination (page size 50) with continuation.
- Entity picker now pages the bounded graph cursor contract (page size 50, deduped by canonical UUID) with load-more/error/end states and uses the existing workspace-wide safe `knowledge.search` contract for terms of at least two characters, so entities beyond the first graph page are searchable and selectable. One-character input shows the contract minimum-length hint; archived entities remain reachable via pagination.
- Checklist/note backlinks are corrected in the shared workspace service/queries (see FE-09 handoff and corrective report): entity-scoped checklist lookup uses the existing `checklistItemEntities.by-entity` index with an error-propagating bounded paged fallback, and note backlinks use bounded continuation.
- No BE-05 migration, RLS or backend service changed; no IndexedDB schema migration was added. Postgres shared-contract execution and Node 22 CI remain outstanding integration gates.

## 6.2 R2 corrective update (concurrent-mutation consistency)

The R1 independent review found offset pagination still skipped/kept stale records when the ordered dataset mutated between pages, and the checklist backlink fallback could skip a moved checklist. Full architecture and evidence are in `FE-08-FE-09-R2-CORRECTIVE-REPORT.md`.

- Shared list consistency layer (`src/application/services/list-consistency.ts`, `use-consistent-infinite-list.ts`): page 1 captures canonical head-page + total fingerprint; every continuation re-reads the ordered head page and only accepts the page when snapshot, total, uniqueness and page length validate. Mismatch never merges; hook performs at most one bounded auto-restart + continuation resume, otherwise surfaces explicit conflict with Reload action.
- Applied to Notes (active/archived/all/search/tag), collections, entity-filtered note backlinks, and tag catalog traversal (bounded retry + retry state). Checklists use the same hook (see FE-09 handoff). Entity picker retains accepted FE-07 keyset/search behavior.
- Cross-tab `BroadcastChannel` notifications (`workspace-mutation-sync.ts`) are scoped by workspace/actor and reset list/backlink-list queries to fresh snapshots; open note/checklist detail queries are intentionally not reset so two-tab version-conflict UX and drafts remain intact.
- Continuation errors now retain loaded cards with conflict reload/retry states instead of replacing the list; tag option failure exposes retry.
- Deterministic concurrency verification: 32 new automated tests (mutation matrix notes/checklists/collections/tags/note backlinks, outstanding-request gate, continuous-mutation bound, backlink fallback mutation/pass parity across 1,001 checklists) and FE-08 Scenario J two-tab/held-request browser flow. All 428 automated tests, 12 FE-08 groups and affected regressions pass.
- No migration/RLS/backend contract change. Existing BE-05 list/mutation semantics (updated_at desc/id ordering, updated_at/version bumps) support the optimistic head/total guarantee; PostgreSQL execution on System 2 and Node 22 CI remain required gates. Exact System 2 checklist is in the R2 report.

## 6.3 R3 corrective update (authoritative revisions and atomic backlink reads)

The R2 independent review showed head fingerprint + total could be unchanged by later-page archive/restore below head timestamps. Full evidence and shared-contract proposal: `FE-08-FE-09-R3-CORRECTIVE-REPORT.md`.

- **Superseded heuristic removed.** `list-consistency.ts` no longer fingerprints the head page or re-reads it. Per-`(workspaceId, dataset)` revisions (`notes`, `checklists`, `collections`) live in the existing `meta` store (no IndexedDB schema-version migration) and are bumped inside the same readwrite transaction as every relevant mutation: notes create/update/archive; checklist create/update/archive/item create/update/archive/reorder; collection create/update/setMembers/archive. Idempotent/stale failures do not bump; workspace B cannot affect workspace A.
- **Authoritative page/read:** mock `list` methods read revision, records, summaries and links in one read-only transaction and return additive `revision`. List schemas accept optional `revision` for legacy BE-05 single-page compatibility; multi-page legacy responses throw explicit `ListConsistencyUnavailableError` (no heuristic fallback). Continuations must carry the exact same revision and total; mismatch never merges. Hook auto-restart resets to page 1 and resumes up to previously loaded page depth + requested continuation, bounded once per user action; persistent conflict exposes Reload.
- **Applied consumers:** Notes (active/archived/all/search/tag/entity backlinks), Checklists, Collections, tag catalog; accepted entity picker unchanged. Existing R2 two-pass backlink fallback preserved and now consumes revision pages.
- **Atomic index backlink read:** mock `listItemBacklinks` uses one read-only transaction across `checklistItemEntities`, `checklistItems`, `checklists`, verifies requested entity membership and lifecycle/workspace within the same snapshot. Deterministic interleavings (removal/addition/archive) return a consistent earlier snapshot or post-commit state, never a linked task with missing membership; indexed/fallback parity holds; workspace B isolated.
- **Verification:** new `fe08-fe09-r3-authoritative-consistency.test.ts` (8 tests) reproduces the exact 201-note and 201-checklist archive-075/restore-125 below-head scenario (head/total unchanged, revision `0→2`, stale union misses 125/retains 075, continuation rejected, convergence 200/200), revision coverage, filters/workspace isolation and backlink interleavings. FE-08 Scenario K browser reproduces the 201-note flow. Final results: lint 0 errors/25 baseline warnings; typecheck passed; `npm test` **436 passed / 70 files** (1 skipped; 71 files/437 tests); build passed (39 units); `verify:fe08` **13 groups**, `verify:fe09` **15 groups**; FE-04-R1 18 checks, FE-05 21 groups, FE-06 16 groups, verify-regression 18 checks.
- **Shared contract limitation:** PostgreSQL BE-05 list RPCs return no revision. The additive proposed extension (revision table, atomic mutation upsert, same-snapshot list response `revision`, adapter pass-through, optional indexed backlink RPC) is documented in the R3 report §5; no migration/RLS/backend file was modified and PostgreSQL is not claimed verified.

## 7. Known limitations and integration gates

- Frontend-to-backend integration is reserved for a later integration milestone. No live PostgreSQL connection or provider call was made. Backend BE-05/R1 implementation remains untouched.
- HTTP adapter integration must implement the workspace ports and BE-05/R1 attachment service; `uploadAttachment` falls back to HTTP(S) `PUT` against the signed ticket URL, and previews require the adapter's optional `readBytes` (or a future signed-content fetch). No HTTP adapter was implemented here.
- Notes remain workspace-scoped (matching BE-05 RLS), while attachments are creator-scoped. Same-workspace members can read notes by contract; cross-workspace access is denied.
- Table cell editing inherits the accepted research editor; browser verification exercises adding a persisted table block, while `document-model` tests cover structured table markup. Image insertion uses ready note attachments; image blocks referencing later-removed attachments show unavailable (explicit warning in removal confirmation).
- Collections shown inside Notes are entity collections per BE-05; note-specific collections are not in the accepted backend contract and were not invented.
- R1 limitations: existing workspace search returns at most 20 active matches and requires two characters; archived entities are discoverable through graph pagination but excluded from search results. PostgreSQL has no entity-scoped checklist backlink RPC, so adapters without an indexed lookup use bounded paged list/detail fallback (documented proposal in the corrective report). No unrestricted fetch-all was introduced.
- R2 limitations: pagination consistency is an optimistic head+total snapshot guarantee over the existing ordering/mutation contract, not a database MVCC snapshot. It requires adapters to keep `updatedAt desc, id` ordering and bump updatedAt/version/status on list-relevant mutations. Checklist item edits do not bump parent ordering and rely on two-pass detail validation (backlinks) or cross-tab reset/reload (summary freshness). Cross-tab notifications require same-origin `BroadcastChannel`; per-continuation validation remains authoritative if unavailable. Continuous mutation surfaces a recoverable conflict rather than partial completion.
- R3 state: mock/frontend lists use authoritative atomic revisions; legacy PostgreSQL responses without `revision` support only complete single pages and explicitly reject multi-page pagination until the documented additive backend extension is approved/implemented and verified on System 2. Existing accepted migrations/RLS/services were not changed. Cross-tab BroadcastChannel remains complementary.
- Independent acceptance, PostgreSQL shared-contract execution on System 2, Node 22 GitHub CI and any push/merge remain outstanding gates.
