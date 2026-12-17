# BE-03 — Graph Persistence & Backend Services

**Milestone:** BE-03 + BE-03-R1. **Branch:** `backend-dev` (local, awaiting
independent review of the R1 corrections). **Status:** implemented and verified
against the local Supabase stack; the frontend still runs on IndexedDB
(FE-11/HTTP adapter wiring is deferred).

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

**Additional migration for the R1 fix:** `20261217100000_be03_r1_member_locking.sql`
(replaces `api.create_connection` and `api.update_connection` so member
observations are locked `FOR SHARE` in id order before validation — see §6).

**Tests**

- `supabase/tests/10_be03_graph_management_test.sql` (58 assertions, including the
  seeded historical-preservation fixtures added in BE-03-R1).
- `scripts/graph/verify-be03.mjs` (`npm run verify:be03`, 13 HTTP checks).
- `scripts/db/concurrency-probe.mjs` now has **7** two-session scenarios; the two
  new ones cover the archive/relationship races (§6).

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
  entities, private research and Stage 2 content are never indexed or returned.
  2–120 characters, max 20 results, deterministic order.
  **Caveat (P3-2, deferred):** a Self-Observation created *without* a title gets
  the BE-01 deterministic title fallback, i.e. the first 160 characters of the
  plain text of `rawContext`. That derived **title** is ordinary metadata and is
  therefore searchable and present in the graph snapshot; the `rawContext` column
  itself is never searched, never returned and never projected. Callers that
  need private raw text to stay out of titles must send an explicit title.
- **Relationship/membership locking (BE-03-R1):** `create_connection` and
  `update_connection` lock every referenced observation row `FOR SHARE` in id
  order and evaluate `status` from the locked rows, so they serialise against the
  `FOR UPDATE` taken by `archive_observation`. A relationship can no longer
  commit as active with an archived member, and an archive that loses the lock
  race re-reads the incident relationships after acquiring it.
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
| `npx supabase@3.6.0 db reset` | 10/10 migrations + seed |
| `npx supabase@3.6.0 test db` | **10 files / 345 assertions, PASS** |
| `node scripts/db/verify-mapping.mjs` | **18/18** (schema-precise type check, see §6) |
| `node scripts/db/concurrency-probe.mjs` | **7/7** (includes both archive/relationship races) |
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

---

## 6. BE-03-R1 corrective changes

Forward-only migration `20261217100000_be03_r1_member_locking.sql` (001–009
untouched) plus test/tooling/doc updates, addressing the independent BE-03
review.

**P2-1 — mapping verification repaired.** `scripts/db/verify-mapping.mjs` no
longer matches `"create_observation":`-style substrings across the whole file
(true for `graph_api` wrappers). It now splits `export type Database` into its
top-level schema blocks by brace depth (string/comment aware, stopping before
`export const Constants`) and asserts:

- the generated schema set is exactly `auth_api`, `graph_api`, `graphql_public`,
  `public` — so an `api` or `private` block is detected precisely;
- `public` still describes `observations`;
- `auth_api` exposes `get_session_context` and `bootstrap_account`;
- `graph_api` exposes exactly the 16 BE-03 wrappers and none of
  `get_learning`, `reveal_learning`, `create_research_entry`,
  `update_research_entry`, `delete_research_entry`, `bootstrap_account`,
  `get_session_context`.

The generator banner now reads `public + auth_api + graph_api`, and the types
were regenerated from a clean schema (`db:types:check` up to date).

**P2-2 — relationship membership locking.** `api.create_connection` and
`api.update_connection` now lock every referenced observation row with
`SELECT … ORDER BY o.id FOR SHARE` and evaluate existence and `status` from the
locked rows. Consequences:

- if archival holds `FOR UPDATE` first, the relationship observes
  `status = 'archived'` and is rejected with the established `archived_member`
  (SY005 → `validation`) error; no row is written;
- if the relationship holds `FOR SHARE` first, archival waits, then re-reads
  `private.active_incident_connection_ids` after acquiring the lock and archives
  the newly created relationship atomically with the observation;
- member locks are taken in id order, so two relationships with overlapping
  members cannot deadlock.

`scripts/db/concurrency-probe.mjs` gained two real two-session scenarios (7/7):

| Scenario | Observed result |
| --- | --- |
| archival first, concurrent relationship create | archive committed; create rejected with `archived_member`; 0 rows created; 0 active relationships with archived members |
| relationship create first, archival follows | both committed; the new relationship is `archived`, membership preserved (2), and its id appears in `archivedRelationshipIds`; 0 active relationships with archived members |

**P2-3 — historical-preservation tests.** `10_be03_graph_management_test.sql`
now seeds a real historical fixture (two `private.connection_revisions` with
*distinct* ordered `member_snapshot`s, a `private.sources` row, a
`private.connection_sources` link, a `private.connection_reveals` row and a
`public.research_entries` entry) plus `active_revision_id` + `status = 'ready'`,
then proves:

- membership replacement clears a **non-null** `activeRevisionId`, returns
  `ready → draft` and increments the version;
- all revisions, both member snapshots (in order), the reveal (still bound to its
  historical revision, none transferred), the source link, the source row and
  the research entry survive membership replacement;
- archival preserves the same historical rows and the replaced membership.

Suite 10 grew from 37 to **58** assertions (suite total 345).

---

## 7. Deferred follow-ups (from the BE-03 review)

- **P3-1** `style: null` on a direct `graph_api.update_connection` call is
  currently a silent no-op (`link_style_is_valid(NULL)` is true for structured
  Connections); the HTTP layer rejects it via Zod. Planned: raise
  `invalid_style` when the key is present and JSON `null`.
- **P3-2** Self-Observation title fallback exposes a raw-text prefix through the
  title field (see §2 caveat).
- **P3-3** `GraphQuery.limit`/`cursor` are ignored and `nextCursor` is always
  `null` in both the IndexedDB and PostgreSQL adapters; pagination is not
  implemented.
- **P3-4** Performance is unmeasured: no large-graph fixtures, no `EXPLAIN`
  capture, `search_knowledge` is a per-workspace `strpos` scan without a text
  index, and `get_clusters` calls `private.cluster_dto` per row.
- **P3-5** Minor cleanup: redundant `parseContract` in the observation archive
  route; `verify-be03.mjs` asserts only "not 200" for cross-workspace writes
  instead of the documented 404/409 codes.
- Shared `runKnowledgeManagementContractTests` / `runRepositoryContractTests`
  against PostgreSQL (BE-04 dependency, see §5).

