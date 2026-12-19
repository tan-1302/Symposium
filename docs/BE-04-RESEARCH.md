# BE-04 — Research Storage, Immutable Revisions & Learning Services

**Milestone:** BE-04 (with BE-04-R1, BE-04-R2 and the FE-04 integration).
**Branch:** `backend-dev` merged into `main` via the BE-04 integration PR.
**Status:** implemented, independently reviewed (BE-04 BLOCK → BE-04-R1 PASS →
BE-04-R2 PASS) and verified against the local Supabase stack; the frontend still
runs on IndexedDB (FE-11 HTTP adapter wiring deferred).

Read alongside `docs/BE-03-GRAPH-PERSISTENCE.md`, `docs/BE-02-AUTHENTICATION.md`
and the shared contracts in `src/domain/research.ts`.

---

## 1. Migration 011 (`20261217110000_be04_research_and_learning.sql`)

Forward-only; 001–010 untouched. Adds:

1. **Structural research validators** — `private.assert_rich_blocks`,
   `assert_rich_block_list`, `assert_uuid_string_array`, `assert_research_stage`
   (schema version `1`, strict key allowlist, required Stage 1/Stage 2 sections,
   block shapes, originator shape).
2. **`private.publish_research_revision(...)`** — the single internal,
   transactional publication path. **`service_role` only; never exposed.**
3. **Read RPCs** — `api.list_research_revisions`, `api.get_learning_revision`
   (+ `private.revision_learning_dto`), `api.list_research_entries`.
4. **Manual sources** — `api.create_source`, `api.list_sources`, `api.link_source`,
   `api.unlink_source` (+ `private.source_dto`, `private.require_iso_timestamp`).
5. **Exposed surface** — new `research_api` schema with 12 thin
   `security definer` wrappers (`get_learning`, `reveal_learning`,
   `get_learning_revision`, `list_research_revisions`, `list_research_entries`,
   `create/update/delete_research_entry`, `create_source`, `list_sources`,
   `link_source`, `unlink_source`). A 13th wrapper,
   `resolve_research_creation`, is added by migration 014 (§13). `api` and
   `private` stay unexposed.

`supabase/config.jsonc` exposes `public`, `graphql_public`, `auth_api`,
`graph_api`, `research_api`.

## 2. Publication transactions

`private.publish_research_revision(workspace, entity_type, entity_id, stage1,
stage2?, provenance?, provider?, model?, prompt_version?, schema_version?,
created_by?, source_links?, activate?)`:

1. validates Stage 1 (and Stage 2 when present) structurally;
2. locks the parent Observation/Connection row `FOR UPDATE` — concurrent
   publications serialise, so revision numbers cannot collide;
3. rejects archived entities (`entity_archived`) and unknown/cross-workspace
   cited sources (`unknown_source`);
4. allocates `revision_no = max + 1`, inserts an immutable revision (for
   Connections with the ordered `member_snapshot`), links approved sources with
   `visibility`/`citation_key`;
5. when `activate` is true, points `active_revision_id` at the new revision,
   sets `status = 'ready'` and bumps the entity `version`/`updated_at`.

Everything is one transaction: a failed publication leaves no revision, no
source link and an unchanged active pointer (asserted in pgTAP suite 11).

## 3. Stage 1 / Stage 2 projections and reveal

- `get_learning` (BE-01 `private.learning_dto`) and `get_learning_revision`
  (`private.revision_learning_dto`) both return
  `{ revisionId, stage1, stage2: {state, revisionId, content?}, sources[] }`.
- `state` is `not_generated` (no Stage 2), `locked` (no reveal row for this
  user + exact revision) or `revealed`. `content` appears **only** when a
  `private.observation_reveals` / `connection_reveals` row exists for
  `(workspace, user, revision)`.
- Sources: `pre_reveal` links always visible; `post_reveal` links (and any link
  pinned to the unrevealed revision) only after reveal for that revision. A
  revision-less `post_reveal` link is treated as attached to the revision being
  read, so it appears in `get_learning` / `get_learning_revision` once *that*
  revision is revealed; the workspace listing `list_sources` instead gates it on
  the entity **active** revision (§9.4 documents the distinction).
- `reveal_learning` is idempotent (`on conflict do nothing`), scoped to
  workspace membership, entity and exact revision, and rejects revisions without
  Stage 2 (`revision_not_revealable`). Revealing revision A never reveals
  revision B, and no user inherits another user's reveal.
- `list_research_revisions` returns `{id, revisionNo, schemaVersion, createdAt,
  stage1Available, stage2State}` — no document content.

## 4. Personal research and optimistic concurrency

`create_research_entry` (idempotent, `Idempotency-Key`), `update_research_entry`
(expectedVersion inside the write transaction), `delete_research_entry`
(expectedVersion + idempotency ledger), `list_research_entries` (entity scoped,
newest first). Structured content is stored verbatim as JSONB; exact LaTeX text
round-trips unchanged (verified with `$\frac{a}{b}$`). Stale edits/deletes raise
`conflict` and leave the row untouched.

## 5. Manual sources

- `create_source` validates title, safe `http(s)` URL, authors, publisher,
  ISO timestamps, `sourceType` (`web|manual|photo`) and snippet length.
- `link_source` accepts a workspace source, optional `revisionId` (must belong
  to the entity), `visibility` (`pre_reveal|post_reveal`, default `pre_reveal`),
  required `citationKey` and optional `role`.
- `unlink_source` removes only manual links; links attached to a published
  revision are immutable provenance (`immutable_revision_provenance`).
- Cross-workspace sources are rejected (`unknown_source`). No URL fetching.
- **Who can see a source:** `api.list_sources` returns only rows of
  `private.visible_sources`, which requires workspace membership and hides a
  source while any `post_reveal` link of it is unrevealed for the caller. See §9
  for the complete visibility rules, including the effect of unlinking a manual
  `post_reveal` link.

## 6. HTTP API reference (all nine route files)

Common rules for every route: `Content-Type: application/json` on requests with
a body; responses are `{ data }` on success and `{ error: { code, message,
requestId, fieldErrors? } }` on failure with `Cache-Control: private, no-store`.
Authentication uses the BE-02 HttpOnly session cookie; **every mutation
(`POST`/`PATCH`/`DELETE`) additionally requires an exact same-origin `Origin`
header (403 `forbidden` otherwise)**. Path identifiers must be UUIDs — a
malformed path segment returns **400 `invalid_request`** (malformed query
values/JSON bodies return 422 `validation`). The workspace is always derived from
the verified session; no route accepts a workspace or user identifier.

### `GET /api/v1/learning/{entityType}/{id}`

- `entityType`: `observation` | `connection`; `id`: entity UUID (same workspace).
- Request body: none. Headers: session cookie.
- 200 `{ data: Learning }` = `{ revisionId: uuid|null, stage1: Stage1|null,
  stage2: { state: "not_generated", revisionId: null } | { state: "locked",
  revisionId } | { state: "revealed", revisionId, content: Stage2 }, sources:
  SourceDTO[] }`. `content` is present **only** after this user revealed that
  exact revision; `post_reveal` sources follow the same rule.
- Errors: 401 `unauthenticated`, 400 `invalid_request` (bad path id), 404
  `not_found` (entity outside the workspace), 422 `validation`.

### `POST /api/v1/learning/{entityType}/{id}/reveal`

- Body (JSON, required): `{ "revisionId": uuid }` — must be a revision of this
  entity that has Stage 2.
- Headers: session cookie + `Origin`.
- 200 `{ data: Learning }` with `stage2.state = "revealed"` (idempotent; repeats
  return the same payload). Revealing one revision never reveals another.
- Errors: 400 `invalid_request`, 401, 403 (CSRF), 404 `not_found`
  (`revision_not_revealable` / entity outside workspace), 422 `validation`
  (missing/invalid `revisionId`).

### `GET /api/v1/learning/{entityType}/{id}/revisions`

- 200 `{ data: RevisionSummary[] }` = `{ id, revisionNo, schemaVersion,
  createdAt, stage1Available, stage2State: "none"|"locked"|"revealed" }[]`
  ordered newest first. Never contains Stage 1/2 documents or sources.
- Errors: 400, 401, 404.

### `GET /api/v1/learning/{entityType}/{id}/revisions/{revisionId}`

- Historical revision projection in the same `Learning` shape as above, with
  that revision's own reveal state and its own pinned source links.
- Errors: 400 (malformed `revisionId`), 401, 404 `not_found`
  (`revision_not_found`), 422.

### `GET /api/v1/research/entries?entityType={observation|connection}&entityId={uuid}`

- Both query parameters are **required** (a malformed value is 422 `validation`).
- 200 `{ data: ResearchEntry[] }` = `{ id, entityRef:{type,id}, type:
  "hypothesis"|"raw_thought"|"investigation", content: RichDoc, version,
  createdAt, updatedAt, title?, safeSummary? }[]`, newest first.
- Errors: 400, 401, 422, 404 (entity outside workspace).

### `POST /api/v1/research/entries`

- Headers: session cookie, `Origin`, **`Idempotency-Key`** (8–128 chars
  `[A-Za-z0-9._:-]`; missing → 400 `invalid_request`).
- Body (JSON): `{ entityRef: { type, id }, type:
  "hypothesis"|"raw_thought"|"investigation", content: RichDoc, title? }`
  (C08 RichDoc — TipTap document, validated by `private.assert_rich_doc`).
- 201 `{ data: ResearchEntry }`. Replaying the same key + same payload returns
  the original entry; the same key with a different payload is **409 `conflict`**.
- Errors: 400, 401, 403, 409, 422.

### `PATCH /api/v1/research/entries/{id}`

- Headers: session cookie + `Origin`.
- Body (JSON): `{ expectedVersion: integer>=1, content: RichDoc, title? }`
  (strict; `content` is required because it replaces the document).
- 200 `{ data: ResearchEntry }` with `version = expectedVersion + 1`.
- Errors: 400, 401, 403, 404, **409 `conflict`** when `expectedVersion` is stale
  (a stale write never overwrites newer content), 422.

### `DELETE /api/v1/research/entries/{id}`

- Headers: session cookie + `Origin`.
- **Body (JSON, required — DELETE carries a body):**
  `{ expectedVersion: integer>=1, idempotencyKey?: string }`.
- 200 `{ data: { id, deleted: true } }`. A stale `expectedVersion` → 409 without
  deleting; the entry is never resurrected by a replay.
- Errors: 400, 401, 403, 404, 409, 422.

### `GET /api/v1/sources`

- 200 `{ data: SourceRecord[] }` where `SourceRecord = { id, title, url|null,
  authors[], publisher|null, publishedAt|null, retrievedAt|null, sourceType:
  "web"|"manual"|"photo", snippet|null }`, newest first.
- **Reveal-aware (BE-04-R1) and membership-aware (BE-04-R2):** the caller must be
  a member of the workspace, and a source is hidden while any of its
  `post_reveal` links is not yet revealed for the calling user (pinned links
  require that exact revision; revision-less links require the entity's active
  revision; an unresolved gating revision stays hidden). Unlinked manual sources
  and `pre_reveal` sources are always listed. See §9.
- Errors: 400, 401, **503 (`transient`) when the deployment is in demo mode or
  the Supabase Auth configuration is missing/invalid — the route fails closed
  rather than falling back to demo data**.

### `POST /api/v1/sources`

- Headers: session cookie + `Origin`.
- Body (JSON): `{ title: 1..300 (required), url?: http(s) URL|null,
  authors?: string[<=20] (each 1..160), publisher?: <=160|null, publishedAt?:
  ISO timestamp|null, retrievedAt?: ISO timestamp|null, sourceType?:
  "web"|"manual"|"photo" (default "manual"), snippet?: <=2000|null }` (strict;
  `ftp://` and other unsafe schemes → 422 `invalid_source_url`).
- 201 `{ data: SourceRecord }`.
- Errors: 400, 401, 403, 422.

### `POST /api/v1/sources/links`

- Headers: session cookie + `Origin`.
- **Body (JSON):** `{ entityRef: { type, id }, link: { sourceId, revisionId?:
  uuid|null, visibility?: "pre_reveal"|"post_reveal" (default "pre_reveal"),
  citationKey: 1..80 (required), role?: <=32|null } }`.
- 201 `{ data: SourceLink }` = `{ id, entityRef, revisionId|null, visibility,
  citationKey, role|null, source: SourceRecord }`. A link pinned to a revision is
  immutable research provenance; duplicate links → 422 `already_linked`;
  archived entities → 422 `entity_archived`; another workspace's source → 422
  `unknown_source`.
- Errors: 400, 401, 403, 404, 422.

### `DELETE /api/v1/sources/links/{linkId}?entityType={observation|connection}&entityId={uuid}`

- Headers: session cookie + `Origin`. **Both query parameters are required**
  (they scope the link lookup to the entity).
- 200 `{ data: { id, deleted: true } }` for manual (`revisionId = null`) links.
- Errors: 400 (malformed `linkId`), 401, 403, 404, 422
  (`immutable_revision_provenance` for revision-pinned links).

### Server-only TypeScript surface

| Module | Purpose |
| --- | --- |
| `src/server/research/rpc.ts` | `research_api` RPC helper + error mapping |
| `src/server/research/postgres-research-repository.ts` | `ResearchRepository` |
| `src/server/research/postgres-learning-repository.ts` | `LearningRepository` (+ `getRevisionLearning`), `PostgresSourceService` |
| `src/server/research/route-support.ts` | BE-02 auth/CSRF context, workspace services, `parsePathUuid` |
| `src/domain/research-sources.ts` | additive source/source-link schemas (for FE-05/FE-06) |

### `KnowledgeServiceApi.listRevisions` compatibility (System 1 coordination)

FE-04/FE-04-R1 are not present on the backend branch. The backend returns the
existing shared `RevisionSummary` shape (`revisionSummarySchema` in
`src/domain/research.ts`) through `LearningRepository.listRevisions` and the
`/revisions` route; no wrapper or envelope (`activeRevisionId` etc.) is added.
**System 1 must confirm** its `KnowledgeServiceApi.listRevisions` returns or
maps to exactly this shape; if FE-04 expects a different envelope, the shared
contract must be extended additively and coordinated before FE-11 wiring. The
same applies to `src/domain/research-sources.ts` (new additive source/link
schemas) which are documented here but not yet in
`SYMPOSIUM_INTEGRATION_CONTRACT.md`.



## 7. Verification (actual results, BE-04-R2 + FE-04 integration)

| Gate | Result |
| --- | --- |
| `supabase db reset` | 14/14 migrations + seed |
| `supabase test db` | **14 files / 458 assertions, PASS** (suite 11 = 46, suite 12 = 20, suite 13 = 23, suite 14 = 24) |
| `node scripts/db/verify-mapping.mjs` | 18/18 (5 schemas, 16 graph + 13 research wrappers, `api`/`private` absent, internal publication functions not exposed) |
| `node scripts/db/concurrency-probe.mjs` | **11/11** two-session scenarios |
| `npm run db:contracts` (gated) | **29/29 shared contract + recovery parity tests pass against PostgreSQL** |
| `npm run db:perf` | fixtures (`ANALYZE`d) + `EXPLAIN (ANALYZE, BUFFERS)` recorded (§10) |
| `npm run db:types` / `db:types:check` | regenerated (banner includes `research_api`), up to date |
| `npm run verify:be04` | **19 HTTP checks passed** |
| `npm run verify:be03` | 13 checks (regression) |
| `npm run verify:be02` | 51 checks (auth regression) |
| `npm run lint` / `npm run typecheck` | exit 0 |
| `npm test` | 47 files / 293 tests passed (includes FE-04 suites and the gated parity placeholder skipped) |
| `npm run build` | exit 0 |

## 8. BE-04-R1 corrections (after the independent review)

Forward-only migration `20261217120000_be04_r1_source_visibility.sql`
(001–011 untouched):

1. **P1-1 (source metadata leak) fixed.** New `private.visible_sources` view
   encodes the same authorization as the learning projections: a source is
   hidden while any `post_reveal` link of it is not yet revealed for
   `auth.uid()` — revision-pinned links require that exact revision, revision-less
   links require the entity active revision (unresolved gating revision → hidden).
   `api.list_sources` now reads only `private.visible_sources` and projects the
   DTO inline. The view is revoked from `public`/`anon`/`authenticated` and the
   `private` schema stays unexposed. Verified: with a clean seed avery (no reveal
   on revision `50000000-…-0001`) sees 3 sources and no
   `POST_REVEAL_SOURCE_CANARY`; after the reveal 4 sources with the canary; a
   second workspace member still sees 2 and no canary after revealing a
   *different* revision; cross-workspace listing returns `SY003`.
2. **P3-1 (DTO/perf):** `api.list_sources` and `api.list_research_entries` inline
   their DTO projection instead of calling a `SECURITY DEFINER` row helper per
   row; `visible_sources` uses set-based `NOT IN` subqueries evaluated once
   (measured: `list_sources` 412 ms → ~23 ms; visibility filter 421 ms →
   ~1–13 ms at 250 sources / 200 hidden links; buffers 290k → ~1.4k).
3. **P3-2 (indexes):** `observation_sources_entity_idx (workspace_id,
   observation_id)` and `connection_sources_entity_idx (workspace_id,
   connection_id)` added; the learning source lookup now uses the entity index
   (~1.4 ms, 202 buffers for 30 links).
4. **P3-4 (duplicate link classification):** `api.link_source` maps
   `unique_violation` to `SY005 already_linked`; `publish_research_revision`
   maps duplicate `source_links` entries to `SY005 duplicate_source_link`.
5. **P3-6 (malformed ids):** path UUID/type segments now return
   `400 invalid_request` via `parsePathUuid`/`entityRefFromParams` (bodies and
   query values remain `422 validation`).
6. **P3-8/P3-9:** `publish_research_revision` rejects a non-member
   `p_created_by` (`invalid_created_by`); `api.link_source` rejects archived
   entities (`entity_archived`), matching publication.
7. **P3-3:** the generated-types banner now lists `research_api`.
8. **P2-1:** the gated PostgreSQL contract parity harness was added
   (`src/tests/integration/postgres-contracts.test.ts`) and both shared suites
   pass against PostgreSQL (§11).
9. **P3-7:** three more two-session concurrency scenarios (same-key research
   creation, concurrent autosave on one expectedVersion, concurrent reveal).

## 9. BE-04-R2 — source visibility hardening and semantics

Forward-only migration `20261217130000_be04_r2_source_visibility_hardening.sql`
(001–012 untouched). Grants, PostgREST exposure and product semantics are
unchanged; the change is defense in depth, query scoping and documentation.

### 9.1 Workspace membership inside `private.visible_sources`

The view now requires workspace membership for the caller in addition to
`auth.uid() is not null`. Calling the `SECURITY DEFINER` helper once per source
row measured 61.9 ms for 4,000 sources, so membership is resolved through the
canonical helper **once per caller membership** and hashed:

```sql
and s.workspace_id in (
  select m.workspace_id
    from private.workspace_members m
   where m.user_id = auth.uid()
     and private.is_workspace_member(m.workspace_id)
)
```

`api.list_sources` still calls `private.require_workspace_member` and filters
to one workspace, so this is defense in depth for any future direct consumer of
the view. `private` stays unexposed and the ACLs are unchanged (revoked from
`public`/`anon`/`authenticated`, `service_role` keeps SELECT).

### 9.2 Workspace-scoped blocking subqueries

Both `post_reveal` predicates are `NOT EXISTS` correlated on
`(os.workspace_id, os.source_id) = (s.workspace_id, s.id)` (and the
`connection_sources` equivalent) instead of two workspace-wide `NOT IN`
subqueries; the planner decorrelates them into hash anti joins over the caller's
workspace links only. Measured in one rolled-back transaction with an
`ANALYZE`d fixture (4,000 workspace-A sources, 4,000 workspace-B sources, 3,000
A `observation_sources` + 1,500 A `connection_sources` links, 4,000 B
`post_reveal` links; `select count(*) from private.visible_sources where
workspace_id = 'A'`):

| View variant | Run 1 | Run 2 |
| --- | --- | --- |
| BE-04-R1 view (unscoped `NOT IN`, no membership) | 11.39 ms | 10.73 ms |
| R2, membership as inline `EXISTS` | 8.17 ms | 8.11 ms |
| **R2, membership through the helper (chosen)** | **8.49 ms** | **8.79 ms** |
| R2 shape, helper per source row (rejected) | 61.88 ms | — |
| R2 shape + proposed partial indexes (no gain) | 7.90 ms | 8.10 ms |

### 9.3 Index decision: no new source-link index

The candidate partial indexes `(workspace_id, source_id) WHERE visibility =
'post_reveal'` on `observation_sources` / `connection_sources` were created in
the same rolled-back measurement. `EXPLAIN` shows the planner does **not** use
them for this plan shape: the anti joins hash the workspace's link rows
(`Hash Anti Join` on `s.id = os.source_id` / `s.id = cs.source_id`, fed by
`Seq Scan on observation_sources ... Filter: workspace_id = ... AND visibility =
'post_reveal'`, or by the entity index when the observation join is selective).
A partial `(workspace_id, source_id)` index cannot serve the join to
`observations`/`connections`, which needs `observation_id`/`connection_id`, so
they would only add write overhead. Migration 013 adds no index; the existing
`(workspace_id, source_id)` and entity-leading indexes remain.

### 9.4 Visibility semantics (documented, unchanged)

1. **Workspace boundary.** `list_sources` is a workspace-level listing: it
   requires membership and returns only the caller's workspace
   (`api.list_sources` rejects a non-member workspace with `SY003`). Another
   workspace's sources are never returned, even when unlinked.
2. **Per-user, per-revision reveal.** A source is hidden while **any**
   `post_reveal` link of it is unrevealed for `auth.uid()`: pinned links need the
   reveal row for that exact revision; revision-less links need the reveal row
   for the entity **active** revision; a missing reveal or unresolved gating
   revision (no active revision, missing entity) stays hidden (fail closed).
   Reveals are never inherited by another member.
3. **Multiple `post_reveal` links.** Links combine as a union: links to a
   revealed revision A and an unrevealed revision B keep the source hidden until
   both are revealed. A `pre_reveal` link never overrides a `post_reveal` link on
   the same source.
4. **Revision-less links vs. revision reads (intentional difference).**
   `get_learning` / `get_learning_revision` gate sources on the revision being
   read, so a revealed historical revision includes the entity's revision-less
   `post_reveal` sources in that revision DTO. `list_sources` has no viewed
   revision, so it gates revision-less links on the **active** revision. The
   asymmetry is intentional and fail-closed for the listing (regression-pinned in
   pgTAP suite 13); it was not aligned in either direction, and the listing is
   never looser than the revision the workspace currently presents.
5. **Manual unlink.** `api.unlink_source` removes only links with
   `revision_id is null`; revision-pinned links are immutable provenance
   (`immutable_revision_provenance`). Removing an unpinned `post_reveal` link
   removes that gate, so the source becomes visible in `list_sources` once no
   other unrevealed `post_reveal` link references it (it is a workspace source
   record every member can see when unlinked). Published post-reveal sources are
   pinned and cannot be unlinked, so this cannot reveal another member's research
   content.
6. **`pre_reveal` sources and unlinked manual sources** are always listed for
   workspace members.

### 9.5 Tests and verification (BE-04-R2)

- New pgTAP suite `13_be04_r2_source_visibility_test.sql` (23 assertions):
  committed view ACLs, membership isolation (workspace-A member cannot read
  workspace-B sources even when unlinked; workspace-B member sees none of A; a
  user with no membership sees nothing; a session without a verified subject
  sees nothing), fail-closed unresolved gating revision, multi-link union,
  per-user reveal isolation, the revision-less listing rule vs. the revision DTO,
  and the fixture grant revocation. The suite grants `SELECT` to `authenticated`
  only inside its rolled-back transaction to assert the membership predicate
  directly. *Negative control:* restoring the BE-04-R1 view inside a rolled-back
  transaction makes avery see the unlinked workspace-B source, i.e. the
  membership assertions fail without the fix.
- `scripts/db/perf-probe.mjs` now `ANALYZE`s its fixture tables before measuring
  (without statistics the planner planned against seeded row counts and the inner
  `visible_sources` plan was inflated: 8.8 ms / 2,113 buffers instead of
  ~1.0–1.5 ms / ~60–90 buffers).
- `GET /api/v1/sources` documentation now includes the 503 (`transient`)
  fail-closed response for demo/unconfigured deployments (§6).

## 10. Performance measurements (local, indicative only)

`npm run db:perf` runs one rolled-back transaction with representative fixtures
(1000 observations, 10 revisions on one entity, 50 research entries, 250 sources
with 30 `pre_reveal` + 50 `post_reveal` links), `ANALYZE`s the fixture tables
(BE-04-R2) and prints `EXPLAIN (ANALYZE, COSTS OFF)` timings plus inner plans.
Observed on the local Docker PostgreSQL 17 container (single machine, warm
cache; BE-04-R2 / migration 013 view):

| Query | Fixture | Execution (two runs) |
| --- | --- | --- |
| `api.search_knowledge` | 100 / 500 / 1000 observations | 12–20 / 27–32 / 54–88 ms |
| `api.get_graph_snapshot` | 100 / 500 / 1000 observations | ~15.5 / 19–24 / 37–61 ms |
| `api.get_learning` (active revision) | 10 revisions, 30+50 links | 3.6–4.9 ms |
| `api.get_learning_revision` (historical) | same | 3.3–4.1 ms |
| `api.list_research_revisions` | 10 revisions | 1.4–1.9 ms |
| `api.list_research_entries` | 50 entries | 3.2–4.9 ms |
| `api.list_sources` (reveal-aware, membership-aware) | 250 sources / 80 links / 50 hidden | 11.5–13.5 ms |
| inner: learning source lookup | 30 links | 0.4 ms (7 buffers, entity index) |
| inner: `visible_sources` filter | 250 sources | 1.3–1.5 ms (78–87 buffers) |
| inner: research entries for one entity | 50 entries | 0.2–0.3 ms |

The large-fixture comparison for the view change is in §9.2.

Run-to-run variance on a single Docker container is significant (warm-up, cache
state); treat these as order-of-magnitude indicators only.

Caveats: single-machine Docker, warm cache, one run; **not** production-scale
evidence. Still unmeasured: multi-thousand-revision histories, very large
workspaces (10k+ entities), concurrent read load, and HTTP layer overhead.

## 11. PostgreSQL shared-contract parity harness

`src/tests/integration/postgres-contracts.test.ts` runs
`runRepositoryContractTests` and `runKnowledgeManagementContractTests` from
`src/tests/contracts/**` against the real adapters (`PostgresGraphRepository`,
`PostgresResearchRepository`, `PostgresLearningRepository`) with real Supabase
Auth sessions (seeded `avery`, a parity member in workspace A and a fresh empty
secondary workspace). Privileged fixtures seed two immutable revisions per
researched entity, a reveal on the historical revision, a source + link, a
layout position and research entries; `inspectHistory` verifies the private
history after membership replacement and archival.

Gated so ordinary CI does not need Docker. The suite mutates the seeded
workspaces, so it requires a fresh seed (it fails fast with an explanatory error
otherwise):

```powershell
npx --yes supabase@3.6.0 db reset
$env:SYMPOSIUM_DB_CONTRACTS = "1"
npm run db:contracts          # vitest run src/tests/integration/postgres-contracts.test.ts
```

Result: **26/26 tests pass** (21 repository-contract + 5 knowledge-management),
covering graph snapshot counts, idempotent/concurrent creation, research
idempotency and versioned delete, typed errors, layout isolation and rollback,
concurrent layout updates, Stage 2 lock/reveal, RichDoc + LaTeX round-trip,
membership-change history preservation and atomic observation archival. No
adapter divergence had to be accommodated — the shared contracts were not
weakened. The suite needs `SYMPOSIUM_SUPABASE_URL` /
`SYMPOSIUM_SUPABASE_PUBLISHABLE_KEY` (from `npx supabase@3.6.0 status -o env`).

## 12. Deferred / not in BE-04

- **Attachments** (Supabase Storage upload/signed URLs/lifecycle) — BE-05.
- **AI generation**: no provider integration, prompts, workers, quotas or Exa
  retrieval; publication accepts deterministic synthetic fixtures only.
- Source metadata editing (only create/list/link/unlink; `SourceRepository.
  updateManualSource` has no backend RPC yet — see §13).
- **FE-04/FE-04-R1/FE-04-R2 coordination:** those frontend milestones are merged
  into `main` (`f8a565a`); compatibility with their shared contracts is assessed
  in §13, and `docs/BE-04-RESEARCH.md` §6 remains the HTTP reference for FE-11.
- Performance at production scale (see §10 caveats).
- P3 follow-ups from BE-03 (style null handling, derived title caveat,
  pagination, `cluster_dto` N+1) remain as documented.
- `p_created_by` is validated as a workspace member before publication; a
  service-role caller can still attribute a revision to any member of that
  workspace (documented trust boundary).

## 13. BE-04 final integration with FE-04 (migration 014)

- **Synchronization:** `origin/main` advanced to `f8a565a` (PR #1 merging
  `frontend-dev`: FE-04, FE-04-R1, FE-04-R2). `backend-dev` (BE-04 `0831d26`,
  BE-04-R1 `af6571a`, BE-04-R2 `37f282a`) was merged with `origin/main` on top
  of `37f282a`. Only `docs/DEVELOPMENT_LOG.md` conflicted (status/current
  milestone headers) and both sides were preserved; `README.md` and
  `package.json` auto-merged. No frontend source file was changed by System 2.
- **Shared-contract compatibility:**
  - `ResearchRepository` (FE-04-R2) gained `listEntriesWithStatus(entityRef)` →
    `ResearchEntryList` and `resolveCreateEntry(idempotencyKey)` →
    `ResearchCreationResolution`. `PostgresResearchRepository` now implements
    both:
    - `listEntriesWithStatus` reads `research_api.list_research_entries` and
      classifies each row — valid rows become `entries` (`updatedAt` desc,
      `id` asc); malformed rows become content-free `unavailable` descriptors
      (`unsupported_document` when a known type's document cannot be parsed,
      otherwise `invalid_record`, using the same fixed messages as the IndexedDB
      adapter; the requested entity is the entityRef fallback; rows without a
      UUID id are ignored; unavailable sorted by `id`). `listEntries` returns
      the valid entries of that list, matching the IndexedDB adapter.
    - `resolveCreateEntry` calls the new read-only RPC (below) and maps the
      result to `unused` | `created` (entry re-validated with
      `researchEntrySchema`) | `missing`; a committed but unreadable entry maps
      to `unavailable` with its `entryId`.
  - `KnowledgeServiceApi.resolveResearchCreation` / `listResearchWithStatus`
    are thin service methods over the same port; no backend change was needed.
  - `SourceRepository` (`listManualSources`, `createManualSource`,
    `updateManualSource`, `unlinkManualSource`) maps onto the existing
    `api.create_source` / `list_sources` / `link_source` / `unlink_source`
    RPCs except `updateManualSource` (manual source metadata/citation edit) and
    the per-entity manual-source view, which have no backend RPC yet — a
    documented follow-up for the FE-11 HTTP adapter. `GET /api/v1/sources`
    remains the workspace listing.
  - `AttachmentRepository` / `src/domain/attachments.ts` are the approved BE-05
    contract (upload intent → finalize → read → remove; pending/ready/failed
    lifecycle; byte processing and signature validation before the final write
    transaction; removal/finalization atomicity). BE-05 must implement it in
    PostgreSQL + Storage with the same typed errors and lifecycle; BE-04 has no
    attachment surface.
  - Connection and Self-String research ownership, historical membership
    snapshots, immutable revisions, revision-specific reveal authorization,
    optimistic concurrency, recoverable idempotent creation and
    unsupported-record classification remain covered by the shared contract
    suites (parity 29/29) and pgTAP suites 11–14.
- **Migration 014 (`20261218090000_be04_research_creation_resolution.sql`,
  forward-only, 001–013 untouched):**
  - `api.resolve_research_creation(p_workspace_id, p_idempotency_key)` —
    `STABLE SECURITY DEFINER`, `search_path = ''`. Requires workspace membership
    (`private.require_workspace_member`), derives the actor from `auth.uid()`,
    validates the key with the same `^[A-Za-z0-9._:-]{8,128}$` rule as
    `private.begin_idempotent`, looks up a `create:research` ledger row for this
    workspace + actor + key and returns `unused`, `created` (`entryId` +
    canonical `private.research_entry_dto`) or `missing` (`entryId`). It never
    inserts, updates, deletes or rotates ledger rows; another actor's key
    resolves as `unused`; a non-member workspace raises `SY003`;
    `private.purge_expired_idempotency` remains the only way a key is released.
  - `research_api.resolve_research_creation(p_workspace_id, p_idempotency_key)`
    — thin `SECURITY DEFINER` wrapper (the 13th `research_api` wrapper);
    `authenticated`/`service_role` execute, `anon`/`public` revoked.
    `api` and `private` remain unexposed.
  - `scripts/db/verify-mapping.mjs` expects the new wrapper; generated types
    regenerated (`db:types:check` up to date).
- **Tests added:** pgTAP suite
  `14_be04_research_creation_resolution_test.sql` (24 assertions: privileges,
  anon/no-subject refusal, unused/created/missing, actor and workspace scoping,
  non-create operations ignored, delete-then-resolve, ledger immutability,
  invalid keys); unit tests `src/server/research/postgres-research-repository.test.ts`
  (7 tests for status classification and creation resolution mapping); three
  gated parity tests for `resolveCreateEntry` / `listEntriesWithStatus` against
  PostgreSQL in `src/tests/integration/postgres-contracts.test.ts` (29 total).
- **Verification on the synchronized tree (actual):** `db reset` 14/14; pgTAP
  **14 files / 458 assertions PASS**; mapping 18/18 (16 graph + 13 research
  wrappers); concurrency 11/11; `db:types:check` up to date; `db:contracts`
  **29/29**; `db:perf` recorded; `verify:be04` 19, `verify:be03` 13,
  `verify:be02` 51; `npm run lint` exit 0; `npm run typecheck` exit 0;
  `npm test` **47 files / 293 tests passed**; `npm run build` exit 0; browser
  suites against the production build in demo mode (Chrome): `verify:regression`
  18, `verify:fe04` 20, `verify:fe04-r1` 18, `verify:fe04-r2` 8 groups — all
  passed, confirming the IndexedDB demo remains functional.
- **Status:** BE-04/BE-04-R1/BE-04-R2 + this integration are merged into `main`
  through the BE-04 integration PR after CI verification; the frontend keeps
  using the IndexedDB demo adapter (no HTTP adapter activation).




