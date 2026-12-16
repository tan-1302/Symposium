# FE-03A — Local PostgreSQL compatibility spike

**Status: EXECUTED under BE-01 (2026-12-15).** The spike was blocked during
FE-03A authoring and environment-ready but unexecuted after BE-00. It has now been
run against the real local Supabase stack and the BE-01 migrations.

**Authoritative results:** [`docs/BE-01-POSTGRES-COMPATIBILITY.md`](BE-01-POSTGRES-COMPATIBILITY.md)
— environment, exact commands, per-item evidence, concurrency output and the list
of transport-level items that remain deferred.

**History (kept for the record):** the FE-03A authoring machine had no local
PostgreSQL, Docker or Supabase CLI (`Get-Command psql,docker,supabase` → none;
`Get-Service com.docker.service` → none). BE-00 then verified the environment on
System 2's host, and BE-01 executed the spike. No hosted project, production
database or provider call was involved at any point.

## Original plan — execution status

1. Provision a disposable local PostgreSQL and record the version/extensions.
   → **DONE.** PostgreSQL 17.12, Docker engine 29.10.1, Supabase CLI 3.6.0,
   pgTAP 1.3.3, pgcrypto/uuid-ossp present. See §1 of the compatibility report.
2. Apply a minimal skeleton for workspaces, observations, connections,
   connection_members and private revisions with UUID primary keys,
   `UNIQUE(workspace_id,id)` and composite tenant foreign keys.
   → **DONE (full milestone schema, not a skeleton).** Six migration groups apply
   from an empty database; `02_graph_test.sql` proves the tenant keys and FKs.
3. Insert the C04 LaTeX documents from the demo seed and read them back parsed;
   compare LaTeX strings exactly.
   → **DONE.** `06_content_test.sql` (JSONB + RPC round trip, 4000-char boundary,
   backslashes/newline/tab/percent) and `03_research_test.sql` (through the safe
   `Learning` projection).
4. Exercise the connection membership transaction: distinct members, ordered
   ordinals, self-string exactly two, structured ≥2.
   → **DONE.** `02_graph_test.sql`, including the deferred guard at COMMIT and the
   ordinal race in `scripts/db/concurrency-probe.mjs`.
5. Create a locked revision and verify the safe projection query returns no
   Stage 2 JSON and no post-reveal source rows.
   → **DONE.** `03_research_test.sql` canaries; `db:verify` re-checks the locked
   payload from the command line.
6. Record SQL, results, version and environment. Never copy production data.
   → **DONE.** `docs/BE-01-POSTGRES-COMPATIBILITY.md` §1–§6. All fixtures are
   synthetic.

## FE-03A-R2 additions — execution status

1. Atomic creation + idempotency registration in one transaction; same-key replay
   returns the original row; same key/different hash is a conflict; concurrent
   duplicate creation yields one entity and one record. → **DONE**
   (`04_idempotency_test.sql`, concurrency scenario 1).
2. Scope `(workspace_id,user_id,operation,key)`, unique constraint, retention
   policy ≥ 30 days, no cross-workspace replay. → **DONE**
   (`04_idempotency_test.sql`).
3. Versioned research deletion: correct version succeeds, stale version conflicts,
   unauthorized is not-found, concurrent edit/delete cannot discard a newer edit.
   → **DONE** (`04_idempotency_test.sql`, concurrency scenario 4).
4. Personal-document JSONB validation (node/mark/attr/nesting/size, unsafe URL)
   and exact LaTeX round trip. → **DONE** (`06_content_test.sql`).
5. C03 mapping, composite tenant FKs, workspace isolation, RLS and multi-member
   constraints. → **DONE** (`05_rls_test.sql`, `db:verify`, `mappers.test.ts`).
6. Locked Stage 2 projection contains no content or post-reveal source canary;
   reveal is revision/user scoped. → **DONE** (`03_research_test.sql`).
7. Runtime API mode is fail-closed; no demo/IndexedDB fallback. → **DONE at unit
   level** (`src/server/config.test.ts`, `src/config/runtime.test.ts`); the HTTP
   transport does not exist yet.

## Still deferred (not part of this spike)

HTTP/REST behaviour, browser network assertions, auth flows and provider calls
remain unexecuted because the API layer arrives in BE-02/BE-03. They are listed
in §7 of the compatibility report and must not be reported as verified.
