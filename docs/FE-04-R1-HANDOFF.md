# FE-04-R1 — Backend / System 2 integration handoff

**From:** System 1 (frontend). **To:** System 2 (BE-03 and later BE-04 HTTP
parity). **Status:** FE-04-R1 complete on `frontend-dev`; `frontend-dev` includes
merged `main` at `75572ad` (BE-01/BE-02/BE-02-R1). The active frontend still uses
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
