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
5. Create a locked revision and verify the safe projection query returns no
   Stage 2 JSON and no post-reveal source rows.
6. Record SQL, results, version and environment. Never copy production data.

Until this is executed, backend compatibility is **planned and mapped, not
proven**. System 2 owns the SQL implementation and must run the spike against
BE-01 migrations.
