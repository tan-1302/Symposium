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

## 6. TypeScript surface (server-only)

| Module | Purpose |
| --- | --- |
| `src/server/research/rpc.ts` | `research_api` RPC helper + error mapping |
| `src/server/research/postgres-research-repository.ts` | `ResearchRepository` |
| `src/server/research/postgres-learning-repository.ts` | `LearningRepository` (+ `getRevisionLearning`), `PostgresSourceService` |
| `src/server/research/route-support.ts` | BE-02 auth/CSRF context + workspace services |
| `src/domain/research-sources.ts` | additive source/source-link schemas (documented for FE-05/FE-06) |

HTTP routes (`src/app/api/v1/**`): `GET /learning/{type}/{id}`,
`POST /learning/{type}/{id}/reveal`, `GET /learning/{type}/{id}/revisions`,
`GET /learning/{type}/{id}/revisions/{revisionId}`,
`GET|POST /research/entries`, `PATCH|DELETE /research/entries/{id}`,
`GET|POST /sources`, `POST /sources/links`, `DELETE /sources/links/{linkId}`.
All mutations require an exact `Origin`; `private` tables and `api.*`
publication are unreachable over PostgREST.

## 7. Verification (actual results)

| Gate | Result |
| --- | --- |
| `supabase db reset` | 11/11 migrations + seed |
| `supabase test db` | **11 files / 391 assertions, PASS** (suite 11 adds 46) |
| `node scripts/db/verify-mapping.mjs` | 18/18 (5 schemas, 16 graph + 12 research wrappers, `api`/`private` absent, internal publication functions not exposed) |
| `node scripts/db/concurrency-probe.mjs` | **8/8** (new: concurrent publication allocates distinct revisions, one active pointer) |
| `npm run db:types` / `db:types:check` | regenerated (adds `research_api`), up to date |
| `npm run verify:be04` | **16 HTTP checks passed** |
| `npm run verify:be03` | 13 checks (regression) |
| `npm run verify:be02` | 51 checks (auth regression) |
| `npm run lint` / `npm run typecheck` | exit 0 |
| `npm test` | 35 files / 200 tests |
| `npm run build` | exit 0 |

## 8. Deferred / not in BE-04

- **Shared contract suites vs PostgreSQL** (`runRepositoryContractTests`,
  `runKnowledgeManagementContractTests`): the PostgreSQL adapters now exist, but
  the gated Vitest parity suite is still pending — it is the first follow-up task
  and requires the seeded researched-history fixture harness.
- **Performance** unmeasured (no large revision/source fixtures, no `EXPLAIN`).
- **Attachments** (Supabase Storage upload/signed URLs/lifecycle) — BE-05.
- **AI generation**: no provider integration, prompts, workers, quotas or Exa
  retrieval; publication accepts deterministic synthetic fixtures only.
- Source metadata editing, and `KnowledgeServiceApi.listRevisions` from FE-04
  was not present in this tree — `LearningRepository.listRevisions` already
  matches the shared revision summary contract and will be mapped in the handoff.
- P3 follow-ups from BE-03 (style null handling, derived title caveat,
  pagination, cluster N+1) remain as documented.


