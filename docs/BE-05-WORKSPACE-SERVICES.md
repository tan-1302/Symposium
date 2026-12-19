# BE-05 — Notes, Checklists, Collections, Activity & Secure Attachment Storage

**Milestone:** BE-05. **Branch:** `backend-dev` (local, awaiting independent review).
**Status:** implemented and verified against local PostgreSQL + Supabase Storage; the frontend still uses IndexedDB (BE-05 does not activate the HTTP adapter).

## 1. Migrations (forward-only; 001–014 untouched)

- `20261219090000_be05_notes_and_activity.sql` — `public.notes`, `note_observations`, `note_connections`, `activity_events`; RLS (workspace-member SELECT only); grants; `private.notes_before_write` (RichDoc validation + derived `plain_text`; skipped on metadata-only updates); idempotency operations extended (`create:note`, `create:checklist`, `create:checklist-item`, `create:collection`); `workspace_api` schema + note/activity RPCs.
- `20261219090100_be05_checklists_and_collections.sql` — `public.checklists`, `checklist_items` (`(status='done') = (completed_at is not null)`), item entity junctions, `collections`, ordered membership junctions (`ordinal`), RLS/grants, checklist/task/collection RPCs.
- `20261219090200_be05_attachments_and_storage.sql` — `private.attachments` (typed parent observation/connection/note/research_entry, unique opaque `storage_path`, filename/mime/bytes, `upload_state` pending/ready/deleting/failed, `expires_at` +15 min, verified columns), `private.attachment_cleanup` (durable retryable queue), private Storage bucket `attachments` (5 MiB; PNG/JPEG/WebP/GIF/PDF), attachment RPCs.
- `supabase/config.jsonc`: `workspace_api` exposed; `storage.buckets.attachments` configured; `private`/`api` remain unexposed.

## 2. `workspace_api` RPC surface (SECURITY DEFINER, `search_path = ''`)

- **Notes:** `list_notes` (q/tag/status/entity filter, limit≤100/offset, `{items,total}`, summaries without content), `get_note`, `create_note` (Idempotency-Key + request hash + entities), `update_note` (expectedVersion; optional fields; metadata-only edits never rewrite content), `archive_note` (archived status, idempotent at current version).
- **Checklists/tasks:** `list_checklists`, `get_checklist` (ordered items), `create_checklist`, `update_checklist`, `archive_checklist`, `create_checklist_item` (appended sort order, Idempotency-Key), `update_checklist_item` (completion timestamp set/cleared; repeated completion is a no-op), `archive_checklist_item`, `reorder_checklist_items` (locks checklist, validates exact active item set, atomic renumber + version bump; invalid reorder leaves ordering unchanged).
- **Collections:** `list_collections` (memberCount), `get_collection` (ordered member summaries: entityRef/ordinal/kind/title/safeSummary/archived — no research documents), `create_collection`, `update_collection`, `set_collection_members` (transactional replace in array order; duplicates/cross-workspace/invalid refs rejected; canonical entities untouched), `archive_collection`.
- **Activity:** `list_activity` (entity filter, limit≤200/offset) — server-derived actor/timestamps, workspace-filtered, metadata never carries note bodies or storage paths.
- **Attachments:** `create_attachment_intent` (parent authorization, filename/MIME/size validation, quotas 500 active per workspace + 20 pending per actor, opaque `workspace/<ws>/<id>/<random>` path), `list_attachments`, `prepare_attachment_finalize` (owner + pending preflight), `finalize_attachment` (row lock + membership + owner + parent + state machine + expiry + byte/signature result; ready replay returns prior result; deleting/failed refused), `fail_attachment` (pending→failed only; never downgrades ready), `get_attachment_content` (ready only, authorized parent), `remove_attachment` (owner tombstone `deleting` + cleanup row; idempotent), `list_attachment_cleanup` (enqueues expired/failed intents), `complete_attachment_cleanup` (attempts accounting; success deletes metadata; idempotent).

## 3. Finalization, consistency and Storage security

- Upload: `POST /api/v1/attachments` creates the pending row + signed upload ticket (bucket `attachments`, private).
- Finalize: server preflight → external binary download/validation (actual bytes + MIME signature via shared `attachmentSignatureMatches`) → authoritative conditional DB transition. Removal during the external window makes finalization fail and never resurrects the row (FE-04-R2 race).
- Removal/expiry/failure enqueue durable `attachment_cleanup` rows (`deleting`); `POST /api/v1/attachments/cleanup` deletes the Storage object then completes the row (retryable, idempotent). Late uploads using a still-valid signed upload URL never finalize and are cleaned up on reconcile.
- PostgreSQL and Storage are not atomically transactional: PostgreSQL metadata is authoritative; cleanup is durable/retryable; objects are only readable through 60-second signed URLs issued by the server after authorization.
- Storage: private bucket; `storage.objects` RLS enabled by the platform with zero permissive policies for anon/authenticated (verified); the migration role cannot attach policies (table owner `supabase_storage_admin`) — documented. Server secret key used only for signed URL issuance and cleanup.

## 4. HTTP API (BE-02 auth cookies + exact-origin CSRF on mutations)

- Notes: `GET/POST /api/v1/notes`, `GET/PATCH/DELETE /api/v1/notes/{id}` (`DELETE` archive with `{expectedVersion}`).
- Checklists: `GET/POST /api/v1/checklists`, `GET/PATCH/DELETE /api/v1/checklists/{id}`, `POST /api/v1/checklists/{id}/items` (Idempotency-Key), `POST /api/v1/checklists/{id}/reorder`, `PATCH/DELETE /api/v1/checklist-items/{id}`.
- Collections: `GET/POST /api/v1/collections`, `GET/PATCH/DELETE /api/v1/collections/{id}`, `PUT /api/v1/collections/{id}/members`.
- Activity: `GET /api/v1/activity?entityType=&entityId=&limit=&offset=`.
- Attachments: `GET /api/v1/attachments?type=&id=`, `POST /api/v1/attachments` (`{parent,filename,mime,bytes}`), `GET /api/v1/attachments/{id}` (metadata + 60 s signed URL), `DELETE /api/v1/attachments/{id}`, `POST /api/v1/attachments/{id}/finalize`, `POST /api/v1/attachments/{id}/fail`, `POST /api/v1/attachments/cleanup?limit=`.
- Errors: shared envelope; malformed path id → 400 `invalid_request`; unknown/foreign → 404; stale version / same-key conflict / expired intent → 409; validation → 422.

## 5. Shared contract additions

`src/domain/notes.ts`, `src/domain/checklist.ts`, `src/domain/collections.ts`, `src/domain/workspace-attachments.ts` (additive; existing `src/domain/attachments.ts`, `research.ts`, `graph.ts`, `contracts.ts` unchanged). `src/application/ports/workspace-repositories.ts` adds `NotesRepository`, `ChecklistRepository`, `CollectionRepository`, `ActivityRepository`, `AttachmentService`.

## 6. Verification (actual, local stack)

- `supabase db reset`: 17/17 migrations + seed.
- `supabase test db`: **16 files / 533 assertions PASS** (suite 15 = 39; suite 16 = 36).
- `verify-mapping.mjs`: 18/18 (16 graph + 13 research + 30 workspace RPCs; `api`/`private` absent).
- `db:types:check`: up to date. `concurrency-probe`: 11/11. `db:contracts`: 29/29.
- `npm run verify:be05`: **32 checks passed** (HTTP + real PostgreSQL + real local Storage): notes CRUD/LaTeX/associations/idempotency/stale conflict/search/cross-workspace/archive; checklist completion/replay/atomic reorder/invalid rollback; collections membership/canonical preservation/cross-workspace; attachments signed ticket/opaque path, server validation, ready finalization, repeated finalize, signed download content, direct Storage denial, cross-workspace denial, removal-before-transition race, cleanup object+metadata deletion, repeat cleanup, late upload with stale signed URL, simultaneous finalization (one ready), failed upload, removal after ready, activity without storage details.
- `npm run lint`, `typecheck`, `npm test`, `npm run build`: passed. Existing `verify:be02` (51), `verify:be03` (13), `verify:be04` (19) re-run.

## 7. Information for System 1 (FE-07/08/09/12)

- Notes are workspace-scoped (member read/update; actor from session). Summaries omit content; fetch single note for the document. `entities` uses `EntityRef` (`observation|connection` covering formal/self kinds). Archive via `DELETE`.
- Task `status`: `todo|in_progress|done`; `dueAt` ISO UTC or null; `completedAt` server-owned; `(done) <=> completedAt not null`; reorder requires the exact active item id set + checklist `expectedVersion`.
- Collections accept `observation`/`connection` members only (D07; no `collection_notes`).
- Attachments: create intent → `supabase.storage.from('attachments').uploadToSignedUrl(path, token, file)` → finalize. Browser `AttachmentDTO.entityRef` maps from server DTO `entityRef` (observation/connection parents) or `parent`. Never persist signed URLs.
- HTTP adapter activation stays FE-12; IndexedDB demo unchanged.

## 8. Remaining limitations

- `SourceRepository.updateManualSource` / per-entity manual source listing (FE-04) still have no backend RPC.
- No note membership in collections (not in approved D07 schema).
- Signed upload URLs may outlive the 15-minute intent; finalize refuses expired/removed intents and cleanup reconciles late objects. Previously issued 60-second download URLs remain valid until expiry (not immediately revocable).
- Cleanup is invoked via `POST /api/v1/attachments/cleanup` (workspace member); a scheduled worker is future work.
- No revision-level Stage 2 attachment table exists; BE-05 exposes no Stage 2 content and attachment access is parent/workspace authorized only.
- Storage policies cannot be attached by the migration role (`storage.objects` owner `supabase_storage_admin`); security relies on the private bucket + enabled RLS with no permissive policies (verified).
- Performance not measured at production scale.

