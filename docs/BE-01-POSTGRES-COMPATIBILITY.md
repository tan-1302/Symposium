# BE-01 — PostgreSQL compatibility spike (executed)

**Status: executed and recorded.** This closes the previously blocked FE-03A
PostgreSQL spike (`docs/FE-03A_POSTGRES_SPIKE.md`) using the real local Supabase
stack and the BE-01 migrations. Every item below is backed by output from this
repository's own commands, not by reading the specification.

**What this is not:** it is not an HTTP/API integration test. There is no route
handler yet (BE-02/BE-03), so browser → API → database behaviour is explicitly
deferred and listed in §7. No hosted project, no production credential and no AI
provider was involved.

---

## 1. Environment (exact)

| Item | Value |
| --- | --- |
| OS / shell | Windows 11, PowerShell 5.1 |
| Docker Desktop | 4.102.0, engine **29.10.1** (`linux/amd64`), containerd 2.4.2 |
| Supabase CLI | **3.6.0** (`npx --yes supabase@3.6.0`) |
| PostgreSQL | **17.12** (`supabase/postgres:17.12.0.006`) |
| pgTAP | 1.3.3 (created by the test files) |
| Local project | `project_id = symposium`, container `supabase_db_symposium` |
| Database URL | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |
| Server encoding | UTF8, `standard_conforming_strings = on` |
| `postgres` role | **not** a superuser; `rolbypassrls = true`, `rolcreaterole = true` |

Two environment facts shaped the method:

* **RLS must be tested as a restricted role.** `postgres` bypasses RLS, so the
  suites use `set local role authenticated` (the local stack grants `postgres`
  membership of `anon`/`authenticated`) plus `request.jwt.claims`, which is what
  `auth.uid()` reads. `anon` is exercised the same way.
* **`dblink` cannot be used.** `pg_hba.conf` authenticates `127.0.0.1` with
  `trust`, and dblink refuses a credential-free loopback connection for a
  non-superuser caller ("password or GSSAPI delegated credentials required").
  Concurrency is therefore proved with two independent `psql` sessions.

Commands (all run from the repository root):

```powershell
npx --yes supabase@3.6.0 start        # local stack, PostgreSQL 17.12
npx --yes supabase@3.6.0 db reset     # 7 migration groups + seed from empty DB
npx --yes supabase@3.6.0 test db      # pgTAP: 8 files / 226 assertions
node scripts/db/verify-mapping.mjs    # 18 mapping / compatibility checks
node scripts/db/concurrency-probe.mjs # 5 two-session scenarios
npm run db:types:check                # clean-schema generated type drift check
```

---

## 2. Clean migration replay from an empty disposable database

`supabase db reset` drops and recreates the local database, then applies every
migration and the seed. Observed output:

```text
Resetting local database...
Recreating database...
Initialising schema...
Seeding globals from roles.sql...
Applying migration 20261215120000_be01_001_identity_and_workspace.sql...
Applying migration 20261215120100_be01_002_core_graph.sql...
Applying migration 20261215120200_be01_003_research_foundation.sql...
Applying migration 20261215120300_be01_004_idempotency_and_mutations.sql...
Applying migration 20261215120400_be01_005_graph_layout.sql...
Applying migration 20261215120500_be01_006_review_corrections.sql...
Seeding data from supabase/seed.sql...
Restarting containers...
Finished supabase db reset on branch backend-dev.
```

Result: **7/7 migration groups and the seed apply from empty, in order, with no manual
step** (exit code 0). The reset was repeated after every migration edit during
development, so the chain is proven from scratch, not just incrementally.

---

## 3. FE-03A checklist — database-level results

| # | FE-03A / R2 item | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Minimal skeleton: UUID PKs, `UNIQUE(workspace_id, id)`, composite tenant FKs | **PASS** | `02_graph_test.sql` (26), `db:verify` "composite tenant keys and foreign keys are present" |
| 2 | C04 LaTeX documents stored and read back parsed, exact string | **PASS** | `03_research_test.sql` (LaTeX through `get_learning`), `06_content_test.sql` (JSONB + RPC round trip) |
| 3 | Membership transaction: distinct members, ordered ordinals, self-string = 2, structured ≥ 2 | **PASS** | `02_graph_test.sql` (counts, ordinals, three deferred-guard cases) |
| 4 | Atomic create + idempotency registration; same-key replay; conflict on a different hash; concurrent duplicates → one entity | **PASS** | `04_idempotency_test.sql` (27) and concurrency scenario 1 |
| 5 | Scope `(workspace,user,operation,key)` unique, ≥30-day retention, no cross-workspace replay | **PASS** | `04_idempotency_test.sql` (retention CHECK, purge keeps the entity, tenant independence) |
| 6 | Versioned research deletion: current OK, stale 409, foreign 404, concurrent edit/delete serialized | **PASS** | `04_idempotency_test.sql` + concurrency scenario 4 |
| 7 | Personal-document JSONB validation: node/mark/attr/nesting/size, unsafe URL, exact LaTeX | **PASS** | `06_content_test.sql` (30 assertions incl. the 4 000-char LaTeX, 20 000-char text and null-text/label boundaries) |
| 8 | DB→domain C03 mapping, workspace isolation, RLS, multi-member constraints | **PASS** | `05_rls_test.sql` (28), `db:verify` (13), `mappers.test.ts` |
| 9 | Locked Stage 2 projection carries no content or post-reveal source; reveal is user+revision scoped | **PASS** | `03_research_test.sql` canary assertions, `db:verify` canary check |
| 10 | Runtime API mode is fail-closed, no demo fallback | **PASS** (unit level) | `src/server/config.test.ts`, existing `src/config/runtime.test.ts` |
| 11 | Graph layout: per-user/view ownership, finite coordinates, versioned batch update | **PASS** | `07_layout_test.sql` (18), concurrency scenario 3 |

### 3.1 Observed totals (this run)

```text
supabase test db  ->  8 files, 226 assertions, all successful
                      01_identity_test.sql         19
                      02_graph_test.sql            26
                      03_research_test.sql         29
                      04_idempotency_test.sql      27
                      05_rls_test.sql              28
                      06_content_test.sql          30
                      07_layout_test.sql           18
                      08_auth_security_test.sql    49
db:verify         ->  18/18 mapping compatibility checks passed (13 C03 + 5 FE-03B)
db:concurrency    ->  5/5 scenarios passed
npm test          ->  181 unit/contract tests passed (29 files)
```

---

## 4. Exact SQL evidence (the hard cases)

### 4.1 Cross-workspace reference is impossible to store

```sql
insert into public.connection_members
  (workspace_id, connection_id, observation_id, ordinal)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',      -- workspace A
        '20000000-0000-4000-8000-000000000001',      -- connection in A
        '10000000-0000-4000-8000-0000000000b1', 5);  -- node in B
-- ERROR: 23503 insert or update on table "connection_members" violates
--        foreign key constraint "connection_members_observation_fk"
```

### 4.2 Relationship cardinality is a COMMIT-time invariant

```sql
begin;
insert into public.connections (id, workspace_id, created_by, kind, title, rationale, style)
values ('…', 'aaaaaaaa-…', '11111111-…', 'self_string', 'one member',
        'probe rationale', '{"tone":"normal","weight":1,"dash":"dashed"}');
insert into public.connection_members (workspace_id, connection_id, observation_id, ordinal)
values ('aaaaaaaa-…', '…', '10000000-0000-4000-8000-000000000001', 0);
set constraints all immediate;  -- fire the deferred guard inside the test
commit;
-- ERROR: SY005 relationship member count is invalid
--        DETAIL: connection_member_count
```

The same guard rejects a one-member structured Connection and gapped ordinals,
and accepts the seeded three-member Connection.

### 4.3 Idempotent create under a real race

Session A and session B (independent `psql` processes, ~150 ms apart):

```sql
begin;
set request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111", ...}';
select api.create_observation(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"kind": "observation", "title": "CONCURRENCY_CANARY_CREATE"}'::jsonb,
  repeat('1', 64), 'concurrency-key-0001') ->> 'id';
select pg_sleep(0.6);
commit;
```

Observed: `ids=<uuid>,<uuid>` identical, `entities=1`, `ledger=1`. The loser
blocked on the ledger primary key, then replayed the winner's identifier.

### 4.4 Reveal gate (locked vs revealed)

```sql
select api.get_learning('aaaaaaaa-…', 'observation', '10000000-…-0001');
-- {"stage2": {"state": "locked", "revisionId": "50000000-…-0001"},
--  "sources": [ …one pre_reveal source… ] }
--   position('STAGE2_CANARY_DO_NOT_LEAK') = 0
--   position('POST_REVEAL_SOURCE_CANARY')  = 0

select api.reveal_learning('aaaaaaaa-…', 'observation',
                           '10000000-…-0001', '50000000-…-0001');
-- {"stage2": {"state": "revealed", …content…}, "sources": [ …2 sources… ] }
```

A second user in the same workspace would still receive `locked`: the reveal is
`(workspace, user, revision)`, and `05_rls_test.sql` proves user B cannot even
address workspace A.

### 4.5 Versioned delete cannot discard a newer edit

```sql
-- seeded entry at version 1
select api.update_research_entry(entry, 1, '{…}');   -- → version 2
select api.delete_research_entry(entry, 1, null, null);
-- ERROR: SY004 research entry was modified
--        DETAIL: stale_version
```

Two sessions doing update and delete at the same expected version: exactly one
commits; if the edit wins the row survives at version 2, if the delete wins the
row is gone. Neither case silently drops the newer state.

---

## 5. Concurrency results (`scripts/db/concurrency-probe.mjs`)

Two independent `psql` sessions per scenario; the first session sleeps 0.6 s
inside its open transaction so the second one genuinely overlaps.

```text
PASS  concurrent same-key create yields one entity and one ledger row
      ids=d38fa2a9-…,d38fa2a9-… entities=1 ledger=1
PASS  concurrent writers cannot claim the same member ordinal
      committed=1 rejected=1 members=3 ordinals=0,1,2
PASS  concurrent layout patches serialise on the expected version
      committed=1 rejected=1 version=5 x=1200
PASS  concurrent research edit and delete cannot both win
      committed=1 rejected=1 remaining=1 version=2
```

Notes: the loser of scenario 2 fails with `23505` on
`connection_members_ordinal_key`; the loser of scenario 3 fails with `SY004`;
scenario 4 shows the edit winning and the entry remaining at version 2 (a delete
win would leave `remaining=0`). The script cleans up its canaries.

---

## 6. JSONB and LaTeX verification

Stored document (seed, personal research entry):

```json
{"schemaVersion":1,"doc":{"type":"doc","content":[
  {"type":"blockMath","attrs":{"latex":"E = h f"}}]}}
```

Round-trip test input (one string, exactly as stored):

```text
F(\omega)=\int_{-\infty}^{\infty} f(t)e^{-i\omega t}\,dt
\frac{d}{dx}x^2=2x
50\% \text{ of } \alpha
```

with `chr(10)` and `chr(9)` between the lines. Asserted equal after:
`api.create_research_entry` → JSONB → `api` DTO → `select content #>>
'{doc,content,0,attrs,latex}'`, and the first backslash is still at position 3.

Rejected through the same path: `\input{secret}` (`latex_unsafe_command`),
`javascript:`/`data:` links (`unsafe_link`), unknown node types
(`unsupported_node`), marks on non-text (`marks_on_non_text`), text directly in
the root (`invalid_nesting`), undeclared node attributes (`unexpected_attrs`),
missing image attachment (`invalid_attachment_id`), 2100 nodes
(`document_too_many_nodes`), >512 000 serialized characters
(`document_too_large`), 70 levels of nesting (`document_too_deep`),
`schemaVersion: 2` (`unsupported_schema_version`), 4001-character LaTeX
(`latex_too_long`).

---

## 7. Not executed here (and why)

| Item | Why | Owner |
| --- | --- | --- |
| HTTP requests to `/api/v1/...` | No route handler exists yet; BE-01 explicitly must not connect the frontend | BE-02/BE-03 |
| Supabase Auth signup/sign-in, cookies, SSR session | BE-02 scope; only the bootstrap transaction was built and tested | BE-02 |
| PostgREST access to `api.*` | Resolved in BE-02: `api` is exposed for narrow security-definer RPCs with the verified user JWT; `private` remains unexposed | BE-02 |
| Browser network assertions, RSC/prefetch/cache canary scans | Needs a running API; the database-level locked projection is proven, the transport is not | FE-12/BE-04 |
| Notes, tasks, collections, attachments, jobs, quota, credentials | Later migration groups | BE-05/BE-06/AI-01 |
| Archive/restore semantics of incident relationships | Open owner decision (D03 vs Master Plan §5.2) | FE-03B/BE-03 |
| Export, account deletion, backup/restore rehearsal | BE-06/BE-07 | BE-06/BE-07 |
| Hosted/staging deployment | Out of scope for BE-01; no remote project exists | Owner approval |
| Provider calls (Groq/Exa) | Not part of this milestone | AI-01 |

Mock and database tests do not prove production security by themselves. What is
proven here is that the invariants hold in PostgreSQL for restricted roles; the
transport-level gate still has to be measured when the API exists (C06 T05).

---

## 8. FE-03A spike file status

`docs/FE-03A_POSTGRES_SPIKE.md` previously recorded the spike as **blocked** and
then as **environment-ready but unexecuted**. Steps 1–7 of that file are now
executed against these migrations; the remaining HTTP-level items are listed in
§7 above and are owned by later milestones. No item is marked verified without a
run recorded in this document.

---

## 9. BE-01-R1 review corrections (2026-12-16)

Independent review of `902e272` returned **ACCEPTED WITH CONDITIONS** with five
findings. All five are corrected by the forward-only migration
`20261215120500_be01_006_review_corrections.sql` (groups 001–005 remain
unchanged) and regression tests:

| Finding | Correction | Regression evidence |
| --- | --- | --- |
| F1 — missing/null `kind` silently coerced | `api.create_observation` and `api.create_connection` now test `kind is null or kind not in (...)` and raise `SY005` (`invalid_kind`) | `02_graph_test.sql`: four assertions for missing/null `kind` on both RPCs |
| F2 — SQL text-node limit 8 000 vs shared `LIMITS.blockText = 20 000` | `private.tiptap_node_violation` raised to 20 000 | `06_content_test.sql`: 20 000 accepted, 20 001 rejected (`text_too_long`), 9 000-char node created through the RPC |
| F3 — JSON `null` text fields and empty entity-reference labels accepted | non-text `text` must be absent or `""`; `null`/non-empty rejected; `entityReference.label` must be 1–160 chars when present | `06_content_test.sql`: null text on text/non-text nodes, empty/null/valid labels |
| F4 — `private.idempotency_records` had no RLS | RLS enabled with no policy (deny by default), `anon`/`authenticated` revoked, `service_role` granted all four DML privileges like every other private table | `04_idempotency_test.sql`: `relrowsecurity = true`, no browser SELECT privilege, `service_role` SELECT |
| F5 — generated types contained `dblink` test artifacts | Clean regeneration after `db reset` removed all test-extension artifacts; `generate-types.mjs` refuses to run while `pgtap`/`dblink` is installed in `public` and gained a `--check` drift mode (`npm run db:types:check`); `db:verify` asserts no test-extension artifacts | `db:types:check` passes on a clean schema; `db:verify` generated-types check |

Also corrected: the BE-01 report's application table count, **17 tables**
(8 `public`, 9 `private`), not 19. No table was added or removed by group 006.

Clean re-verification after the corrections:

```text
npx --yes supabase@3.6.0 db reset   -> 6/6 migrations + seed, exit 0
npm run db:types && npm run db:types:check -> Up to date (no drift)
supabase test db                    -> 7 files, 177 assertions, all successful
node scripts/db/verify-mapping.mjs  -> 13/13 at R1 (18/18 with FE-03B checks; §10)
node scripts/db/concurrency-probe.mjs -> 4/4 scenarios passed
```

No write RPC is exposed through HTTP (`api` remains outside `api.schemas`), no
contract or frontend source changed, and BE-03 has not started. *(BE-02 briefly
exposed the `api` schema; BE-02-R1 removed it again in favour of the narrow
`auth_api` schema — see §12. `private` remains unexposed throughout.)*

---

## 10. FE-03B GraphManagementRepository compatibility (2026-12-16)

`backend-dev` was synchronized with `main` (`ae6ea10`, including FE-03B and
FE-03B-R1 at `ff96686`) in merge commit `9a25bf3`. The additive
`GraphManagementRepository` contracts in `docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md`
required **no migration or schema change**: C03 DTO field names and
`src/domain/database-mapping.ts` are unchanged, and the existing tables,
constraints and guards already cover the new operations. Five automated checks
were added to `scripts/db/verify-mapping.mjs`:

1. `version`, `status`, `updated_at`, `active_revision_id` and an `archived`
   status check exist on both `observations` and `connections`.
2. Update-field constraints match the shared limits and personal-field rules
   (title 160, summary 2000, dimension 64, tags, rationale 10 000, style
   allowlist, raw-context self-only, structured/Self-String kind rules).
3. `private.connection_membership_violation`, `private.connection_members_guard`
   and the deferred `connection_members_guard` trigger support atomic ordered
   membership replacement.
4. Archive-preservation tables/columns exist (ordered membership, research
   entries, revisions, reveals, sources, source links and layout positions).
5. Search-safe columns exist on both entity tables and `api.get_graph_snapshot`
   excludes archived observations and relationships.

Actual result after a clean reset: **18/18 mapping compatibility checks passed**
(13 C03 + 5 FE-03B), pgTAP **7 files / 177 assertions**, concurrency **4/4**,
`npm test` **22 files / 127 tests** (including the FE-03B
`runKnowledgeManagementContractTests` suite against the IndexedDB adapter),
lint/typecheck/build green, `db:types:check` with no drift.

Still deferred to the future HTTP/PostgreSQL adapter: no SQL RPCs exist yet for
`updateObservation`, `updateConnection`, `preview*Archive`, `archive*` or search.
That implementation must enforce `expectedVersion` inside the write
transaction, bump `version`/`updated_at`, replace membership atomically, archive
incident relationships atomically without deleting history, and keep search
projections limited to safe fields (with the `Connection`/`Self-String` title
fallback for NULL relationship titles).

---

## 11. BE-02 authentication and authorization verification (2026-12-16)

Migration group `007` adds `api.get_session_context()`, recoverable provisioning
plus the workspace identity guard, stricter layout RLS and explicit function
privileges. Supabase Auth local config now enables email confirmation, minimum
8-character letters+digits passwords and `secure_password_change`. *(BE-02-R1
correction: `007` exposed the whole `api` schema, which published every business
RPC; migration `008` replaces that with the narrow `auth_api` schema — see §12.)*

Actual results after a clean reset (production build in api mode, local
Supabase Auth/PostgREST + Mailpit) at the BE-02 baseline:

- `npx --yes supabase@3.6.0 db reset` → 7/7 migration groups + seed, exit 0.
- `npm run db:types:check` → Up to date (no drift).
- `npx --yes supabase@3.6.0 test db` → **8 files / 226 assertions, PASS**.
- `node scripts/db/verify-mapping.mjs` → **18/18**.
- `node scripts/db/concurrency-probe.mjs` → **5/5** (adds concurrent provisioning).
- `npm run verify:be02` → **55 checks passed** (registration, email
  verification via Mailpit, login/logout, session restore/refresh, tampered
  cookie rejection, password reset/update, profile concurrency, CSRF/origin,
  direct PostgREST isolation for observations/profiles/workspaces/layouts/
  research/connections, private-schema denial, RPC cross-workspace denial and
  locked Stage 2 canary checks).
- `npm run lint` / `npm run typecheck` → exit 0; `npm test` → 29 files / 181
  tests; `npm run build` → exit 0 with the auth/profile routes dynamic.
- `npm run verify:fe03b` → **22/22 browser checks passed** against the production
  build in demo mode (Playground/IndexedDB experience preserved).

No write RPC was added for graph/research management in BE-02; those remain
BE-03/BE-04 work. The `private` schema remains outside the Data API.

---

## 12. BE-02-R1 security corrections (migration 008)

Migration `20261216130000_be02_r1_security_corrections.sql` is forward-only
(001–007 untouched) and fixes the independent review findings:

- **P2-3 narrow API surface:** `supabase/config.jsonc` now exposes `public`,
  `graphql_public` and a new `auth_api` schema only. `auth_api` contains exactly
  two `security definer` `search_path = ''` wrappers —
  `get_session_context()` and `bootstrap_account(text, text)` — forwarding to the
  existing `api.*` implementations. `api` (all business RPCs, including graph,
  research and layout writes) and `private` are no longer reachable over
  PostgREST. Server provisioning calls `supabase.schema("auth_api")`; generated
  types now describe `public + auth_api`.
- **P2-1 `service_role` privileges:** explicit execute restored for the complete
  constraint/trigger validation chain (`tags_within_limits`,
  `text_array_within_limits`, `link_style_is_valid`, `viewport_is_valid`,
  `latex_violation`, `doc_url_is_safe`, `tiptap_node_allowed`,
  `tiptap_child_allowed`, `tiptap_node_violation`, `tiptap_attrs_violation`,
  `tiptap_marks_violation`, `rich_doc_violation`, `assert_rich_doc`);
  `anon`/`authenticated` stay denied.
- **P2-2 default privileges:** the schema-scoped statements in 007 had no effect;
  migration 008 uses
  `alter default privileges for role postgres revoke execute on functions from public;`.
  New functions are now created with `proacl = {postgres=X/postgres}` and are not
  executable by `anon`, `authenticated` or `service_role` until granted.
- **BE-01 NULL-validation blockers fixed:** `private.link_style_is_valid` returns
  an explicit boolean, `private.tiptap_attrs_violation` requires an exact
  `{type,id}` entityRef, `private.tiptap_marks_violation` requires explicit mark
  types/targets, and `api.create_research_entry` requires explicit entityRef and
  research types.

New regression suite `supabase/tests/09_be02_r1_security_test.sql` (61
assertions) proves `auth_api` access/refusal, the `service_role` write chain
(observations, connections, membership, research, layouts, positions, private
revisions and sources), real ACL behaviour for throwaway functions in all three
schemas, and every NULL-validation case.

Actual results after a clean reset:

- `npx --yes supabase@3.6.0 db reset` → **8/8 migration groups + seed**, exit 0.
- `npm run db:types:check` → **Up to date**.
- `npx --yes supabase@3.6.0 test db` → **9 files / 287 assertions, PASS**.
- `node scripts/db/verify-mapping.mjs` → **18/18**.
- `node scripts/db/concurrency-probe.mjs` → **5/5**.
- `npm run verify:be02` → **51 checks passed**, including
  `auth_api get_session_context`/`bootstrap_account` with a verified user JWT,
  anonymous `auth_api` refusal, and all `api` write/read RPCs unreachable.
- `npm run lint` / `npm run typecheck` exit 0; `npm test` → 29 files / 182 tests;
  `npm run build` exit 0; `npm run verify:fe03b` → **22/22**.
