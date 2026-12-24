# BE-07 — Handoff

**Milestone:** BE-07 — Backend Readiness and PostgreSQL Consistency Integration.
**Branch:** `backend-dev` (local commits only; not pushed or merged).
**Baseline:** `8fd8888958268ae74c73054289b11b99a0586095a080e5bc3fc0000a788e2950` (accepted BE-06).
**Head:** `BE-07 local commit` (see `git log`).

## Summary

BE-07 completes backend readiness on top of the accepted BE-06 baseline and implements the authoritative PostgreSQL dataset-revision contract required by the System 1 FE-08/FE-09 R3 corrective report (§5). It is the final backend preparation milestone before dedicated live AI development (AI-01/AI-02). No AI-01…AI-04 functionality is implemented. No frontend source is modified. No push or merge was performed.

## What was implemented

### 1. Authoritative dataset revisions (migration 021)

New forward-only migration:
`supabase/migrations/20261224090000_be07_dataset_revisions_and_backlinks.sql`

- `public.workspace_dataset_revisions(workspace_id uuid, dataset text check in (notes,checklists,collections), revision bigint check >= 0, updated_at timestamptz, pk (workspace_id, dataset))`
- RLS enabled; **no direct client policies or privileges** — `authenticated`/`anon` have no table access; `service_role` has all.
- `private.bump_dataset_revision(uuid, text)` security-definer helper: idempotent upsert, increments revision atomically in the same transaction as the data write. Executable only by `service_role`.
- `workspace_api.get_dataset_revision(uuid, text)` security-definer stable helper: returns current revision for an authorized workspace (falls back to 0 when no init row exists). Executable by `authenticated`/`service_role`.
- Existing workspaces are initialized to revision 0 (no data rows mutated); migration is forward-only and preserves populated records.
- All existing list RPCs (`list_notes`, `list_checklists`, `list_collections`) now return `items`, `total`, and `revision` in the same stable statement snapshot as the items/count.

### 2. Revision-invalidation coverage

Every successful relevant mutation calls `bump_dataset_revision` in the same transaction:

| Dataset | Operations covered |
|---|---|
| notes | create, update, archive, restore (status→active), tag change, entity association change |
| checklists | create, update, archive, item create, item update (incl. summary/done changes), item archive, item reorder |
| collections | create, update, membership change (set_collection_members), archive |

No bump on: idempotent replay (same idempotency key), stale `expectedVersion`, validation failure, transaction rollback, or no-op (e.g. re-archiving an already-archived row).

### 3. Checklist item backlinks

New authorized, entity-scoped RPC:
`workspace_api.list_checklist_item_backlinks(workspace_id, entity_type, entity_id, limit, offset)`

- Single consistent query (not multi-request scan).
- Returns items on active checklists only, excluding archived items.
- Exact entity membership (observation or connection association metadata included).
- Bounded pagination (limit 1–100, offset), canonical ordering (sort_order, id).
- Includes the checklists dataset revision in the response.
- New route: `GET /api/v1/checklists/backlinks`.
- New port method: `ChecklistRepository.listItemBacklinks(query, signal?)`.
- Preserves compatibility with the established IndexedDB mock contract (additive).

### 4. Domain contract changes (additive)

- `src/domain/contracts.ts`: `datasetRevisionSchema` / `DatasetRevision` (non-negative integer).
- `src/domain/notes.ts`: `noteListSchema` gains optional `revision`.
- `src/domain/checklist.ts`: `checklistListSchema` gains optional `revision`; new `checklistItemBacklinkSchema`, `checklistItemBacklinkListSchema`, `checklistItemBacklinkQuerySchema`.
- `src/domain/collections.ts`: `collectionListSchema` gains optional `revision`.

Existing required fields are unchanged; the `revision` field is optional so existing consumers are unaffected.

### 5. Generated types

`src/server/database/types.generated.ts` regenerated to include migration 021 schema. `db:types:check` passes.

### 6. Verification

- `supabase/tests/20_be07_dataset_revisions_and_backlinks.sql` — pgTAP suite 20 (77 assertions): table shape/RLS/grants, no direct client access, revision init fallback, per-dataset mutation bump coverage, idempotent replay, stale/validation/rollback non-bumps, backlink membership/metadata/lifecycle, cross-workspace isolation.
- `scripts/verify-be07.mjs` + `npm run verify:be07`: real PostgreSQL checks (schema/RLS, note/checklist revision bumps, replay/stale/rollback, backlink membership and revision, workspace isolation).
- Full suite: `npm run lint`, `npm run typecheck`, `npm test` (419 passed), `npm run build`, `npm run db:test` (808 tests), `npm run db:types:check`, `npm run db:verify`, `npm run db:concurrency` (19/19), `npm run db:contracts`, `npm run verify:be07`.

`verify:be06` was not runnable in this environment (requires `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `CREDENTIAL_ENCRYPTION_KEYS`, `CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION`); BE-06 acceptance is established at the baseline commit and no credential/security code was modified.

## What remains for AI-01 / AI-02

- Live provider credential consumption and generation request execution (AI-01).
- Job queue / worker execution for generation lifecycle (AI-01/AI-02).
- Stage 2 reveal gating enforcement at generation/release time (already protected in DB; needs AI wiring).
- Frontend live HTTP adapter activation (FE-12, System 1).
- Account deletion/export and reauthentication flows (pending BE-06/C11 handoff confirmation).

No BE-07 work touches these; boundaries are documented but not implemented.

## Files changed

- `supabase/migrations/20261224090000_be07_dataset_revisions_and_backlinks.sql` (new)
- `supabase/tests/20_be07_dataset_revisions_and_backlinks.sql` (new)
- `scripts/verify-be07.mjs` (new)
- `package.json` (added `verify:be07` script)
- `src/domain/contracts.ts` (additive `datasetRevisionSchema`)
- `src/domain/notes.ts` (additive optional `revision`)
- `src/domain/checklist.ts` (additive optional `revision`, backlink schemas)
- `src/domain/collections.ts` (additive optional `revision`)
- `src/application/ports/workspace-repositories.ts` (additive `listItemBacklinks`)
- `src/server/workspace/checklist-repository.ts` (additive `listItemBacklinks`)
- `src/app/api/v1/checklists/backlinks/route.ts` (new route)
- `src/server/database/types.generated.ts` (regenerated)
- `docs/BE-07-REQUIREMENTS-MATRIX.md` (new)
- `docs/BE-07-HANDOFF.md` (new)
- `docs/BE-07-VERIFICATION-REPORT.md` (new)
- `docs/DEVELOPMENT_LOG.md` (updated)
- `docs/SYMPOSIUM_DATABASE_GUIDE.md` (addendum)
- `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` (addendum)

## Verification results

| Command | Result |
|---|---|
| `npm run lint` | 0 errors, 25 pre-existing warnings |
| `npm run typecheck` | pass |
| `npm test` | 419 passed, 1 skipped |
| `npm run build` | pass |
| `npm run db:test` | 808 tests, all pass (incl. suite 20) |
| `npm run db:types:check` | up to date |
| `npm run db:verify` | 20/20 mapping checks passed |
| `npm run db:concurrency` | 19/19 scenarios passed |
| `npm run db:contracts` | pass (1 pre-existing skip) |
| `npm run verify:be07` | all checks passed |
| `npm run verify:be06` | not runnable (missing env vars); baseline acceptance stands |

## Open integration dependencies

- System 1 frontend-dev (FE-08/FE-09 R3) is on a separate branch; the additive `revision` field must merge cleanly. Coordinate to avoid conflicting shared-schema changes.
- `verify:be06` requires live env credentials; not runnable in this offline environment.
- BE-06/C11 handoff (account deletion/export/reauth) is unconfirmed and deferred.


