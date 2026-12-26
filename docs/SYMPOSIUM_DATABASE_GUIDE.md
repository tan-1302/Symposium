# Symposium — PostgreSQL and Supabase Database & Backend Guide

**Learning Across Dimensions | v1.0 | 13 December 2026 | Logical and implementation blueprint**

Companions: `SYMPOSIUM_INTEGRATION_CONTRACT.md` (C01–C07) and `SYMPOSIUM_FRONTEND_GUIDE.md` (F01–F09). C03 is the only browser-to-DB naming map; C04 owns content schema; C05 owns API/port semantics. This document specifies logical physical schema, constraints, transactions, RLS, storage, worker, migrations and integration plan. It is not a tested SQL migration set. Implement and test SQL incrementally; do not paste this specification into the Supabase SQL editor. No hosted connection or infrastructure provisioning performed by the author.

> **Implementation status — BE-01 (2026-12-15), corrected by BE-01-R1 and
> BE-02-R1 (2026-12-16).** Migration groups 001–003 plus the idempotency and
> graph-layout foundations, the forward-only review-correction groups 006 and
> 008, and BE-02 authentication/authorization group 007, are **implemented and
> executed** against local PostgreSQL 17.12 (Supabase CLI 3.6.0), with 287 pgTAP
> assertions, 18 mapping/projection/compatibility checks and 5 two-session
> concurrency scenarios passing (17 application tables: 8 `public`, 9 `private`).
> The backend is synchronized with FE-03B/FE-03B-R1 and includes Supabase Auth
> SSR, recoverable private workspace provisioning and hardened RLS/grants. Only
> the narrow `auth_api` schema (two session-bootstrap wrappers) is exposed to
> PostgREST; the broad `api` schema and `private` are not reachable. What
> exists, what differs from this blueprint and what is deferred is recorded in
> [`BE-01-DATABASE_SCHEMA.md`](BE-01-DATABASE_SCHEMA.md); the executed spike is
> [`BE-01-POSTGRES-COMPATIBILITY.md`](BE-01-POSTGRES-COMPATIBILITY.md). D08/D09/D11
> tables (jobs, cache, quota, credentials, admin, audit, notes, tasks, attachments,
> activity) are **not** created yet and remain with BE-05/BE-06/AI-01. The archive
> policy question in D03 is still an open owner decision.

## D01 — Platform and data design

One production PostgreSQL database managed by Supabase; Auth is identity, Storage private file bytes, Queues durable delivery in PostgreSQL. Next.js server services (versioned API) + durable Node worker hosted separately when AI is introduced. No Cloudflare D1/R2, separate graph database, external vector DB or production IndexedDB. pgvector optional later, lexical search first. SQL migrations in `supabase/migrations/`, pgTAP tests `supabase/tests/`, synthetic seed `supabase/seed.sql`, separate generated DB types in server adapter, no dashboard-only schema changes. Keep server credentials in secret management. Browser uses Supabase Auth session flow and app HTTP endpoints, never raw PostgreSQL connection string. Normal data access user-scoped and RLS; private content through narrow server-only services/RPC. Use service-role only for explicitly authorized server/worker tasks. Confirm installed Supabase CLI/DB version, extensions and plan before implementation; never assume all hosted features are in local stack.

Data ownership: all graph/user data private to workspace; one personal workspace per user initially; member table supports future explicit design, not collaboration now. All tables share same database, no per-user DB. Workspace primary key and membership identify access. Use UUIDs (`gen_random_uuid()` default where server-generated, validated client-generated UUID permitted for idempotent create), timestamptz UTC, snake_case, positive version counter, server timestamps. Every tenant entity has `workspace_id NOT NULL`, `id UUID PK`, unique `(workspace_id,id)` and composite tenant FKs. Where user identity is relevant also verify membership. `created_by`/`owner_id` derive from authenticated actor, not request. Standard timestamps `created_at`, `updated_at`; immutable rows only created timestamp. Nullable explicit below; otherwise required. Use SQL check/enum for closed states; user taxonomy open-ended. JSONB for documents/config, not relationship membership. Use text[] tags, numeric finite coordinates, numeric units/cost (avoid float currency). Bound all strings, array counts and serialized JSON in validation + important DB checks. No passwords table. No original AI raw trace storage by default.

Schemas: `public` for ordinary scoped resources accessible only with explicit grants/RLS; `private` non-exposed for revisions, gated sources/mappings, credentials, queues/job requests, cache, quota/internal admin data. Choose minimal exposed API schema and grants; default deny new tables and functions. Use safe allowlisted projections for all app DTOs. A non-exposed schema is not by itself authorization; privileges and server checks mandatory. Never add private to Data API exposed schemas. All internal table references schema-qualified. Admin audit may retain historical IDs without FKs, redacted metadata only.

## D02 — Identity, profile and workspace

| Table (schema) | Fields beyond common fields | Constraints / authorization |
|---|---|---|
| `auth.users` (Supabase-managed) | account identity, auth state, provider metadata | managed Auth; no password hash in app tables; never expose raw auth.users |
| `profiles` (public) | user_id uuid PK FK auth.users, username text, bio text, avatar_path nullable, preferences jsonb, version, timestamps | self read/write allowlist only; server sets username constraints; avatar private Storage; preferences schema version |
| `workspaces` (public) | id, owner_id uuid FK auth.users, name, timestamps | unique owner_id for personal workspace; no client reassignment |
| `workspace_members` (private) | workspace_id, user_id, role owner, created_at | PK(workspace_id,user_id); no direct browser grants; server provisioning only |

Provision profile/workspace/member together on signup through carefully tested trigger or authenticated idempotent bootstrap transaction; failed bootstrap never returns usable partial account. Email verification/session expiry/password reset handled by Supabase Auth. Auth SSR cookie handling via supported Next.js integration; verify identity server-side via supported verified claims/user API, not unverified session object. Session DTO returns only user/workspace/role safe metadata. No admin role derived from editable user metadata. Profile `preferences` contains versioned appearance, language, generation preference, default mode and notifications flags; no secrets or grants. Update preferences and profile fields via version-aware merge, avoid lost concurrent edits. One owner role until new collaboration ADR. Tenant tests two users, absent member, anonymous and expired session, role tampering, workspace switch.

## D03 — Core graph (relational, not serialized React Flow)

| Table | Field-level schema | Constraints |
|---|---|---|
| `observations` public | common id/workspace_id/created_by/timestamps/version; kind text standard/self_observation; origin manual/ai_generated/self_observation; title text; safe_summary text default ''; raw_context jsonb nullable; dimension text nullable; tags text[] default '{}'; status draft/ready/archived; active_revision_id uuid nullable | self kind iff origin self_observation; raw_context only personal; title nonempty (derived for self), dimension optional; revision belongs to same entity/workspace |
| `connections` public | common fields; kind structured/self_string; title text nullable; safe_summary text default ''; rationale text nullable; style jsonb nullable; status draft/ready/archived; active_revision_id nullable | structured title required, rationale/style personal only; style allowlisted monochrome tone/weight/dash (C03); no raw CSS; same entity revision FK |
| `connection_members` public | workspace_id, connection_id, observation_id, ordinal integer, role text nullable | PK(workspace_id,connection_id,observation_id); unique(workspace_id,connection_id,ordinal); ordinal >=0; composite tenant FK to both parent tables |

SQL skeleton showing tenant key pattern (not executable standalone; final migration adds policies, grants, indexes, circular revision FKs, defaults, membership guards and full fields):

```sql
CREATE TABLE public.observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  kind text NOT NULL CHECK (kind IN ('standard','self_observation')),
  origin text NOT NULL CHECK (origin IN ('manual','ai_generated','self_observation')),
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  safe_summary text NOT NULL DEFAULT '', raw_context jsonb,
  dimension text, tags text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','ready','archived')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  active_revision_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  CHECK ((kind = 'self_observation') = (origin = 'self_observation')),
  CHECK (kind = 'self_observation' OR raw_context IS NULL)
);
-- connections follows the field specification above and UNIQUE(workspace_id,id)
CREATE TABLE public.connection_members (
  workspace_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  observation_id uuid NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  PRIMARY KEY(workspace_id,connection_id,observation_id),
  UNIQUE(workspace_id,connection_id,ordinal),
  FOREIGN KEY(workspace_id,connection_id) REFERENCES public.connections(workspace_id,id),
  FOREIGN KEY(workspace_id,observation_id) REFERENCES public.observations(workspace_id,id)
);
```

Relationship rules: exactly two distinct members for self_string; structured >=2 distinct members for all visible relationships (draft may lack research, never members). Use a transaction/RPC that locks parent row and verifies actor, member status and workspace, inserts/updates parent and all members, increments version, and validates count at commit. Revoke direct partial member mutation grants. Deferred constraint trigger or equivalent DB guard must cover member insert/update/delete, parent kind change and parent delete/cascade cases; concurrent writers serialize on parent row. Test concurrency and invalid transaction rollback. Allow parallel meaningful links, not duplicate members. Ordinal order deterministic, may reindex atomically. UI edges are derived pairwise projections (or future hub); no edge geometry table tied to renderer. Relationship workspace ID is its own UUID, not concatenated endpoints. Stable node and relationship IDs across revisions.

Archive operation: `delete-preview` counts incident links, notes/tasks/research/sources/layouts, version and effect; confirmation must check versions and recompute affected graph transactionally. Archive node and incident relationships that reference it in initial policy (preserves historical topology and meaning); do not silently drop a member from researched relationship. Archived records hidden from ordinary graph, historical content accessible through explicit archive flow if owner authorized. Do not mutate immutable revisions. Restore if all original members active; conflict otherwise. Permanent purge is explicit later, includes typed link/position cleanup and attachment lifecycle; use FK restrictions/defined cascade; no accidental loss of independent user notes/tasks. Account deletion differs: purge all user-owned records per D11. This archive policy is a proposed clarification of Master Plan's invalid-connection handling; owner approves before FE-03B.

## D04 — AI and manual research revisions, reveal state

| Table (private unless noted) | Fields and relationships |
|---|---|
| `observation_revisions` | id, workspace_id, observation_id, revision_no int >0, stage1 jsonb nullable, stage2 jsonb nullable, provenance jsonb, provider/model nullable, prompt_version nullable, schema_version int, generation_job_id nullable, created_by, created_at; unique(workspace_id,observation_id,revision_no) and unique(workspace_id,observation_id,id); composite entity FK |
| `connection_revisions` | analogous connection_id, plus immutable `member_snapshot` jsonb (ordered member UUIDs and input revision/version metadata); generated evidence in stage2.relationshipDetails |
| `observation_reveals` | workspace_id,user_id,observation_id,revision_id,revealed_at; unique(workspace_id,user_id,revision_id); composite FK(workspace_id,observation_id,revision_id) to revisions, membership checked |
| `connection_reveals` | same for connection; independent from node reveals |

Foreign keys: add after both base and revision tables exist: `(workspace_id,id,active_revision_id)` on observations to `(workspace_id,observation_id,id)` revision unique key; analogous connection. Null active pointer permitted; insert base first then revision then pointer in one transaction. When revision removed, clear pointer before deletion; immutable revisions ordinarily retained. Revision `schema_version` matches C04 version; no stage2 without stage1. Generated formal ready requires both valid stages, permitted sources and correct kind-specific details, enforced publish transaction; manual draft may have Stage1 only. Active revision pointer and status set atomically with sources; user authorship marked in provenance. Never overwrite published JSON; editing manual research creates revision, user hypothesis is separate entry. Connection member changes invalidate active research pointer (clear, status draft), preserve historical snapshot/revisions/reveals, prevent stale jobs publishing. Lock target and validate input versions during publish. Old revision selector uses safe metadata; user can revisit own revealed revision. Revision provenance contains model, provider, schema/prompt/retrieval version, time, source refs and evidence quality; no chain-of-thought or raw provider trace. Private docs stored as JSONB, not HTML strings. No automatic sharing of cached knowledge between users.

### Stage 2 gate (critical)

RLS is row-level, not JSON-field-level. Keep *both* stages in private revision tables; no direct `anon`/`authenticated` SELECT or broad RPC returning rows. All detail reads go through scoped server authorization, then construct allowlisted C03 Learning DTO. For locked state return `{state:'locked',revisionId}` only, no null/empty `content` or hidden fields. Never spread full DB rows. Source visibility, shared principle, titles, diagrams, citations, previews and suggestions must be filtered consistently. Reveals insert only after explicit authorized POST with revision ID; idempotent uniqueness; return authorized selected revision. Verify belongs to requested entity and workspace and stage2 exists. Reveal an older selected revision only through explicit history selection; a new active revision remains locked. No GET changes reveal state. If generation changed while user intends reveal current, return conflict and show revision choice. Enforce no-store and no prefetch; never send locked data via HTML/RSC, browser cache, search, export, telemetry, source endpoints or direct REST/GraphQL/RPC. AI semantic spoiler screening best-effort (user can infer answer), technical stored Stage2 exclusion strict.

Test with unique locked canary in stage2 equation, source title, quote, filename and suggestion. User A cannot retrieve even after User B reveals; reveal observation does not reveal related connection; explicit reveal current version returns only authorized content; regenerate locks new version. Scan network bodies, server rendered output, client query cache, export and search. Authenticated and anonymous direct API/SQL permissions denied. Public auth data not relevant to gate. Any leak blocks release.

## D05 — Content, LaTeX, sources and personal investigation

| Table | Fields / constraints |
|---|---|
| `research_entries` public | common fields, observation_id nullable, connection_id nullable, type hypothesis/raw_thought/investigation, content jsonb (C04 RichDoc); CHECK exactly one parent, composite FKs, independent version |
| `sources` private | id,workspace_id,created_by,title,normalized_url nullable,authors text[],publisher nullable,published_at nullable (date or precision metadata),retrieved_at nullable,source_type web/manual/photo,metadata jsonb, permitted snippet nullable,storage_path nullable,created_at; no broad list exposing post-reveal data |
| `observation_sources` private | id,workspace_id,observation_id,revision_id nullable,source_id,citation_key,visibility pre_reveal/post_reveal,role; composite parent/source FK; revision FK includes entity; unique citation per revision (partial unique indexes for nullable revision), no duplicate links per context |
| `connection_sources` private | analogous connection link; independent visibility |

Source identifiers in JSON blocks must refer to authorized source mappings for same revision, and pre-reveal sections may reference only pre-reveal sources. Validate source IDs against retrieval inventory, normalize URLs without inventing citations, preserve provenance and uncertainty. Never expose a standalone sources API that leaks stage2 source titles/links; list only manual accessible or appropriately revealed linked sources, hide gated filenames. Manual sources can be linked independent of revisions with pre_reveal visibility; private citations from AI should not silently become visible by deduplication. Store metadata/permitted excerpts, not indiscriminately entire websites. Source preview may be redacted and link disabled pre-reveal if unsafe. File sources use attachment references; no direct public object path. Explicitly classify claims/evidence (C04), validation not factual guarantee.

AI `stage1` and `stage2` are versioned JSONB semantic sections containing typed blocks; `notes.content`, `research_entries.content`, `observations.raw_context` use TipTap RichDoc. SQL JSONB preserves parsed string contents, not formatting/key order; round-trip via serialization, do not manually escape backslashes. Example block: `{"type":"math_block","latex":"\\frac{d}{dx}x^2=2x"}`. After JSON parse KaTeX receives `\frac{d}{dx}x^2=2x`. Store no rendered KaTeX HTML/images; code displayed, not executed. Validate schema, size, nested depth, allowed nodes, links and LaTeX before publication. Use bounded expansion/size, `trust:false`, readable fallback. RichDoc wrapper has schemaVersion and TipTap doc; copy revealed AI blocks to user doc only explicitly with provenance. Keep unknown old schema data intact and migrate versioned. Validate JSON type/size in DB where practical, strict Zod server validation always. Derived search text excludes unrevealed generated content. No embedding private content without consent and new ADR.

## D06 — Graph layout, grouping, search

| Table (public, RLS) | Fields |
|---|---|
| `graph_layouts` | id,workspace_id,user_id,view_key canvas/focus/cluster/sphere,viewport jsonb (x,y,zoom),version,timestamps; unique(workspace_id,user_id,view_key); member FK |
| `graph_layout_positions` | workspace_id,layout_id,observation_id,x double precision,y double precision,pinned boolean default false; PK(workspace_id,layout_id,observation_id); composite FKs, finite bounded coordinates |
| `clusters` | id,workspace_id,created_by,name,style jsonb (monochrome tokens),version,timestamps |
| `cluster_members` | workspace_id,cluster_id,observation_id,is_primary boolean; composite PK/FKs; at most one primary group per observation by partial unique index |

Layout update locks layout, expected version check, validates IDs, upserts changed positions only and viewport, increments version, returns safe DTO. No full graph replacement on drag; batch on drag end; separate each view. View-specific collapsed/expanded groups can live in versioned layout config (add bounded `view_options jsonb` in coordinated contract change if needed). Personal Sphere is a query over same graph: self nodes + incident self strings + directly linked formal nodes; optional formal expansion. Focus one-hop with expansion; cluster memberships not copies. Graph list returns only safe metadata, topology, relationship counts, positions; no detailed research. If paginated, omit rendered segments whose endpoint not loaded and indicate partial link; relationship detail fetch may return all authorized members separately. Search titles, safe summaries, tags, dimension, authorized personal note text; lexical search first, no hidden source text or stage2 indexing into public search. Stable cursor and bounded queries. Archived graph excluded by default.

## D07 — Notes, tasks, collections, files and activity

| Table | Fields and relationships (public RLS unless specified) |
|---|---|
| `notes` | common fields, title, content jsonb RichDoc, plain_text text derived server-side, tags text[], version |
| `note_observations`, `note_connections` | workspace_id,note_id,observation_id or connection_id; composite PK/FKs |
| `checklists` | common fields, title, description text default '', version |
| `checklist_items` | common fields, checklist_id, title, description, status todo/in_progress/done, priority low/normal/high, due_at timestamptz nullable, sort_order bigint, completed_at nullable; composite parent FK; status/completion consistency |
| `item_observations`, `item_connections` | workspace_id,item_id,typed entity ID; composite PK/FKs |
| `collections` | common fields, name, description, version |
| `collection_observations`, `collection_connections` | workspace_id,collection_id,typed entity ID; composite PK/FKs |
| `attachments` private | id,workspace_id,owner_id,storage_path unique,filename,mime,bytes bigint >=0,upload_state pending/ready/deleting/failed, checksum nullable,timestamps |
| `attachment_observations`, `attachment_connections`, `attachment_notes`, `attachment_research_entries`, `attachment_sources` private | workspace_id,attachment_id,typed parent ID; composite PK/FKs; reads through authorized parent and source visibility |
| `activity_events` | id,workspace_id,actor_id,entity type/id historical reference,event,safe_metadata jsonb,created_at; owner visible, no hidden/secret content |

Junction tables maintain many-to-many references, no duplicated note/task content. Update parent and links in one transaction with version check; on conflict 409, client retains draft. Task reorder locks checklist and affected rows, validates same list and expected versions, renumbers deterministically, bumps versions; sort order indexed. Due date UI convention explicit before shipping. Deleting checklist previews items and links, no unrelated knowledge deletion. Note text extraction trusted from validated editor doc, no arbitrary HTML. Derived plain_text/search indexed only if authorized. Collections/notes and tasks retain links to archived entities with safe archived indication; purge deletes junction not independent note/task unless explicitly chosen. Activity emitted transactionally for meaningful changes, no private text/locked content. Counts by kind from scoped queries, not manually maintained counters unless benchmark warrants.

Private Storage bucket(s): object keys generated server-side `workspace/<uuid>/<attachment-id>/<safe filename or opaque name>`; no client-selected owner path. Use private bucket, Storage RLS and app ownership check. Upload intent authorizes target, MIME/size/quota, creates pending record and short-lived signed upload; finalize verifies actual object size/type/checksum where practical before ready, creates typed link. Validate actual type, filenames, limits, unsafe active HTML/SVG reject or sanitize; images safe formats and PDFs as files with safe download/preview policy. Signed read URL after same workspace + linked parent + reveal authorization, short TTL, no signed URLs stored in JSON; avoid URL in logs. No public bucket for private data. Pending/deleting records reconciled by durable cleanup worker; DB and object storage not atomic, retry idempotently, don't delete shared file until no authorized links. Delete intent tombstone, queue removal, confirm cleanup, reconcile failure. Avatar also private with owner profile path. Never embed base64 images in editor JSON. Test cross-user path guess, expired signature, mismatched finalize, orphan and failed delete.

## D08 — AI generation, cache, suggestions and durable execution

| Table (private) | Fields / invariants |
|---|---|
| `generation_jobs` | id,workspace_id,requested_by,operation,request jsonb private,request_hash,idempotency_key,target_observation_id nullable,target_connection_id nullable,state,attempt,max_attempts,run_after,lease_token nullable,lease_until nullable,cancellation_requested boolean,safe_error_code nullable,result_observation_id/result_connection_id nullable,provider_mode,consent metadata,timestamps; unique(workspace_id,requested_by,idempotency_key); typed composite FKs, valid operation/target combination |
| `generation_cache` | workspace_id,cache_key,operation,observation_revision_id nullable,connection_revision_id nullable,created_at; PK(workspace_id,cache_key); exactly one typed artifact FK with workspace; no cross-user reuse |
| `suggestions` | id,workspace_id,created_by,source_observation_id,target_observation_id (or typed relationship refs where approved),proposed_relationship jsonb,state pending/accepted/rejected,fingerprint,input_versions jsonb,provenance jsonb,accepted_connection_id nullable,version,timestamps; unique scoped fingerprint; no implicit mutation; safe projection only |
| `usage_logs` | id,workspace_id,user_id,job_id,attempt_id,provider,model,input_tokens/output_tokens/search_units numeric,estimated_cost numeric,currency,pricing_version,charge_status,timestamps; unique metering event key; no prompts |
| `quota_reservations` | id,workspace_id,user_id,job_id unique,reserved_units/cost,settled_amount,state,expiry,timestamps; atomic per-user/global budget lock |
| `idempotency_records` | workspace_id,user_id,operation,key,input_hash,result_ref or safe result,created_at,expires_at; unique scoped key; avoid storing stage2 payload; reauthorize on retry |

`idempotency_records` is an explicit new infrastructure table proposed to extend original plan beyond AI jobs. Do not use response replay to bypass current authorization; store references and re-project. Queue messages contain job ID only, no secrets or stage payload. Durable queue and DB state coordinated: use a transactional enqueue RPC where supported; otherwise durable outbox (`job_outbox`: id, job_id unique, state, attempts, run_after, created_at) and reconciler, not fire-and-forget. Choose one verified pattern during AI-01. Supabase Queues/pgmq provides delivery; application publication must tolerate duplicate delivery. Worker is separate process with bounded concurrency, lease/fencing token and heartbeat. Claim job transactionally; retry waiting, expired lease recover, dead-letter/failed monitor, cancel checked before each provider call and publication. Retry 429/5xx/timeouts with jitter/Retry-After, bounded initial 3 attempts plus bounded repair; don't retry invalid auth/validation blindly. No background work inside unawaited serverless request.

Pipeline: authenticate actor -> validate topic/member version and consent -> compute canonical cache key (workspace, operation, normalized input, input versions, language/options, prompt/schema/model config) -> compatible cache lookup -> reserve quota if needed -> durable job -> Groq structured generation using model knowledge and any user-added manual sources (no external retrieval provider; model output is never presented as externally verified) -> validate Zod/source refs/LaTeX/semantic spoiler/evidence -> bounded repair or fail -> transaction publish immutable stages, sources, entity active revision, cache and job success, usage/quota settlement. Cache hit can reuse validated content in same workspace; if copying to new entity create own revision/reference mapping with correct entity binding and no copied reveal state. Regenerate bypass or versioned new key explicitly; new revision locked. Never overwrite raw_context/rationale/user notes. Validate target still active and same input versions at publish; old lease or cancellation prevents publication. Failure leaves no partial research, reservation settled/released according to actual usage; provider cost cannot be rolled back, record it. Redelivery must not publish twice; external provider duplicate-charge risk mitigate with provider idempotency where supported, attempt accounting, timeouts and cautious retries, not guarantee exactly-once provider calls.

Generation operations and job status are C05. Personal enrich/analyze/suggest require explicit consent preview and user-selected private context; no default transfer of self content. Suggestions evidence/limits, accepted once transaction creates link, rejected no mutation; stale inputs invalidate, no all-pairs AI. Keep raw provider debug payloads off by default; if required redacted restricted short retention. Avoid using generated answers as authoritative without evidence. Eval suite 10–20 varied topics, mathematically valid rendering, source support, factual uncertainty, no answer in Stage1, connection analogy limits, human review. Live keys only after security/quotas tests and owner approval.

## D09 — Credentials, sponsored quotas, admin and security policy

| Table (private) | Fields / constraints |
|---|---|
| `user_credentials` | user_id,provider,encrypted_blob bytea,nonce/tag, key_version,masked_suffix,updated_at; PK(user_id,provider); encryption authenticated, server-managed key outside DB, rotate version; never return ciphertext/raw key |
| `sponsor_grants` | user_id,provider,active,daily/monthly units/cost,concurrency_limit,version,timestamps; unique user/provider; server-managed |
| `admin_settings` | key, typed config jsonb,version,updated_at; provider secret references only, not plaintext |
| `admin_roles` | user_id,role,granted_by,created_at; server-managed, explicit admin verification |
| `audit_logs` | id,actor_id,target_type/id,action,redacted_metadata jsonb,created_at; append-only, no private research or secret values |

Use Auth + RLS for all user data and independent server authorization. Membership helper in private schema checks verified `auth.uid()` and active membership; avoid recursive RLS policies, use fixed search_path/schema qualification and least privileges. Enable RLS on every exposed table and relevant private tables for defense; use explicit SELECT/INSERT/UPDATE/DELETE grants and policies with both USING and WITH CHECK where needed; reject owner/workspace reassignment and server-only status/revision fields. Prefer narrow RPCs for writes requiring invariants. SECURITY DEFINER functions only when necessary, fixed empty search_path, fully qualified refs, explicit execute grants, revoke public/default anon/authenticated execution, verify identity/membership in function and test direct call. User-scoped reads with verified JWT; service-role/worker bypass RLS, explicit actor/workspace verification and least privilege; separate credential and admin paths. Private sources/revisions/jobs do not use broad user-facing SQL API. Table access does not imply permission to reveal. Admin sees redacted jobs/usage/health/audit, not users' private documents by default. CSRF/origin checks cookie mutations, input validation, request size/rate limit, security headers and logging redaction. Auth cookies managed with supported SSR pattern, no custom password system. No provider credentials in browser local storage, NEXT_PUBLIC, logs or exports. Key rotation, masking, revoke, rate-limited key test. Never silently fall back BYOK to sponsor. Reserve quotas with row locks (global and user consistent ordering), settle ledger, recheck grant on execute, throttle and expiry recovery. Real AI disabled until these controls verified.

Illustrative RLS policy pattern, not complete SQL (helper intentionally not implemented here):

```sql
ALTER TABLE public.observations ENABLE ROW LEVEL SECURITY;
-- Only once private.is_workspace_member(uuid) is implemented/tested.
CREATE POLICY observations_read ON public.observations
FOR SELECT TO authenticated
USING (private.is_workspace_member(workspace_id));
-- Mutations require separate checked policies/grants or narrow RPCs.
```

Do not grant client raw revision SELECT or use service-role in browser. Do not expose a full private row through SECURITY DEFINER. Test anonymous, A, B, admin and worker roles; direct REST/RPC, tampered IDs, cross-tenant FKs, mutation privileges, log/key/reveal canaries. Migrations include GRANT/REVOKE + RLS, tests before release. Security is not guaranteed merely by using Supabase.
## D13 — FE-03A-R2 hardening clarifications (2026-12-13)

The physical architecture above is unchanged. BE-01 must implement:

### Atomic idempotent creation

- Add/extend `private.idempotency_records` with
  `UNIQUE(workspace_id,user_id,operation,idempotency_key)`, canonical
  `request_hash`, result family/id, workspace/actor scope and `created_at`.
  Operation values: `create:observation`, `create:connection`,
  `create:research` (future jobs/reveal follow C05).
- Perform entity/join insert and idempotency registration in **one transaction**
  under the target unique scope. A duplicate key with the same hash returns the
  original committed result via an allowlisted DTO; different hash -> 409.
  Concurrent inserts must not create duplicate entities; use unique violation
  handling or serializable/row-lock transaction semantics.
- Never store Stage 2 payloads or secrets in idempotency records. Retention: at
  least 30 days, cleanup must not delete result entities.
- RLS/tenant checks apply before returning any replayed result.

### Versioned research deletion

- `DELETE /research-entries/:id` requires `expectedVersion` (and optional
  `Idempotency-Key`). Lock/read the row, verify workspace membership, compare
  version, delete and commit in one transaction. Stale version -> 409; absent or
  other workspace -> 404. Concurrent update/delete must serialize; no newer edit
  may be silently discarded.

### Personal-document validation

- Enforce the C08 v1 TipTap profile server-side before JSONB write: node/mark
  allowlists, explicit attrs, nesting, serialized size, depth, node/text limits,
  attribute sizes, LaTeX length/safety and safe URL protocols. Do not execute
  HTML or accept extension/event-handler attributes.
- Preserve exact LaTeX strings. Reject unsupported legacy v1 documents as typed
  `unsupported`; do not delete or silently migrate them. Any future migration
  requires a versioned conversion with tests.

### Runtime and deployment

- `demo` mode is development-only unless explicitly allowed by owner; production
  deployment with demo mode must fail closed. API mode must supply the HTTP base
  URL and must not fall back to fixtures/IndexedDB.

### Updated PostgreSQL spike checklist (System 2; still unverified)

- Atomic create + idempotency registration; same-key replay; conflicting hash;
  concurrent duplicate creation.
- Versioned research delete with stale/unauthorized/concurrent edit cases.
- JSONB document validation and exact LaTeX round-trip, including rejected
  unsafe URLs/marks/attributes/oversized docs.
- DB-to-domain mapping (C03), workspace isolation, RLS, multi-member relationship
  constraints, Stage 2 server-side locked projection.
- Record SQL, versions, environment and results. Do not mark compatibility
  verified before execution.


## D10 — Migrations, frontend linkage and backend milestone sequence

### Early compatibility proof (FE-03A / no later than FE-12)

Owner can build all frontend against IndexedDB without a hosted project. Before final frontend acceptance, use disposable local Supabase (CLI/Docker) or local PostgreSQL for type/constraint proof; if plain PostgreSQL, Auth/RLS/Supabase-specific tests still pending. Apply minimal identity/graph/revision skeleton with synthetic UUIDs, composite FK, member count transaction, active pointer constraint; insert C04 JSON documents and read parsed values, compare LaTeX exact, validate C03 mapping and safe locked projection. Record environment, SQL, results. No production DB or credentials, no provider calls. If local stack unavailable, explicitly block DB compatibility acceptance and arrange test before BE-01. Do not claim a checked schema from reading docs alone.

### Backend delivery sequence (after FE-12)

| Milestone | Migration group / deliverables | Frontend adapter switch + gate |
|---|---|---|
| BE-01 | 001 identity/workspace; 002 graph base; 003 private revision/source/reveal skeleton; create constraints, types, local seed, pgTAP. Establish server/API adapter infrastructure, no hosted deployment. | Contract C03/04 parity; local DB reset, two-user fixture, mapping/round-trip, migration tests; no mock fallback |
| BE-02 | Auth SSR, signup bootstrap, workspace policy/grants, session context, role, auth UI real flow | auth/session and profile minimal; two users/anonymous/expired; cache cleared; fake session not trusted |
| BE-03 | graph transaction functions, layouts/clusters, archive, version/index/search | FE-03B/07 graph/obs/connection/layout/cluster ports; T01–04/T08, RLS and concurrency |
| BE-04 | complete revision/source/reveal, research entries and manual publication, source visibility; safe detail services | FE-04/05/06 learning/research/source ports; T05–07; network/direct access canary gate |
| BE-05 | notes/tasks/collections/files/activity migrations and Storage policy/cleanup | FE-08/09 + links and uploads; T07–11; conflict, file auth, cleanup |
| BE-06 | profile/settings/admin/credential/quota/usage schema, encryption/reauth, admin safe projection; simulated AI jobs remain disabled in real mode | FE-10/11 real settings/admin ports; T10/T14 and quota/security tests; no raw credential read |
| BE-07 | integrated RLS/API/Storage test coverage, migration/restore rehearsal, local->staging plan; optional demo import preview | all non-AI ports on real adapters; T01–11/T14–15; no synthetic data leak, real auth and isolation |
| AI-01 | provider adapters, secret config, job/cache/outbox-or-queue and usage/reservation migrations; fake integration first | jobs port, T12; quota race, lease/duplicate/cancel |
| AI-02 | formal Observation research pipeline, validate C04, cache and safe publication | FE-06 real generation; T05/06/07/12; human eval |
| AI-03 | Connection research, optional self enrichment and suggestions with consent | FE-05/07 real jobs/suggestions; T03/12/13, no private transfer by default |
| AI-04 | retries, operations dashboards, cost controls, usage settlement and workload test | real jobs/usage/admin metrics, recovery and budget gate |
| QA-01 / PROD | security review, E2E, performance, export/delete/restore, staging and limited release | all tests pass, owner approves deployment, no critical/high security findings |

Migration numbers are logical groups, use actual chronological CLI timestamp files. Where BE-01 creates skeleton, later migrations extend without re-creating tables; dependencies such as revision job FK added after job table, private source attachment link after file table. RLS/grants included in same migration as any new sensitive table. Enable extensions only as needed and supported (`pg_trgm`, optional pgvector later). Local seed deterministic two users/workspaces, four kinds, 3-member connection, locked/revealed revisions, math docs, notes/tasks/files and job fixtures (added when tables exist). Never seed real private data. Don't drop/recreate production schema to fix differences; forward migration + compatibility/backfill and rollback plan. For staging/production use CLI review and owner approval; no destructive reset on remote. Supabase CLI commands (verify pinned version): `npx supabase init`, `npx supabase start`, `npx supabase migration new <name>`, `npx supabase db reset` **local only**, `npx supabase test db`, `npx supabase gen types typescript --local`; check current syntax and local vs remote target before execution. Local dev and CI require Docker or supported equivalent. Keep migrations and seed in Git. No deployment by AI without approval.

### Switch protocol (each port group)

1. Freeze C05 contract and run mock adapter suite. Generate DB types and explicit row->DTO mappers (C03), not UI imports.
2. Implement migrations, RLS and transaction functions; test SQL/pgTAP for tenant, FK and cardinality, optimistic version and concurrency.
3. Implement server endpoints and HTTP adapter; authenticate every request, enforce envelope, errors and safe DTOs; run same contract tests with real local DB and API.
4. Enable real adapter for group only in integration environment. Until full dependency group ready, disable dependent unfinished features; never mix mock private data with real identity. No synthetic fallback on failure. Prefer isolated local test modes instead of production hybrid.
5. Run browser acceptance against real local API, compare UX, fix genuine network/error differences, remove production mock imports, log mapping/tests and commit. Keep mock mode for development only. Repeat until all groups integrated.

Local demo content is not automatically migrated. If owner wants to preserve user-created mock records later, design explicit export/import versioned JSON, authenticate, preview, validate type/size/references, remap workspace/creator, dedupe, preserve graph IDs only if safe, transaction per bounded batch, report invalid items. Never import credentials, revealed flags without deliberate learning semantics, demo roles or synthetic fixture as real private data. Default start production empty. Import optional and owner approved.

## D11 — Indexing, capacity, operations and privacy

Indexes: unique tenant keys and referencing composite FK indexes, `(workspace_id,updated_at,id)` and `(workspace_id,kind,status)` observations/connections; membership both directions `(workspace_id,observation_id,connection_id)` and parent ordering; `(workspace_id,user_id,view_key)` layout; notes title/search and `GIN(tags)` when measured; safe tsvector GIN for authorized searchable text, optional trigram titles; task `(workspace_id,checklist_id,sort_order)`, status/due indexes; revisions `(workspace_id,entity_id,revision_no DESC)`, reveals unique; jobs `(state,run_after)` and lease expiry, idempotency/cache unique; usage `(workspace_id,user_id,created_at)`; audit timestamps. Avoid indexing whole large JSONB unless query requires; never index Stage2 into public search. Query plans `EXPLAIN (ANALYZE,BUFFERS)` on synthetic data, not production private samples; RLS predicate indexes and join performance. Cursor pagination, bounded graph neighborhood, on-demand revision content, separate metadata from full docs. Batch layout writes, autosave debounce, DB transactions short (no network in transaction), connection pooling appropriate to hosting, statement timeout. Avoid premature partitioning or microservices. Benchmark on representative data before tuning.

Storage model assumption: 100 users × 150 research revisions × 50 KB = 750 MB uncompressed payload alone; at 150 KB = 2.25 GB. Not actual disk (JSONB/TOAST compression, indexes, sources, revisions, backups, logs). Image bytes separate in Storage; 15,000 docs × 2 images × 200 KB = 6 GB example. Free allowances may be exceeded; confirm current plan before hosting, measure `pg_total_relation_size`, object bytes, traffic, actual AI units; budget alerts and quota. No promise of free operation. Keep only necessary metadata, retention for logs/failed jobs, preserve approved research revisions until explicit deletion; plan export and deletion with legal/privacy review and backup retention. Postgres remains single source of truth; object bytes are files, not separate DB. No provider cost forecasts without actual rates.

Operational gates: dev/local -> isolated staging -> production, separate secrets and auth redirects; migration CI reset/test, build, E2E, worker health, queue backlog, failures, quota and latency metrics, redacted request IDs. Backups: verify selected plan capabilities, regular logical backup/restore rehearsal, separately back up Storage objects and metadata mapping; DB backup alone not file backup. No real secrets in backups shared with agents. Document restore RPO/RTO based on measured tests, not assumed. Export authorized versioned JSON and file manifest, no keys, hidden stages omitted by default; secure time-limited download. Account deletion requires reauth, clear session/cache, revoke keys/grants, cancel jobs, prevent new activity, delete private objects, purge DB rows and Auth identity in verified workflow (FK order, retries, audit safe record), document backup retention limits. No public sharing or admin private notes access. Privacy consent for Groq, terms review, region selection and budget owner decision before live AI.

## D12 — Final acceptance, implementation limitations and references

The frontend and database guides are synchronized through C05 and C06. Required test layers: unit/schema/renderer tests; shared adapter contract suite; SQL pgTAP (FK, RLS, roles, direct RPC, transaction, concurrency); HTTP integration (auth, versions, idempotency, redaction); Playwright (real browser requests, reveal canaries, two-user isolation, full learning journey); operational migration/restore and provider eval. Never claim mock test proves production security. All gates run and record real results. Major risks: spoofed identity, wrong revision FK, cross-tenant references, spoiler via search/source/cache, stale job publication, provider duplicate charges, autosave conflict, file orphan, free-tier/capacity. These are explicit acceptance tests, not assumed resolved. Independent security review at BE-07 and QA-01, owner sign-off. No actual migrations implemented or run in authoring these guides. Local compatibility and implementation still required; zero frontend changes cannot be guaranteed. Proposed refinements relative to Master Plan: full frontend-first sequence, versioned IndexedDB demo, rich block schemas, explicit API/DB kind map, archive-all-incident policy, private source tables, revision membership snapshot, idempotency table and optional queue outbox. Approve before corresponding coding.

Official references checked for platform behavior (use version matching installed dependencies; these do not establish Symposium-specific test results):
- Supabase local development and migrations: https://supabase.com/docs/guides/local-development/database-migrations
- Supabase RLS and API grants: https://supabase.com/docs/guides/database/postgres/row-level-security and https://supabase.com/docs/guides/api/securing-your-api
- Database functions and privileges: https://supabase.com/docs/guides/database/functions
- pgTAP RLS tests: https://supabase.com/docs/guides/database/postgres/testing-row-level-security
- Queues: https://supabase.com/docs/guides/queues/quickstart
- Storage access control: https://supabase.com/docs/guides/storage/security/access-control
- PostgreSQL JSONB: https://www.postgresql.org/docs/current/datatype-json.html ; constraints: https://www.postgresql.org/docs/current/ddl-constraints.html
- TipTap math nodes: https://tiptap.dev/docs/editor/extensions/nodes/mathematics
- KaTeX options: https://katex.org/docs/options.html

Source baseline: original Product Dossier and Master Plan in latest GitHub ZIP; ADRs 0001–0003; actual FE-02 graph code. Cloudflare HTML blueprint was considered but not used as the implementation architecture per owner preference for PostgreSQL. Original dossier's visual colors superseded by ADRs; old milestone ordering superseded only after owner approves new ADR. No independent build or schema verification performed in this document-writing task.

## BE-06 implementation addendum (2026-12-23)

The logical D02/D09 profile/settings/admin/credential/quota/audit structures
were implemented as additive forward-only migrations 019�020 without altering
prior accepted migrations or seed behavior:

- **Tables (all in `private`, RLS enabled, zero browser grants):**
  `user_credentials` (AES-256-GCM ciphertext, 12-byte nonce, 16-byte auth tag,
  `key_version`, algorithm, masked suffix, version, PK `(user_id, provider)`);
  `provider_credentials` (same envelope, PK `provider`, provider-bound AAD,
  `updated_by`); `admin_roles` (explicit global role, separate from workspace
  membership); `sponsor_grants` (PK `(user_id, provider)`, active flag,
  nullable non-negative limits, version, timestamps); `admin_settings`
  (typed provider policy JSONB, versioned); `usage_policies` (global/provider/
  per-user limits, non-negative checks, `UNIQUE NULLS NOT DISTINCT
  (user_id, provider)`); `audit_logs` (append-only trigger on UPDATE/DELETE,
  redacted metadata bounded to 4 KiB, service_role SELECT/INSERT only).
- **Profile preferences:** `private.profile_preferences_valid` validates a
  bounded versioned document (`appearance.theme`, `locale`, `generation`,
  `notifications`); a `SECURITY DEFINER` trigger validates profile rows; direct
  authenticated UPDATE grant on `profiles.preferences` was revoked while
  `username`/`bio`/`avatar_path` grants remain. Settings writes use
  `account_api.get_settings/update_settings` with optimistic profile versions.
- **Exposed RPC schemas:** `account_api` (12 functions: settings, statistics,
  credential metadata/availability, sponsorship, usage; service-role-only
  save/delete/load/list/resolve credential ciphertext APIs) and `admin_api` (16
  functions: admin context/users/sponsors/settings/providers/usage-policies/
  admin usage/health/audit; service-role-only provider credential save/delete/
  load/list). Every admin function calls `private.require_admin_actor()`
  (deriving `auth.uid()`); secret-write functions re-verify the explicit actor
  with `private.require_admin_id`. `api` and `private` remain unexposed.
- **Credential encryption:** plaintext keys never enter PostgreSQL. The Next
  server-only AES-256-GCM vault (`src/server/crypto/credential-vault.ts`) uses
  an environment-managed versioned key ring (`CREDENTIAL_ENCRYPTION_KEYS`,
  `CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION`); records carry `key_version` so
  decryption follows the stored version during rotation. AAD binds personal
  ciphertext to `(user_id, provider)` and sponsored ciphertext to `provider`.
- **Credentials/quotas:** `sponsor_grants` carries sponsored budgets while
  `usage_policies` carries global/provider/per-user configured limits (seeded
  global default 100/2000/2, enabled, period `utc_day`). No live usage logs,
  reservations or job tables were created; those remain AI-01+ schema work.
- **Verification:** 20 migrations reset + seeded; pgTAP 19 files / 731
  assertions; mapping 20/20; concurrency 19/19; gated PostgreSQL contracts
  37/37; generated types up to date. Details: `docs/BE-06-HANDOFF.md`.

---

## BE-07 addendum � Authoritative dataset revisions and checklist backlinks (migration 021)

- **New table:** `public.workspace_dataset_revisions(workspace_id uuid, dataset
  text, revision bigint, updated_at timestamptz)` with PK `(workspace_id,
  dataset)`, `dataset in ('notes','checklists','collections')`, `revision >= 0`.
  RLS enabled with **no direct client policies/privileges**; only `service_role`
  has table access; all reads/writes go through narrow `workspace_api`
  security-definer RPCs.
- **Revision helper:** `private.bump_dataset_revision(workspace_id, dataset)`
  (service_role only) performs an atomic upsert incrementing `revision` in the
  same transaction as the mutation. `workspace_api.get_dataset_revision(workspace_id,
  dataset)` (authenticated/service_role, workspace membership enforced) returns
  the current revision with a 0 fallback when no row exists. Existing workspaces
  are initialised to revision 0; populated records are untouched.
- **Mutation coverage:** every successful note/checklist/collection RPC bumps
  its dataset revision: note create/update/archive/restore/tag/entity;
  checklist create/update/archive; item create/update/archive/reorder and
  association; collection create/update/membership/archive. Idempotent replays,
  stale versions, validation failures, rollbacks and no-op idempotent archives
  do not bump.
- **List snapshots:** `workspace_api.list_notes/list_checklists/list_collections`
  return `items`, `total`, and `revision` from the same stable statement
  snapshot; bounded pagination (`limit` 1�100, `offset`) and canonical ordering
  are preserved.
- **Backlinks:** `workspace_api.list_checklist_item_backlinks(workspace_id,
  entity_type, entity_id, limit, offset)` is an entity-scoped, single-query,
  authorized operation filtering to active checklists and non-archived items,
  with exact observation/connection membership, association metadata, bounded
  pagination, and the checklists revision.
- **Verification:** migration 021 applied via `supabase db reset` (21 migrations
  + seed); pgTAP suite 20 (77 assertions) plus full 20-file / 808-test run PASS;
  `verify:be07` real-PostgreSQL checks PASS; `db:verify` 20/20; `db:concurrency`
  19/19; `db:types:check` up to date. Details: `docs/BE-07-HANDOFF.md` and
  `docs/BE-07-VERIFICATION-REPORT.md`.


