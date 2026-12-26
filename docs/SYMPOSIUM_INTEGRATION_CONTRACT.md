# Symposium — Shared Integration Contract

**Version 1.0 | 13 December 2026 | Proposed owner-approved baseline**

Companion documents: `SYMPOSIUM_FRONTEND_GUIDE.md` and `SYMPOSIUM_DATABASE_GUIDE.md`. Use this file as the single authority for browser-safe data shapes, service names, HTTP paths and mappings. The database guide owns physical storage and security; the frontend guide owns interactions. These are implementation specifications, not existing executable code. Changes to any contract require one coordinated PR, migration/fixture conversion when applicable, and tests for both adapters. Product invariants and accepted visual ADRs remain in force.

## C01 — Source baseline and decisions

Inspected `Symposium-main.zip` (archive comment commit `d3db28dc10d68abe70344469dea5d008a46297a06e048af582411b71457137a5`), `docs/PRODUCT_DOSSIER.html`, `docs/SYMPOSIUM_MASTER_PLAN.md` §§1–7, 11, 13–15, `AGENTS.md`, ADRs 0001–0003, current `src/domain/graph.ts`, `graph-repository.ts`, Playground canvas and navigation configuration. FE-02 is implemented; its reported tests and owner's successful local run are not fresh execution by the author of these guides. ADR 0003 currently schedules M01 after FE-02. Add a new owner-approved ADR to supersede that **sequence only**. Keep the original plan for product requirements and historical milestone IDs. Cloudflare blueprint is an alternative, not part of this chosen architecture.

Decisions: PostgreSQL via Supabase is the single production database; Supabase Auth and private Storage are supporting services. IndexedDB is development-only, synthetic by default; no production shadow database or offline sync in initial release. One private workspace per account, no sharing; 2D graph, no separate sphere database. Self-Strings connect any two distinct nodes; Connections have >=2 unique ordered members; first UI pairs, optionally edit n-ary in FE-05 if validated. These are proposed defaults from Master Plan D01–D10, not all previously explicit owner decisions. Preserve strict grayscale; ADR 0002 permits only achromatic glass material gradients, not decorative gradients. Private cache, explicit personal-context consent, revision-specific reveal. No production auth, providers or hosted database until backend phase. A local compatibility spike is permitted during FE-03A and required before FE-12 acceptance; if Docker/local Supabase unavailable, record a blocker rather than claiming compatibility.

## C02 — Layer boundary and composition

```
React components -> feature hooks / TanStack Query -> application ports
                       |                            |
                 transient Zustand            adapter chosen once
                                             /                 \
                                     IndexedDB mock        HTTP /api/v1
                                                            -> server services
                                                            -> PostgreSQL/Auth/Storage
                                                            -> durable worker -> Groq structured generation (no external retrieval provider)
```

Keep existing root Next.js app; expand `src/domain/` into domain/content/contracts as needed. `src/application/ports/` interfaces, services and policy-independent validation; `src/adapters/mock/` IndexedDB + deterministic fake job/auth services; `src/adapters/http/` browser-safe fetch adapter; `src/server/` server-only DB/auth/providers, never imported by browser; `src/features/` hooks and UI. Select adapters via explicit app composition, not conditionals in each screen. Mock-only build uses demo banner; production build must fail closed if mock mode or fixture imports are enabled. No credentials in NEXT_PUBLIC except public Supabase URL and publishable key (when needed). No personal payload in URLs or persistent query cache. Test mock and HTTP adapters against the same operation semantics. SQL migrations generate separate DB types; Zod schemas are canonical runtime DTO validation, inferred TS types, not generated database rows. Map allowlisted fields explicitly at boundary.

## C03 — Naming, IDs and physical mapping

Preserve existing FE-02 UI vocabulary; DB vocabulary follows original Master Plan. API uses camelCase and frontend values; DB snake_case. Do not mix the two vocabularies in components. `id` is UUID string, generated via crypto.randomUUID() or validated server ID; mock seeds use fixed UUIDs. Convert all fixture references, layouts, selection and tests together, never just replace node IDs. Labels such as CN-01/SS-01 are display aliases only, not keys. All timestamps ISO-8601 UTC over API, timestamptz in DB. User-editable resources use positive integer `version`, starting at 1; mutations use `expectedVersion`. Optional cleared fields are null; omitted PATCH fields unchanged. Create input cannot set workspace/creator/version/status of server-owned operations. Read DTOs may expose workspaceId if needed for cache scoping; never trust it for authorization. Dimensions become open-ended nullable strings (existing five choices are suggestions). Tags are normalized nonempty strings with bounded length/count. Limit text/JSON size before storage. Title may be derived locally from a personal thought; blank formal title invalid; Self-String title nullable, fallback label for rendering.

| Domain/API | PostgreSQL | Notes |
|---|---|---|
| kind `observation` | `observations.kind = standard` | existing UI kind |
| kind `self-observation` | `observations.kind = self_observation` | optional rawContext |
| kind `connection` | `connections.kind = structured` | independent ID |
| kind `self-string` | `connections.kind = self_string` | exactly two nodes |
| origin `manual`, `ai_generated`, `self_observation` | same | self only for personal nodes |
| safeSummary | safe_summary | replaces ambiguous FE-02 description for formal preview; personal raw text separate |
| rawContext | raw_context | user document, not generated |
| rationale | rationale | personal string text |
| memberIds | connection_members ordered by ordinal | no stored source/target pairs |
| activeRevisionId | active_revision_id | nullable; same entity FK |
| createdAt / updatedAt | created_at / updated_at | server authoritative |
| layout.positions | graph_layout_positions | per node per layout |
| view `canvas`, `focus`, `cluster`, `sphere` | graph_layouts.view_key | preserve existing src/config/views.ts |
| relationship style | style JSONB | approved grayscale tokens, weight, dash; no raw CSS |
| user rich content | notes.content / research_entries.content | versioned TipTap JSON wrapper |
| stage1 / stage2 | private observation/connection_revisions | content only via safe DTO |
| stage2 reveal | observation_reveals / connection_reveals | user + revision |

Proposed TS shapes (illustrative, implement as strict Zod schemas in FE-03A; `UUID`, `ISODate`, `RichDoc`, `Stage1`, `Stage2` defined below):

```ts
type EntityRef = {type:'observation'|'connection'; id:UUID}; // type denotes table family, not kind
type Versioned = {id:UUID; version:number; createdAt:ISODate; updatedAt:ISODate};
type ObservationBase = Versioned & {title:string; safeSummary:string; dimension:string|null; tags:string[]; status:'draft'|'ready'|'archived'; activeRevisionId:UUID|null};
type Observation = ObservationBase & (
  {kind:'observation'; origin:'manual'|'ai_generated'} |
  {kind:'self-observation'; origin:'self_observation'; rawContext:RichDoc|null});
type RelationshipBase = Versioned & {safeSummary:string; memberIds:UUID[]; status:'draft'|'ready'|'archived'; activeRevisionId:UUID|null};
type Connection = RelationshipBase & (
  {kind:'connection'; title:string} |
  {kind:'self-string'; title:string|null; rationale:string; style:LinkStyle});
type LinkStyle = {tone:'muted'|'normal'|'strong'; weight:number; dash:'dashed'|'solid'};
type GraphNodeDTO = {id:UUID; kind:Observation['kind']; origin:Observation['origin']; title:string; safeSummary:string; dimension:string|null; tags:string[]; linkCount:number; status:Observation['status']; generationState?:JobState};
type GraphLinkDTO = {id:UUID; kind:Connection['kind']; title:string|null; safeSummary:string; memberIds:UUID[]; style?:LinkStyle; status:Connection['status']};
type Layout = {id:UUID; viewKey:'canvas'|'focus'|'cluster'|'sphere'; positions:Record<UUID,{x:number;y:number;pinned?:boolean}>; viewport:{x:number;y:number;zoom:number}; version:number; updatedAt:ISODate};
type Stage2Projection = {state:'not_generated'; revisionId:null} | {state:'locked'; revisionId:UUID} | {state:'revealed'; revisionId:UUID; content:Stage2};
type Learning = {revisionId:UUID|null; stage1:Stage1|null; stage2:Stage2Projection; sources:SourceDTO[]};
type ObservationDetail = {entity:Observation; learning:Learning};
type ConnectionDetail = {entity:Connection; learning:Learning; members:GraphNodeDTO[]};
type JobState = 'queued'|'retrieving'|'generating'|'validating'|'publishing'|'retry_wait'|'succeeded'|'failed'|'cancelled';
type JobDTO = {id:UUID; state:JobState; operation:GenerationOperation; target:EntityRef|null; result:EntityRef|null; safeErrorCode:string|null; retryable:boolean; updatedAt:ISODate};
```

Graph DTO is a safe projection, NOT a DB row or a workspace detail. FE-02 `GraphDataset` can be adapted as a renderer projection input but must be built from safe graph DTOs, not from complete revision records. Adapter resolves label fallbacks, positions and pairwise edges. React Flow edge IDs can be derived from relationship ID/member IDs; all segments select the same relationship. Graph snapshot `{nodes, relationships, layout, counts, nextCursor}` counts are explicitly total authorized or current slice; bounded page, no dangling rendered endpoints; partial view indicates omitted members. Workspace detail and list access go through ports. Invalidation on mutation, no global duplicate durable state.

## C04 — Canonical document formats

AI research and user writing use distinct schemas but share renderer primitives. Both store source LaTeX, not generated HTML. JSON objects use `schemaVersion: 1`; never silently replace unknown version with empty doc. Upcast explicitly; preserve original and show readable unsupported version message. Strict discriminated unions, recursion/size/length limits; unknown blocks rejected on generation and graceful unsupported fallback on legacy read. Validate source and entity references server-side, workspace-scoped.

AI rich blocks v1 (required in FE-04 / FE-06): heading (level 2–4, text), paragraph (inlines array), list (ordered, items of inline arrays), math_block (latex), code (language, code), table (headers string[], rows array of inline-cell arrays), quote (inlines, sourceIds), definition (term, explanation inlines), callout (label, blocks limited to simple block subset), image (attachmentId, alt, optional caption), entity_reference (entityRef, label). Inline union: `{type:'text',text}`, `{type:'math_inline',latex}`, `{type:'citation',sourceId}`, `{type:'entity_reference',entityRef,label}`; optionally bold/italic flags on text. Timelines are typed semantic arrays rendered via same primitives. No arbitrary HTML, raw JS, SVG markup, iframe, executable code or arbitrary CSS. Charts/diagrams are optional later validated data specs; placeholder only if unsupported. Links accept safe protocols; citations resolved only from authorized `sources` list.

```json
{"schemaVersion":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Energy is related to mass by "},{"type":"math_inline","latex":"E=mc^2"}]},{"type":"math_block","latex":"F(\\omega)=\\int_{-\\infty}^{\\infty}f(t)e^{-i\\omega t}\\,dt"}]}
```

`RichBlocks = {schemaVersion:1, blocks:Block[]}`. Required stage semantic sections retain Master Plan §7.3 names; textual rich sections use RichBlocks instead of plain strings. AI content is immutable after publication. `Stage1` fields: schemaVersion, originators array `{name,context:RichBlocks,sourceIds:UUID[]}`, historicalPeriod:string|null, originalContext, significance, bottleneck, problemStatement (RichBlocks), investigationQuestions:RichBlocks[], sourceIds:UUID[]. `Stage2`: schemaVersion, coreSolution, mechanism (RichBlocks), timeline array `{period,event:RichBlocks,sourceIds}`, originalBreakthrough:RichBlocks|null, intermediateWorkarounds, modernDevelopments, limitations, crossDimensionalFraming (RichBlocks[]), claims array `{text:RichBlocks,sourceIds,evidenceType:'fact'|'interpretation'|'hypothesis'|'analogy',verification:'supported'|'partial'|'uncertain'}`, sourceIds. For structured Connection additionally `relationshipDetails` with sharedPrinciples/similarities/differences/analogyLimits (RichBlocks[]) and evidence `{claim:RichBlocks,sourceIds,caveat:RichBlocks|null}[]`; only Stage2. Optional AI research for self kinds uses same semantic structure when applicable and preserves raw content. Formal generated revision requires both stages; manual draft may have neither, or Stage1 only, or both; never mark ready if required stages missing. No Stage2 without Stage1. If Stage1-only manual draft, Stage2 state not_generated (revisionId null in Stage2 projection, enclosing Learning retains revisionId).

User `RichDoc = {schemaVersion:1, doc:TipTapJSON}`. Pin editor schema and version. TipTap `inlineMath` and `blockMath` with `attrs.latex` and `codeBlock` with text content; headings, lists, table, safe links, attachment-backed image node (store attachment ID, not expiring URL), entity reference extension. `rawContext`, note content and research entries all use this wrapper. TipTap doc node always exists even when empty. For example:

```json
{"schemaVersion":1,"doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"My hypothesis"}]},{"type":"blockMath","attrs":{"latex":"\\frac{d}{dx}x^2=2x"}}]}}
```

JSON serializes backslashes automatically. KaTeX `trust:false`, bounded expansion/size and expression length, accessible math output, readable fallback and copy LaTeX. Do not execute code or embed unsanitized HTML. Validate round-trip equality of parsed LaTeX strings and documents across both adapters. Rendering is deterministic and theme-aware. User can copy a revealed AI block to own editable notes explicitly; source link/attribution preserved; no background AI overwrite.

## C05 — Service / endpoint / storage matrix

All paths below relative to `/api/v1`. All application operations asynchronous, even mock; methods take typed arguments with optional AbortSignal for reads. Ports can be grouped but operation names and semantics are stable. Use envelope `{data,meta?:{nextCursor,total?}}` or `{error:{code,message,requestId,fieldErrors?}}`; HTTP 400 invalid JSON, 401 no session, 404 absent or other workspace, 403 authenticated forbidden action (admin/consent), 409 stale version/idempotency conflict, 422 domain validation, 429 rate/quota, 503 transient. Never use HTTP 200 for errors. Mutation idempotency key for creates/jobs/reveal and explicit retries; same key/same canonical input returns prior result, different input = 409. Server context derives authenticated user/workspace. Default reads private/no-store where sensitive; auth-scoped query keys; clear cache on logout/workspace switch. Pagination `(updated_at,id)` or explicit immutable stable sort key, bounded page size default 50 max 100; graph bounded separately. Avoid prefetch locked content. Keep route params UUIDs only.

| Operation / port | Method and path | Tables / service | Frontend milestone |
|---|---|---|---|
| auth.getSession/signIn/signUp/signOut/reset | Supabase Auth SDK/server callbacks (mock adapter same outcomes), GET /session for safe context | auth.users, profiles, workspaces, members | FE-03A/11 |
| graph.getGraph(filters,cursor) | GET /graph | observations, connections, members, layouts | FE-03B/07 |
| observations.list/create | GET/POST /observations | observations | FE-03B |
| observations.get/update | GET/PATCH /observations/:id | observations + authorized revisions/sources | FE-03B/04 |
| observations.previewDelete/archive | GET /observations/:id/delete-preview; DELETE /observations/:id with expectedVersion | graph + typed links; archive transaction | FE-03B |
| connections.list/create | GET/POST /connections | connections, connection_members | FE-03B/05 |
| connections.get/update | GET/PATCH /connections/:id | connections, members, gated research | FE-03B/05 |
| connections.previewDelete/archive | GET /connections/:id/delete-preview; DELETE /connections/:id | same, archive transaction | FE-03B |
| learning.saveManualRevision | POST /observations/:id/revisions or /connections/:id/revisions | private revisions, source links, active pointer | FE-04/05 |
| learning.reveal | POST /observations/:id/reveal or /connections/:id/reveal | per-kind reveals; returns authorized learning | FE-04/05 |
| learning.listRevisions | GET /observations/:id/revisions or /connections/:id/revisions | safe revision metadata, no raw stages | FE-06 |
| learning.getRevision | GET /observations/:id/revisions/:revisionId or /connections/:id/revisions/:revisionId | gated detail for selected immutable revision | FE-06 |
| research.list/create/get/update/delete | GET/POST /research-entries, GET/PATCH/DELETE /research-entries/:id | research_entries | FE-04/05 |
| sources.list/create/link/unlink | GET/POST /sources; POST/DELETE /observations/:id/sources/:sourceId or /connections/:id/sources/:sourceId | sources, typed joins; manual pre-reveal links only via UI | FE-04/05 |
| layouts.get/patch | GET/PUT /layouts/:viewKey | graph_layouts, positions | FE-03B/07 |
| clusters.list/create/update/delete | GET/POST /clusters; PATCH/DELETE /clusters/:id | clusters, members | FE-07 |
| notes.list/create/get/update/delete | GET/POST /notes; GET/PATCH/DELETE /notes/:id | notes and typed link tables | FE-08 |
| checklists.list/create/update/delete | GET/POST /checklists; GET/PATCH/DELETE /checklists/:id | checklists | FE-09 |
| tasks.list/create/update/delete/reorder | GET/POST /checklist-items; GET/PATCH/DELETE /checklist-items/:id; POST /checklists/:id/reorder | checklist_items, typed links | FE-09 |
| attachments.intent/finalize/read/remove | POST /attachments/upload-intent; POST /attachments/:id/finalize; GET /attachments/:id/read; DELETE /attachments/:id | attachments, typed links, private Storage | FE-04/08 |
| jobs.create/get/list | POST/GET /generation-jobs; GET /generation-jobs/:id | generation_jobs, cache, queue, usage | FE-06 |
| jobs.cancel/retry | POST /generation-jobs/:id/cancel or /retry | jobs, quota, queue | FE-06 |
| suggestions.list/accept/reject | GET /suggestions; POST /suggestions/:id/accept or /reject | suggestions, connections | FE-07 |
| collections CRUD | GET/POST /collections; GET/PATCH/DELETE /collections/:id | collections, typed links | FE-10 |
| profile.get/update, activity.list | GET/PATCH /profile; GET /activity | profiles, safe counts/activity | FE-10 |
| settings.get/update | GET/PATCH /settings | profiles.preferences | FE-10 |
| credentials.list/put/delete/test | GET /credentials; PUT/DELETE /credentials/:provider; POST /credentials/:provider/test | private user_credentials | FE-10 |
| usage.get | GET /usage | safe aggregates | FE-10 |
| account.export/delete | POST /account/export; POST /account/delete | authorized export + deletion job | FE-10 |
## C08 — FE-03A-R2 contract hardening (2026-12-13)

Owner-approved clarification of C03/C04/C05. Field names above are unchanged;
the following adds required mutation semantics and tightens the v1 personal
document profile. Changes are **breaking for method callers**, not for stored
DTO field names.

### Idempotent creation

```ts
type MutationOptions = { idempotencyKey: string; signal?: AbortSignal };
type IdempotencyOperation = 'create:observation' | 'create:connection' | 'create:research';
```

- All create operations accept `MutationOptions`; `idempotencyKey` is required and
  8–128 chars of `[A-Za-z0-9._:-]`.
- Scope is `(authorized workspaceId, authenticated userId, operation, key)`.
- Same key + equivalent canonical request returns the original committed DTO and
  identifier. Same key + different request returns typed `conflict` (409).
- Creation and idempotency registration are one transaction. Failed validation
  or persistence leaves neither an entity nor an idempotency record.
- Concurrent same-key requests must not create duplicates; exactly one logical
  resource exists and other callers receive that resource.
- Records survive reloads and are never exposed across workspace/user scope.
- Application services generate one key per logical operation when the caller
  does not supply one; retries must reuse that key.
- Retention: implementation-defined; recommend at least 30 days for creates and
  not shorter than the entity's retry window. Removal must not remove entities.

### Versioned personal-research deletion

```ts
type VersionedDeleteOptions = { expectedVersion: number; idempotencyKey?: string; signal?: AbortSignal };
research.deleteEntry(id, VersionedDeleteOptions)
```

- Ownership lookup, expected-version check and delete occur in one transaction.
- Stale version -> typed `conflict`; absent/other-workspace -> `not_found`.
- Concurrent edit and delete serialize; exactly one may succeed at one version.
- No partial deletion or silent loss of a newer edit.

### Personal-document profile v1 (TipTap-compatible)

- Allowed nodes: `doc`, `paragraph`, `text`, `heading`, `bulletList`,
  `orderedList`, `listItem`, `blockquote`, `codeBlock`, `horizontalRule`,
  `hardBreak`, `table`, `tableRow`, `tableHeader`, `tableCell`, `image`,
  `inlineMath`, `blockMath`, `entityReference`.
- Allowed marks: `bold`, `italic`, `underline`, `strike`, `code`, `link`.
  Only text nodes may carry marks. `link` requires `attrs.href` with
  `http:`, `https:` or `mailto:`; `javascript:`, `data:`, `vbscript:` and
  `file:` are rejected.
- Explicit attrs: heading level 1–4; ordered-list start 1–100000; code-block
  language ≤40 chars; table cell/header colspan/rowspan 1–20; image attachment
  UUID + alt ≤500 + bounded width/height; math latex; entity reference.
  All other node/mark attrs are rejected (no extension/event-handler attrs).
- Nesting: doc contains block nodes; paragraphs/headings contain inline nodes;
  lists contain list items; code blocks contain text; tables contain rows;
  rows contain cells; cells/list items/blockquotes contain block nodes.
- Limits: serialized doc 512,000 chars, depth 64, nodes 2,000, total text
  512,000, node attr payload 4,000, math node attr payload 24,128 (raw LaTeX is
  capped at 4,000 characters independently; the larger bounded allowance covers
  JSON quoting/escaping), mark attr payload 1,000, LaTeX 4,000.
- LaTeX is stored as original source and round-trips exactly. Rendered KaTeX
  HTML is never canonical. Unsupported legacy v1 documents are reported as
  typed `unsupported`; they are not silently deleted or rewritten.
- Server must implement equivalent validation before JSONB persistence.

### Runtime adapter configuration

- `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE` = `demo` (default) or `api`.
- API mode requires `NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL`; missing URL is a hard
  configuration error, never a demo fallback.
- `SYMPOSIUM_DEPLOYMENT=production` with demo mode is rejected at startup.
- Features consume an adapter-neutral `ApplicationRuntime` (session, knowledge
  service, optional demo capabilities). API composition later supplies HTTP
  ports without importing `DemoRuntime`, IndexedDB or fixture modules.

### System 2 responsibilities

Add unique `(workspace_id,user_id,operation,idempotency_key)` scope with request
hash and result reference; perform create + registration in one transaction;
return 409 on key/hash mismatch; apply 30-day-plus retention; use versioned
deletes; enforce this document profile server-side; run the updated PostgreSQL
spike before BE-01.

### FE-04-R2 addendum — creation recovery and attachment lifecycle (2026-12-18)

Non-breaking additive clarifications (see `docs/FE-04-R1-HANDOFF.md` §8 and
`docs/FE-04-R2-CORRECTIVE-REPORT.md`):

- **Creation recovery lookup:** clients need an authorized read-only way to
  resolve `(workspace, actor, "create:research", key)` without rotating keys.
  Browser service contract: `resolveResearchCreation(idempotencyKey)` →
  `{status:"unused"} | {status:"created", entry} | {status:"missing", entryId}
  | {status:"unavailable", entryId}`. Same-key/different-hash `create` still
  returns `conflict` (409). Idempotency records must remain resolvable as
  `missing` when the committed result entity is later deleted, and must never
  delete entities. HTTP route naming is deferred to System 2 coordination; no
  existing endpoint shape changes.
- **Local draft v3:** `StoredResearchDraft` schema v3 persists entry UUID,
  committed base version, creation key, draft/workspace/actor/entity/type identity
  and pending content; v1/v2 drafts migrate client-side without deletion. This
  is frontend-local storage detail, not a server DTO.
- **Attachment finalize/remove serialization:** finalize must process bytes
  before the final authoritative write, then atomically verify the intent still
  exists in `pending` state with matching workspace/actor/entity ownership and
  transition it to `ready`; removal must atomically delete the metadata and
  prevent orphan binary storage. Removed/invalidated intents fail with typed
  `not_found`/`conflict`/`validation`. Repeated finalization of `ready` returns
  the prior result without rewriting; failure marking cannot downgrade `ready`.
- **Unsupported/malformed research rows:** classify each row before sorting;
  return valid entries plus safe unavailable descriptors (`invalid_record` for
  malformed metadata, `unsupported_document` for unsupported documents) with
  deterministic ordering (`updatedAt` desc/id asc; unavailable id asc), never
  leak private content or rewrite/delete malformed rows. Rows without a valid
  UUID are skipped untouched.

| admin.jobs/usage/audit/health | GET /admin/jobs, /admin/usage, /admin/audit, /admin/health | safe admin projections | FE-11 |
| admin.sponsors/settings | PATCH /admin/sponsors/:userId; GET/PATCH /admin/settings | sponsor_grants, admin_settings, audit | FE-11 |

CreateObservation `{kind,title?,safeSummary?,dimension?,tags?,rawContext?}` discriminated; manual/formal title required, self title derived from raw text if missing; no AI origin from client. CreateConnection `{kind,title?,memberIds,safeSummary?,rationale?,style?}`; formal title required, self optional. Patch types allow only editable fields + expectedVersion; relationship membership replace atomically with parent version. Delete preview returns affected relationship/note/task/source counts and version; stale preview = 409; archive all incident relationships together (preserve original membership and historical meaning), no implicit permanent deletion. Layout patch `{expectedVersion,positions:[{observationId,x,y,pinned?}],viewport?}`; positions are changed set, not all nodes; new layout version starts 1 through get/create; never overwrite unseen nodes. Focus context in URL `focusId` and view key; one layout per view in first release. Notes/task/collection link arrays are typed `EntityRef[]`; replace junction rows transactionally. Rich-text PATCH includes expectedVersion; server returns latest safe version on conflict via authorized GET. SourceDTO includes id,title,url nullable,authors,publisher,publishedAt,retrievedAt,sourceType,permitted snippet,visibility for this reference, citationKey where applicable; no post-reveal record in locked response. Attachment intent includes EntityRef or typed note/research/source owner, filename,mime,size; server generates path; mock object URL lifetime/revoke managed; finalize returns attachmentId and state; persistent docs only store attachmentId. Read returns short-lived authorized URL, never saves it in doc. Upload delete/cleanup asynchronous recovery; metadata states pending/ready/deleting/failed.

Job input discriminated `operation: 'observation'|'connection'|'enrich_self'|'analyze_string'|'suggest_links'|'refresh'`; topic or memberIds or target with expected version/revision, language/options, provider mode (`byok` or `sponsored`), consent receipt for private context; backend derives exact private selection, never accepts arbitrary ownership. Fake mode uses synthetic topics/no network; stage lifecycle and retry/cancel, quota error and conflict simulate real shape. Create returns 202 and safe JobDTO; polling stops terminal, cancellable and backoff. Generation jobs do not overwrite user raw content or silently create links. Suggestions accept once, reject no graph mutation. Credentials response metadata only `{provider,configured,maskedSuffix,updatedAt}`; mock uses canned fake status, never captures real secrets. Profile settings typed preferences including appearance, locale, default provider mode, notifications flags (delivery deferred); user can't change admin role or quota. Export default safe, honors reveals; account delete reauth and explicit irreversible confirmation, mock only demo reset.

## C09 — FE-06 simulated generation addendum (2026-12-19)

Owner-authorized additive contracts for FE-06; C03/C04/C05 field names and
envelopes are unchanged. The running frontend still uses the IndexedDB demo
adapter and does not activate HTTP generation or any external provider.

### Generation boundary (adapter-neutral)

- `GenerationRepository` port:
  `createJob(input, MutationOptions)`, `getJob(jobId)`, `listJobs(filter?)`,
  `cancelJob(jobId)`, `retryJob(jobId)`.
- `CreateGenerationJobInput`: `{operation, target: EntityRef,
  expectedEntityVersion?}`. Operations reuse C05's union
  (`observation | connection | enrich_self | analyze_string | suggest_links |
  refresh`). FE-06 implements `observation`, `connection` and `refresh` only;
  remaining operations are rejected with a typed `unsupported` error until a
  future provider exists. `refresh` requires an existing research revision.
- Job states reuse C03 `JobState` exactly (`queued`, `retrieving`,
  `generating`, `validating`, `publishing`, `retry_wait`, `succeeded`,
  `failed`, `cancelled`). Happy path: `queued → retrieving → generating →
  validating → publishing → succeeded`; failures may transition to `retry_wait`
  (explicit retry) or `failed`; cancellation is allowed before terminal and
  must never publish.
- `GenerationJobDTO` mirrors C03 (`id`, `state`, `operation`, `target`,
  `result`, `safeErrorCode`, `retryable`, `updatedAt`) and adds safe additive
  fields: `createdAt`, `revisionId`, `attempt`, `maxAttempts`. Job responses and
  progress never contain Stage 1/Stage 2 content, locked sources, source
  metadata, citation payloads or stack traces. `safeErrorCode` values are
  bounded tokens (`fixture_unavailable`, `invalid_content`, `stale_entity`,
  `membership_changed`, `entity_archived`, `publication_failed`,
  `simulated_transient`, `cancelled`, `retry_exhausted`).
- Generation idempotency reuses the C08 ledger and scope key
  (`workspaceId + userId + operation + idempotencyKey`) with additive
  operations `generate:observation`, `generate:connection`,
  `generate:refresh`. Repeated keys replay the original job; the same key with
  a different canonical request is a conflict; at most one nonterminal job may
  exist per actor/target.
- Simulated demo adapter (`MockGenerationRepository`) persists checkpoints in
  IndexedDB schema v5 store `generationJobs` and advances only when polled or
  stepped; phase timing is persisted metadata, never a decorative timer.
  Publication validates both stages with the approved Zod content schemas,
  rechecks target version/status and (for Connections) canonical ordered
  membership and member input versions inside the publication transaction, then
  atomically writes revision, revision-local sources/links, active pointer,
  entity status/version and job success. Any failure rolls back all publication
  writes; no partial revision or dangling pointer is possible. Regeneration
  always creates a new immutable revision; new revisions start locked with
  independent reveal records.
- Demo-only fault/barrier controls and read-only query-cache inspection are
  mounted only by the IndexedDB demo composition root (`__SYMPOSIUM_DEMO__`) and
  must not exist in API/production composition. Raw local storage is not a
  security boundary.

### Learning and revision additive fields

- `LearningRepository.getRevisionLearning(entityRef, revisionId)` is an
  authorized, revision-pinned projection with that revision's own reveal state
  (already present on BE-04's `PostgresLearningRepository`; now promoted to the
  shared port and `KnowledgeServiceApi`). Callers must not overwrite the active
  learning cache with a historical revision's projection.
- `RevisionSummary` keeps its C04 fields and gains optional safe `provenance`
  (bounded string map) and `memberSnapshot` (`{memberIds, inputVersions?}` or
  null) so historical Connection membership and simulated/research provenance
  are displayable. Existing BE-04 responses omitting these fields remain valid.

### FE-06-R1 simulated quota contract (additive, demo policy)

- `GenerationQuotaDTO` (strict, safe metadata only):
  `{scope: "simulated-actor-period", simulated: true, period: "utc-day",
  periodKey: "YYYY-MM-DD", allowance, used, reserved, remaining,
  workspaceUsed, workspaceReserved, canGenerate, state:
  "available" | "approaching" | "exhausted", resetsAt, updatedAt}`.
  `GenerationRepository.getQuota()` / `KnowledgeServiceApi.getGenerationQuota()`
  expose it. It contains no Stage 2 content, source metadata or real billing
  values.
- **Scope and period (demo decision):** bucket key is
  `userId + UTC-day periodKey`; reservations record workspace attribution via
  a per-workspace usage map. Switching demo actors gets an independent bucket;
  the same actor switching workspaces cannot bypass the actor-period allowance.
  Period resets at next UTC midnight; old period buckets remain only to settle
  or release existing reservations. `resetsAt` is returned for UI copy.
- **Synthetic allowance:** default `5` units per actor per UTC day (configurable
  demo/test value; not production policy or pricing). Demo control
  `__SYMPOSIUM_DEMO__.quota.setAllowance(n)` configures new/reset buckets; the
  persisted bucket allowance is authoritative across reloads. `approaching`
  applies when some allowance is used/reserved and remaining is at or below
  `max(1, ceil(allowance * 0.2))`; full allowance is `available`; zero is
  `exhausted`.
- **Accounting semantics (demo policy, future-replaceable):** for cache
  miss/bypass/invalidated/incompatible/unavailable jobs, `createJob` atomically
  reserves 1 unit with job creation (`quotaState: "reserved"`). On successful
  publication the reservation settles to `consumed` in the same revision
  transaction. Any failure transition, cancellation or retry-exhaustion
  releases the reservation (`quotaState: "released"`); retry performs a fresh
  atomic quota recheck/reserve before re-queueing. Cache hits reserve/consume
  `0` units (`quotaUnits: 0`, `quotaState: "none"`) and are permitted even when
  the allowance is exhausted, matching the master-plan flow (cache-hit branch
  occurs before quota reservation). Duplicate idempotency replay and active-job
  dedupe never reserve or consume again.
- **Typed rejection:** quota exhaustion returns HTTP-429-compatible
  `SymposiumError("rate_limited", message, {fieldErrors: {quota:
  ["simulated_quota_exhausted"]}})`; UI distinguishes it with
  `isSimulatedQuotaExhaustedError`. Rejection creates no job, revision,
  idempotency record or cache entry. Existing research/personal data remains
  accessible.
- **Recovery (FE-06-R2 semantics):** demo-only reset control (`reset simulated
  quota`) recreates the current actor-period bucket with the configured demo
  allowance only when **no outstanding reservations** exist for that
  actor-period bucket (verified both from the persisted bucket `reserved`
  count and by scanning pending jobs with `quotaState: reserved` for the
  period). If reservations exist, reset is rejected transactionally with
  `SymposiumError("conflict", message, {fieldErrors: {quota:
  ["simulated_quota_reset_blocked"]}})`; nothing is replaced and pending jobs
  remain intact. Older-period reservations are separate buckets and do not
  block/reset incorrectly after UTC rollover; resets apply to the current
  period only. Repeated resets without reservations are idempotent;
  simultaneous resets are serialized. Reset availability is communicated in
  the generation panel/demo controls and restored after reservations resolve;
  stale tabs still hit the authoritative repository rejection. Absent in API
  composition and never a production client capability.
- **Accounting invariants (FE-06-R2):** every persisted bucket maintains
  nonnegative integer `used`/`reserved` with `used + reserved <= allowance`;
  reserve/release/settle transactions validate these invariants and throw an
  internal error rather than clamping counters to hide drift. Every
  outstanding reservation must own a valid bucket/workspace usage entry and is
  settled or released at most once, against its originating `quotaPeriodKey`.
  Reset cannot reduce configured allowance below outstanding obligations
  because it is rejected until reservations resolve; a later reset applies the
  configured allowance to a fresh bucket only after obligations are gone.
  Cache-hit jobs (`quotaUnits: 0`, `quotaState: "none"`) do not block reset and
  remain free of quota on publication.

### FE-06-R1 simulated cache contract (additive, demo policy)

- `GenerationJobDTO` gains optional `cacheStatus: "miss" | "hit" | "bypass" |
  "invalidated" | "incompatible" | "unavailable" | null`; job records also
  persist internal `cacheKey`, `quotaUnits`, `quotaState`, `quotaPeriodKey`.
  Job DTOs/progress responses never contain cached documents or Stage 2.
  `GenerationCacheRecord` stores validated template content
  (Stage 1 + Stage 2 + fixture source definitions + provenance) and safe
  metadata (`schemaVersion`, `policyVersion`, `fixtureVersion`, `fixtureKey`,
  `hitCount`, `lastHitAt`); it is never returned directly by a public query.
- **Cache identity:** canonical hash over cache schema version (`1`), policy
  version (`fe06-r1.1`), workspace id, requesting actor id (audience scope),
  entity type/operation, `fixtureKey`, expected fixture version, language
  default, and relevant normalized inputs:
  - Observation: conservative NFKC/trim/case-fold/whitespace-collapsed title.
  - Connection: ordered array of `{memberObservationId, normalizedTitle,
    memberVersion}` in canonical membership order.
  Raw client titles alone are never authoritative; entity ids are not part of
  Observation identity (enabling reuse for a new entity with identical
  input) but member identity/version/order is part of Connection identity. The
  demo hash is a deterministic non-cryptographic local key; production must
  use a cryptographic canonical hash. Cache records are keyed
  `workspaceId:userId:cacheKey` (no cross-actor or cross-workspace reuse).
- **Canonical identity verification (FE-06-R2):** cache records store a
  `canonicalIdentity` JSON string of the full canonical identity object, and
  job records retain `cacheIdentity` for the in-flight request. Lookup and
  publication require exact equality of `canonicalIdentity` with the expected
  identity in addition to the hash key match, scope, fixture key/version,
  schema/policy version and validated payload. A hash match with differing
  canonical inputs, or a legacy/extracted record without canonical identity
  evidence, is rejected conservatively as `incompatible` and repaired by a
  fresh generation. Cache record writes without identity evidence are skipped
  for legacy pending jobs; cache-hit legacy jobs fail conservatively with
  `cache_unavailable` rather than reusing unverified content. Store schema
  remains v6 (field is additive/optional for legacy records).
- **Lookup/status:** cache lookup happens after entity validation and
  idempotency/active-job checks but before quota reservation. `refresh`
  (explicit regeneration) always bypasses cache reads (`bypass`) and writes the
  fresh validated result at publication. Valid compatible entry → `hit`;
  missing entry with a prior job for the same target using a different key →
  `invalidated`; metadata/schema/policy/fixture mismatch → `incompatible`;
  malformed/unvalidatable cached payload → `unavailable`. Incompatible/
  unavailable entries are treated as misses, fresh fixture output is generated
  and the cache entry is repaired atomically at publication.
- **Hit behaviour:** cache hits skip `retrieving`/`generating` phases
  (`queued → validating → publishing → succeeded`), still validate cached
  content against the approved Zod/source/spoiler rules inside the publication
  transaction, then publish a **new immutable revision** for the target entity
  with fresh revision-local source UUIDs and independent locked Stage 2/reveal
  state. Cached content is never copied into another actor's or entity's
  research, reveal records or personal research. Cache hits are free of
  simulated quota per the master-plan cache-hit/quota-miss branch; explicit
  regeneration (`refresh`) and cache-miss paths consume quota. Concurrent hit
  publications are serialized transactionally and increment `hitCount` once per
  successful publication; failed/cancelled/stale/archived hit jobs roll back
  cache metadata and publish nothing.
- **Invalidation:** changing relevant Observation input (title), Connection
  membership/order or member version changes cache identity; old entries remain
  preserved for historical inputs but cannot be selected as current. A policy/
  schema bump or corrupt entry is reported as incompatible/unavailable rather
  than reused. Cache entries contain both stages locally; all spoiler
  protections remain those of the learning projection, job DTO, search and
  previews (raw demo storage is not a production security boundary).

### Future AI integration requirements

- Implement the same `GenerationRepository` port through an authorized HTTP /
  durable-worker adapter; return the same safe JobDTO shape and never include
  Stage 2 or locked source metadata in job/progress responses.
- Replace fixture resolution with the real retrieval/generation pipeline while
  retaining: strict structured-content validation, provider output treated as
  untrusted, source-ID authorization, spoiler separation, bounded retry,
  cancellation checkpoints, quota/rate errors, immutable revision publication,
  freshness/membership checks and revision-scoped reveals.
- Store genuine provenance (provider/model/prompt version) rather than the
  `simulated-demo` marker; the UI already labels simulated provenance and can
  display real provenance through the same optional summary field.
- Add HTTP contract tests for duplicate idempotency, stale publication,
  cancellation, archival, actor/workspace/revision spoiler canaries, quota
  races and cache reuse/invalidation before enabling the real adapter. Do not
  ship demo fixtures/globals in production.
- Implement production quotas and caching per DB D08/D09: server-side quota
  buckets/grants with atomic reservation/settlement/release (user and global
  budget locks, expiry recovery) and a workspace-scoped durable generation
  cache keyed by cryptographic canonical input hash + provider/model/prompt/
  schema/retrieval versions with typed artifact links. Cache hits must still
  publish/attach authorized content with fresh entity-local sources and no
  copied reveal state; real billing/provider limits belong exclusively to the
  server, never this demo simulation. Production cache reuse must compare full
  canonical inputs (not just a hash) and admin quota resets must refuse while
  reservations are outstanding or settle them explicitly; no client-side reset
  endpoint in production.

## C06 — Integration acceptance matrix

| ID | Same contract test for local and real adapter | Additional real backend test |
|---|---|---|
| T01 | create self node/string without provider; reload; ID stable | zero provider calls, member tenant FK |
| T02 | create manual formal draft; edit version; invalid fields rejected | SQL checks and RLS |
| T03 | 2/3-member connection, distinct IDs, all edge segments same relationship | atomic writes, wrong tenant/duplicates/partial publish denied |
| T04 | drag saves positions; independent canvas/sphere layout | batch, version conflict, valid node FK |
| T05 | locked Stage2 union has no content; explicit reveal idempotent; other entity still locked | direct API/RSC/cache/search/export/source canary absent; user/revision scopes |
| T06 | publish new revision locks it; previous revealed revision preserved; own hypothesis unchanged | lease + cancellation + atomic publication |
| T07 | rich doc and AI math round-trip exact, malformed block rejected | JSONB round-trip; resource bounds |
| T08 | note/task references, backlink, archive preview, stale conflict | typed junction tenant FK, transactional archive |
| T09 | loading/empty/error/retry, offline or failed save preserves draft | real network/timeouts, no duplicate mutation |
| T10 | account switch clears graph/query/editor; no synthetic data auto-import | two users, anonymous, expired session, admin denial |
| T11 | mock upload/finalize/private read, invalid MIME/size | unauthorized paths and signed URL expiry, orphan cleanup |
| T12 | fake generation success/cancel/retry, quota, cache; consent required | durable queue redelivery/lease, provider limits, quota race, no leak |
| T13 | suggestions accept once and reject no mutation | fingerprint/idempotency, stale inputs |
| T14 | safe credential metadata; export/deletion confirmation | encrypted keys, redacted logs, reauth, real storage cleanup |
| T15 | keyboard and responsive UI, graph perf test | actual staging smoke, real database EXPLAIN and capacity measurements |
| T16 | FE-06 simulated generation lifecycle, validation rollback, duplicate prevention, cancellation, retry, stale membership rejection, archival | durable job lease/redelivery, provider failure/quota, no partial publication |
| T17 | FE-06 revision-pinned historical learning/reveal/sources/membership navigation and simulated provenance labelling | BE-04 parity + real provider provenance + cross-workspace/revision canaries |

Implement shared test runner taking port factory and fixtures, with adapter-specific setup/cleanup. Mock tests do not establish security; SQL/pgTAP, HTTP integration and browser network assertions are mandatory later. A locked canary string must not exist in any response, source title, search snippet or client artifact before reveal. Mock Stage2 fixture may be bundled in demo build; this is only simulated withholding, never security. Do not ship it in real builds.

## C07 — Change control and approval

Before coding, owner approves revised sequence and defaults in C01. Update `AGENTS.md` and master plan roadmap by ADR; don't erase past milestones. Adopt all three docs together. Every change to schema/DTO/enum requires updating both guide mappings and test matrix, migration for DB or IndexedDB, and explicit backwards compatibility plan. No new provider/database without owner approval. Every milestone commits and stops; push only on owner request, no force push or deploy. At handover provide commit, actual commands/results, changed files, decisions, blockers and next task. Maintain one model per milestone; DeepSeek is a proven project-specific candidate, not an unconditional guarantee of future performance.

## C08 — FE-07 additive contract notes (Personal Thinking Sphere)

The following FE-07 additions are strictly additive and do not change existing response semantics, entity kinds or relationship kinds:

- **Idempotency operation:** `create:cluster` added to the operation union. Existing `create:*`, `generate:*` and archive/delete operations are unchanged.
- **Cluster port (`C05 clusters.*`):** `listClusters(signal)`, `createCluster(input, MutationOptions)`, `updateCluster(id, UpdateClusterInput, signal)`, `deleteCluster(id, VersionedDeleteOptions)`. `Cluster` carries canonical `members: { observationId, isPrimary }[]`, version/timestamps and monochrome `style: { tone }`. An observation may be in multiple clusters; at most one membership may be primary across the workspace. Deleting a cluster or removing a member never deletes the Observation or its relationships. Client-side `create:cluster` requests are idempotent with request-hash validation.
- **Suggestion port (`C05 suggestions.*`, D08):** `listSuggestions(filter, signal)`, `generateSuggestions(input, MutationOptions)`, `acceptSuggestion(id, AcceptSuggestionInput, MutationOptions)`, `rejectSuggestion(id, RejectSuggestionInput, signal)`. Suggestions have `proposedKind: "self-string"`, safe `evidence.sharedTerms/summary`, `provenance: { source: "simulated-lexical-demo", safeMetadataOnly: true }`, `state: pending|accepted|rejected`, `fingerprint` and nullable `acceptedConnectionId`. Generation is deterministic and bounded per source from safe graph metadata only (never raw personal context, revisions, sources or Stage 2). Acceptance creates exactly one canonical Self-String atomically and is idempotent under repeated/concurrent calls; rejection mutates no graph data. Generated suggestions are pending until explicit user acceptance.
- **Graph filters/views:** `GraphFilters` (`kinds`, `origins`, `dimensions`, `tags`, `statuses`, `relationshipKinds`, `clusterIds`) are applied to safe GraphSnapshot projections; relationships with any hidden endpoint are omitted. View lenses (`canvas`, `focus`, `cluster`, `sphere`) never modify canonical entities or persisted layouts; Sphere base = Self-Observations + incident Self-Strings + directly bridged formal Observations; opt-in formal expansion is limited to one extra formal hop. Renderer `GraphNode` gains optional presentation-only `primaryClusterLabel`/`clusterCount` (no storage meaning).
- **IndexedDB demo schema v7:** additive stores `clusters`, `clusterMembers`, `suggestions` with workspace-scoped indexes; all v6 stores (observations, connections, layouts, positions, revisions, reveals, sources, research entries, idempotency, attachments, generation jobs, quota, cache) are preserved byte-for-byte. No backend migration or RLS change was made by FE-07.
- **Privacy/authorization:** UI-derived projections/filters are never an authorization boundary. Search query results are not retained in the TanStack Query cache after palette/key changes (`gcTime: 0`). Stage 2 reveal remains actor/workspace/entity/exact-revision scoped; connecting a Self-String grants no reveal.
- **Backend follow-up:** the future HTTP adapter implements the additive cluster/suggestion ports and `create:cluster`; existing adapters remain compatible if they omit them (KnowledgeService returns typed `unsupported`).

## C09 — FE-06 simulated generation contract notes

(Existing C09 notes remain in force; see the FE-06 addendum below.)

## C10 — BE-05 backend implementation addendum (2026-12-21)

Owner-authorized backend implementation of the C05 notes / checklists / tasks / attachments / collections matrix. **No C03/C04/C05 field names, DTOs, enums or semantics change**; FE-06 C09 additions are untouched. The active frontend remains on the IndexedDB demo adapter (HTTP adapter activation stays FE-12).

- **Shared contract additions (additive, frontend-safe types):** `src/domain/notes.ts`, `checklist.ts`, `collections.ts`, `workspace-attachments.ts`; `src/application/ports/workspace-repositories.ts` adds `NotesRepository`, `ChecklistRepository`, `CollectionRepository`, `ActivityRepository`, `AttachmentService`. Existing `src/domain/attachments.ts`, `research.ts`, `graph.ts`, `contracts.ts` are unchanged by BE-05.
- **Concrete HTTP endpoints (relative to `/api/v1`, BE-02 auth cookies + exact-origin CSRF on mutations):**
  - Notes: `GET/POST /notes`, `GET/PATCH/DELETE /notes/{id}` (`DELETE` archives with `{expectedVersion}`); listing supports `q`, `tag`, `status`, `entityType`/`entityId`, limit ≤100/offset and returns lightweight summaries without content.
  - Checklists/tasks: `GET/POST /checklists`, `GET/PATCH/DELETE /checklists/{id}`, `POST /checklists/{id}/items` (Idempotency-Key), `POST /checklists/{id}/reorder`, `PATCH/DELETE /checklist-items/{id}`.
  - Collections: `GET/POST /collections`, `GET/PATCH/DELETE /collections/{id}`, `PUT /collections/{id}/members` (ordered transactional replacement of `EntityRef` members).
  - Activity: `GET /activity?entityType=&entityId=&limit=&offset=`.
  - Attachments (replaces the C05 conceptual `upload-intent`/`read` names with concrete routes): `GET /attachments?type=&id=` (creator-scoped metadata list), `POST /attachments` (`{parent,filename,mime,bytes}` → pending metadata + signed upload ticket), `POST /attachments/{id}/finalize` (server-side binary validation; the DB transition is `service_role`-only), `POST /attachments/{id}/fail`, `GET /attachments/{id}` (metadata + 60 s signed read URL; creator-scoped, ready only), `DELETE /attachments/{id}` (owner tombstone + durable cleanup), `POST /attachments/cleanup?limit=`.
- **Attachment lifecycle contract:** upload intent → direct private Storage upload via signed upload ticket → server finalization (byte count + MIME signature measured server-side; authoritative conditional DB transition) → authorized read via short-lived signed URL → removal/failure/expiry enqueues durable `attachment_cleanup` rows processed by idempotent cleanup. PostgreSQL metadata is authoritative; PostgreSQL and Storage are not atomically transactional; removed/expired/failed intents never become ready (FE-04-R2 race). Bucket `attachments` is private with no permissive Storage policies.
- **Errors:** shared envelope; malformed path UUID → 400 `invalid_request`; unknown/foreign workspace resource → 404; stale `expectedVersion` / idempotency conflict / expired intent → 409; domain validation → 422; direct browser calls to `finalize_attachment` / `complete_attachment_cleanup` are refused (42501).
- **Verification:** pgTAP 17 files / 577 assertions; mapping 19/19; 15 concurrency scenarios; 29/29 gated PostgreSQL contract + recovery parity; `verify:be05` 34 HTTP/PostgreSQL/Storage checks; FE-06 synchronized tree re-verified (334 unit tests, 169 browser checks). Details: `docs/BE-05-WORKSPACE-SERVICES.md`.

## C11 � BE-06 backend implementation addendum (2026-12-23)

Owner-authorized implementation of D02/D09 profile settings, derived statistics,
encrypted provider credentials, sponsorship, usage-policy configuration,
administration and audit. **No C03�C10 field names, DTOs, enums or accepted
behavior change**; the frontend remains on the IndexedDB demo adapter and no
frontend source was modified.

- **Shared contracts (additive, browser-safe):** `src/domain/account.ts`
  (`Provider`, settings/theme/generation/notifications schemas, statistics,
  credential metadata/input/availability, sponsorship, usage summary, admin
  list/settings/provider/usage-policy/audit DTOs and input schemas) and
  `src/domain/credential-policy.ts` (identical precedence to SQL resolution).
- **Account endpoints (authenticated owner; `/api/v1`; existing BE-02 cookies +
  exact-origin CSRF on mutations):**
  - Existing `GET/PATCH /profile` preserved. `GET /profile/statistics` returns
    derived workspace-scoped counts (observations/connections formal/self/
    structured/self-strings/active/archived, research entries, notes, checklists
    + items open/completed, collections, sources, actor-ready attachments,
    activity total/last transcript timestamp); no private content.
  - `GET/PATCH /settings`: versioned typed `appearance.theme` (`obsidian|pearl|
    sand`), `locale`, `generation.defaultProviderMode` (`byok|sponsored`) +
    `language`, notification booleans; partial patch + `expectedVersion`; stale
    ? 409; protected fields rejected 422; direct `profiles.preferences` browser
    writes revoked.
  - `GET /credentials`: metadata for the supported provider (Groq); unconfigured
    entries shown with null masked suffix/updated time. Legacy stored provider
    rows from older deployments are filtered out of responses. `PUT /credentials/{provider}`
    write-only `{apiKey, expectedVersion?}` (strict printable-ASCII/no-whitespace;
    Groq = 512): returns masked metadata only, never plaintext or
    ciphertext. `DELETE /credentials/{provider}` idempotent revocation.
    `POST /credentials/{provider}/test` validates supplied format or decrypts the
    stored credential locally; `connectivityTested` is always `false` (no paid
    provider request in BE-06).
  - `GET /credentials/availability`: per-provider `{available, source:
    personal|sponsored|null, reason}`. Precedence: provider disabled ? usage
    policy disabled ? personal preferred (never falls back) ? sponsored disabled
    ? sponsorship not active ? sponsored credential unavailable ? sponsored.
  - `GET /sponsorship`: own grants and per-provider `sponsoredEligible`/reason.
  - `GET /usage`: `liveUsageAvailable:false`, `period:"utc_day"`, effective
    configured limits, personal credential metadata and sponsor grants; no
    fabricated usage rows. The FE-06 demo quota (5/actor/UTC day) is not
    production policy.
- **Administrative endpoints (all require verified `private.admin_roles` admin;
  every `admin_api` RPC re-verifies admin inside PostgreSQL; non-admin ? 403):**
  - Bounded cursor lists (`limit` 1�100, default 50; opaque base64url cursor;
    malformed/tampered ? 400): `GET /admin/users`, `GET /admin/sponsors`
    (`userId`/`provider` filters), `GET /admin/usage-policies`,
    `GET /admin/audit` (`action`/`targetType` filters).
  - `PATCH /admin/sponsors/{userId}` `{provider, active, dailyUnits?,
    monthlyUnits?, concurrencyLimit?, expectedVersion?}` � one effective
    `(user, provider)` grant; omitted limits preserve existing values; explicit
    null clears; identical replay idempotent; `active:false` revokes.
  - `GET/PATCH /admin/settings` typed provider policy
    `{schemaVersion:1, groq:{enabled,sponsoredEnabled}}` with
    `expectedVersion`; `PATCH /admin/providers/{provider}` updates one flag set.
    Retired provider entries in an applied database migration are preserved
    server-side for schema compatibility but are never exposed in the API.
  - `GET /admin/providers` safe status only; `PUT /admin/providers/{provider}/
    credential` write-only encrypted credential (same key ring, provider AAD),
    returns metadata with version; `DELETE .../credential` idempotent revocation.
  - `PUT /admin/usage-policies` upsert with non-negative required
    `dailyUnits`/`monthlyUnits`/`concurrencyLimit`, `enabled`, optional
    `userId`/`provider`/`expectedVersion` (null = global/all-provider scope).
  - `GET /admin/usage` honest summary (`liveUsageAvailable:false`,
    `usageRecords:[]`, counts); `GET /admin/health` honest
    `liveAiWorker:"not_configured"`; `GET /admin/jobs` honest
    `{available:false, items:[], nextCursor:null}` until durable jobs exist.
  - Administrators never receive plaintext credentials, ciphertext or private
    research content; admin responses are safe projections only.
- **Encryption/secret contract:** server-only AES-256-GCM via Node crypto,
  strict env key ring `CREDENTIAL_ENCRYPTION_KEYS` +
  `CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION` (never `NEXT_PUBLIC_*`); unique
  12-byte nonce, 16-byte tag, per-record key version, AAD binding owner/type/
  provider; stored ciphertext never returned by any API; failures fail closed;
  key-version rotation strategy documented in `docs/BE-06-HANDOFF.md`.
- **Errors:** shared envelope preserved. Malformed path provider/cursor/JSON ?
  400 `invalid_request`; unauthenticated ? 401; non-admin/CSRF/direct service-
  role RPC ? 403 `forbidden`; missing target ? 404; stale version ? 409
  `conflict`; invalid settings/key format/limits/protected fields ? 422
  `validation`; invalid encryption config/decrypt failure ? 500 `internal`;
  missing encryption/privileged DB config or transient DB ? 503 `transient`.
- **Audit:** append-only `private.audit_logs` records credential personal
  configure/replace/remove, provider credential configure/replace/revoke,
  sponsor grant/update/revoke, admin settings change and usage-policy change;
  metadata is allowlisted/redacted and never includes keys, ciphertext,
  ciphertext envelope fields, tokens or research content. Retrieval is admin-only
  via bounded cursor `GET /admin/audit`.
- **Verification:** 20 migrations; pgTAP **19 files / 731 assertions**; mapping
  **20/20**; concurrency **19/19**; gated PostgreSQL contracts **37/37**
  (29 prior + 8 BE-06); `verify:be06` **34 checks**; regressions BE-02 51,
  BE-03 13, BE-04 19, BE-05 34; unit **64 passed + 1 skipped files / 419 passed
  + 1 skipped tests**; lint/typecheck/build exit 0. Details:
  `docs/BE-06-HANDOFF.md` and `docs/BE-06-VERIFICATION-REPORT.md`.
- **FE-12A implementation note (frontend reconciliation):** `docs/FE-12A-CONTRACT-COMPATIBILITY.md`
  records endpoint-by-endpoint how the accepted BE-02 � BE-06/C11 contracts map
  onto the FE-10/FE-11 DTOs in `src/adapters/http/contracts.ts` and
  `mappers.ts`, including explicit gaps (displayName, settings subset, export/
  delete, graph cursor/focus, manual source list/update, R3 revision omission
  on current HTTP list routes, aggregate/offset admin DTOs, missing BE-07
  endpoints). FE-12A adapters are implemented under `src/adapters/http/` and
  verified locally with `npm run verify:fe12a` against an authorized HTTP test
  double; live BE-06/Supabase/PostgreSQL execution remains pending System 2.

---

## BE-07 addendum � Dataset revision list contract and checklist backlinks (C06-aligned)

Additive to the accepted BE-05 workspace list contract; does not change existing
required fields. Feeds System 1 FE-08/FE-09 R3 (`docs/FE-08-FE-09-R3-CORRECTIVE-REPORT.md` �5).

- **Additive list response field:** `noteListSchema`, `checklistListSchema` and
  `collectionListSchema` accept an optional `revision` (non-negative integer,
  `datasetRevisionSchema` in `src/domain/contracts.ts`). The authoritative
  PostgreSQL list RPCs always include `{ items, total, revision }`, where all
  three values are read from the same database statement snapshot. Legacy
  responses that omit `revision` remain schema-valid.
- **Semantics:** `revision` is scoped by `(workspace_id, dataset)` for datasets
  `notes`, `checklists`, `collections`. It increments by one on every successful
  relevant mutation (create/update/archive/restore/tag/entity/membership/item
  changes). Failed validation, stale versions, rolled-back transactions,
  idempotent replays, and no-op archives do not increment it. Clients must treat
  a changed `revision` between page requests as an invalidated continuation; a
  stale continuation must be rejected/re-fetched rather than silently merged.
- **Summary/association consistency:** checklist `itemCount`/`doneCount`, note
  entity summaries and checklists/collections summaries are computed in the
  same statement as `items`/`total`/`revision`.
- **Checklist item backlinks:** `GET /api/v1/checklists/backlinks?entityType=
  observation|connection&entityId=<uuid>&limit=&offset=` maps to
  `workspace_api.list_checklist_item_backlinks` and returns
  `{ items, total, revision }` where each item includes `checklistId`,
  `checklistTitle`, `checklistStatus`, `checklistVersion`, `itemId`,
  `itemTitle`, `itemStatus`, `itemPriority`, `sortOrder`, `entities`, and
  lifecycle timestamps. Only active checklists and non-archived items are
  returned; membership is exact for the requested canonical entity; results are
  bounded (limit 1�100, offset ? 0) and consistent within one statement
  snapshot. Compatible with the accepted IndexedDB mock adapter contract.
- **Frontend adapter integration requirement:** System 1 FE-08/FE-09 R3 must
  preserve `revision` through list DTO parsing/query-cache keys and reject stale
  continuations on change. The additive optional `revision` field must merge
  with the frontend-dev branch without dropping either side's list behavior.
- **Security:** revisions are not directly readable/writable by browser roles;
  RLS is enabled with no direct client policies; workspace membership is checked
  by every RPC; workspace B mutations never expose or invalidate workspace A
  revisions.
- **Verification:** pgTAP suite 20 (77 assertions), full 20-file / 808-test
  pgTAP run PASS, `verify:be07` real-PostgreSQL checks PASS, `db:verify` 20/20,
  `db:concurrency` 19/19, `db:types:check` up to date. Details:
  `docs/BE-07-HANDOFF.md` and `docs/BE-07-VERIFICATION-REPORT.md`.

