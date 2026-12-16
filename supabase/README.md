# Symposium — local database project

This directory is the authoritative database project for Symposium (BE-01). It is
**local only**: there is no hosted Supabase project, and no remote credential is
stored in this repository.

## Commands

Run from the repository root, with Docker Desktop running:

```powershell
npm run db:start        # npx supabase@3.6.0 start   (PostgreSQL 17.12)
npm run db:reset        # migrations + deterministic seed from an empty DB
npm run db:test         # pgTAP suites in supabase/tests (7 files, 177 assertions)
npm run db:types        # regenerate src/server/database/types.generated.ts
npm run db:types:check  # fail if committed generated types drift from a clean schema
npm run db:verify       # C03 mapping / DTO key / Stage 2 / FE-03B compatibility checks
npm run db:concurrency  # two independent psql sessions racing
npm run db:stop         # keep the volumes; no destructive flags
```

The CLI is pinned through `npx supabase@3.6.0`; it is deliberately **not** a
dependency, so the frontend install stays unchanged.

## Layout

| Path | Contents |
| --- | --- |
| `config.jsonc` | local stack configuration (`project_id = symposium`, `auto_expose_new_tables = false`) |
| `migrations/` | timestamped, forward-only SQL migrations (6 groups: identity, graph, research, idempotency, layout, BE-01-R1 review corrections) |
| `seed.sql` | synthetic two-user fixtures: all four entity kinds, a three-member Connection, locked and revealed revisions, LaTeX documents, layouts |
| `tests/` | pgTAP suites run by `supabase test db` |

## Local connection

```text
postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

Local services bind `0.0.0.0` with shared development keys. Never expose them
beyond this host and never reuse them as production credentials.

## Security notes

* `private` is not in `api.schemas`: revisions, sources and reveals are not
  reachable through the Data API at all.
* Browser roles have `SELECT` only, filtered by RLS. Writes go through the
  membership-verifying RPCs in the `api` schema.
* `supabase db reset` is destructive and must only ever target a disposable local
  database.

Schema, RPC and security details: [`docs/BE-01-DATABASE_SCHEMA.md`](../docs/BE-01-DATABASE_SCHEMA.md).
Spike results: [`docs/BE-01-POSTGRES-COMPATIBILITY.md`](../docs/BE-01-POSTGRES-COMPATIBILITY.md).
