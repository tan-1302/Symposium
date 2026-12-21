# BE-05 — Notes, Checklists, Collections, Activity & Secure Attachment Storage

**Milestone:** BE-05 + BE-05-R1. **Branch:** `backend-dev` → merged into `main` (see §10).
**Status:** implemented, independently reviewed and **ACCEPTED** (Nemotron); verified against local PostgreSQL + Supabase Storage on the FE-06 synchronized tree; the frontend still uses IndexedDB (BE-05 does not activate the HTTP adapter).

## 1. Migrations (forward-only; BE-01…BE-04 migrations untouched)

- `20261219090000_be05_notes_and_activity.sql` — `public.notes`, `note_observations`, `note_connections`, `activity_events`; RLS (workspace-member SELECT only); grants; `private.notes_before_write` (RichDoc validation + derived `plain_text`; skipped on metadata-only updates); idempotency operations extended (`create:note`, `create:checklist`, `create:checklist-item`, `create:collection`); `workspace_api` schema + note/activity RPCs.
- `20261219090100_be05_checklists_and_collections.sql` — `public.checklists`, `checklist_items` (`(status='done') = (completed_at is not null)`), item entity junctions, `collections`, ordered membership junctions (`ordinal`), RLS/grants, checklist/task/collection RPCs.
- `20261219090200_be05_attachments_and_storage.sql` — `private.attachments` (typed parent observation/connection/note/research_entry, unique opaque `storage_path`, filename/mime/bytes, `upload_state` pending/ready/deleting/failed, `expires_at` +15 min, verified columns), `private.attachment_cleanup` (durable retryable queue), private Storage bucket `attachments` (5 MiB; PNG/JPEG/WebP/GIF/PDF), attachment RPCs.
- `20261219091000_be05_r1_attachment_trust_and_lifecycle.sql` (BE-05-R1) — service_role-only `finalize_attachment` / `complete_attachment_cleanup` with an explicit verified actor bound to the intent owner + workspace membership, legacy browser-callable signatures dropped; creator-scoped `list_attachments` / `get_attachment_content`; `research_entries` delete trigger enqueues `parent_deleted` cleanup; checklist item update/archive/reorder lock the parent checklist and reject archived checklists.
- `supabase/config.jsonc`: `workspace_api` exposed; `storage.buckets.attachments` configured; `private`/`api` remain unexposed.

## 2. `workspace_api` RPC surface (SECURITY DEFINER, `search_path = ''`)

- **Notes:** `list_notes` (q/tag/status/entity filter, limit≤100/offset, `{items,total}`, summaries without content), `get_note`, `create_note` (Idempotency-Key + request hash + entities), `update_note` (expectedVersion; optional fields; metadata-only edits never rewrite content), `archive_note` (archived status, idempotent at current version).
- **Checklists/tasks:** `list_checklists`, `get_checklist` (ordered items), `create_checklist`, `update_checklist`, `archive_checklist`, `create_checklist_item` (appended sort order, Idempotency-Key), `update_checklist_item` (completion timestamp set/cleared; repeated completion is a no-op), `archive_checklist_item`, `reorder_checklist_items` (locks checklist, validates exact active item set, atomic renumber + version bump; invalid reorder leaves ordering unchanged). BE-05-R1: item update/archive/reorder also lock the parent checklist and reject archived checklists.
- **Collections:** `list_collections` (memberCount), `get_collection` (ordered member summaries: entityRef/ordinal/kind/title/safeSummary/archived — no research documents), `create_collection`, `update_collection`, `set_collection_members` (transactional replace in array order; duplicates/cross-workspace/invalid refs rejected; canonical entities untouched), `archive_collection`.
- **Activity:** `list_activity` (entity filter, limit≤200/offset) — server-derived actor/timestamps, workspace-filtered, metadata never carries note bodies or storage paths.
- **Attachments:** `create_attachment_intent` (parent authorization, filename/MIME/size validation, quotas 500 active per workspace + 20 pending per actor, opaque `workspace/<ws>/<id>/<random>` path), `list_attachments` (creator-scoped), `prepare_attachment_finalize` (owner + parent preflight, user JWT), `finalize_attachment` (**service_role only**; explicit verified actor + row lock + membership + owner + parent + state machine + expiry + measured byte/signature result; ready replay returns prior result; deleting/failed refused), `fail_attachment` (pending→failed only; never downgrades ready), `get_attachment_content` (creator-scoped, ready only, authorized parent), `remove_attachment` (owner tombstone `deleting` + cleanup row; idempotent), `list_attachment_cleanup` (enqueues expired/failed intents), `complete_attachment_cleanup` (**service_role only**, verified actor; attempts accounting; success deletes metadata; idempotent).

## 3. Finalization, consistency and Storage security

- Upload: `POST /api/v1/attachments` creates the pending row + signed upload ticket (bucket `attachments`, private).
- Finalize (BE-05-R1 trust boundary): the Next server performs user-scoped preflight (`prepare_attachment_finalize`, user JWT), downloads the object and measures actual bytes + MIME signature with the server Storage credential, then calls the service_role-only `workspace_api.finalize_attachment` with the verified session actor. An authenticated browser client cannot call finalization directly or supply verification booleans/byte counts; a direct PostgREST call is refused and leaves the intent pending. Removal during the external window makes finalization fail and never resurrects the row (FE-04-R2 race).
- Removal/expiry/failure enqueue durable `attachment_cleanup` rows (`deleting`); `POST /api/v1/attachments/cleanup` deletes the Storage object then completes the row through the service_role-only `complete_attachment_cleanup` (verified actor, retryable, idempotent). Cleanup completion is only reported after the Storage delete call succeeded. Late uploads using a still-valid signed upload URL never finalize and are cleaned up on reconcile.
- Deleting a `research_entries` row tombstones its attachments (`deleting`) and enqueues `reason = 'parent_deleted'` cleanup via a BEFORE DELETE trigger (BE-05-R1).
- PostgreSQL and Storage are not atomically transactional: PostgreSQL metadata is authoritative; cleanup is durable/retryable; objects are only readable through 60-second signed URLs issued by the server after authorization.
- Storage: private bucket; `storage.objects` RLS enabled by the platform with zero permissive policies for anon/authenticated (verified); the migration role cannot attach policies (table owner `supabase_storage_admin`) — documented. Server secret key used only for signed URL issuance, server-side validation downloads and cleanup.

## 4. HTTP API (BE-02 auth cookies + exact-origin CSRF on mutations)

- Notes: `GET/POST /api/v1/notes`, `GET/PATCH/DELETE /api/v1/notes/{id}` (`DELETE` archive with `{expectedVersion}`).
- Checklists: `GET/POST /api/v1/checklists`, `GET/PATCH/DELETE /api/v1/checklists/{id}`, `POST /api/v1/checklists/{id}/items` (Idempotency-Key), `POST /api/v1/checklists/{id}/reorder`, `PATCH/DELETE /api/v1/checklist-items/{id}`.
- Collections: `GET/POST /api/v1/collections`, `GET/PATCH/DELETE /api/v1/collections/{id}`, `PUT /api/v1/collections/{id}/members`.
- Activity: `GET /api/v1/activity?entityType=&entityId=&limit=&offset=`.
- Attachments: `GET /api/v1/attachments?type=&id=`, `POST /api/v1/attachments` (`{parent,filename,mime,bytes}`), `GET /api/v1/attachments/{id}` (metadata + 60 s signed URL), `DELETE /api/v1/attachments/{id}`, `POST /api/v1/attachments/{id}/finalize`, `POST /api/v1/attachments/{id}/fail`, `POST /api/v1/attachments/cleanup?limit=`.
- Errors: shared envelope; malformed path id → 400 `invalid_request`; unknown/foreign → 404; stale version / same-key conflict / expired intent → 409; validation → 422.

## 5. Shared contract additions

`src/domain/notes.ts`, `src/domain/checklist.ts`, `src/domain/collections.ts`, `src/domain/workspace-attachments.ts` (additive; existing `src/domain/attachments.ts`, `research.ts`, `graph.ts`, `contracts.ts` unchanged). `src/application/ports/workspace-repositories.ts` adds `NotesRepository`, `ChecklistRepository`, `CollectionRepository`, `ActivityRepository`, `AttachmentService`.

## 6. Verification (actual, local stack — BE-05 + BE-05-R1)

- `supabase db reset`: 18/18 migrations + seed.
- `supabase test db`: **17 files / 575 assertions PASS** (suite 15 = 39; suite 16 = 48; suite 17 = 30).
- `verify-mapping.mjs`: 19/19 (16 graph + 13 research + 30 workspace RPCs + BE-05-R1 boundary; `api`/`private` absent).
- `db:types:check`: up to date. `concurrency-probe`: **15/15** (BE-05-R1 adds note update, checklist reorder, finalize-vs-remove with a row-lock barrier, cleanup-vs-finalize). `db:contracts` (gated): 29/29.
- `npm run verify:be05`: **34 checks passed** (HTTP + real PostgreSQL + real local Storage): the prior 32 checks plus direct authenticated PostgREST finalization refusal (intent stays pending) and direct authenticated cleanup-completion refusal.
- `npm run lint`, `typecheck`, `npm test` (46 passed | 1 skipped files / 264 passed | 1 skipped tests), `npm run build`: passed. Existing `verify:be02` (51), `verify:be03` (13), `verify:be04` (19) re-run after BE-05-R1.

## 7. Information for System 1 (FE-07/08/09/12)

- Notes are workspace-scoped (member read/update; actor from session). Summaries omit content; fetch single note for the document. `entities` uses `EntityRef` (`observation|connection` covering formal/self kinds). Archive via `DELETE`.
- Task `status`: `todo|in_progress|done`; `dueAt` ISO UTC or null; `completedAt` server-owned; `(done) <=> completedAt not null`; reorder requires the exact active item id set + checklist `expectedVersion`.
- Collections accept `observation`/`connection` members only (D07; no `collection_notes`).
- Attachments: create intent → `supabase.storage.from('attachments').uploadToSignedUrl(path, token, file)` → finalize. Browser `AttachmentDTO.entityRef` maps from server DTO `entityRef` (observation/connection parents) or `parent`. Never persist signed URLs.
- HTTP adapter activation stays FE-12; IndexedDB demo unchanged.

## 8. Remaining limitations

- `SourceRepository.updateManualSource` / per-entity manual source listing (FE-04) still have no backend RPC.
- No note membership in collections (not in approved D07 schema).
- Attachment reads/listings are creator-scoped (aligned with the shared `AttachmentRepository` contract). Workspace-shared attachment reads are intentionally not offered; supporting them would be an explicit product decision.
- Only `research_entries` deletion enqueues automatic attachment cleanup (`parent_deleted`). Observations, connections and notes are archived (record preserved), so their attachments remain readable/removable until the owner removes them — no automatic cleanup on archive.
- Signed upload URLs may outlive the 15-minute intent; finalize refuses expired/removed intents and cleanup reconciles late objects. Previously issued 60-second download URLs remain valid until expiry (not immediately revocable).
- Cleanup is invoked via `POST /api/v1/attachments/cleanup` (workspace member); a scheduled worker is future work.
- Finalization and cleanup completion require the server-only Supabase secret key (service-role client); a deployment without it fails closed with a transient configuration error.
- No revision-level Stage 2 attachment table exists; BE-05 exposes no Stage 2 content and attachment access is parent/workspace authorized only.
- Storage policies cannot be attached by the migration role (`storage.objects` owner `supabase_storage_admin`); security relies on the private bucket + enabled RLS with no permissive policies (verified).
- Performance not measured at production scale.

## 9. BE-05-R1 corrective changes (independent review findings)

- **P1 — attachment validation trust boundary.** `workspace_api.finalize_attachment` and `workspace_api.complete_attachment_cleanup` are executable only by `service_role`; the legacy browser-callable signatures are dropped. Both require an explicit verified actor bound to the intent owner (finalize) or workspace membership (cleanup) inside the authoritative transaction. The Next server performs user-scoped preflight, downloads/validates the binary with the server Storage credential and invokes the RPC through the service-role client. Direct authenticated PostgREST calls with fabricated `p_actual_bytes`/`p_mime_ok` are refused and cannot mark an attachment ready (pgTAP 16/17 + `verify:be05`).
- **P3 — cleanup trust boundary.** `complete_attachment_cleanup` is service_role-only; the server reports completion only after the Storage delete call succeeds.
- **P3 — research-entry parent deletion.** A BEFORE DELETE trigger tombstones attachments (`deleting`) and enqueues `reason = 'parent_deleted'` cleanup.
- **P3 — creator-scoped attachment reads.** `list_attachments` / `get_attachment_content` require `owner_id = auth.uid()` in addition to workspace membership and parent access.
- **P3 — checklist lifecycle.** Item update/archive/reorder lock the parent checklist first and reject archived checklists (`checklist_archived`); item creation already rejected archived checklists.
- **P2 — concurrency evidence.** Four real two-session races were added to `scripts/db/concurrency-probe.mjs`: concurrent note update on one `expectedVersion`; concurrent checklist reorder (parent checklist lock); finalize-vs-remove interleaving using a third-session row-lock barrier; cleanup-vs-finalize on a removed intent. The HTTP checks that are sequential are no longer described as concurrent races.

## 10. Independent acceptance, FE-06 synchronization and GitHub integration (2026-12-21)

- **Independent acceptance (Nemotron):** **ACCEPTED** — all applicable BE-05 acceptance requirements verified. Reviewed implementation state: `backend-dev` at `1aaab23` (BE-05 `8ef84f5`; BE-05-R1 `1aaab23`). Independent verification repeated on real local PostgreSQL 17 + Supabase Auth/Storage: pgTAP **17 files / 575 assertions PASS**; mapping **19/19**; concurrency **15/15**; gated shared contract parity **29/29**; `verify:be05` **34 checks**; `verify:be02` 51, `verify:be03` 13, `verify:be04` 19; lint/typecheck/build exit 0; unit tests 46/264 (BE-05-only tree). The FE-04-R2 attachment resurrection race was independently reproduced (removal during external finalization window → typed 404/409 refusal, state stays `deleting`, durable cleanup, no ready metadata recreated, repeated cleanup idempotent). No BE-05 implementation defects were found. (A BE-04 source-listing observation in the review was confirmed to be test-order state contamination — `verify:be04` passes 19/19 on a fresh seed after `db:reset`.)
- **Synchronization:** local `main` fast-forwarded to `origin/main` `eb706eb` (FE-05; FE-06, FE-06-R1, FE-06-R2; BE-01…BE-04). `origin/main` merged into `backend-dev` (`c10b609`); backup checkpoint branch `backup/be-05-pre-integration`; only `docs/DEVELOPMENT_LOG.md` conflicted (both frontend and backend entries preserved); `package.json` and `README.md` auto-merged. No FE-07 imported; no frontend source changed by System 2.
- **FE-06 compatibility:** FE-06/FE-06-R1/FE-06-R2 add no backend migrations, RLS, server routes or workspace contracts. Shared-contract additions are frontend-only and additive: `GenerationRepository` + `getQuota`, `LearningRepository.getRevisionLearning`, C09 generation/quota/cache/job DTOs, optional safe `RevisionSummary.provenance`/`memberSnapshot`, `generate:*` idempotency operations and IndexedDB schema v6. BE-05 domain/port files (`src/domain/{notes,checklist,collections,workspace-attachments,attachments}.ts`, `src/application/ports/workspace-repositories.ts`) are untouched by FE-06; `AttachmentRepository` is unchanged. No conflict with BE-05 semantics.
- **Verification on the synchronized tree (actual, 2026-12-21):** `npm ci`; `npm run lint` exit 0 (0 errors, 23 pre-existing warnings); `npm run typecheck` exit 0; `npm test` **53 passed | 1 skipped files / 334 passed | 1 skipped tests**; `npm run build` exit 0. `supabase db reset` 18/18 migrations + seed; pgTAP **17 files / 575 assertions PASS**; mapping **19/19**; `db:types:check` up to date; concurrency **15/15**; `db:contracts` (gated) **29/29**; `db:perf` recorded; `verify:be02` **51**, `verify:be03` **13**, `verify:be04` **19**, `verify:be05` **34** (HTTP + real PostgreSQL + real local Storage). Frontend demo-mode production build browser suites: `verify:regression` 18, `verify:fe03b` 22, `verify:fe03c` 14, `verify:fe03d` 24, `verify:fe04` 20, `verify:fe04-r1` 18, `verify:fe04-r2` 8, `verify:fe05` 21, `verify:fe06` 16, `verify:fe06-r1` 6, `verify:fe06-r2` 2 = **169 passing browser checks/groups**. Regenerated screenshots and perf artifact restored/discarded (no frontend artifacts committed).
- **Boundaries preserved:** active frontend remains on the IndexedDB demo adapter; HTTP adapter not activated; no AI provider/quota/cache backend; no FE-07; no BE-06; approved migrations and security policies unchanged. Limitations in §8 remain current.

