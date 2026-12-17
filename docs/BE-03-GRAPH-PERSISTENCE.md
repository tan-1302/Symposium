# BE-03 — Graph Persistence & Backend Services

**Milestone:** BE-03. **Branch:** `backend-dev` (local, awaiting independent
review). **Status:** implemented and verified against the local Supabase stack;
the frontend still runs on IndexedDB (FE-11/HTTP adapter wiring is deferred).

Read alongside `docs/BE-02-AUTHENTICATION.md` (auth/RLS), `docs/BE-02-HANDOFF.md`
(identity contract), `docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md` (management
contract) and `docs/BE-01-DATABASE_SCHEMA.md` (physical schema).

---

## 1. What was added

**Migration `20261217090000_be03_graph_management.sql`** (forward-only; 001–008
untouched):

| Area | RPCs |
| --- | --- |
| Entity retrieval | `api.get_observation`, `api.get_connection` |
| Versioned edits | `api.update_observation`, `api.update_connection` |
| Archive | `api.preview_archive`, `api.archive_observation`, `api.archive_connection` |
| Search | `api.search_knowledge` |
| Clusters | `api.get_clusters`, `api.create_cluster`, `api.update_cluster` |
| Snapshot | `api.get_graph_snapshot` replaced so `style` is omitted (not `null`) for structured Connections, matching `graphLinkDtoSchema` |

plus new tables `public.clusters` / `public.cluster_members` (RLS: workspace
member SELECT only, no browser write grants), helpers `private.text_contains`,
`private.require_version`, `private.cluster_dto`, `private.cluster_member_ids`,
`private.active_incident_connection_ids`, and a new PostgREST-exposed schema
**`graph_api`** holding thin `security definer` `search_path = ''` wrappers over
the `api.*` implementations.

`supabase/config.jsonc` now exposes `public`, `graphql_public`, `auth_api` and
`graph_api`. The broad `api` schema and `private` stay unexposed.

**TypeScript**

- `src/server/graph/postgres-graph-repository.ts` — `GraphManagementRepository`
  over `graph_api` with the user-scoped Supabase client; validates input/output
  with the shared Zod contracts and maps SQLSTATEs via `toSymposiumError`.
- `src/server/graph/route-support.ts` — composes the BE-02 auth route context
  (config fail-closed + exact-origin CSRF), resolves the verified session into an
  authorized workspace context, and requires an `Idempotency-Key` header for
  creation.
- HTTP routes under `src/app/api/v1/graph/**`:

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/v1/graph?view=canvas` | safe graph snapshot (nodes, relationships, layout, counts) |
| POST | `/api/v1/graph/observations` | create Observation / Self-Observation (idempotent) |
| GET / PATCH | `/api/v1/graph/observations/{id}` | read / versioned edit |
| GET | `/api/v1/graph/observations/{id}/archive-preview` | archive preview |
| POST | `/api/v1/graph/observations/{id}/archive` | archive + incident relationships |
| POST | `/api/v1/graph/connections` | create Connection / Self-String (idempotent) |
| GET / PATCH | `/api/v1/graph/connections/{id}` | read / versioned edit + membership |
| GET | `/api/v1/graph/connections/{id}/archive-preview` | archive preview |
| POST | `/api/v1/graph/connections/{id}/archive` | archive relationship |
| GET | `/api/v1/graph/search?q=` | safe lexical search |
| GET / PATCH | `/api/v1/graph/layouts/{viewKey}` | per-user/view layout + viewport |

**Tests**

- `supabase/tests/10_be03_graph_management_test.sql` (37 assertions).
- `scripts/graph/verify-be03.mjs` (`npm run verify:be03`, 13 HTTP checks).

## 2. Behavioural guarantees

- **Optimistic concurrency:** every update/archive takes `expectedVersion`, locks
  the row `FOR UPDATE`, raises `SY004` (`conflict`) on a stale version and leaves
  the record unchanged on failure.
- **Idempotent creation:** `create_*` register the entity and the idempotency
  record in the same transaction; a replay with the same key returns the
  committed entity, a changed payload is a conflict.
- **Relationships:** 2–12 distinct members, exactly 2 for Self-Strings, all
  active members of the caller's workspace; ordered membership lives in
  `connection_members` (never pairwise edges).
- **Membership replacement:** clears `active_revision_id`, returns a `ready`
  relationship to `draft`, preserves revisions/member snapshots/reveals/sources.
- **Archival:** archiving an Observation archives its active incident
  relationships atomically; relationship membership, research entries, revisions,
  reveals, sources and layout positions are preserved (never deleted).
- **Search:** title, safe summary, dimension, tags and kind only; archived
  entities, raw personal context, private research and Stage 2 content are never
  indexed or returned. 2–120 characters, max 20 results, deterministic order.
- **Layouts:** scoped by workspace + authenticated user + view key; atomic batch
  position update with `expectedVersion`; other users' layouts stay invisible.
- **Stage 2:** the graph snapshot and search never read revision/reveal/source
  tables; `api.get_learning`/`api.reveal_learning` remain in the unexposed `api`
  schema and are still unreachable over HTTP.

---

## 3. Error semantics

| Condition | Code | HTTP |
| --- | --- | --- |
| missing/invalid session | `unauthenticated` | 401 |
| no origin / wrong origin | `forbidden` | 403 |
| other workspace / unknown id | `not_found` | 404 |
| stale `expectedVersion`, already archived | `conflict` | 409 |
| validation (members, style, archived entity, search length) | `validation` | 422 |
| malformed body / missing `Idempotency-Key` | `invalid_request` | 400 |

---

## 4. Verification (actual results)

Local stack (Supabase CLI 3.6.0, PostgreSQL 17.12), merged `main` baseline
`75572ad`:

| Gate | Result |
| --- | --- |
| `npx supabase@3.6.0 db reset` | 9/9 migrations + seed |
| `npx supabase@3.6.0 test db` | **10 files / 324 assertions, PASS** |
| `node scripts/db/verify-mapping.mjs` | 18/18 |
| `node scripts/db/concurrency-probe.mjs` | 5/5 |
| `npm run db:types` / `db:types:check` | regenerated (adds `graph_api`), up to date |
| `npm run verify:be03` | **13 HTTP checks passed** (production build, api mode) |
| `npm run verify:be02` | **51 checks passed** (auth regression) |
| `npm run lint` / `npm run typecheck` | exit 0 |
| `npm test` | 35 files / 200 tests |
| `npm run build` | exit 0 |

---

## 5. Deferred / not in BE-03

- **Shared contract suites vs PostgreSQL (`runKnowledgeManagementContractTests`,
  `runRepositoryContractTests`)**: not executed against PostgreSQL yet. Both
  environments require `ResearchRepository` and `LearningRepository` adapters plus
  a seeded private researched-history fixture (revisions, reveals, sources).
  `api.create_research_entry`/`update_research_entry`/`delete_research_entry` are
  BE-01 RPCs owned by **BE-04**, and no research RPCs are exposed through
  `graph_api` in BE-03. The graph behaviours those suites assert (four kinds,
  ordered/atomic membership, duplicate rejection, versioned edits, archive
  preview/archival with preservation, safe search, layout isolation) are covered
  by `10_be03_graph_management_test.sql`, `verify-be03.mjs` and
  `concurrency-probe.mjs`. Running the shared suites against PostgreSQL is the
  first BE-04 acceptance task.
- **Research publication/reveal HTTP services, notes, checklist, AI pipeline,
  semantic search** — BE-04/BE-05/AI milestones.
- **HTTP adapter wiring in the frontend** — the browser keeps using IndexedDB;
  `PostgresGraphRepository` and the routes are server-only and not composed by
  the demo runtime.
- **Clusters** are a foundation (create/list/update label, summary, membership,
  version); archival/restore and cluster-based views remain later work.

