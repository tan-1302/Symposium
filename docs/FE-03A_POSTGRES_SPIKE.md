# FE-03A — Local PostgreSQL compatibility spike (blocked)

**Status: blocked — no local PostgreSQL, Docker or Supabase CLI on this machine.
Assigned to System 2 before BE-01; FE-03A does not claim compatibility.**

Verified with:

```text
Get-Command psql,docker,supabase   -> none found
Get-Service com.docker.service     -> none found
```

No hosted Supabase project and no production database were contacted. This
spike must be executed before FE-12 acceptance and before BE-01 is declared
compatible.

## Planned disposable proof (not executed)

1. Provision a disposable local PostgreSQL (Docker or local Supabase) and record
   the exact version/extensions.
2. Apply a minimal skeleton for workspaces, observations, connections,
   connection_members and private revisions using UUID primary keys,
   `UNIQUE(workspace_id,id)` and composite tenant foreign keys.
3. Insert the C04 LaTeX documents from the demo seed and read them back parsed;
   compare LaTeX strings exactly.
4. Exercise the connection membership transaction: distinct members, ordered
   ordinals, self-string exactly two, structured ≥2.
## FE-03A-R2 additions (System 2; unverified)

Execute and record:

1. Atomic creation + idempotency registration in one transaction; same-key
   replay returns the original row; same key/different hash returns 409;
   concurrent duplicate creation yields one entity and one idempotency record.
2. Idempotency scope `(workspace_id,user_id,operation,key)`, unique constraint,
   retention policy (`>= 30 days`) and no cross-workspace replay.
3. Versioned research deletion: correct version succeeds, stale version 409,
   unauthorized 404, concurrent edit/delete cannot discard a newer edit.
4. Personal-document JSONB: C08 node/mark/attr/nesting/size validation, unsafe
   URL rejection and exact LaTeX round-trip.
5. Database-to-domain C03 mapping, composite tenant FKs, workspace isolation,
   RLS and multi-member relationship constraints.
6. Locked Stage 2 server-side projection contains no content or post-reveal
   source canary; reveal is revision/user scoped.
7. Runtime API mode is fail-closed; no demo/IndexedDB fallback.

Do not mark any item verified until the SQL/API test actually runs against the
disposable local PostgreSQL/Supabase environment.

5. Create a locked revision and verify the safe projection query returns no
   Stage 2 JSON and no post-reveal source rows.
6. Record SQL, results, version and environment. Never copy production data.

Until this is executed, backend compatibility is **planned and mapped, not
proven**. System 2 owns the SQL implementation and must run the spike against
BE-01 migrations.

## System 2 status update — 2026-12-14

The earlier blocker recorded at the top of this file ("no local PostgreSQL,
Docker or Supabase CLI on this machine") applied to the FE-03A authoring
machine. On System 2's host the disposable environment is now **available and
verified**: WSL 2 + Docker Desktop engine 29.10.1 (`linux/amd64`) + Supabase CLI
3.6.0 ran local PostgreSQL **17.12** with REST/Auth/Studio responding, and
UUID/JSONB/LaTeX/FK/transaction/RLS behaviour was exercised there. Evidence:
`docs/BE-00-BACKEND_ENVIRONMENT_SETUP.md` §15.

This does **not** execute the spike. Steps 1–7 above (schema skeleton,
`UNIQUE(workspace_id, id)`, composite tenant foreign keys, membership
transactions, idempotency, revision/reveal gating) remain **unexecuted** and stay
inside the BE-01 boundary, which is still closed.

