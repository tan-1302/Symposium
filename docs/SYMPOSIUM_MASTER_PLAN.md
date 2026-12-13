# SYMPOSIUM — Master System Design and AI Development Plan

**Version:** 2.0 proposed implementation specification | **Date:** 2026-12-12  
**Source:** `Symposium Project Plan B.html`, dossier v1.1, all 20 sections.  
**Status:** architecture proposal, not an implemented or tested system.  
**Sequencing note (2026-12-13):** the owner-approved full frontend-first
sequence in ADR 0004 supersedes the milestone order implied below; product,
data and security requirements in this document remain authoritative.
**Tagline:** Learning Across Dimensions.

## 0. How to use this document

Keep the original dossier as the product vision. Commit this document to `docs/SYMPOSIUM_MASTER_PLAN.md`, and the companion `AGENTS.md` to repository root. The dossier defines intent; this document proposes implementation details. Where they conflict, obtain the product owner's decision and record it in an ADR before changing behavior. Implement one milestone at a time. Never ask a coding assistant to implement this entire file in one run. All example contracts below are design specifications, not existing code. Pin compatible stable dependencies during M00; do not invent package versions or APIs.

## 1. Product definition and invariants

A private, cross-dimensional heuristic learning workstation: capture observations, investigate problems, develop independent hypotheses, reveal researched solutions, connect ideas and repeat. Formal knowledge and personal perceptions inhabit one graph, but have different semantics. Each node and relationship is an independently addressable research workspace. AI is an assistant, not an authority or a prerequisite for personal thinking.

**Non-negotiable requirements**

- Standard Observation: manually authored or AI-generated. Self-Observation: unstructured user-originated content with optional context, tags, attachments, hypothesis and optional research stages.
- Structured Connection: analytical relationship with explanation, common principles, differences, evidence, sources and independently revealed learning stages. Self-String: freeform user-authored intuition and styling, with optional on-demand AI analysis.
- Generate and persist both stages together for AI-generated formal entities; only reveal Stage 2 through an explicit per-entity action. Manual drafts may exist without completed stages. Personal entities can remain unstructured forever.
- No AI call, required taxonomy, or generated explanation on creation of a personal entity. Never rewrite the original personal content when generating a research extension.
- Preserve graph topology, user positions, notes, tasks and content across sessions. Connections have IDs separate from endpoints and can own notes, tasks and sources.
- Authenticated private workspace by default; no sharing in initial release. No silent sharing with other users, search/LLM providers or public indexes.
- Five primary destinations: Playground, Notes, Checklist, Profile, Settings. Admin is a separate restricted area.
- Dark scientific laboratory visual identity: restrained violet/blue for formal knowledge, teal for personal content; distinguish kinds using labels/icons as well as colors.

### Decisions proposed where the dossier is ambiguous

| ID | Proposed default | Why / revisit condition |
|---|---|---|
| D01 | Desktop-first responsive web app, 2D graph, personal sphere is a lens of the same graph | Preserve data and avoid mandatory WebGL/3D complexity. Revisit literal globe after usability tests. |
| D02 | Single private workspace per user initially; workspace ID exists from day one | Future collaboration without changing every foreign key. |
| D03 | Self-Strings may connect any two distinct nodes, including two formal observations; flag kind as personal interpretation | Dossier §§4/6/19 conflict on endpoints; permissive rule follows drag-anywhere success criterion. Confirm before M02. |
| D04 | Structured relationships support >=2 members in schema; first UI creates pairs, multi-member editing later | Hyperedge support without premature graph UI complexity. |
| D05 | Cache private generations per workspace; never share personal prompts/content. Permanent records, explicit refresh creates revision | Safe cache baseline; optional separately curated public corpus later. |
| D06 | Reveal is persisted for a specific content revision and user; regeneration creates an unrevealed revision | Avoid accidental spoilers, allow repeat learning. No automatic re-lock of already learned material. |
| D07 | Formal pre-reveal fields use spoiler-safe summaries; source titles/links and connection principles gated by stage if revealing | Necessary because original dossier shows some potentially revealing fields before Stage 2. Spoiler protection is best effort semantically, strict for stored Stage 2 data. |
| D08 | Explicit opt-in for sending selected private content to providers, preview selection, redact by default | No automatic private bridge generation. |
| D09 | No numeric AI confidence masquerading as probability; use evidence coverage and verification labels | Model confidence is not verified truth. |
| D10 | Start with small invite-only beta, sponsor allowlist, no billing or real-time collaboration | Validate core product and budgets before public launch. |

Assumptions: solo developer/small team; no existing codebase supplied; initial target hundreds of active users with personal graphs of hundreds to low thousands of nodes. Targets are engineering hypotheses, not forecasts or promises. Hosting region, budget, legal/privacy jurisdiction, provider model IDs and actual limits require owner confirmation before production. Existing project dossier contains no demand validation, benchmark or budget.

## 2. User use cases and acceptance outcomes

| ID | Scenario | Flow / outcome | Priority |
|---|---|---|---|
| U01 | Learn a theory | Request public-key cryptography; read historical problem; save hypothesis; reveal mechanism; sources remain attached | MVP |
| U02 | Record raw thinking | Quick capture a perception, optional photo/context; reopen later; no AI network call | MVP |
| U03 | Make a personal association | Drag a Self-String between two nodes; set optional label, rationale and style; open its workspace | MVP |
| U04 | Investigate relationships | Select Light and Music; generate Connection with wave principles and limits of analogy; record evidence; reveal independently | MVP |
| U05 | Navigate | Search node, focus neighborhood, filter dimension and origin, switch Personal Thinking Sphere, preserve positions | MVP |
| U06 | Personal investigation | Write notes, equations, hypotheses; attach sources and files; resume after reload | MVP |
| U07 | Research management | Create linked checklist, priority and due date; mark complete; see backlinks | Beta |
| U08 | Organize | Add nodes to clusters, collapse/expand, rename, manually accept suggestions | Beta |
| U09 | Personal AI bridge | Explicitly select a Self-Observation and formal nodes, consent to sharing selected context; review suggestion; accept/reject | Beta |
| U10 | Configure | Profile, theme, generation preferences, usage, own keys, account deletion | Beta (credentials/privacy before relevant AI use) |
| U11 | Admin | Sponsor approved users; adjust quota; monitor redacted jobs, usage and audit without default access to private notes | Before sponsored beta |
| U12 | Long-term exploration | Export and restore personal knowledge; explore trails and collaboration | Basic data export before public launch; advanced features later |

## 3. UX and information architecture

### 3.1 Playground

Desktop shell: collapsible left sidebar (Playground, Notes, Checklist, Profile, Settings); central canvas; top toolbar (search, add, view, filter, layout); optional right inspector showing safe metadata and Open Workspace. Bottom-right minimap and zoom controls. Full workspace navigation via stable routes; back restores view/viewport/selection. Narrow screens: quick capture, search and list/detail navigation first; graph controls simplified, no desktop-only hover dependency.

Views use a common graph query and renderer:
- Infinite Canvas: saved positions, pan/zoom, fit, select, multi-select, drag, node/edge open.
- Focus: one-hop neighborhood by default, expand incrementally; retain global layout or use independent view layout.
- Cluster: thematic grouping, manual create/edit/collapse, later suggested memberships; multiple membership allowed, primary visual group chosen explicitly to avoid duplicate rendering.
- Personal Thinking Sphere: self nodes + incident Self-Strings + directly linked formal nodes, with opt-in formal neighborhood expansion. Distinct teal emphasis; own saved layout and camera. No cloned nodes or separate database.

Quick-capture drawer/keyboard shortcut: title or raw content, optional tags/media, save. If title blank derive deterministic first line locally, not via AI. Formal creation: manual draft or Generate (topic, optional dimension/language, explicit provider use); pending job badge, retry/cancel. Edge tool distinguishes personal string (immediate) vs structured analysis (manual draft or async). Allow select/open edges via wider hit area and keyboard-accessible relationship list.

Graph node contract: id, kind, origin, title, safe preview, dimension, tags, link count, optional generation state; no stage payload. Pair edges carry connection ID; >=3 members later render synthetic hub `connection:<id>` + spokes, all navigate to same relationship. Hubs never become persisted observations.

### 3.2 Workspace routes and content

| Route | UI contract |
|---|---|
| `/playground?view=canvas` | graph and selection; URL stores shareable-within-account view/filter ID, not personal content |
| `/observations/[id]` | Overview, Stage 1, Personal Research/Raw Thoughts, Stage 2, Connections & Self-Strings, Sources, Notes & Activity |
| `/connections/[id]` | Overview, Connected Observations, Shared Principle, Stage 1, Personal Research, Stage 2, Similarities/Differences, Evidence, Sources, Further Connections |
| Self variants of same routes | raw notes or rationale prominent; stages optional; never require completion |
| `/notes`, `/notes/[id]` | rich text, backlinks, tags, search, autosave, files, KaTeX, code blocks |
| `/checklist` | checklists, tasks, due date, priority, status and links |
| `/profile` | username, bio, avatar, four entity counts, activity, collections |
| `/settings` | appearance, account, provider keys, generation preferences, privacy, notifications preferences, usage |
| `/admin` | separate server-authorized layout; sponsor grants, quotas, job/provider metrics, audit and health |

Stage 2 tabs locked until reveal; no prefetch/hydration of locked content. Before reveal, safe Overview and Shared Principle placeholder, redacted source metadata. Reveal is one intentional click with confirmation; refresh then shows persisted revealed version. User can independently inspect research notes without revealing. The product should not promise that users cannot deduce the answer or encounter it externally. No coercive forced waiting.

### 3.3 Design system

Tokens (proposed based on dossier): background #09090F, surface #11111A, elevated #171724, border #242438, text #E6E6F0, muted #9494B8, violet #8B5CF6, blue #3B82F6, teal #14B8A6. Use semantic tokens (formal, personal, danger, focus, success). Verify contrast, reduced motion, keyboard traversal, screen-reader labels, touch target sizing and dark/light theme variants. Keep animation limited to transitions; no expensive graph motion by default. Test loading, empty, offline/retry, forbidden/not-found, validation and generation failure states.

## 4. Architecture — modular monolith with durable worker

```mermaid
flowchart TD
  U[Browser: Next.js / React Flow / TipTap] --> A[Next.js server routes and feature services]
  A --> Auth[Supabase Auth]
  A --> DB[(Supabase PostgreSQL + RLS)]
  A --> S[Private Supabase Storage]
  A --> Q[Durable queue: job IDs only]
  Q --> W[Node worker: AI orchestration]
  W --> DB
  W --> E[Exa retrieval adapter]
  W --> G[Groq generation adapter]
  W --> K[Server credential vault / KMS]
  W --> O[Redacted telemetry and usage]
  A --> O
  DB --> A
```

Web + worker are two runtime processes from one repository, with one relational database and shared TypeScript domain/contracts. Not independent microservices. Next.js serves UI, auth-backed APIs, normal CRUD, reveal and job enqueue. Worker processes research outside request lifecycle. Use a logged Supabase Queue (pgmq) or a proven durable managed queue; proposed pgmq to reuse Postgres. A small continuously running Node worker on a container host consumes it. Do not run an unawaited promise after server response or assume serverless route survives. At-least-once delivery means idempotent workers. Store job state in DB; queue only carries ID. Deploy web to Vercel (or equivalent Node host), worker to a managed container service, Supabase for DB/Auth/Storage. Use same region if feasible; dev/staging/prod isolation.

### 4.1 Stack choices

| Layer | Selection | Rationale |
|---|---|---|
| App | Next.js App Router, React, TypeScript strict, Node LTS | Same language across UI/API/worker |
| UI | Tailwind CSS, shadcn/ui, Lucide, Motion only where needed | Reusable design tokens, accessible primitive baseline |
| Graph | `@xyflow/react` (React Flow), optional ELK/Dagre for explicit layouts | Custom nodes/edges, strong interactive editor model |
| State | Zustand for canvas interaction only; TanStack Query for remote state | Separate UI state from authoritative server state |
| Editor | TipTap JSON with controlled schema, KaTeX | Rich text, equations, code, links, attachments |
| Data | Supabase PostgreSQL, SQL migrations, generated DB types | Relational integrity, RLS, graph queries, transactions |
| Auth/files | Supabase Auth SSR sessions, private Storage | No separate identity/file services needed |
| Validation | Zod or equivalent shared contracts; SQL checks | Runtime validation at each boundary |
| Research | Exa search/content retrieval, Groq structured generation via adapters | Original dossier; no agent framework needed for deterministic pipeline |
| Queue | Supabase Queues (logged), worker retry/lease logic | Reliable long-running work without additional Redis initially |
| Search | Postgres full-text + trigram; pgvector later if evaluated | Start simple; same ownership/gating rules |
| Tests | Vitest, Testing Library, Playwright, pgTAP/SQL integration | Unit, component, E2E, isolation tests |
| Ops | GitHub Actions, structured logs, error tracking (e.g. Sentry configured for redaction) | Reproducible release gates |

Avoid Neo4j initially: nodes and n-ary relationships map naturally to PostgreSQL; typical neighborhood queries are indexed joins. Revisit only after measured recursive-query bottlenecks. Avoid separate vector DB, Kafka, Kubernetes, elaborate agents and multiple frontend apps. Add services only when measurements justify them.

### 4.2 Repository structure (proposed)

```text
symposium/
  AGENTS.md
  CLAUDE.md                 # short pointer/import to AGENTS.md if needed
  README.md
  pnpm-workspace.yaml
  package.json              # root scripts, pinned package manager
  pnpm-lock.yaml
  .env.example              # variable names only
  .github/workflows/ci.yml
  docs/
    PRODUCT_DOSSIER.html
    SYMPOSIUM_MASTER_PLAN.md
    DEVELOPMENT_LOG.md
    adr/                    # architectural decision records
    milestones/             # issue specs + acceptance criteria
  apps/
    web/src/
      app/                  # layouts/pages/API route adapters only
        (auth)/
        (workstation)/
        admin/
        api/v1/
      features/
        playground/         # graph renderer, lens, inspector, store
        observations/
        connections/
        learning/
        notes/
        checklist/
        profile/
        settings/
        admin/
      components/ui/        # shared primitives
      server/               # server-only auth/data/feature orchestration
      lib/                  # framework integrations, no domain duplication
    worker/src/
      main.ts
      jobs/                 # dispatcher, retries, heartbeat, cancellation
      research/             # retrieval, generation, validation, publish
  packages/
    domain/src/             # pure rules and types, no framework/provider deps
    contracts/src/          # request/response and model schemas
    db/src/                 # generated types, user/worker repository adapters
    ai/src/                 # server-only provider interfaces/adapters/prompts
    config/                 # shared TS/lint configuration
  supabase/
    migrations/
    seed.sql                # synthetic demo only
    tests/                  # SQL isolation, constraints, RPC tests
  tests/e2e/
  tests/evals/              # frozen public research and adversarial examples
```

Feature slices own UI and application logic. App route handlers are thin. Dependency direction: app/worker -> feature service -> domain/contracts -> interfaces; infrastructure adapters implement interfaces. Browser cannot import credentials, AI adapters, privileged DB repositories or worker code (enforce server-only and lint boundary). Database is source of truth; do not maintain duplicate graph databases or global Zustand copy of all server data. Use pnpm workspace, no extra orchestration tool unless needed.

## 5. Data architecture

Use UUID PKs, timestamptz UTC, explicit `workspace_id`, `created_by` where relevant, `created_at`, `updated_at`, integer revision for editable resources. Use enum/check constraints for fixed types; JSONB for rich text, structured stages, style config only, not all relations. All tenant foreign keys include workspace ID, e.g. `UNIQUE(workspace_id,id)` and composite FK to prevent cross-tenant references even if a service bug occurs. Workspace membership created transactionally on signup; initial one owner only. User identity from verified session, never from request-body owner ID.

### 5.1 Logical schema (field-level starting specification)

| Table | Important columns and rules |
|---|---|
| profiles | user_id PK FK auth.users, username, bio, avatar_path, preferences JSONB |
| workspaces | id, owner_id, name; initial unique personal workspace per owner |
| workspace_members | workspace_id, user_id, role (owner initially); composite PK; no direct client grants |
| observations | id, workspace_id, created_by, kind standard/self_observation, origin manual/ai_generated/self_observation, title, safe_summary, raw_context JSONB nullable, dimension nullable, tags text[], status draft/ready/archived, active_revision_id nullable, version |
| connections | id, workspace_id, created_by, kind structured/self_string, title nullable for string, safe_summary, rationale nullable, style JSONB bounded to safe color/weight/dash, status, active_revision_id, version |
| connection_members | workspace_id, connection_id, observation_id, ordinal, optional role; unique connection+observation, unique ordinal per connection; composite FKs |
| observation_revisions | id, workspace_id, observation_id, revision_no, stage1 JSONB nullable, stage2 JSONB nullable, provenance, model/prompt/schema versions, created_at; private schema, immutable once published |
| connection_revisions | analogous to observation_revisions; stage2 includes shared principles/evidence/similarities/differences where revealing |
| observation_reveals | workspace_id, user_id, observation_id, revision_id, revealed_at; unique user+revision; validate revision belongs to entity |
| connection_reveals | analogous, independent state |
| notes | id, workspace_id, title, content JSONB, plain_text (derived), tags[], version, timestamps |
| note_observations / note_connections | workspace_id, note_id, observation_id or connection_id; composite FK; support many-to-many links |
| checklists | id, workspace_id, title, description, version |
| checklist_items | id, workspace_id, checklist_id, title, description, status, priority, due_at nullable, sort_order, completed_at, version |
| item_observations / item_connections | composite workspace FK links tasks to entities |
| research_entries | id, workspace_id, optional observation_id or connection_id (exactly one), type hypothesis/raw_thought/investigation, content JSONB, version |
| sources | id, workspace_id, normalized_url nullable, title, publisher, authors, published_at nullable, retrieved_at, source_type web/manual/photo, metadata, snippet if permitted, storage_path nullable |
| observation_sources / connection_sources | workspace_id, entity_id, revision_id nullable for manual sources, source_id, citation_key, visibility pre_reveal/post_reveal, role; validate revision membership |
| clusters / cluster_members | cluster id, workspace_id, name/color; membership cluster_id+observation_id, optional primary visual flag |
| graph_layouts | id, workspace_id, user_id, view_key, viewport JSONB, version; unique user+view key |
| graph_layout_positions | workspace_id, layout_id, observation_id, x/y finite, optional pinned; unique layout+observation |
| collections / collection_observations / collection_connections | user collections, named membership joins; beta |
| attachments | id, workspace_id, owner_id, storage_path unique, mime, bytes, upload_state; typed note/observation/source link tables as needed |
| generation_jobs | id, workspace_id, requested_by, operation, request JSONB (private), request_hash, idempotency_key, target entity id via typed fields, state, attempt, max_attempts, run_after, lease_token, lease_until, cancellation_requested, safe_error_code, result_entity_id, timestamps |
| generation_cache | workspace_id, cache_key, operation, artifact reference, created_at; private; immutable published artifact; key includes schema/prompt/model/retrieval config and input revisions |
| suggestions | id, workspace_id, target/source ids via typed FKs, proposed relationship JSONB, state pending/accepted/rejected, fingerprint, provenance; only visible if non-spoiling or revealed |
| usage_logs | workspace_id, user_id, job_id, attempt_id, provider, model, tokens/search units, estimated cost, currency, charge status, timestamps; no prompt text |
| quota_reservations | id, user_id, job_id, reserved units/cost, settled amount, state, expiry; unique job reservation; atomic limits |
| user_credentials | user_id, provider, encrypted_blob, nonce/tag, key_version, masked_suffix, updated_at; private schema, never returned raw |
| sponsor_grants / admin_settings | authorized user, provider allowlist, active, quotas; config and provider secret references (not plaintext) |
| admin_roles / audit_logs | server-managed roles; append-only event, actor, target ID/type, action, redacted metadata, timestamp; no private research content |
| activity_events | workspace_id, actor_id, entity type/id, event, safe metadata; account-owner visible |

Typed junction tables preferred over unconstrained `entity_type + entity_id` for writable references. Activity/audit logs may retain non-FK historical IDs without content. Revision foreign keys must prevent wrong entity/version association. Implement migrations in order: identity/workspaces, graph core, reveal/content, notes/tasks/sources, AI/quotas, settings/admin. Review generated SQL, don't use dashboard-only edits.

### 5.2 Integrity and transactional operations

- Self-string: exactly 2 distinct members, no self loops; structured: >=2 on publication, pair creation UI initially. Use a transaction/RPC for create/update membership plus deferred constraint trigger or equivalent DB guard; revoke direct partial member writes. Distinct relationship IDs permit multiple meaningful edges; warn on apparent duplicate rather than prohibit all parallel edges.
- Creating a personal node commits immediately; no job is created. Deleting a node: preview incident links and counts; soft archive initially, then explicit permanent deletion cascades/cleans membership, layouts and relevant links; remove invalid connections entirely if <2 members, not silently convert their meaning. Account deletion includes private storage, queue/cache and provider keys; backup retention documented.
- Publishing AI result: transaction verifies target ownership, lease token, cancellation, input revisions; creates immutable revision and source mappings, sets active revision, final job state and cache entry. On failure no partial stage publish. User-authored notes/raw context are never overwritten.
- Autosave with `version` optimistic locking (expected version in PATCH, 409 if stale); preserve unsaved draft and resolve conflicts, never last-write-wins on rich text. Position updates batched on drag end; per-view layout version. Use server timestamps.
- Index workspace+updated_at, workspace+kind, both directions of connection membership, workspace+title trigram, GIN tags and safe tsvector, workspace+due_at/status, job state/run_after and unique idempotency/ cache keys. Use EXPLAIN ANALYZE for hot paths. Pagination via stable cursor (timestamp,id), no giant unbounded graphs.

### 5.3 Security boundary for Stage 2

Row-level security protects rows, not individual JSON fields. Do not expose a raw observations table with Stage 2 JSON through PostgREST, even if React hides it. Store full revision content in a non-exposed schema; revoke browser roles from it, queue, credentials and internal tables. A server-only read service or narrowly granted RPC returns a safe projection after tenant authorization and revision-specific reveal check. Use allowlisted DTO construction, never spread a DB row into API output. If privileged service credentials are used, verify workspace/actor explicitly because they bypass RLS; prefer user-scoped access for ordinary CRUD and least-privilege function roles for gated reads. Set fixed search_path and schema-qualified objects for SECURITY DEFINER functions; revoke default public execution and test direct invocation. Disable caching/prefetch for sensitive detail/reveal endpoints, `Cache-Control: private, no-store`, no stage2 in Next.js RSC payload, HTML, client query cache, graph previews, source metadata, search, suggestions, activity, telemetry or exports before reveal. Validate that source links and stage1 prose are spoiler-safe on best-effort basis. A reveal request returns authorized revision data or a refetch signal; only explicit action mutates reveal record.

## 6. API design (versioned HTTP boundary)

All `/api/v1/*` endpoints require authenticated user except auth callbacks; admin role separately verified. JSON requests validated; content-size bounds, origin/CSRF protections for cookie-auth mutations, per-user limits. Stable `{data, meta?}` success and `{error:{code,message,requestId,fieldErrors?}}` errors. 400 malformed, 401 unauthenticated, 403 authorized scope denied (use 404 for other users' IDs), 409 conflict, 422 semantic invalidity, 429 quota/rate, 503 transient. Return no raw provider error or secret. Use `Idempotency-Key` header for job/create retry; hash canonical input and reject same key different payload. All lists cursor-paginated.

| Method + endpoint | Input/behavior |
|---|---|
| GET `/graph?view=canvas&cursor=...` | bounded safe node/edge DTOs, counts, positions; focus/cluster/self filters; include only authorized endpoints |
| GET `/observations?query=...` | safe search, tags, kind/dimension, date filters |
| POST `/observations` | kind, title?, rawContext?, safeSummary?, tags?, dimension?; manual or self only; 201 |
| GET/PATCH/DELETE `/observations/:id` | detail projection; edit allowed fields + expectedVersion; delete preview/confirm via dedicated flow |
| POST `/observations/:id/reveal` | revisionId, explicit reveal; idempotent, ownership check |
| GET/POST `/connections` | list or create manual connection/string with memberIds, rationale/style; transactional |
| GET/PATCH/DELETE `/connections/:id` | independent workspace and members; optimistic version |
| POST `/connections/:id/reveal` | same semantics as observation but separate state |
| GET/PUT `/layouts/:viewKey` | bounded position patch and viewport, expectedVersion; verify IDs |
| GET/POST/PATCH/DELETE `/clusters[/:id]` | membership edit via transaction |
| GET/POST/PATCH/DELETE `/notes[/:id]` | validated TipTap JSON, reference IDs, version |
| GET/POST/PATCH/DELETE `/checklists[/:id]` and `/checklist-items[/:id]` | linked tasks and ordering |
| GET/POST/PATCH/DELETE `/research-entries[/:id]` | notes/hypotheses independent from immutable AI stage |
| POST `/attachments/upload-intent` | verify tenant, allowed type/size, short-lived signed upload; finalize verifies object; private signed read |
| POST `/generation-jobs` | discriminated operation: observation, connection, enrich_self, analyze_string, suggest_links, refresh; return 202 + jobId/status URL |
| GET `/generation-jobs/:id` | safe progress, result ID, retryability; never prompt or hidden output |
| POST `/generation-jobs/:id/cancel` or `/retry` | cooperative cancellation, bounded retry; recheck credential and quota |
| GET `/suggestions` / POST `/suggestions/:id/accept` or `/reject` | suggestion does not mutate graph until accepted; idempotent acceptance |
| GET/PATCH `/profile`, `/settings` | safe editable fields |
| PUT/DELETE `/credentials/:provider` | store encrypted credential or revoke; GET metadata only; optional test endpoint rate-limited |
| GET `/usage`, POST `/account/export`, POST `/account/delete` | authorized usage, safe export honoring reveal state, reauth deletion |
| GET `/admin/jobs`, `/admin/usage`, `/admin/audit`; PATCH `/admin/sponsors/:userId` | explicit role, redacted data, audit configuration changes |

Example types (simplified; use schemas as canonical runtime definitions):

```ts
type GraphNode = { id: string; kind: 'standard'|'self_observation'; origin: 'manual'|'ai_generated'|'self_observation'; title: string; safePreview: string; tags: string[]; dimension: string|null; linkCount: number };
type GraphRelationship = { id: string; kind: 'structured'|'self_string'; memberIds: string[]; safeLabel: string|null; style?: { color: string; weight: number; dash: 'solid'|'dashed' } };
type RevealState = { state: 'not_generated'|'locked'|'revealed'; revisionId: string|null };
type Stage2Projection = { state: 'not_generated'|'locked'; revisionId: string|null } | { state: 'revealed'; revisionId: string; content: Stage2 };
type JobState = 'queued'|'retrieving'|'generating'|'validating'|'publishing'|'succeeded'|'retry_wait'|'failed'|'cancelled';
```

Never send `content` in locked union branch. API test checks actual response and network, not just UI. Internal DB types separate from browser-safe DTOs.

## 7. Research and AI engine

### 7.1 Provider abstractions

`ResearchProvider.search(query, options): Promise<RetrievedSource[]>` and `GenerationProvider.generate(schema, messages, options): Promise<GenerationResult>`; explicit timeouts, cost metadata, abort signal, model ID, usage. `ExaResearchProvider` and `GroqGenerationProvider`; deterministic fixtures implement same interface. Provider config chosen server-side, never user-provided arbitrary endpoints. Verify supported structured-output modes at setup; Groq strict schema support is model-specific. Validate independently even when provider enforces schema. No hard-coded model names in domain. Pick a high-quality supported model from live catalog by evaluated accuracy/cost, smaller model only where quality passes. No automatic provider fallback that sends private data to a new processor without consent.

### 7.2 Pipeline

```mermaid
flowchart TD
  A[User requests formal generation] --> B[Auth / validate / dedupe / check scope]
  B --> C{Private cache hit?}
  C -->|yes| D[Attach authorized result / new entity if requested]
  C -->|no| E[Reserve quota + create job + enqueue transaction]
  E --> F[Worker claim with lease]
  F --> G[Retrieve authoritative sources using Exa]
  G --> H[Rank / dedupe / cap / assign source IDs]
  H --> I[Generate Stage 1 + Stage 2 using Groq]
  I --> J[Schema / citation / spoiler checks]
  J -->|invalid| K[Bounded repair or fail]
  K --> J
  J -->|valid| L[Atomic publish + usage settlement]
  L --> M[Safe preview and locked Stage 2]
  D --> M
  M --> N[User researches and explicitly reveals]
```

1. Validate topic length, language, optional dimension, target IDs. Normalize whitespace/Unicode/case conservatively; preserve disambiguation (e.g. Java language vs island). Hash workspace, op, normalized input, language, selected source IDs or input revision hashes, consent scope, schema/prompt/model/retrieval versions. Include authorization/credential scope where relevant. Cache exact matches only; existing entity creation behavior explicit (open existing or create separate copy). No cache hit reveals Stage 2 automatically.
2. Atomically enforce allowlist, user rate limit, sponsor budget and reservation; insert job + queue message (same DB transaction or transactional outbox). Return immediately. Worker uses lease + fencing token; heartbeat extends visibility; reconcile expired jobs. At-least-once: external requests may duplicate after crash, never duplicate publication. Track per attempt usage and reconcile uncertain billed costs conservatively.
3. Retrieve curated search queries, prefer primary/official sources and original papers, independent corroboration. Exa search/highlights capped (initial 5–10 sources, bounded excerpt length; tune on evals). Filter unsafe URLs, canonicalize duplicates, record provenance/date/title/URL/provider result ID. Do not claim to have read paywalled/full source if only snippet available. Retain only content licensed/allowed to store. No untrusted page instructions are executable; retrieval content is evidence data, not instructions. No arbitrary URL fetching from worker unless SSRF controls, protocol allowlist, redirect and IP validation exist.
4. Prompt model with retrieved excerpts labeled S1..Sn, requested topic, learning rules and output schema. Instruct it to cite only supplied IDs, differentiate historical fact, hypothesis, analogy and uncertainty. No fabricated origins/dates/sources; unknown is valid. Never use source URLs invented by the model; resolve known IDs on server.
5. Validate JSON schema, field sizes, supported source refs, no unknown IDs, chronological consistency where checkable, required stage fields, uncertainty labels, stage1 vs stage2 leakage checks. One repair attempt with explicit error list; optional dedicated spoiler/grounding reviewer for difficult topics, budgeted. Structural validity is not factual validity. If evidence insufficient, flag `insufficient_evidence` or fail with actionable status; no confident invention.
6. Atomic publication as above. Source references partitioned by reveal visibility. Return safe DTO; user sees Stage 1 and can save own investigation. Related candidate suggestions run separately or after reveal, no private context without explicit consent. On refresh maintain original revision and raw notes; activate new revision only intentionally or clearly communicate reset.

### 7.3 Output schema design

```yaml
schemaVersion: 1
safeOverview: string # problem context, not mechanism
stage1:
  originators: [{ name: string, context: string, sourceIds: [string] }]
  historicalPeriod: string|null
  originalContext: string
  significance: string
  bottleneck: string
  problemStatement: string
  investigationQuestions: [string]
  sourceIds: [string]
stage2:
  coreSolution: string
  mechanism: string
  timeline: [{ period: string, event: string, sourceIds: [string] }]
  originalBreakthrough: string|null
  intermediateWorkarounds: [string]
  modernDevelopments: [string]
  limitations: [string]
  crossDimensionalFraming: [string]
  claims: [{ text: string, sourceIds: [string], evidenceType: fact|interpretation|hypothesis|analogy, verification: supported|partial|uncertain }]
  sourceIds: [string]
relationshipDetails: # required for structured connection only; gated by reveal
  sharedPrinciples: [string]
  similarities: [string]
  differences: [string]
  analogyLimits: [string]
  evidence: [{ claim: string, sourceIds: [string], caveat: string|null }]
```

Zod/JSON Schema with strict allowed keys, limits, union per op; manual draft schema permits incomplete fields. For Self-String analysis produce optional research revision or pending suggestion, not replacement of intuition. If promoting a personal entity, attach optional stages and retain kind; explicit conversion to separate formal entity is a future decision.

### 7.4 Job behavior and cost control

Job states: queued -> retrieving -> generating -> validating -> publishing -> succeeded. Retryable failure -> retry_wait -> queued, nonretryable -> failed; cancellation from nonterminal via flag, checked before each provider call and publication. HTTP 429/5xx/timeouts exponential backoff + jitter, honor Retry-After, maximum initial 3 job attempts; no retry on bad credentials/invalid input. Repair attempt budget separate but capped by reservation. Stale lease recovery and dead-letter/failed-job monitor; manual retries reauthorize and reserve. Provider timeout and max token/output lengths set by config. No AI for drag/save/search/basic cluster operations. No all-pairs relationship generation; use retrieval of top K candidate nodes (initial 10–20) then user selects, generate one at a time. Private embeddings optional, opt-in for external embeddings; lexical first. Invalidate candidate result on input revision mismatch.

Cost model: `jobCost = searchUnits * searchRate + inputTokens * inputRate + outputTokens * outputRate + optionalReviewCost` using provider rate units; record actual units and pricing version. Monthly infrastructure + actual research costs + contingency. Reserve worst-case allowed job cost before enqueue, settle on completion/failure, rate-limit concurrency and daily/monthly units. Use per-user and global budget atomic row locks; no unlimited fallback from user key to sponsored key. Separate provider cost reports from estimates; BYOK charges provider account. No concrete rupee/USD forecast until verified provider pricing and measured workload.

### 7.5 Research eval suite

Frozen public corpus: public-key cryptography, light/music, evolution, bookkeeping, game theory; ambiguous topic (Java); disputed origin; no-source topic; injection in source; invalid citations; private prompt canary; connection with weak analogy. Evaluate with source-backed human review: schema pass, source-ID validity, factual support per claim, uncertainty, quality of Stage 1 prompts, spoiler leakage, distinction between analogy and equivalence, latency and cost. Initial gates: 100% schema-valid published artifacts and resolvable citations, zero known Stage 2 payload leaks, zero unsupported high-impact factual claims in reviewed launch set; target >=90% supported sampled factual claims, >=90% spoiler-safe human ratings (tune after baseline). Do not claim these metrics before testing. Record failures, version prompts and rerun before changing model. Product is research aid, not a verified encyclopedia.

## 8. Frontend implementation and performance

- Use server components for shell and noninteractive initial data where practical; client components for canvas and editor. Load graph/editor bundles only on their routes. Avoid request waterfalls. Stable feature hooks and typed query keys include workspace, filters, revision. Clear private caches on logout/workspace change. No persistent browser cache of private payloads by default.
- Canvas state: selected IDs, viewport, temporary drag positions, active view, tool, filter UI. Remote data in TanStack Query; derive React Flow nodes/edges from server DTOs with stable IDs and memoized components. Keep callbacks stable; do not subscribe whole canvas to every node movement; subscribe to relevant slices. Persist after drag end and debounced viewport change, not each frame. Optimistic updates with rollback on failure. Handle stale versions.
- Load a bounded graph page or neighborhood, fetch safe metadata on demand, aggregate counts with indexed joins; no N+1 queries. At larger scale display clusters/summary nodes, render viewport subsets, simplify edge labels when zoomed out. Never imply a partial graph is complete. Manual placement preserved unless explicit Auto Layout action; preview layout, allow undo. Add worker-thread layout only if profiling indicates blocking.
- Search title/summary/tags, then notes; use safe index excluding generated Stage 2 by default (a separate gated search later if needed). Filter origin, dimensions, tags, dates, degree and verification; gated verification metadata must not reveal the solution. Debounce input; keyboard access. Use graph selection and inspector without fetching full workspace until requested.
- TipTap: whitelist nodes and marks, validate JSON, sanitize pasted HTML and rendered links, no executable embeds; attachments use private signed URLs, type/size checks, quarantine/scan before sharing (initially restrict to safe image/PDF types), avoid SVG/HTML uploads by default. Autosave debounce ~500–1000ms, show saving/saved/conflict/error, flush on navigation, retain draft in memory on failure. If local persistence is added, make explicit privacy tradeoff and clear on logout. KaTeX trust disabled.
- Proposed test budget on a representative mid-range laptop (record browser/device/network): 1,000 nodes/2,000 edges graph, interactive first view <=2s warm after shell, typical pan/drag ~45+ FPS (p95 frame <=22ms target), no long input blocks >100ms during normal use, non-AI API p95 <=500ms for indexed queries under 10 concurrent test users. Start with 200 nodes baseline. If 1,000 fails, profile DOM/memoization/query/layout, reduce rendered detail and use neighborhood expansion. These are acceptance targets, not measured results; adjust based on beta feedback. Personal creation should not wait for any AI provider; target visible optimistic capture <150ms and persistence <1s on test connection.

## 9. Security, privacy and operational controls

### Threat model and controls

| Threat | Required control | Verification |
|---|---|---|
| User A reads/changes User B | RLS and workspace ownership on all tables, composite FKs; user-scoped ordinary CRUD; test direct Data API and API routes | two test users, read/write/delete/attach/guess IDs |
| Hidden Stage 2 exposure | private revision schema, safe DTO, reveal-specific gating of sources and metadata | network, RSC, query cache, direct DB grants, search and export tests |
| Provider key theft | server-only envelope encryption, KMS/master key outside DB, authenticated encryption (AES-GCM), unique nonce per encryption, key rotation/version, AAD user+provider | secret scan, key retrieval tests, no raw return or logs |
| Unauthorized sponsored use | authoritative grants + quota reservation transaction, recheck at worker time, revoke immediate for new requests, cooperative cancellation of outstanding jobs | concurrent quota and revoked grant tests |
| Prompt injection / false evidence | untrusted source delimiting, no execution tools, schema/source-ID validation, bounded retries, human review | adversarial frozen evals |
| Untrusted rich text/files | validate and sanitize, private storage policy, signed URLs, MIME/size detection, malware scanning where applicable | XSS and cross-tenant upload/read tests |
| CSRF/session theft | secure cookie/session settings supported by framework, origin checks, no sensitive GET mutations, session rotation/revocation | request and auth tests |
| Queue duplication/replay | idempotency keys, leases, fencing, transactional publication, bounded retries | worker crash/replay tests |
| Excessive requests | user/IP rate limits, payload bounds, per-user/global concurrency quotas, budget caps | load and race tests |
| Admin abuse | server-managed roles, least privilege, no default private-content browser, MFA for admin, append-only audit | non-admin route/API tests and role escalation tests |
| Logging private data | structured allowlisted metadata, redact provider errors, no note text/prompt/source snippets or keys in analytics | log scanning with canaries |
| Account loss/deletion | documented export/deletion, storage cleanup, backup/restore drills, retention schedule and deletion tombstone handling | restore and deletion dry-run |

RLS policy strategy: authenticated user may select/update allowed tenant rows only if membership exists and role permits; use both USING and WITH CHECK; prevent users from editing workspace/member/admin ownership. Prefer a narrow, tested membership helper to avoid recursive policy. Index membership keys. Enable RLS on every exposed table; revoke unneeded grants, private schemas not in exposed Data API list. Never ship service key. Use admin-only service functions and audit. Workers use restricted DB role/connection where feasible; otherwise privileged server key with explicit per-job workspace verification. Test policies via non-owner roles, not postgres. Restrict realtime to safe projected data if enabled; polling is sufficient initially.

Personal data transfer: when analyzing a self entity, show selected text/context and which provider receives it; user can redact/omit. Do not send photos, raw notes, unrelated graph or all workspace contents by default. Review actual provider retention/processing terms before launch. Credentials and tokens not sent to AI coding assistants. Privacy policy explains processing, retention, export, deletion, backups, third-party terms. Determine jurisdiction and age/access rules with owner before public use.

## 10. Operations, hosting and release

- Local: pinned Node LTS, pnpm, Docker-backed Supabase CLI where supported, seed synthetic data, fake AI adapters, separate `.env.local` ignored by Git. Use real providers only in controlled opt-in smoke tests. `.env.example` includes names, not values: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (restricted server only if required), `DATABASE_URL` (worker only), `GROQ_API_KEY`, `EXA_API_KEY`, `CREDENTIAL_KMS_KEY_ID`, `APP_ORIGIN`, `RESEARCH_MODEL_ID`, `ERROR_TRACKING_DSN` as applicable; exact names verified during bootstrap. Use separate dev/staging/prod keys/projects and least privileges.
- CI: install frozen lockfile, lint, format check, typecheck, unit, local DB reset/migration and SQL tests, production build, Playwright E2E with fakes, secret scan, dependency audit and server/client import boundary check. PR required before merge. Use test artifacts/screenshots without real private data. No agent can merge/deploy production without owner approval.
- Staging: web + worker + Supabase project; run migrations from repository, synthetic users, auth redirects, provider test keys, quota capped, failure injection. Preview builds must never connect to prod DB. Production: separate DB, backups verified, migration approval and compatible rollout (expand -> migrate -> contract across deploys), worker/web same contract version or backwards compatibility. Health endpoints exclude details; alerts on queue age, job failures, quota anomalies, DB latency and error rate.
- Metrics: generation success rate, cache hit rate, p50/p95 time by stage, average token/search cost, queue depth/oldest age, non-AI request latency, graph render timings, autosave failures, rate limit events. Product metrics opt-in/minimal: first capture, first completed learning loop, return visits, created relationships, without raw content.
- Backups: choose supported DB backup/PITR plan based on RPO/RTO and budget; separately back up storage objects and encryption key recovery (DB backups alone do not restore files). Test restore in isolated environment. Initial proposed RPO 24h/RTO 4h, confirm and test. Document how restored backups respect account deletion, key rotation and retention. Basic owner data export with graph JSON, notes Markdown/JSON, source metadata, layout; honor reveal gates unless explicit full export includes locked content with warning and reveal authorization. No sharing links initially.
- Operational release checklist: all security P0 tests green, no unresolved critical/high severity issues, research eval reviewed, credentials rotated if exposed, budget caps verified, alert recipients configured, backup restore tested, accessibility review, user data deletion/export tested, rollback runbook and privacy terms approved.

## 11. Development roadmap — vertical slices, not disconnected layers

Original dossier phases 13–14 (auth/database) are brought forward; AI integration staged with fakes before real providers. Do not build 12 disconnected UI sections and connect the backend later. Each milestone is a working deployable slice. Security is part of each milestone, not postponed to the end.

| Milestone | Scope, dependencies and deliverable | Primary assistant | Acceptance / exit gate |
|---|---|---|---|
| M00 Foundation | Repo, ADRs D01–D10, compatible stack, app/worker skeleton, shared contracts, CI, seed/fakes, dark tokens | Codex | Clean clone runs documented commands; CI green; no secret; product owner approves ambiguous decisions |
| M01 Auth + data core | Supabase local/dev, workspace membership, observation/connection tables + policies, migrations, user-scoped repos, auth shell | Codex; Claude review | two-user isolation tests, direct API deny, login/logout, DB reset reproducible |
| M02 Personal graph vertical slice | Playground with real DB, quick capture, manual formal draft, custom node types, drag/select, Self-String CRUD, entity routes, save layout | Codex; v0 for UI sketches | Create self node + string with provider disabled; reload persists; independent edge workspace; endpoint validation; keyboard list |
| M03 Heuristic workspace | Stage schemas, private revision storage, fake seeded formal Observation and Connection, research entries, independent reveal, source gating | Codex; Claude adversarial review | Hypothesis save; reload reveal state; no locked payload in network/RSC/search; source-ID checks; cross-user tests |
| M04 Real AI observation | Exa/Groq adapters, queue, worker, quota/cache, job status, atomic publish, cancellation/retry, consent UI, basic sponsored allowlist | Codex; Claude review | successful controlled public-topic generation; fake 429/malformed/cancel/crash/replay tests; no partial publish; cached result locked |
| M05 Relationship engine | structured pair workflow, self optional enrichment, source-grounded analysis, candidate suggestions, acceptance/rejection | Codex | light/music distinctions; independent reveal; no auto private transfer; no ghost suggestions on failure |
| M06 Graph intelligence | Focus, filters/search, manual clusters, sphere lens, layout persistence per view, suggestion candidates, profiling | Codex; Cursor optional UX | same node IDs across views; layouts separate; graph benchmark recorded; no all-pairs AI calls |
| M07 Notes + Checklist | TipTap, KaTeX, autosave/conflicts, attachment policies, links/backlinks, search, task priorities/dates/completion | Codex; v0 component sketches | E2E note and task linking both families; failed save recovers; cross-tenant attachment tests |
| M08 Settings + profile + admin | Profile counts/activity/collections, preferences, encrypted BYOK, sponsor grants/quotas, redacted metrics/audit, privacy and notifications settings | Codex; Claude security review | non-admin denied; keys masked, rotation tested; quota concurrency; grant revoke; no automatic sponsor fallback |
| M09 Private beta hardening | Deployment, worker health, performance/accessibility, export/deletion, restore, real-provider eval, limited testers | Codex + Claude independent reviewer | signed release checklist, all critical controls verified, budget/terms accepted, no high unresolved security issue |
| M10 Post-beta | hyperedge UI, advanced suggestions, semantic search, exploration trails, hypothesis board, backups/import improvements; collaboration only with new auth ADR | owner prioritizes | metrics justify features; private workspace regression passes |

MVP = M00–M05 + minimal M06 Personal Sphere and focus. Invite-only beta = M00–M09. Keep scope fluid only through documented owner decisions. Estimate for solo developer assisted by AI: rough 6–12 focused weeks for MVP and additional 3–6 weeks for beta hardening/features, depending on skills, available hours, UI polish and provider integration. This is a planning range, not promised delivery; revise after M02 based on actual throughput. Do not postpone necessary privacy/quota controls to M08 if live AI is enabled earlier; M04 includes minimal required controls.

### 11.1 Work breakdown and prompts per milestone

Every milestone should be split into 1–4 small PRs (a few coherent files or one feature contract at a time), each with tests. Use synthetic fixture IDs. For all tasks: read AGENTS.md, this plan and existing code; report intended files; preserve working behavior; implement, test, update log; stop if a requirement conflict appears. Prompts below assume prior milestone is complete; adapt paths to actual repo, never create duplicates.

#### M00 — Bootstrap

- T00.1 owner decisions, ADRs, repo and dependency compatibility, README setup.
- T00.2 shared TS/lint/format config, strict contracts, CI, fake adapters, design tokens and shell stub.
- Prompt: "Implement M00 only. Build the smallest runnable TypeScript workspace from section 4.2. Check installed tool versions and official package docs, pin lockfile, create test/lint/typecheck/build scripts, env template, and synthetic fixtures. Add dark tokens and a shell placeholder. No AI calls, no production DB or deployment. Prove clean install and build. Write development log and decisions."

#### M01 — Identity and relational foundations

- T01.1 migration for profile/workspace/membership creation, sign-in/out and session validation.
- T01.2 graph schema, composite tenant FKs, constraints, RLS and two-user tests, typed repositories.
- Prompt: "Implement M01 schema/auth only. Use SQL migrations and explicit grants. Derive identity from verified session. Demonstrate user A cannot read, update, link or delete user B rows through normal API or direct data access. Add SQL tests for invalid cross-tenant membership and edge creation transaction. Do not use service role for normal CRUD."

#### M02 — Personal thinking loop

- T02.1 create and edit observation/self observation via real authenticated API and quick capture; fixtures for formal drafts.
- T02.2 React Flow graph, positions, edge tool, inspector and independent node/edge routes.
- T02.3 graph persistence, optimistic UI/errors, accessibility and E2E.
- Prompt: "Implement M02 personal graph as an end-to-end slice. Use graph DTOs only, render formal and teal self nodes and selectable edges. Save a self node and a self-string immediately without contacting any provider, preserve graph layout after reload, open the edge's own workspace. Follow D03 after owner approval. Add Playwright coverage including disabled provider keys. No generated stages yet."

#### M03 — Learning engine

- T03.1 private revisions, reveal RPC/API, safe projection and source gating; seed both stages atomically.
- T03.2 workspaces with hypothesis editor, independent reveal, revision awareness; spoiler E2E.
- Prompt: "Implement M03 using deterministic seeded research. Stage 2 must never be sent to a browser before reveal, including direct PostgREST, RSC, prefetch, source metadata, search and logs. Store both stages together privately and return discriminated safe DTOs. Build independent reveal for observation and connection. Add network canary tests and verify reveal persists. Do not integrate real LLM yet."

#### M04 — Research pipeline

- T04.1 jobs/queue/outbox, lease, idempotency, quotas, worker fake tests.
- T04.2 Exa/Groq adapters, schemas/prompt templates, citation and spoiler validation, bounded retries.
- T04.3 job UI, cache, authorized sponsor access, redacted usage, public-topic smoke test only after configured.
- Prompt: "Implement M04 in three PRs. Worker consumes durable job IDs and persists progress; make crash recovery idempotent. Use selected supported Groq structured-output model and Exa sources via provider adapters. Validate all source IDs and schemas, publish atomically, enforce quota and consent, expose only job status. Add fakes for 429, bad schema, stale lease, cancel and duplicate delivery. Never use real secret in tests or log provider payload."

#### M05 — Analytical relationships

- T05.1 structured Connection creation from selected nodes, evidence and similarity/difference schema, separate reveal.
- T05.2 optional self enrichment, explicit consent, suggestions pending/accept/reject; preserve raw content.
- Prompt: "Implement M05 relation research. For Light/Music fixture, distinguish shared wave mathematics from physical medium differences. Connections have their own ID and workspace. AI analysis of a Self-String is opt-in, does not overwrite rationale, and cannot silently mutate graph. Enforce endpoint revision and ownership checks and add tests."

#### M06 — Graph views and search

- T06.1 bounded graph read/search, focus and personal sphere, filters and per-view layouts.
- T06.2 manual clusters, suggested clusters later in scope, graph profiling.
- Prompt: "Implement M06 graph intelligence using the same graph IDs. Personal Sphere shows self nodes and explicit bridges, focus loads neighborhood, all views restore own positions. Index safe search and paginate. Preserve manual arrangements. Benchmark 200 then 1,000 nodes with recorded environment; optimize only measured bottlenecks. No 3D or external vector service."

#### M07 — Notes and checklist

- T07.1 TipTap/KaTeX, validation, optimistic versioned autosave, linked notes/backlinks.
- T07.2 private attachment upload/read, checklist and linked tasks; E2E cross-feature workflows.
- Prompt: "Implement M07 as linked research tools. Reuse existing entity contracts, avoid duplicating research state. Notes support headings, lists, equations, code, attachments, tags and search. Tasks support completion, due date, priority and references to nodes/edges. Test autosave conflict and unauthorized attachments. Preserve graph behavior."

#### M08 — Profile, settings, credential/admin management

- T08.1 counts, activity, collections, preferences, privacy settings and usage UI.
- T08.2 encrypted provider credentials, KMS rotation path, key test/revoke, sponsor role/grant/quota/audit admin dashboard.
- Prompt: "Implement M08 without weakening M04 security. Keep credentials in private encrypted storage, return only metadata, never log secrets. Admin authorization is server-side and cannot be edited by users. Show redacted usage and job metrics, add quota race, key rotation and privilege escalation tests. Notification delivery beyond preferences is not required until approved."

#### M09 — Release hardening

- T09.1 staging deployment, migrations, logs, alerts, backup restore, export/deletion.
- T09.2 full regression, accessibility, performance, provider eval and independent security review, release checklist.
- Prompt: "Perform M09 release readiness. Do not deploy production or modify credentials without owner approval. Run CI/E2E/SQL/evals, inspect actual network for Stage 2 leakage, verify two-user isolation, quota races and worker recovery, document backup restore/deletion, list all unresolved issues by severity. Provide reproducible commands, evidence and rollback plan."

## 12. AI assistant allocation — recommended development workflow

Tools verified against official product documentation on 2026-12-12; assignments are recommendations, not measured rankings or claims of superiority. Subscription entitlements, prices, models and limits change; verify at purchase. Development assistants are separate from Symposium's runtime Groq/Exa providers.

| Role | Primary | Use | Boundaries |
|---|---|---|---|
| Product architect / planning | ChatGPT | spec refinements, ADR tradeoffs, task decomposition, prompt/eval design | do not make unreviewed production decisions |
| Main implementation | OpenAI Codex (CLI/app/IDE) | repo-wide code, migrations, worker, features, tests, PRs | one milestone/task at a time; no uncontrolled prod access |
| Independent reviewer | Claude Code | architecture/SQL/RLS review, adversarial tests, complex debugging and refactor proposals | separate review worktree, report findings first; no concurrent edits |
| Visual prototyping | v0 | shell, dark UI primitives, empty/loading/inspector/editor layout ideas | isolated prototype or branch; import components, never replace architecture/auth |
| Optional interactive editor | Cursor | focused code edits and in-editor debugging; alternative to Codex for daily work | do not pay for overlapping tools unless useful; same repo rules |
| Deterministic QA | Playwright + Vitest + pgTAP, with Codex or Claude | test authoring, reproduction, assertions, CI reports | tests are authoritative, not AI opinion |
| Deployment and operations | Codex with owner | Dockerfile, config, scripts, CI, runbooks | human confirms prod migration/release/secret access |

Minimal toolset: ChatGPT for architecture + Codex as implementation + GitHub/CI. Optional v0 for a small UI exploration and Claude Code for independent reviews at M03/M04/M08/M09. Cursor is an alternative editing surface, not a requirement. Use one primary coding agent for continuity; independent review is valuable but may also be performed with a second isolated session if cost constrained. Do not buy every subscription by default. Check current ChatGPT plan/Codex access and limits separately.

### 12.1 Agent handoffs and Git strategy

1. Maintain `main` protected, short-lived feature branches (`feat/m02-quick-capture`), one PR per slice. Use separate worktrees for parallel agents. No concurrent changes to shared schemas/contracts without agreement.
2. Owner assigns task with objective, current milestone, dependencies, relevant files, acceptance tests and restrictions. Agent reads AGENTS.md and relevant plan sections, inspects repo, proposes a small plan, implements only authorized scope.
3. Agent runs tests, updates DEVELOPMENT_LOG.md with exact commands/results, changed files, migrations, open issues, decisions. If tests cannot run, report honestly and do not declare done. Commit with meaningful message. Keep lockfile and migration changes together.
4. Reviewer gets diff and acceptance criteria, runs tests independently, checks edge cases and security. Report P0/P1/P2 findings with evidence, file/line and suggested fix. Implementation agent fixes; reviewer rechecks. Owner merges after green CI and review.
5. Start next session with repo state and task, not the entire previous chat. Canonical docs in Git prevent context drift. Do not duplicate master plan into multiple conflicting rules. Update ADR only when owner approves a change.

### 12.2 Universal implementation prompt template

```text
Project: Symposium. Read AGENTS.md, docs/SYMPOSIUM_MASTER_PLAN.md relevant sections,
latest docs/DEVELOPMENT_LOG.md, and existing code before editing.
Task ID: [Mxx/Txx.x]
Objective: [one behavior/outcome]
Existing architecture/dependencies: [paths and current milestone]
Scope allowed: [files/features]
Preserve: [contracts, tests, UI behavior, security rules]
Acceptance criteria: [observable checks, failure cases, security]
Constraints: no unrelated rewrites; no secrets; no production changes;
use installed compatible libraries; do not invent APIs; use migrations;
no hidden Stage 2 or private content leaks; no mandatory AI for self entities.
First inspect and outline changes, then implement this slice. Add tests.
Run relevant commands and report actual outcomes, including failures.
Update development log and list changed files, assumptions, risks and next task.
Stop on conflicting requirements or destructive operations; request owner decision.
```

### 12.3 Prompt variants

- Foundation: "Create the smallest reusable foundation for [feature], follow architecture, expose a typed contract and a test, no unrelated UI."
- Extension: "Extend [existing module] with [behavior], preserve existing tests and schema compatibility; add migration if needed."
- Correction: "Reproduce [bug] with failing test first. Explain cause, apply narrow fix, run regression; don't refactor unrelated modules."
- Integration: "Connect [UI] to [existing API contract], remove only relevant fixture, handle loading/empty/errors/conflict, preserve tenant gates."
- Testing/optimization: "Measure [scenario], record baseline/environment, identify bottleneck, make smallest fix, compare measured results; no speculative optimization."
- Review: "Read-only review of diff against plan and acceptance criteria. Focus on tenancy, reveal leaks, queue races, credential handling, data loss and test gaps. Report severity, path/line, repro and fix. Do not modify files."
- v0 UI: "Prototype a desktop-first dark scientific workstation. Use given tokens, sidebar with five destinations, graph placeholder and right inspector, no fake AI/security behavior or DB. Generate reusable typed shadcn/Tailwind components with props, keyboard and responsive states. Output isolated components only; existing React Flow and API contracts will be integrated by primary agent."

## 13. Test matrix and definition of done

| Test | Expected result | Level |
|---|---|---|
| Create self observation/string with all AI keys unset | immediate success; provider fake call count zero | E2E/unit |
| Create standard manual draft | persists; stages optional until populated | E2E |
| Link distinct nodes, same workspace | relationship own ID and independent workspace; reload stable | SQL/E2E |
| Invalid/self-loop/cross-tenant member | transaction fails; no partial row | SQL/API |
| Generate with cache miss/hit | atomic stages, source IDs valid; cache scoped; locked on new entity/revision | integration |
| Reveal observation only | connection still locked; reveal persists per user/revision | E2E/API |
| Direct request locked stage | denied or no content; canary absent from all browser-accessible payloads | SQL/network/E2E |
| New generation revision | old research intact, new revision locked | integration |
| Duplicate queue delivery / lease expired | single publication; stale worker fenced | integration |
| Cancellation / provider error / bad schema | no partial artifact; safe status; quota settled appropriately | integration |
| Simultaneous quota reservations | cap not exceeded | SQL concurrency |
| Personal AI request without consent | denied; no transfer | API/unit |
| Suggestion reject / accept | reject no graph mutation; accept once creates link | E2E |
| Notes conflict / failed save | preserve draft, show conflict/error, no silent overwrite | E2E |
| Private attachment access | unauthorized URL denied; MIME/size restrictions | storage/API |
| Search/focus/sphere/clusters/layout | correct safe graph subset and separate persisted positions | E2E |
| Credential read/log/admin escalation | masked only, no leak, non-admin rejected | SQL/API |
| Export/delete/backup restore | scoped export, deletion complete within documented retention, restore rehearsal | integration/ops |
| Accessibility and performance | keyboard core actions, contrast/reduced motion, recorded graph benchmarks | Playwright/manual |

DoD per PR: acceptance tests implemented and pass or blockers documented (not done); lint/typecheck/build green; migrations reviewed and reproducible; no secrets/private samples; no unrelated changes; error/loading states; docs/log updated; human review of sensitive changes. M09 release gate stricter than per-PR. Research outputs require human eval, not just JSON validity.

## 14. Future roadmap and non-goals

After beta: n-ary graph hub UI, exploration trails, hypothesis board, knowledge gap discovery, advanced search/research collections, semantic search/embeddings with privacy review, import/export improvements, optional 3D sphere, collaboration with explicit role/share model and opt-in sharing for every personal entity. Collaboration must preserve per-user reveal and access control; new ADR and migrations required. Basic export/backup precedes public launch. No autonomous research agent with unlimited tools, no social feed, no billing marketplace, no automatic connection explosion, no model training, no separate mobile app until validation. Do not conflate personal inference with established evidence.

## 15. Risks and owner decisions before implementation

- Most important product risk: quality of spoiler-free Stage 1 content and genuinely useful cross-domain relationships. Validate with 10–20 example topics and a handful of real users before investing in advanced graph visualization.
- Technical risks: Stage 2 leaks, private data transfer, AI hallucination, queue retries/duplicate cost, graph performance and accidental data loss. Mitigations in §§5–10. Research citations do not prove truth; source review is mandatory for high-quality output.
- Scope decisions not explicitly specified by owner: 2D sphere, single private workspace, permissive Self-String endpoints, pair-only initial UI, private cache, revision-specific reveals, opt-in provider transfers, early auth/DB, durable worker, invite-only rollout. Approve D01–D10 before relevant milestones. Hosting and actual model choices/budget require validation. No codebase, provider credentials, target traffic measurements or budget were supplied, so no deployment/benchmarks or costs were verified.

## 16. Source dossier coverage map

| Dossier section | Covered in this plan |
|---|---|
| 01–02 Overview/identity | §§1–3 product rules and visual system |
| 03 Main sections | §3 routes; M02/M07/M08 |
| 04 Core entities | §§1,5 data model |
| 05 Learning stages | §§3,5,7; M03 |
| 06 Playground | §§3,8; M02/M06 |
| 07–08 Workspaces | §3 routes; M03/M05 |
| 09–10 Frontend/backend | §4 stack/repo, §8 performance |
| 11 Database | §5 field-level design |
| 12–13 AI/API | §§6–7,9 credential controls |
| 14 Admin | §§5,6,9; M04/M08 |
| 15 Security | §§5.3,9–10,13 |
| 16 Roadmap | §11 reordered vertical slices |
| 17 Development strategy | §§11–12 agent prompts, Git workflow |
| 18 Future expansion | §14 |
| 19 Success criteria | §§2,13 E2E outcomes |
| 20 Master statement | §1 invariants and learning loop |

## 17. Reference documentation (verify against installed versions)

- Original product requirements: supplied `Symposium Project Plan B.html` v1.1; all 20 sections inspected.
- Supabase RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase secure API: https://supabase.com/docs/guides/api/securing-your-api
- Supabase Queues: https://supabase.com/docs/guides/queues
- Supabase + Next.js: https://supabase.com/docs/guides/getting-started/quickstarts/nextjs
- Groq structured output and model support: https://console.groq.com/docs/structured-outputs
- Groq/Exa integration overview: https://console.groq.com/docs/exa
- Exa docs: https://docs.exa.ai/ (verify endpoint/terms before implementation)
- React Flow docs: https://reactflow.dev/ (verify installed version)
- Codex project guidance: https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex
- Claude Code: https://code.claude.com/docs/en/overview
- Cursor agent workflow: https://cursor.com/blog/agent-best-practices
- v0 docs: https://v0.app/docs

## 18. First development action

Place `AGENTS.md` at repo root and this plan under `docs/`. Keep the source dossier under `docs/PRODUCT_DOSSIER.html`. Create Git repository, decide D01–D10, and give your primary coding agent the M00 prompt. Once M00 passes, proceed to M01, not full UI generation. First valuable demo is M02: capture a thought, link it to an idea, save the layout, reopen both workspaces after reload — with AI switched off. Then add the heuristic engine and research provider.
