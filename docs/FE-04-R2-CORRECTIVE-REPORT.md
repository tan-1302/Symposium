# FE-04-R2 — Corrective report: autosave identity and attachment transaction integrity

**Branch:** `frontend-dev` (no push or merge). **Scope:** corrective milestone on
top of FE-04-R1 (`6fe04d0`), preserving all completed FE-04/FE-04-R1 behaviour
and the approved visual identity. No UI redesign, no PostgreSQL activation, no
backend migration, RLS policy or System 2 server file was modified.

## 1. New research autosave identity recovery

### Root causes

- `ResearchEditorSheet` derived persistence state from the immutable
  `initial.mode`. Draft writes persisted `baseVersion: null` and only the
  original `createIdempotencyKey` while `initial.mode === "create"`, even after
  the first repository autosave created an entry. The stored draft therefore
  never carried the created research UUID or committed version.
- On reload the draft was restored as a new creation with the original key and
  changed content. `MockResearchRepository.createEntry` correctly answered
  `conflict` because the key/hash differed, but `handleSaveError` treated an
  idempotency conflict as proof that creation failed and rotated the key. The
  next save created a second version-1 entry.

### Corrections

- **Draft schema v3** (`src/features/research/draft-storage.ts`) persists
  `draftId`, `workspaceId`, `userId`, `entityRef`, `entryId`, `type`, `title`,
  `blocks`, `savedAt`, `baseVersion`, `createIdempotencyKey` and `legacy`.
  Versioned migration reads legacy v1/v2 drafts without deleting content or
  inventing a base version; identity is validated against the scoped draft key
  (workspace/actor/entity) and unknown/cross-scope shapes are rejected.
- **Explicit creation → editing transition** in
  `src/features/research/components/research-editor-sheet.tsx`: after a
  successful create/update the editor records the entry UUID and committed
  version in refs and immediately writes the v3 draft payload when newer edits
  remain. All persistence decisions (create vs update, expectedVersion, draft
  identity) now derive from authoritative entry state, not `initial.mode`.
  Drafts keep their original slot so the exact New-hypothesis recovery flow is
  preserved; opening Edit also finds a pending create-origin draft linked to
  that entry.
- **Additive creation resolution protocol**:
  - `ResearchRepository.resolveCreateEntry(idempotencyKey)` and
    `KnowledgeServiceApi.resolveResearchCreation(idempotencyKey)` return the
    additive `ResearchCreationResolution` (`unused | created | missing |
    unavailable`) defined in `src/domain/research.ts`.
  - `MockResearchRepository` performs the lookup inside one readonly IndexedDB
    transaction over `idempotency` and `researchEntries`, scoped by workspace,
    actor, operation and key. It never creates, deletes or rotates keys.
- **Reload recovery** (`src/features/research/draft-recovery.ts` +
  `ResearchEditorSheet` one-shot recovery effect):
  - Restores draft scope/content, resolves an unpersisted creation identity via
    the stored creation key, then retrieves the current authorized entry with
    `listResearchWithStatus`.
  - Compares persisted `baseVersion` with the current version. Equal versions
    resume updating the original entry. A committed creation resolved by key at
    version 1 with no persisted identity safely adopts base version 1. Newer
    stored versions require explicit conflict resolution (keep draft on latest,
    load current, or explicitly Save as new entry).
  - Missing entries surface deleted-elsewhere recovery and are never
    resurrected. Unsupported/unavailable/identity-mismatched drafts are
    preserved with an explicit recovery-unavailable state. Session changes stop
    recovery without redirecting drafts.
- **Conflict handling:** idempotency conflicts never rotate keys. The editor
  resolves the key; a confirmed version-1 creation is adopted and the same save
  retries as an update against the original UUID, while an advanced entry or
  deleted entry becomes an explicit recovery state. `Save as new entry` remains
  an explicit, user-confirmed operation and now pre-persists its recoverable
  creation key/draft and reuses it across in-session retries.
- **Legacy drafts:** v2 drafts with a creation key resolve through the creation
  protocol; v2 edit drafts derive their entry UUID only from the scoped edit
  key and retain base-version conflict rules; v1 drafts or drafts with neither
  identity nor key present an explicit `unresolved_new` recovery state with
  content preserved. Nothing is silently applied or overwritten.

## 2. Attachment removal and finalization race

### Root cause

`MockAttachmentRepository.finalizeUpload` read the attachment record, then
awaited `Blob.arrayBuffer()`, then performed an unconditional `put` of the
stale record. `removeAttachment` and `failUpload` likewise read then wrote
outside a shared write transaction. A removal during byte processing was
overwritten by the resumed finalization, recreating the removed attachment as
`ready` (and writing its bytes). A ready attachment could also be downgraded to
`failed` by a stale `failUpload`.

### Corrections

`src/adapters/mock/indexeddb/mock-attachment-repository.ts`:

- **Finalization boundary:** pre-flight readonly transaction verifies entity
  authorization, record ownership and obvious states (ready returns the
  already-finalized DTO; failed rejects `validation`). All asynchronous work
  (size check, `Blob.arrayBuffer()`, magic-signature verification) completes
  **before** opening the final readwrite transaction.
- **Final write transaction** covers `attachments`, `observations` and
  `connections`: re-reads the entity and authoritative attachment, re-verifies
  workspace/actor authorization, entity ownership, intent identity, existence,
  expected `pending` lifecycle state, immutable MIME/size metadata, blob size
  and signature, then atomically writes `ready` + bytes. A removed intent
  throws typed `not_found`; an invalid/changed state throws typed
  `validation`/`conflict`; an already-ready record returns its prior result
  without rewriting.
- **Removal** is one readwrite transaction that re-verifies entity/actor/entity
  ownership, deletes the record (and its inline binary content) atomically, and
  therefore serializes against finalization. **Failure marking** re-reads in a
  transaction and only transitions `pending → failed`, never downgrading
  `ready` or recreating a removed record. **Upload intent creation** verifies
  the parent entity inside its write transaction so orphan rows cannot be
  created for absent entities.
- Validation rules, MIME/size restrictions, object-URL cleanup, workspace and
  entity isolation, repeated-finalization semantics and typed error envelope are
  preserved.

## 3. Malformed research metadata

### Root cause

`MockResearchRepository.listEntriesWithStatus` sorted raw records with
`b.updatedAt.localeCompare(a.updatedAt)` **before** per-record DTO validation. A
stored row with `updatedAt: null` or a missing timestamp threw before any
classification, making every valid research entry inaccessible.

### Correction

- Records are classified individually before any ordering. Document parsing
  failures for known types remain `unsupported_document`; metadata/contract
  validation failures (null/missing timestamps, bad title/version, malformed
  shape) become safe `invalid_record` descriptors through the existing
  unavailable-entry mechanism. Raw content/titles/parser errors are never
  exposed.
- Valid entries sort deterministically by `updatedAt` descending then `id`
  ascending; unavailable descriptors sort by `id` ascending. Malformed rows are
  left byte-for-byte untouched in storage. Rows without a valid UUID cannot be
  represented by the existing unavailable descriptor and are skipped while
  remaining untouched. This is a localized adapter correction; no shared
  contract change was required.

## 4. Adjacent concurrency audit

- **Research autosave vs explicit Save:** serialized client queue plus
  create-to-edit transition and repository same-key transaction; overlapping
  saves now converge on one UUID/version chain (browser-tested).
- **Research update vs deletion:** both run in readwrite transactions over
  `researchEntries`; update/delete re-read and enforce `expectedVersion`, and
  deleted records return `not_found` (unit-tested).
- **Draft restoration vs concurrent editing:** async recovery reads current
  authorized state, compares persisted base version and blocks autosave/save
  until safe resume or explicit resolution; every update still sends
  `expectedVersion` (browser- and unit-tested).
- **Attachment finalization vs removal/failure:** fixed as above.
- **Source update vs unlinking:** `MockSourceRepository` already performs
  reads and writes in single readwrite transactions. A post-unlink stale update
  rejects and leaves neither source nor link resurrected (new unit test). No
  additional integrity defect was found; existing missing-link error wording
  was intentionally left unchanged to avoid unrelated contract churn.

## 5. Reproduction evidence (before / after)

Baseline was reproduced against the FE-04-R1 production build before edits;
the after checks are permanent in `scripts/verify-fe04-r2.mjs`, run against the
rebuilt production server. Assertions inspect IndexedDB persisted state.

| Scenario | Before (FE-04-R1 `6fe04d0`) | After (FE-04-R2) |
| --- | --- | --- |
| Codex autosave scenario | First autosave: 1 entry v1. Draft: `schemaVersion: 2`, `baseVersion: null`, no `entryId`, original create key. Reload + conflict + save produced **2 separate version-1 entries** (original v1 + duplicate v1). | Draft: `schemaVersion: 3`, `entryId = original UUID`, `baseVersion = 1`, original key, scope/type/draftId present. Reload restores into edit mode with no conflict/key rotation; Save yields **exactly 1 entry**, same UUID, `version: 2`, updated content. |
| Codex attachment barrier | Pending row created; removal during paused `Blob.arrayBuffer` deleted it; resumed finalization recreated it as a `ready` record. | Finalization rejects typed `not_found`; removed attachment record and bytes remain absent; UI reports removal; control upload finalizes and removes normally. |
| Malformed metadata row (`updatedAt: null`) | Raw `updatedAt.localeCompare` comparator throws before per-record validation, hiding all valid entries. | Row is isolated as unavailable (`invalid_record`); valid entries remain listed/ordered; raw record unchanged; no private content/title leaked. |

Additional persisted-state checks in the R2 browser suite verify: committed
creation with interrupted response recovers via the idempotency resolution and
updates the same UUID from v1 to v2; rapid edits retain only the latest
intended content; explicit Save racing autosave keeps one entry; stale restored
create-origin drafts conflict and update the original only after explicit
resolution (v1→v3); deleted entries are not resurrected; and a draft copied into
another entity slot is rejected and cannot redirect a pending save.

## 6. Regression coverage added

- `src/features/research/draft-storage.test.ts` — v3 round-trip, v2/v1
  migration, scope validation, malformed shape rejection.
- `src/features/research/draft-recovery.test.ts` — 9 recovery-planning tests
  (safe resume, stale conflict, legacy conflict, creation-key v1 adoption,
  creation-key advanced conflict, unused key, deleted/unavailable,
  entity/type mismatch, legacy unresolved-new).
- `src/adapters/mock/indexeddb/mock-research-r2.test.ts` — creation resolution,
  conflict without rotation, interrupted-response update, overlapping same-key
  creation, deletion/missing key/workspace isolation, malformed metadata
  combination + deterministic ordering + record preservation, source
  update-vs-unlink audit.
- `src/adapters/mock/indexeddb/mock-attachment-concurrency.test.ts` — 7 tests
  covering removal before finalization, paused `Blob.arrayBuffer` barrier (exact
  Codex-controlled scenario), removal after ready, simultaneous finalizations,
  repeated finalization, failed/size-mismatch finalization and no downgrade,
  pending/ready removal, workspace/actor/entity isolation and cross-entity
  operations.
- `scripts/verify-fe04-r2.mjs` — 8 focused browser groups against the production
  build with persisted IndexedDB assertions, including all three Codex
  scenarios, interrupted response, autosave/rapid-edit overlap, stale
  create-origin draft, deleted-entry recovery, attachment barrier, malformed
  metadata and draft scope isolation.

## 7. Verification results

Environment note: `npm` was not installed/available on PATH in this execution
environment; Node v24.22.3 was used to run each package script's exact
underlying command (ESLint, `tsc`, Vitest, Next, and the `scripts/verify-*.mjs`
files) against the production build on port 3100. No check was skipped or
weakened. `scripts/verify-fe03c.mjs` received a 420 ms wait after graph load for
the existing 300 ms `fitView` animation to settle; all its assertions are
unchanged. The R1 browser script's draft `schemaVersion` assertion was updated
from 2 to 3 for the intentional v3 draft migration.

| Gate | Result |
| --- | --- |
| Lint | **Passed** (exit 0) |
| Typecheck | **Passed** (exit 0) |
| Unit/contract tests | **Passed — 45 files / 257 tests** (baseline 42 / 234) |
| Production build | **Passed** (exit 0) |
| FE-03B browser checks | **Passed — 22 checks** |
| FE-03C browser checks | **Passed — 14 checks** |
| FE-03D browser checks | **Passed — 24 checks** |
| FE-03 regression | **Passed — 18 checks** |
| FE-04 browser checks | **Passed — 20 checks** |
| FE-04-R1 browser checks | **Passed — 18 checks** |
| FE-04-R2 browser checks | **Passed — 8 groups** |
| FE-03A/FE-03B/FE-03C/FE-03D/FE-04 visual identity | Preserved; screenshots generated by suites restored to tracked baseline where byte diffs were runtime-only |

**Blocked/deferred:** `verify:be02` remains blocked by the absent local Supabase
environment/credentials (not bypassed or fabricated). Live PostgreSQL/HTTP
parity for the additive R2 creation-resolution and attachment-lifecycle
requirements belongs to System 2/BE-04 and is documented in
`docs/FE-04-R1-HANDOFF.md` §8; no backend code was changed.

## 8. Shared contract and backend implications

- Additive browser/application contract: `ResearchCreationResolution` and
  `resolveResearchCreation`/`resolveCreateEntry`. Existing
  `createResearch`/`updateResearch`/`deleteResearch` signatures and error codes
  are unchanged. Backend parity requires an authorized way to resolve a
  workspace/actor-scoped `create:research` idempotency key after a lost
  response, without rotating the key; same-key/different-hash must still return
  `conflict` (409), and consumed keys whose entry was deleted must not permit
  silent recreation.
- Frontend-local detail: draft schema v3 and editor recovery state machine are
  browser storage details; no server contract change.
- Backend attachment requirement (local detail now enforced in mock): finalize
  must atomically re-validate and transition a still-existing `pending` intent
  after byte processing; removal/invalidated intents must fail with typed
  `not_found`/`conflict` and leave no orphan binary object; removal and
  finalization must serialize across tabs/requests.
- Unsupported-record handling requirement: classify each stored row before
  sorting; return valid entries plus safe unavailable descriptors, use
  deterministic order, never leak content/titles/parser errors, never rewrite
  or delete malformed rows.

## 9. Outstanding backend parity requirements (BE-04/BE-05)

**Compile-time status:** after syncing `main` at `8f2ef6c` (BE-03/BE-03-R1 merged),
`tsc --noEmit` passes (exit 0) and 45/257 unit/contract tests pass. The
`PostgresGraphRepository` and graph HTTP routes compile unchanged; they do not
depend on the new research/source/attachment ports.

**BE-04 — Research & manual sources (System 2, not started):**
- `ResearchRepository` HTTP implementation:
  - `listEntriesWithStatus(entityRef)` returning `ResearchEntryList` with
    per-row classification (`invalid_record`, `unsupported_document`) and
    deterministic ordering (`updatedAt` desc, `id` asc for valid; `id` asc for
    unavailable). Malformed rows must remain untouched and never leak content.
  - `createEntry(input, options)` idempotent on `(workspaceId, userId,
    "create:research", key)` with `conflict` on same key/different hash.
  - `resolveCreateEntry(idempotencyKey)` → `ResearchCreationResolution`
    (`unused|created|missing|unavailable`), read-only, no key rotation.
  - `updateEntry(id, input)` with `expectedVersion` optimistic concurrency.
  - `deleteEntry(id, options)` versioned; deleted entries never resurrected.
- `SourceRepository` HTTP implementation:
  - `listManualSources(entityRef)`, `createManualSource`, `updateManualSource`,
    `unlinkManualSource(linkKey)` with workspace ownership checks.
- Contract test parity: run shared `runKnowledgeManagementContractTests` and
  `runRepositoryContractTests` against PostgreSQL with seeded private research
  fixtures (revisions, reveals, sources). Stage 2 content must never be indexed,
  returned or leaked.

**BE-05 — Attachments / Storage (System 2, not started):**
- `AttachmentRepository` HTTP implementation:
  - `createUploadIntent(input)` creates a `pending` intent; validates parent
    entity ownership in the same transaction.
  - `finalizeUpload(id, entityRef, blob)`: async byte processing (size, MIME,
    magic signature) **before** the final write transaction; then atomic
    re-read/re-verify of workspace/actor/entity authorization, intent identity,
    existence, `pending` state, metadata; transition to `ready` + store bytes.
    Repeated finalization must be idempotent (return prior metadata).
  - `failUpload(id, entityRef)`: conditional `pending → failed` only; never
    downgrades `ready` or recreates removed.
  - `removeAttachment(id, entityRef)`: atomic delete of metadata + binary
    content; must serialize against finalize; no orphan Storage object.
  - `readAttachment(id, entityRef)`: short-lived authorized URL, never cached
    in docs; safe preview headers.
  - Typed errors: `not_found` (404), `conflict` (409), `validation` (422).
- Storage lifecycle: cleanup of orphan objects, retention policy for failed
  uploads, no active content execution.

**Status:** no server adapter, migrations, RLS or PostgREST exposure exists for
the ports above; the frontend remains on the IndexedDB demo adapter and API
mode stays fail-closed. PostgreSQL is not activated in the frontend.
