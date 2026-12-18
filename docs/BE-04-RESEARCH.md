# BE-04 — Research Storage, Immutable Revisions & Learning Services

**Milestone:** BE-04. **Branch:** `backend-dev` (local, awaiting independent
review). **Status:** implemented and verified against the local Supabase stack;
the frontend still runs on IndexedDB (FE-11/FE-04 HTTP adapter wiring deferred).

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
   `link_source`, `unlink_source`). `api` and `private` stay unexposed.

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
  pinned to the unrevealed revision) only after reveal for that revision.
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
- **Reveal-aware (BE-04-R1):** a source is hidden while any of its `post_reveal`
  links is not yet revealed for the calling user (pinned links require that
  exact revision; revision-less links require the entity's active revision).
  Unlinked manual sources and `pre_reveal` sources are always listed.
- Errors: 400, 401.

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



## 7. Verification (actual results, BE-04-R1)

| Gate | Result |
| --- | --- |
| `supabase db reset` | 12/12 migrations + seed |
| `supabase test db` | **12 files / 411 assertions, PASS** (suite 11 = 46, suite 12 = 20) |
| `node scripts/db/verify-mapping.mjs` | 18/18 (5 schemas, 16 graph + 12 research wrappers, `api`/`private` absent, internal publication functions not exposed) |
| `node scripts/db/concurrency-probe.mjs` | **11/11** two-session scenarios |
| `npm run db:contracts` (gated) | **26/26 shared contract tests pass against PostgreSQL** |
| `npm run db:perf` | fixtures + `EXPLAIN (ANALYZE, BUFFERS)` recorded (§9) |
| `npm run db:types` / `db:types:check` | regenerated (banner includes `research_api`), up to date |
| `npm run verify:be04` | **19 HTTP checks passed** |
| `npm run verify:be03` | 13 checks (regression) |
| `npm run verify:be02` | 51 checks (auth regression) |
| `npm run lint` / `npm run typecheck` | exit 0 |
| `npm test` | 35 files / 200 tests + 1 skipped gated parity placeholder |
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
   pass against PostgreSQL (§10).
9. **P3-7:** three more two-session concurrency scenarios (same-key research
   creation, concurrent autosave on one expectedVersion, concurrent reveal).

## 9. Performance measurements (local, indicative only)

`npm run db:perf` runs one rolled-back transaction with representative fixtures
(1000 observations, 10 revisions on one entity, 50 research entries, 250 sources
with 30 `pre_reveal` + 50 `post_reveal` links) and prints
`EXPLAIN (ANALYZE, COSTS OFF)` timings plus inner plans. Observed on the local
Docker PostgreSQL 17 container (single machine, warm cache):

| Query | Fixture | Execution (two runs) |
| --- | --- | --- |
| `api.search_knowledge` | 100 / 500 / 1000 observations | 13–18 / 36–37 / 46–67 ms |
| `api.get_graph_snapshot` | 100 / 500 / 1000 observations | 11–14 / 23–27 / 30–31 ms |
| `api.get_learning` (active revision) | 10 revisions, 30+50 links | ~3.7–4.0 ms |
| `api.get_learning_revision` (historical) | same | ~4.2–5.6 ms |
| `api.list_research_revisions` | 10 revisions | ~1.6–3.8 ms |
| `api.list_research_entries` | 50 entries | ~3.3–4.0 ms |
| `api.list_sources` (reveal-aware) | 250 sources / 80 links / 50 hidden | ~21–23 ms |
| inner: learning source lookup | 30 links | ~1.4–4.3 ms (~200–3k buffers, entity index) |
| inner: `visible_sources` filter | 250 sources | ~1–13 ms (~0.5–1.4k buffers) |
| inner: research entries for one entity | 50 entries | ~0.25–0.5 ms |

Run-to-run variance on a single Docker container is significant (warm-up, cache
state); treat these as order-of-magnitude indicators only.

Caveats: single-machine Docker, warm cache, one run; **not** production-scale
evidence. Still unmeasured: multi-thousand-revision histories, very large
workspaces (10k+ entities), concurrent read load, and HTTP layer overhead.

## 10. PostgreSQL shared-contract parity harness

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

## 11. Deferred / not in BE-04

- **Attachments** (Supabase Storage upload/signed URLs/lifecycle) — BE-05.
- **AI generation**: no provider integration, prompts, workers, quotas or Exa
  retrieval; publication accepts deterministic synthetic fixtures only.
- Source metadata editing (only create/list/link/unlink).
- **FE-04/FE-04-R1 coordination:** those branches are absent here; see §6
  (`KnowledgeServiceApi.listRevisions` and `research-sources.ts` need System 1
  confirmation).
- Performance at production scale (see §9 caveats).
- P3 follow-ups from BE-03 (style null handling, derived title caveat,
  pagination, `cluster_dto` N+1) remain as documented.
- `p_created_by` is validated as a workspace member before publication; a
  service-role caller can still attribute a revision to any member of that
  workspace (documented trust boundary).




