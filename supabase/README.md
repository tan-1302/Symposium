# Symposium — local database project

This directory is the authoritative database and Supabase Auth project for
Symposium (BE-01/BE-02). It is **local only**: there is no hosted Supabase
project, and no remote credential is stored in this repository.

## Commands

Run from the repository root, with Docker Desktop running:

```powershell
npm run db:start        # npx supabase@3.6.0 start   (PostgreSQL 17.12)
npm run db:reset        # migrations + deterministic seed from an empty DB
npm run db:test         # pgTAP suites in supabase/tests (17 files, 575 assertions)
npm run db:types        # regenerate src/server/database/types.generated.ts
npm run db:types:check  # fail if committed generated types drift from a clean schema
npm run db:verify       # C03 mapping / DTO key / Stage 2 / FE-03B-BE-05 compatibility checks
npm run db:concurrency  # two independent psql sessions racing (15 scenarios)
npm run db:stop         # keep the volumes; no destructive flags
```

The CLI is pinned through `npx supabase@3.6.0`; it is deliberately **not** a
dependency, so the frontend install stays unchanged.

## Layout

| Path | Contents |
| --- | --- |
| `config.jsonc` | local stack configuration (`project_id = symposium`, `auto_expose_new_tables = false`, `auth_api`, `graph_api` and `research_api` schemas exposed for auth/graph/research RPCs, email confirmations enabled) |
| `migrations/` | timestamped, forward-only SQL migrations (17 groups: identity, graph, research, idempotency, layout, BE-01-R1 review corrections, BE-02 authentication/authorization, BE-02-R1 security corrections, BE-03 graph management, BE-03-R1 membership locking, BE-04 research and learning, BE-04-R1 source visibility, BE-04-R2 source visibility hardening, BE-04 integration research creation resolution, BE-05 notes/activity, BE-05 checklists/collections, BE-05 attachments/storage) |
| `seed.sql` | synthetic two-user fixtures: auth users with GoTrue token columns, all four entity kinds, a three-member Connection, locked and revealed revisions, LaTeX documents, layouts |
| `tests/` | pgTAP suites run by `supabase test db` |

## Local connection

```text
postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

Local services bind `0.0.0.0` with shared development keys. Never expose them
beyond this host and never reuse them as production credentials.

## Security notes

* `private` is not in `api.schemas`: revisions, sources, reveals, membership and
  the idempotency ledger are not reachable through the Data API at all.
* `api` is **not** exposed in `api.schemas` (BE-02-R1): exposing the whole schema
  would have published all BE-01/BE-02 business RPCs, including graph, research
  and layout writes. Only `auth_api` — two thin wrappers over
  `api.get_session_context` / `api.bootstrap_account` — is reachable over
  PostgREST. See `docs/BE-02-AUTHENTICATION.md` §12.
  Anonymous execute is revoked; every function derives the actor from
  `auth.uid()` and verifies workspace membership; `private` helper/trigger
  functions have no PUBLIC execute.
* Browser roles have `SELECT` only on `public` tables, filtered by RLS (profiles
  expose the documented self-editable columns). Writes go through the RPCs.
* Local Auth enables email confirmation, minimum 8-character letters+digits
  passwords and `secure_password_change`; the local email rate limit is raised
  for deterministic tests (Mailpit at `http://127.0.0.1:54324`). Never use local
  keys/settings in production.
* `supabase db reset` is destructive and must only ever target a disposable local
  database.

Schema, RPC and security details: [`docs/BE-01-DATABASE_SCHEMA.md`](../docs/BE-01-DATABASE_SCHEMA.md).
Auth architecture and local verification: [`docs/BE-02-AUTHENTICATION.md`](../docs/BE-02-AUTHENTICATION.md).
FE-11 handoff: [`docs/BE-02-HANDOFF.md`](../docs/BE-02-HANDOFF.md).
Spike results: [`docs/BE-01-POSTGRES-COMPATIBILITY.md`](../docs/BE-01-POSTGRES-COMPATIBILITY.md).
