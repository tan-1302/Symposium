# FE-04-R1 — Backend / System 2 integration handoff

**From:** System 1 (frontend). **To:** System 2 (BE-03 and later BE-04/BE-05 HTTP
parity). **Status:** FE-04-R2 complete on `frontend-dev`; `frontend-dev` includes
merged `main` at `8f2ef6c` (BE-01/BE-02/BE-02-R1/BE-03/BE-03-R1). The active frontend still uses
the versioned IndexedDB demo adapter; **no PostgreSQL, Supabase Storage, auth UI
or provider integration was added**. This document records additive frontend
contracts and parity requirements for future HTTP adapters. No backend
migration or RLS policy was modified.

## 1. Already-documented application-service exposure

### `KnowledgeServiceApi.listRevisions(entityRef, signal?)`

- Thin exposure of the existing `LearningRepository.listRevisions` port.
- Returns `RevisionSummary[]` only: `id`, `revisionNo`, `schemaVersion`,
  `createdAt`, `stage1Available`, `stage2State` (`none | locked | revealed`).
- Never contains Stage 1/Stage 2 content, post-reveal sources, raw thoughts or
  citation text.
- System 2 requirement: include this safe revision metadata in the future
  research HTTP read endpoint using the same workspace/actor authorization and
  locked-Stage-2 rules as `getLearning`.

## 2. Per-entry unsupported research isolation

Additive browser contracts in `src/domain/research.ts`:

```ts
type ResearchEntryUnavailable = {
  id: UUID;
  entityRef: EntityRef;
  type: "hypothesis" | "raw_thought" | "investigation" | null;
  version: number | null;
  reason: "unsupported_document" | "invalid_record";
  message: string; // safe generic text, never raw document content or title
};

type ResearchEntryList = {
  entries: ResearchEntry[];
  unavailable: ResearchEntryUnavailable[];
};
```

- `ResearchRepository.listEntriesWithStatus(entityRef)` and
  `KnowledgeServiceApi.listResearchWithStatus(entityRef)` return this shape;
  `listResearch`/`listEntries` continue returning only valid entries.
- `MockResearchRepository` preserves unknown records untouched. Updates/deletes
  of unsupported rows reject with `unsupported` (HTTP 501 mapping already
  exists in `apiErrorCodeSchema`/`httpStatusByErrorCode`).
- System 2 requirement: a research list HTTP endpoint must not fail the whole
  list when one row has an unsupported `content.schemaVersion` or invalid
  canonical document. Return valid entries plus safe unavailable descriptors;
  never include raw content, private titles or parser errors. Unknown rows must
  not be silently migrated, overwritten or deleted. Workspace authorization is
  still checked before returning either list.

## 3. Manual sources

Additive contracts in `src/domain/sources.ts`:

```ts
type ManualSourceInput = {
  title: string;                 // trimmed, 1..300
  url: string;                   // http/https only, validated
  authors: string[];             // up to 20, each 1..160
  publisher: string | null;
  publishedAt: ISODate | null;
  retrievedAt: ISODate | null;
  sourceType: "manual" | "web";
  snippet: string | null;        // <= 2000
  citationKey: string | null;    // <= 80
};

type ManualSourceDTO = {
  linkKey: string;
  id: UUID;
  entityRef: EntityRef;
  title: string;
  url: string;                   // validated http/https
  authors: string[];
  publisher: string | null;
  publishedAt: ISODate | null;
  retrievedAt: ISODate | null;
  sourceType: "manual" | "web" | "photo";
  snippet: string | null;
  citationKey: string | null;
  visibility: "pre_reveal" | "post_reveal";
  revisionId: UUID | null;       // null for manual links
  manual: true;
};
```

Application methods: `listManualSources`, `createManualSource`,
`updateManualSource(linkKey, input)`, `unlinkManualSource(linkKey)`.

- Manual links are revision-independent (`revisionId: null`) and always
  `pre_reveal`. Unlinking removes only the manual link (and orphaned manual
  source); generated revision links are immutable and reject mutation/unlink
  with `forbidden`.
- URL validation rejects `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`
  and non-http(s) schemes. No unrestricted server-side URL fetch endpoint exists
  or is required.
- System 2 requirement (when source endpoints are built): authorize every
  operation by workspace/session actor, keep generated revision links immutable,
  enforce `pre_reveal` visibility on manual links, never publish post-reveal
  sources for a locked Stage 2 projection, and validate URLs with the same
  protocol allowlist. Existing BE-01 `sources`/`source_links` schema uses
  `revision_id NULL` for manual links and supports this shape.

## 4. Local attachments

Additive contracts in `src/domain/attachments.ts`:

```ts
type AttachmentMimeType =
  | "image/png" | "image/jpeg" | "image/webp" | "image/gif"
  | "application/pdf";

type AttachmentUploadIntentInput = {
  entityRef: EntityRef;
  filename: string;   // sanitized basename, 1..255
  mime: AttachmentMimeType;
  bytes: number;      // 1 .. 5 MiB
};

type AttachmentDTO = {
  id: UUID;
  entityRef: EntityRef;
  filename: string;
  mime: AttachmentMimeType;
  bytes: number;
  state: "pending" | "ready" | "failed";
  createdAt: ISODate;
  updatedAt: ISODate;
};

interface AttachmentRepository {
  listAttachments(entityRef, signal?): Promise<AttachmentDTO[]>;
  createUploadIntent(input): Promise<AttachmentDTO>;
  finalizeUpload(id, entityRef, blob): Promise<AttachmentDTO>;
  failUpload(id, entityRef): Promise<void>;
  readAttachment(id, entityRef): Promise<{ metadata: AttachmentDTO; blob: Blob }>;
  removeAttachment(id, entityRef): Promise<void>;
}
```

- Demo implementation: `MockAttachmentRepository` over IndexedDB schema **v4**
  (`attachments` store, workspace/user/entity scoped, binary stored as
  `ArrayBuffer`; additive upgrade preserves all prior stores).
- Validation: PNG/JPEG/WebP/GIF/PDF only; rejects SVG, HTML and other active
  content; 5 MiB limit; magic-signature verification rejects spoofed bytes.
  Object URLs are created only for authorized ready attachments and revoked on
  removal/unmount. Image nodes store only `attachmentId` (never expiring URLs).
- No hosted Supabase Storage is connected.
- System 2 requirement for later attachment endpoints (BE-05/later): implement
  equivalent upload intent → finalize → authorized read → remove lifecycle with
  workspace ownership checks, MIME/signature/size enforcement, safe preview
  headers (`Content-Disposition`, `nosniff`, no active content execution) and
  short-lived signed reads or authenticated streaming. Do not expose public
  buckets or unrestricted uploads. Document any signed-URL DTO as an additive
  contract before frontend adoption; existing canonical image node schema keeps
  `attachmentId`.

## 5. Research autosave and concurrency requirements

- Editor autosave is debounced (1.5 s), serialized client-side and version-aware:
  - Initial creation uses a stable idempotency key persisted with the local
    draft; retries/reloads reuse the key, and `createResearch` replay returns the
    original entry (no duplicates).
  - Updates send `expectedVersion` from the latest confirmed entry; conflicts
    return `conflict` (409) and never overwrite newer content.
  - Deleted entries return `not_found` (404); the editor preserves the draft
    and only offers “Save as new entry” after rechecking entity access. A
    `forbidden`/`unauthenticated` access check is not treated as deletion.
- System 2 requirement: keep existing BE-01 idempotency and versioned mutation
  semantics for research create/update/delete; map unsupported stored documents
  to `unsupported` rather than silently interpreting them; ensure HTTP error
  envelopes distinguish `conflict`, `not_found` and `forbidden` consistently.

## 6. Notes and activity

- Workspace includes an honest **Notes & activity** section explaining that the
  full Notes application/backlinks arrive in FE-08 and no activity feed exists
  yet. No note/activity contract was added in FE-04-R1.

## 7. BE-03 coordination

- BE-03 (graph services) is System 2 work; no BE-03 files were modified or
  assumed present.
- `frontend-dev` merged approved `main` at `75572ad` preserving BE-01/BE-02
  migrations, RLS and auth server routes. Frontend changes remain isolated to
  `src/domain`, `src/application`, `src/adapters/mock`, `src/features`,
  `src/components` and docs/scripts.
- Before any future HTTP adapter switch, add endpoint parity tests for the
  contracts above and keep API mode fail-closed until all required ports exist.

## 8. FE-04-R2 corrective addendum (2026-12-18)

FE-04-R2 fixes three integrity findings on top of `6fe04d0` without changing
existing shared endpoints or error shapes. Full evidence is in
`docs/FE-04-R2-CORRECTIVE-REPORT.md`.

### 8.1 Additive research creation-resolution contract

Additive browser/application contract in `src/domain/research.ts`:

```ts
type ResearchCreationResolution =
  | { status: "unused" }
  | { status: "created"; entry: ResearchEntry }
  | { status: "missing"; entryId: UUID }
  | { status: "unavailable"; entryId: UUID };

research.resolveCreateEntry(idempotencyKey): Promise<ResearchCreationResolution>;
knowledge.resolveResearchCreation(idempotencyKey): Promise<ResearchCreationResolution>;
```

- Scope is the existing `(workspaceId, userId, "create:research", key)` scope.
  The lookup is read-only: it never creates, deletes or rotates keys.
- `unused` means no idempotency record exists, so the same key may still be used
  for the original new-entry creation.
- `created` returns the original committed entry (authorized workspace scope;
  callers also verify parent entity/type before applying). `missing` proves the
  key was consumed but the entry was later deleted: callers must not recreate
  under that key or resurrect the entry. `unavailable` means the entry exists
  but its stored document cannot be safely updated.
- Existing create semantics are unchanged: same key + equivalent canonical
  request replays the original; same key + different request returns
  `conflict` (409). This lookup lets a client distinguish “creation committed
  but response/identity persistence was interrupted” from “creation never
  happened” without guessing.
- **System 2 requirement (BE-04):** expose an authorized idempotency-key
  resolution mechanism (or an equivalent recoverable replay endpoint that
  returns the original result for a committed key without requiring a matching
  request hash) with the same `unused/created/missing/unavailable` semantics
  and `(workspace_id, user_id, operation, key)` scoping. Do not auto-rotate
  keys after 409; do not delete idempotency records when the result entity is
  deleted (they must remain resolvable as `missing` at least for the retention
  window). Export/HTTP path naming is intentionally left to System 2
  coordination; no existing route was modified here.

### 8.2 Local draft schema v3 and editor recovery (frontend-local detail)

- Local draft schema moves v2 → v3 to persist `draftId`, `workspaceId`,
  `userId`, `entityRef`, `entryId`, research `type`, `baseVersion`,
  `createIdempotencyKey`, pending `title`/`blocks`, `savedAt` and `legacy`.
  Migration reads v1/v2 drafts without deleting content; identity is validated
  against the scoped local-storage key. No server contract change is implied.
- After a successful first repository autosave/create, the editor transitions
  from new-entry creation to existing-entry editing and updates the persisted
  draft identity/base version; subsequent autosaves/explicit saves send
  `expectedVersion` updates against the same UUID. The immutable initial editor
  mode is no longer authoritative for persistence state.
- Reload recovery resolves persisted `entryId` (or creation key via §8.1),
  fetches the current authorized entry, compares persisted `baseVersion` with
  current `version`, resumes safe updates, and requires explicit resolution for
  stale drafts. Creation resolved at version 1 with no persisted identity may
  adopt base 1; advanced versions conflict. Deleted entries are never
  resurrected. Legacy drafts without identity/key present an explicit recovery
  state and stay preserved.
- `Save as new entry` remains an explicit user-confirmed creation with a fresh
  key; its draft/key is pre-persisted for interrupted-response recovery and
  reused across in-session retries.

### 8.3 Attachment lifecycle atomicity requirement

- Local `MockAttachmentRepository` now performs asynchronous byte processing
  (`Blob.arrayBuffer()` and signature validation) before opening the final
  readwrite transaction, then re-reads and verifies workspace/actor/entity
  authorization, intent identity, existence, `pending` state and metadata
  before atomically writing `ready` + bytes. Removal is an atomic readwrite
  transaction; failure marking only transitions `pending → failed`. Removed or
  invalidated intents reject with typed `not_found`/`validation`/`conflict` and
  leave no binary record.
- **System 2 requirement (BE-04/BE-05 attachment endpoints):** implement
  finalize as a conditional atomic transition against authoritative storage
  (e.g. transaction/row lock or `UPDATE ... WHERE state='pending' AND
  deleted_at IS NULL`) after processing uploaded bytes; never upsert a stale
  read. Removal and finalization must serialize across requests/tabs, removal
  must not leave an orphan Storage object, and repeated finalization of an
  already-ready attachment must remain idempotent (return prior metadata
  without rewriting explicit content). Use typed 404/409/422-equivalent
  `not_found`/`conflict`/`validation` errors. Existing MIME/size/signature
  rules and authorization remain unchanged.

### 8.4 Malformed research metadata handling

- `MockResearchRepository.listEntriesWithStatus` now classifies each record
  before sorting. Known-type document failures stay `unsupported_document`;
  metadata/contract failures (e.g. `updatedAt: null`, missing timestamp, bad
  version/title) become `invalid_record`. Valid entries sort `updatedAt` desc
  then `id` asc; unavailable descriptors sort by `id` asc. Malformed rows remain
  untouched and safe generic messages never include raw content/titles/parser
  errors.
- **System 2 requirement:** apply equivalent per-row classification before any
  sorting/JSON serialization. Do not fail the whole list for one malformed row;
  use `invalid_record` for metadata failures and `unsupported_document` for
  unsupported document versions/structures; preserve deterministic ordering and
  never rewrite or delete malformed rows. Stored rows with no valid UUID cannot
  be represented by the existing `ResearchEntryUnavailable` contract and are
  skipped untouched.
