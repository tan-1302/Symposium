# Symposium development log

Status: Frontend Phase 03B-R1 complete and **backend BE-01 + BE-01-R1 + BE-02 +
BE-02-R1 complete** — the versioned IndexedDB demo includes manual knowledge
management, imperative layout persistence, safe local search and archive/membership
preservation. The local PostgreSQL/Auth foundation now has 8 forward-only
migration groups, a deterministic seed, **287 pgTAP assertions**, 18 mapping
compatibility checks, generated types and a server-side auth/mapping layer
(17 application tables: 8 `public`, 9 `private`; only the narrow `auth_api`
schema is exposed to PostgREST). FE-03B and FE-03B-R1 are merged into `main`
(`ae6ea10`, `ff96686`); BE-00, BE-01, BE-01-R1, BE-02 and BE-02-R1 are recorded
on `backend-dev` (BE-02-R1 is local awaiting independent review; not
pushed/merged). The running frontend still uses the IndexedDB demo adapter: no
production backend, authentication, AI provider or hosted database is wired up.

## Current milestone

FE-03A shared architecture, FE-03B manual knowledge management and FE-03B-R1
content-integrity corrections — **done and verified**. BE-01 (database schema and
migrations), the independent-review corrections **BE-01-R1**, **BE-02
(authentication, workspace isolation and security)** and the review corrections
**BE-02-R1** — **done and verified on `backend-dev`**; BE-02-R1 awaits
independent review before any push/merge. The FE-03A PostgreSQL spike is executed
rather than pending. The frontend-first sequence and contract baseline are
recorded in ADR 0004; ADR 0006 records the BE-02 auth/server-RPC decisions
(amended for the BE-02-R1 `auth_api` surface).

Next slices: FE-04 (Observation and Self-Observation workspaces and the content
system), FE-11 auth interfaces and BE-03 (graph services; not started).

---

## 2026-12-16 — BE-02-R1: security corrections after independent BE-02 review

- **Task:** BE-02-R1. **Branch:** `backend-dev`, new commit on top of the reviewed
  BE-02 commit `004db2c` (history preserved, no amend/reset). **No push, merge or
  deploy; no frontend source changed; BE-03/BE-04 not started.**
- **Migration:** new forward-only
  `supabase/migrations/20261216130000_be02_r1_security_corrections.sql`
  (migrations 001–007 untouched; no table or column added/dropped).
- **P2-1 `service_role` privileges restored:** migration 007's private-function
  revoke also removed `service_role`'s inherited execute, breaking privileged
  table writes that evaluate those helpers in CHECK constraints/triggers.
  Migration 008 grants explicit execute for the full chain (`tags_within_limits`,
  `text_array_within_limits`, `link_style_is_valid`, `viewport_is_valid`,
  `latex_violation`, `doc_url_is_safe`, `tiptap_node_allowed`,
  `tiptap_child_allowed`, `tiptap_node_violation`, `tiptap_attrs_violation`,
  `tiptap_marks_violation`, `rich_doc_violation`, `assert_rich_doc`).
  `anon`/`authenticated` remain denied.
- **P2-2 default privileges fixed:** the schema-scoped
  `ALTER DEFAULT PRIVILEGES IN SCHEMA ...` statements in 007 had no effect here
  (`proacl = NULL`, PUBLIC executable). Migration 008 uses a role-level
  `alter default privileges for role postgres revoke execute on functions from public;`;
  new functions now start with `proacl = {postgres=X/postgres}`. Future
  migrations must grant execution explicitly.
- **P2-3 API surface narrowed:** `supabase/config.jsonc` exposes `public`,
  `graphql_public` and the new `auth_api` schema only. `auth_api` holds exactly
  two `security definer`, `search_path = ''` wrappers over the existing
  implementations (`get_session_context()`, `bootstrap_account(text, text)`).
  `api` (all BE-01/BE-02 business RPCs, including graph/research/layout writes)
  and `private` are no longer reachable over PostgREST. Server provisioning calls
  `supabase.schema("auth_api")`; generated types now describe
  `public + auth_api`.
- **BE-01 NULL-validation blockers fixed (P2):** `private.link_style_is_valid`
  returns an explicit boolean for every input; `private.tiptap_attrs_violation`
  requires an exact `{type,id}` entityRef (missing/null/invalid/extra keys →
  `invalid_entity_ref`); `private.tiptap_marks_violation` requires an explicit
  allowlisted mark type, object-or-absent attrs, safe `href` and explicit
  `_blank`/`_self` target; `api.create_research_entry` requires non-null
  `entityRef.type`/`id` (`SY006`) and research type (`SY005`). Audit of the
  remaining `not in (...)` sites (`create_observation`, `create_connection`,
  `get_layout`, `patch_layout`, `begin_idempotent`, `rich_doc_violation`,
  `tiptap_node_violation`) confirmed each already guards NULL explicitly or only
  compares `jsonb_object_keys` output, so no further change was required.
- **Tests added:** `supabase/tests/09_be02_r1_security_test.sql` (61 assertions)
  covering `auth_api` grants/derivation/anonymous refusal, the `service_role`
  write chain across observations, connections, connection members, research,
  layouts, layout positions, private revisions and sources, real ACL checks for
  throwaway functions in `private`/`auth_api`/`api`, and all NULL-validation
  cases (including research RPC refusals). `scripts/auth/verify-be02.mjs` was
  updated to assert the narrow surface; `scripts/db/verify-mapping.mjs` now also
  asserts `auth_api` is generated and broad `api` RPCs are absent;
  `src/server/auth/provisioning.test.ts` asserts only `auth_api` is called;
  `scripts/db/generate-types.mjs` banner updated.

- **Commands / actual results:** `npx --yes supabase@3.6.0 db reset` → 8/8
  migrations + seed; `npm run db:types:check` → Up to date; `npx --yes
  supabase@3.6.0 test db` → **9 files / 287 assertions, PASS**;
  `node scripts/db/verify-mapping.mjs` → **18/18**;
  `node scripts/db/concurrency-probe.mjs` → **5/5**; `npm run verify:be02` →
  **51 checks**; `npm run verify:fe03b` → **22/22**; `npm run lint` exit 0;
  `npm run typecheck` exit 0; `npm test` → **29 files / 182 tests**;
  `npm run build` exit 0. Additional rolled-back SQL probes confirmed
  `service_role` can write every affected table and that new functions are
  non-executable by `anon`/`authenticated`/`service_role`.
- **Decisions:** keep the existing `api` implementations as the single source of
  logic and expose only thin `auth_api` wrappers (no duplicated business logic,
  no new write RPCs over HTTP); make the default-privilege change at the
  owner-role level because the schema-scoped form is a no-op on this stack.
- **Outstanding risks / limitations:** any new migration must grant execute
  explicitly (future functions are deny-by-default). pgTAP suites assume a fresh
  seed — running `verify:be02` first mutates the seeded profile version and makes
  `01_identity_test.sql` #14 fail until `db reset`. Local stack still binds
  `0.0.0.0` with shared dev keys. FE-11 auth UI/route guards, BE-03 graph
  services and BE-04 research services remain future work; broad write RPCs stay
  unexposed over HTTP.
- **Next task:** independent review of BE-02-R1, then BE-03 after approval.

---

## 2026-12-16 — BE-02: secure authentication, workspace isolation and security

- **Task:** BE-02. **Branch:** `backend-dev`, fast-forwarded to the approved
  `main` baseline `2275213` before implementation. **No push, merge or deploy;
  no frontend source changed; BE-03 not started.** Commit is local pending
  independent review.
- **Dependencies:** `@supabase/supabase-js@2.120.1` and `@supabase/ssr@0.12.7`
  (exact versions; official Supabase Auth/SSR mechanisms; no other auth
  provider/framework).

### Implemented

- **Authentication (email/password only):** registration, email verification
  (confirmation link/PKCE callback and OTP endpoint), resend verification, login,
  local-scope logout, session restoration, forced/automatic session refresh,
  password reset, authenticated password update and verified identity retrieval.
  Passwords live only in Supabase Auth; no OAuth/MFA/social login.
- **SSR session layer:** per-request `createServerClient` with PKCE; `HttpOnly`,
  `SameSite=Lax`, `Path=/` cookies; `Secure` only for production deployments;
  identity always verified with `auth.getUser()`; typed 401 on
  missing/tampered sessions; no tokens in response bodies or logs;
  `private, no-store` responses.
- **CSRF/origin & redirects:** exact `Origin` enforcement on all cookie-auth
  mutations; same-origin browser flows work; missing/cross-site origins 403;
  safe site-relative `next` handling rejecting external/protocol-relative/
  backslash/control-character redirects; `APP_ORIGIN` required in production api.
- **Profile & workspace provisioning:** additive identity schemas (existing
  `AppSession` unchanged); `api.get_session_context()`; idempotent
  `ensureAccountProvisioned` after verification/session restore/login;
  migration 007 hardens `private.provision_account` to skip an existing profile
  and repair a missing owner membership; concurrent provisioning verified;
  deterministic UUID-derived username fallback on metadata collision.
- **Authorization layer:** `AuthService.requireSessionContext`,
  `createAuthorizedContext`, role permissions, `resolveAuthorizedWorkspace`,
  `requireEntityAccess` helpers; client-supplied user/workspace ids are never
  trusted; profile API enforces `expectedVersion`, reject extra `userId` and
  returns typed conflict/not_found.
- **Migration 007 (`20261216120000_be02_authentication_and_authorization.sql`):**
  recoverable provisioning, `api.get_session_context`, layout RLS membership
  strengthening, workspace identity immutability trigger, revoke default PUBLIC
  execute on private functions + preserve narrow `is_workspace_member` grant,
  lock future `private`/`api` function defaults.
- **Supabase config:** `api` schema exposed for narrow RPCs with user JWT;
  generated types now include public + api RPC signatures; email confirmations
  enabled; min password 8 `letters_digits`;
  `secure_password_change` enabled; local redirect allowlist and local email
  rate limit raised for deterministic tests; `seed.sql` supplies GoTrue token
  columns so seeded auth users can sign in.
- **Stage 2 security:** existing locked projection/reveal gates preserved and
  tested with canary assertions under authenticated direct RPC access; private
  tables remain unexposed and ungranted for browser roles.
- **Docs/handoff:** ADR 0006, `docs/BE-02-AUTHENTICATION.md`,
  `docs/BE-02-HANDOFF.md`, updated BE-01 schema/compatibility docs, README,
  supabase README, `.env.example` placeholders, `DEVELOPMENT_LOG.md`.

### Commands and actual results

| Command | Result |
| --- | --- |
| `npx --yes supabase@3.6.0 start` / `db reset` | stack ready; **7/7 migrations + seed**, exit 0 |
| `npm run db:types:check` | exit 0 — Up to date (no drift) |
| `npx --yes supabase@3.6.0 test db` | **8 files / 226 assertions, PASS** |
| `node scripts/db/verify-mapping.mjs` | **18/18** |
| `node scripts/db/concurrency-probe.mjs` | **5/5** (incl. concurrent provisioning) |
| `npm run verify:be02` (production server in api mode, Supabase Auth/PostgREST + Mailpit) | **55/55 checks passed** |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | **29 files / 181 tests passed** |
| `npm run build` | exit 0 — auth/profile routes dynamic, existing static routes unchanged |
| `npm run verify:fe03b` | **22/22 browser checks passed** (demo/IndexedDB Playground preserved) |

### Decisions recorded

- ADR 0006: Supabase Auth/SSR is the sole auth mechanism; `api` is exposed for
  narrow security-definer RPCs with the verified user JWT (never the service
  role for normal auth); `private` remains unexposed; cookies are HttpOnly/
  SameSite=Lax/Secure-in-production; CSRF Origin checks and safe relative
  redirects; recoverable database provisioning; demo mode never composes real
  auth and API mode fails closed.
- Local Auth policy is stricter for development tests (confirmations enabled,
  8-char letters+digits, `secure_password_change`, raised local email rate
  limit for deterministic Mailpit tests); production keeps stricter limits and
  requires `APP_ORIGIN`.
- Seeded synthetic auth users include GoTrue's required empty token columns so
  real local Supabase Auth sign-in works for isolation tests.

### Files changed

```text
package.json / package-lock.json                      @supabase/ssr, @supabase/supabase-js; verify:be02
supabase/config.jsonc                                 api schema exposure; email/password/rate-limit auth policy
supabase/seed.sql                                     GoTrue token columns for synthetic seed users
supabase/migrations/20261216120000_be02_authentication_and_authorization.sql NEW
supabase/tests/08_auth_security_test.sql              NEW (49 assertions)
scripts/db/concurrency-probe.mjs                      concurrent provisioning scenario
scripts/auth/verify-be02.mjs                          NEW authenticated acceptance (55 checks)
src/domain/identity.ts + identity.test.ts             additive auth/profile/session schemas
src/server/config.ts + config.test.ts                 fail-closed Supabase Auth config
src/server/auth/*                                     server client, service, provisioning, authorization,
                                                      redirect, errors, route-support + unit tests
src/server/http/{csrf,responses}.ts + responses.test.ts envelope/CSRF/body helpers
src/app/api/v1/auth/{register,login,logout,session,refresh,verify-email,resend-verification,password-reset,password-update,callback}/route.ts NEW
src/app/api/v1/profile/route.ts                       NEW
docs/adr/0006-supabase-auth-ssr-and-authorization.md  NEW
docs/BE-02-AUTHENTICATION.md, docs/BE-02-HANDOFF.md   NEW
docs/BE-01-DATABASE_SCHEMA.md, docs/BE-01-POSTGRES-COMPATIBILITY.md,
docs/SYMPOSIUM_DATABASE_GUIDE.md, README.md, supabase/README.md, .env.example updated
docs/DEVELOPMENT_LOG.md                               this entry
```

### Outstanding risks and limitations

- FE-11 auth pages/proxy are not implemented; the demo frontend is untouched and
  still uses IndexedDB. No graph/research HTTP endpoints or management RPCs.
- OTP `verify-email` success path depends on email template including a code;
  local default template uses the tested confirmation link/PKCE flow.
- Session expiry is delegated to Supabase `getUser`/refresh (tampered/expired
  rejection + forced refresh tested); no wall-clock 1-hour wait in CI.
- Supabase Auth rate limits are the primary throttle (local email limit raised
  for tests); no custom limiter/CAPTCHA.
- Pre-existing BE-01-R1 NULL validation findings (`link_style_is_valid`,
  `tiptap_attrs_violation` entityRef) remain a follow-up migration before HTTP
  write exposure.
- Local stack binds `0.0.0.0` with shared development keys; no hosted project,
  production email/provider infrastructure, export/deletion or admin roles.

### Next task

Independent review/approval of the local BE-02 commit. **Do not push or merge
and do not begin BE-03** until owner approval; FE-11 can consume
`docs/BE-02-HANDOFF.md` after approval.

---

## 2026-12-16 — BE-01 × FE-03B synchronization and compatibility verification

- **Task:** synchronize `backend-dev` with `main` containing FE-03B and
  FE-03B-R1; verify compatibility with the new `GraphManagementRepository`
  contracts documented in `docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md`.
  **Branch:** `backend-dev`.
- **Sync:** fetched `origin`; merged `origin/main` (`ae6ea10`, FE-03B-R1
  `ff96686`) into `backend-dev` at merge commit `9a25bf3` with **no
  force-push**. Conflicts resolved in `README.md`, `package.json` (kept both
  `verify:fe03b` and the `db:*` scripts) and `docs/DEVELOPMENT_LOG.md` (kept
  the FE-03B, FE-03B-R1, BE-01 and BE-01-R1 entries with a combined status
  header). All frontend and backend work preserved.
- **Compatibility verification:** FE-03B adds `updateObservation`,
  `updateConnection`, `preview*Archive`, `archive*` and `search` to
  `GraphManagementRepository` without renaming C03 DTO fields or changing
  `src/domain/database-mapping.ts`. Checked against the physical schema:
  - `version`, `status`, `updated_at`, `active_revision_id` and `archived`
    status exist on both entity tables;
  - update-field constraints match the shared limits/personal rules (title 160,
    summary 2000, dimension 64, tags, rationale 10 000, style allowlist,
    raw-context self-only, kind rules);
  - the ordered membership PK and deferred cardinality guard support atomic
    replacement;
  - archive-preservation tables/columns (members, research, revisions, reveals,
    sources, source links, layout positions) exist and the graph snapshot
    excludes archived rows;
  - search-safe columns exist and personal/Stage 2 data stays separate.
  **No migration, table, column, constraint or shared contract change was
  needed.** Five automated FE-03B compatibility checks were added to
  `scripts/db/verify-mapping.mjs` (13 C03 + 5 FE-03B = **18 checks**).
- **Deferred backend gaps:** no SQL RPCs exist yet for `update*`,
  `preview*Archive`, `archive*` or search. A future BE-03 migration must enforce
  `expectedVersion` + `version`/`updated_at` increments, atomic membership
  replacement, atomic incident-relationship archival without deleting history,
  and safe search projections (relationship title fallback; exclude
  `raw_context`, `rationale`, revisions/sources and Stage 2). The FE-03B
  `runKnowledgeManagementContractTests` suite currently runs against the
  IndexedDB adapter.

### Commands and actual results

| Command | Result |
| --- | --- |
| `npx --yes supabase@3.6.0 db reset` | exit 0 — **6/6 migrations + seed** from an empty DB |
| `npm run db:types:check` | exit 0 — **Up to date** (no drift) |
| `npx --yes supabase@3.6.0 test db` | **7 files / 177 assertions, all successful** |
| `node scripts/db/verify-mapping.mjs` | **18/18** mapping + FE-03B compatibility checks |
| `node scripts/db/concurrency-probe.mjs` | **4/4** two-session scenarios |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 — **22 files / 127 tests** (includes FE-03B management contract suite) |
| `npm run build` | exit 0 — Next.js 16.5.1 production build, 8 static routes |

### Files changed in the integration commit

`scripts/db/verify-mapping.mjs` (5 FE-03B schema-compatibility checks);
`docs/BE-01-DATABASE-SCHEMA.md` (§10 compatibility matrix, §11 deferred);
`docs/BE-01-POSTGRES-COMPATIBILITY.md` (§10 compatibility results);
`docs/SYMPOSIUM_DATABASE_GUIDE.md`, `README.md`, `supabase/README.md`
(status/count wording); `docs/DEVELOPMENT_LOG.md` (this entry). The merge
brought every FE-03B/FE-03B-R1 frontend file unchanged; no backend migration,
SQL contract or frontend source was modified.

### Remaining limitations

- Management RPCs/HTTP adapter for FE-03B remain BE-03/BE-04 work; API mode
  still fails closed and no write RPC is exposed over HTTP.
- The pre-existing BE-01 NULL-validation gaps from the R1 review
  (`private.link_style_is_valid`, `tiptap_attrs_violation` entityRef checks)
  remain tracked for a follow-up migration before write RPC exposure; they are
  not introduced by this synchronization.
- Archive policy is now exercised by FE-03B in the demo adapter; backend
  archive semantics must match it in the future RPC.
- Previously recorded limitations remain: how the server calls `api.*` (BE-02
  decision), purge/export ordering, transport-level Stage 2 tests, local stack
  binding/keys.

### Next task

Push `backend-dev`, merge the approved BE-01 implementation into `main`, verify
GitHub CI, and **do not begin BE-02** until owner instruction.

---

## 2026-12-16 — BE-01-R1: independent review corrections

- **Task:** BE-01-R1. **Branch:** `backend-dev`. No push, merge or deploy.
- **Review basis:** independent Codex review of `902e272` — verdict **ACCEPTED
  WITH CONDITIONS**, findings **F1–F5**, plus a reported application table count
  of 19 that was wrong. All findings and the count are addressed below.
- **Approach:** one forward-only migration
  `20261215120500_be01_006_review_corrections.sql`. Migration groups 001–005 are
  preserved unchanged; no table was dropped, recreated or added; no shared
  contract or frontend source was modified.

### Findings corrected

1. **F1 — missing/null `kind` coerced.** `api.create_observation` and
   `api.create_connection` used `v_kind not in (...)`, which is `NULL` (not true)
   for a missing or JSON `null` `kind`, so the `else` branch silently created a
   Self-Observation or Self-String. Both now test `v_kind is null or v_kind not
   in (...)` and raise `SY005` (`invalid_kind`). Regression: four assertions in
   `02_graph_test.sql` (missing and null `kind` on both RPCs).
2. **F2 — SQL text-node limit out of sync.** `private.tiptap_node_violation`
   capped text nodes at 8 000 while the shared contract uses
   `LIMITS.blockText = 20 000`. Raised to 20 000. Regression:
   `06_content_test.sql` asserts 20 000 accepted, 20 001 rejected
   (`text_too_long`), and a 9 000-character text node accepted end-to-end
   through `api.create_research_entry`.
3. **F3 — null text and empty entity-reference labels accepted.** The guard
   accepted `"text": null` on non-text nodes and `entityReference.attrs.label = ""`.
   Non-text `text` must now be absent or `""` (JSON `null` and non-empty rejected);
   a present `label` must be 1–160 characters. Regression: `06_content_test.sql`
   covers JSON null text on text/non-text nodes, empty/null/valid labels.
4. **F4 — `private.idempotency_records` lacked RLS.** Enabled RLS with **no
   policy** (deny by default), revoked all privileges from `anon` and
   `authenticated`, and granted `select, insert, update, delete` to
   `service_role` — matching every other private table. Existing browser
   restrictions are unchanged (there were no browser grants). Regression:
   `04_idempotency_test.sql` asserts `relrowsecurity = true`, no browser `SELECT`
   privilege, and `service_role` `SELECT`.
5. **F5 — test-extension artifacts in generated types.** The committed
   `types.generated.ts` contained `dblink` functions/composite types because it
   was generated after test/probe extensions were installed. Regenerated from a
   clean `db reset`; the artifact now contains no `dblink`/`pgtap` entries and
   `db:types:check` confirms zero drift. `generate-types.mjs` now (a) refuses to
   run while `pgtap` or `dblink` is installed in `public`, and (b) supports
   `--check` (`npm run db:types:check`) to fail on drift. `verify-mapping.mjs`
   adds a guard that the committed artifact has no test-extension artifacts
   (mapping checks 12 → 13).
6. **Table count corrected — 19 → 17.** `pg_tables` after `db reset`:
   **8 `public`** (profiles, workspaces, observations, connections,
   connection_members, research_entries, graph_layouts, graph_layout_positions)
   + **9 `private`** (workspace_members, observation_revisions,
   connection_revisions, observation_reveals, connection_reveals, sources,
   observation_sources, connection_sources, idempotency_records). Migration 006
   adds no table.

### Commands and actual results

| Command | Result |
| --- | --- |
| `npx --yes supabase@3.6.0 db reset` | exit 0 — **6/6 migrations + seed** from an empty DB |
| `npm run db:types` (clean schema) | regenerated; diff vs prior commit removes only `dblink` artifacts |
| `npm run db:types:check` | exit 0 — **Up to date** (no drift) |
| `npx --yes supabase@3.6.0 test db` | **7 files / 177 assertions, all successful** |
| `node scripts/db/verify-mapping.mjs` | **13/13** mapping, DTO-key, canary and type-artifact checks |
| `node scripts/db/concurrency-probe.mjs` | **4/4** two-session scenarios |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 — **16 files / 87 tests** |
| `npm run build` | exit 0 — same 8 static routes; no frontend change |
| `pg_tables` count query | `public` 8, `private` 9 → **17** |

Per-file pgTAP counts: 01 identity 19, 02 graph 26 (+4 F1), 03 research 29,
04 idempotency 27 (+3 F4), 05 RLS 28, 06 content 30 (+9 F2/F3), 07 layout 18.

### Decisions recorded

1. Corrections ship as one forward-only migration (006); 001–005 are untouched so
   historical migrations and deployed-order assumptions stay valid.
2. The SQL guard intentionally mirrors the shared Zod schema on the reviewed
   boundaries; it remains stricter than the generic Zod node shape for non-empty
   `text` on non-text nodes (pre-existing BE-01 behaviour, preserved).
3. Idempotency ledger RLS uses **no policy** rather than a permissive policy: the
   table is reachable only through security-definer RPCs and privileged server
   roles, so a future accidental grant still cannot expose rows.
4. Generated types are a clean-schema artifact: generation fails fast when test
   extensions are present, and a drift check is available for CI/local use. Run
   `db:reset` before `db:types`/`db:types:check`.
5. No write RPC was exposed through HTTP; `api` remains outside `api.schemas` and
   is not reachable over the Data API.

### Outstanding risks and remaining limitations

- The SQL document guard and `src/domain/content.ts` are two implementations by
  design; boundary tests reduce drift risk but any future shared-schema change
  must update both.
- `db:types:check` requires a clean database (no `pgtap`/`dblink` in `public`);
  running it after `db:test` intentionally fails until the next `db:reset`.
- RLS for `private.idempotency_records` is proven for restricted roles; the local
  `postgres` role bypasses RLS, so tests inspect `relrowsecurity` and grants
  directly.
- Previously recorded open items still stand: archive policy (D03 vs Master
  Plan §5.2), BE-02 decision on how the server calls `api.*`, purge/export
  ordering, transport-level Stage 2 leakage tests, local stack binding/keys.
- No hosted project, production data, provider call or frontend wiring.

### Files changed

```text
supabase/migrations/20261215120500_be01_006_review_corrections.sql  NEW
supabase/tests/02_graph_test.sql                                    F1 regression (plan 22 -> 26)
supabase/tests/04_idempotency_test.sql                              F4 regression (plan 24 -> 27)
supabase/tests/06_content_test.sql                                  F2/F3 regression (plan 21 -> 30)
scripts/db/generate-types.mjs                                       F5 guard + --check drift mode
scripts/db/verify-mapping.mjs                                       13th check: clean generated types
src/server/database/types.generated.ts                              regenerated (dblink artifacts removed)
package.json                                                        scripts only: db:types:check
docs/BE-01-DATABASE_SCHEMA.md                                       corrections, 17-table count, limits
docs/BE-01-POSTGRES-COMPATIBILITY.md                                totals, 6 migrations, R1 section
docs/SYMPOSIUM_DATABASE_GUIDE.md                                    implementation status note
docs/FE-03A_POSTGRES_SPIKE.md                                       six migration groups
supabase/README.md, README.md                                       counts + db:types:check
docs/DEVELOPMENT_LOG.md                                             this entry + status refresh
```

### Boundaries respected

No change to migrations 001–005, shared contracts (`src/domain/*`), frontend
source, dependencies or lockfile. No write RPC exposed through HTTP. No
production/hosted database, no provider call, no push/merge/deploy, no BE-03
start.

### Next task

**Stop after BE-01-R1.** Owner review/approval of the correction commit is
required before BE-02 (Auth SSR/bootstrap wiring) or any push/merge.

---

## 2026-12-15 — FE-03B-R1: content integrity and regression corrections

- **Task:** FE-03B-R1. **Branch:** `frontend-dev` from FE-03B (`ebe9721`).
  Not pushed, merged or deployed.
- **Scope:** resolve the four Codex findings plus the build-root warning without
  rewriting FE-03B or changing the browser DTO contract.

### Finding 1 — Self-Observation content preservation (high)

- `valuesFromObservation` no longer converts `rawContext` to collapsed plain text
  for edits. It keeps the canonical `RichDoc`, exposes exact text only when the
  document is losslessly plain-text representable, and marks whether the user
  actually changed it (`rawEditable`, `rawDirty`).
- Metadata-only edits omit `rawContext` from the PATCH input entirely, so the
  repository preserves line breaks, consecutive spaces, marks, math nodes and
  document structure byte-for-byte.
- Structured documents that the FE-03B textarea cannot reproduce are read-only in
  the quick editor; a forced raw replacement is rejected with a typed field
  error rather than destroying content. Full rich editing remains FE-04.
- Explicit plain-text edits use `richDocFromPlainText` on the exact textarea
  value (no trim/collapse) and remain intentionally destructive only when the
  user actually types.
- Conflict recovery keeps the draft `rawContext`/`rawDirty`; “discard” adopts the
  latest canonical document; cancel and failed saves never write.
- New helpers `exactPlainTextFromRichDoc` and `isPlainTextRichDoc` in
  `src/domain/content.ts`.

### Finding 2 — Self-String style synchronization (medium)

- React Flow synchronization now uses `flowElementsSignature` (nodes: id, type,
  position, aria label and full safe node data; edges: id, type, endpoints,
  handles, label, alias, relationship kind, curved flag and full style).
- `SelfStringEdge` actually renders the approved monochrome style: tone maps to
  hairline/strong/foreground, weight 1–4 drives stroke width, dash controls
  `stroke-dasharray`, and selection keeps the existing emphasis.
- Style-only edits replace edge props without remounting the canvas, preserve
  edge identity/selection, and keep node positions and viewport unchanged.

### Finding 3 — historical-preservation contract tests (medium)

- Added `researched-history-fixture.ts` with deterministic researched entities:
  active + historical revisions, immutable member snapshots, Stage 1/Stage 2
  content, personal research, per-revision reveals, and pre/post-reveal source
  links. `RevisionRecord.memberSnapshot?` records the D04 snapshot without a
  storage migration.
- Extended the shared management harness with adapter-owned
  `seedResearchedRelationship`, `seedResearchedObservation` and `inspectHistory`
  hooks so the same assertions can run against HTTP/PostgreSQL later.
- New tests prove membership edits clear `activeRevisionId`, return `draft`, keep
  immutable revisions/member snapshots/research/reveals/source links, do not
  transfer reveal authorization, and never expose the locked Stage 2 canary.
- New archive test proves atomic incident archival, archived relationship
  membership, and preservation of revisions, research, reveals, source links and
  layout positions.

### Finding 4 — failed layout-write recovery (low)

- Added `LayoutWriteQueue` with merged pending writes, retryable failure
  retention, explicit-only retry, newest-pending precedence, conflict discard and
  stale-version retry refusal.
- `useLayoutPersistence` keeps the failed write, shows a typed failure banner,
  and exposes “Retry save”. No automatic retries. Queues are scoped by
  workspace/actor/view; the surface remounts on session switch.
- Demo runtime/controls gained a one-shot “Simulate layout write failure” fault
  so the recovery path is browser-verifiable.

### Finding 5 — build root warning

- Parent `GenHacks/package-lock.json` caused Next.js to infer a workspace root
  outside the Git repository. `next.config.ts` now pins
  `turbopack.root`/`outputFileTracingRoot` to the application root. The production
  build no longer emits the warning.

### Regression tests added

- `content-plain-doc.test.ts`: exact multiline/space round-trip, empty document,
  block math, inline math, multiple paragraphs and marked text are not plain
  editable.
- `entity-form-models.test.ts`: title-only, summary-only, tags/dimension-only,
  multiline, repeated spaces, block LaTeX, explicit edits, destructive structured
  edits rejected, and conflict-baseline adoption retaining the draft document.
- `flow-sync.test.ts`: tone, weight, dash, combined style, node metadata and
  handle/position signatures.
- `layout-write-queue.test.ts`: retryable retention, explicit retry, newer
  pending precedence, stale retry refusal, conflict discard, multi-failure merge,
  scope isolation.
- `mock-management.contract.test.ts` / shared harness: researched membership and
  archival preservation, reveal authorization isolation, locked Stage 2
  non-exposure, historical layout retention.

### Actual verification (Windows, Node 26.15.0)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit/contract | `npm test` | exit **0** — **19 files / 107 tests** |
| Build | `npm run build` | exit **0**, no parent-lockfile warning, 9 static routes |
| Browser | `npm run verify:fe03b` against production build on :3100 | exit **0** — **22 checks** |

New browser checks beyond the FE-03B 16: metadata-only Self-Observation edit
preserves multiline/consecutive-space content and reload; explicit plain edit
preserves exact text; structured RichDoc stays read-only and unchanged; Self-String
tone/weight/dash refresh immediately and after reload; failed layout write offers
explicit retry and persists; cross-tab stale save shows conflict, retains the draft
and recovers via “Keep my edits”.

### Limitations and deferred access

- FE-03B still does not implement the TipTap editor. Existing rich Self-Observation
  documents are preserved read-only; structured editing is FE-04.
- Historical revision/source *viewing* after membership invalidation remains
  FE-04/FE-05/FE-06 work. FE-03B-R1 proves storage preservation, reveal isolation
  and safe `listRevisions` metadata only.
- The canvas layout queue and inspector nudge remain separate writers; both are
  version-checked and can surface a typed conflict rather than overwrite.
- Version conflicts intentionally discard the failed layout patch; only retryable
  transport failures offer “Retry save”, and stale-version retry is refused.

### Known low-severity issues (accepted at `f10e14e`, deferred)

- **Inspector nudge bypasses the layout retry queue.** The position pad calls
  `patchLayout` directly, so a transient failure there surfaces a typed error and
  refetch but is not retained for “Retry save”. Canvas drag/viewport writes use
  `LayoutWriteQueue`. Impact is low: local optimistic state is refreshed from the
  committed layout, no data is lost, and the user can nudge again. A simultaneous
  canvas/nudge write can produce a typed conflict; neither path overwrites newer
  data. Future correction: route nudge through the same scoped writer.
- **Intermittent browser-test timeout in the Self-String style check.**
  `verify:fe03b` waits for the edited edge to render with new tone/weight/dash.
  Because React Flow uses `onlyRenderVisibleElements` and the query refetch is
  asynchronous, the edited edge can temporarily be culled or remounted under load.
  The script now fits the graph and uses a predicate wait, but an occasional 30 s
  `waitForFunction` timeout remains possible on a slow machine. A rerun succeeds;
  no application defect has been reproduced outside this timing window. Future
  correction: assert through a deterministic selected-edge handle rather than
  viewport-dependent DOM.

### Shared contract changes

- No browser DTO, route, port method, UUID, idempotency or PostgreSQL mapping
  changed. `GraphManagementRepository` is untouched.
- Test harness only: the FE-03B management environment now requires adapter-owned
  `seedResearchedRelationship`, `seedResearchedObservation` and `inspectHistory`.
- Adapter-internal `RevisionRecord.memberSnapshot?` mirrors D04 for fixture
  preservation; no IndexedDB version or migration change.

### Next task

FE-04 — Observation and Self-Observation workspaces and the content system. Do not
start automatically.

---

## 2026-12-15 — FE-03B: knowledge entity management and graph persistence


- **Task:** FE-03B. **Branch:** `frontend-dev` from the accepted FE-03A/BE-00
  baseline. Not pushed, merged or deployed; owner approval required.
- **Objective:** complete the manual knowledge milestone — four entity kinds,
  expected-version editing, archive policy, safe local search, per-view layout
  persistence — without breaking FE-02/FE-03A or BE-01 assumptions.

### Implemented features

- **Unified creation drawer** from the Playground toolbar (desktop and mobile)
  for Observation, Self-Observation, Connection and Self-String. Required title
  for formal entities, deterministic Self-Observation title fallback, optional
  safe summary, open dimension, normalized tags, ordered member picker, pair-first
  relationship flow, multi-member support to the shared limit, parallel-edge
  warning, and monochrome Self-String tone/weight/dash.
- **Editing** through the inspector with shared Zod validation, save/cancel,
  loading states, unsaved-change guard, typed errors, expected-version checks,
  conflict banner (“keep my edits” / “discard”), and drafts preserved after any
  failed save. Membership edits clear the active research pointer and return the
  relationship to draft without touching historical research/revisions.
- **Archival** preview with incident-relationship list and retained-record counts,
  explicit two-step confirmation, version checks, atomic archive of an
  Observation plus all incident relationships, selection cleanup and reactive
  graph refresh. Nothing is permanently deleted.
- **Search** in the toolbar over titles, safe summaries, dimensions, tags and
  kinds with debounced local queries, keyboard navigation, focus-in-Playground,
  and hard exclusion of raw personal context, revisions, sources and Stage 2.
- **Graph persistence:** drag-stop position writes, debounced viewport writes,
  independent layouts per workspace/user/view, layout versioning without canvas
  remount, viewport restore on reload, keyboard nudge pad, accurate relationship
  counts, empty-graph create affordance, explicit demo reset, and no auto-reseed
  of an intentionally empty workspace.
- **AI restriction:** no Groq/Exa/generation; the only Generate control is
  disabled and labelled FE-06. Self entities save immediately without AI.

### Architecture and contract changes

- `GraphRepository` remains unchanged. New additive
  `GraphManagementRepository extends GraphRepository` owns update, archive
  preview/archive and search; `KnowledgePorts.graph` and
  `KnowledgeServiceApi` consume it. No UI component touches IndexedDB.
- New pure domain schemas: update inputs, archive preview/result, search query and
  safe result. No existing C03/C04 field, enum or table mapping changed.
- `features/knowledge/` owns the drawer, forms, validation models, queries,
  mutations, archive panel, inspector actions/nudge and transient Zustand editor
  intent. TanStack Query remains the server-style state layer; Zustand only holds
  transient intent/focus and graph selection.
- `useLayoutPersistence` serialises batched layout patches per view and writes the
  committed layout into the query cache (snapshot + projection) so a save cannot
  be undone by a stale projection. `PlaygroundSurface` merges by ID/signature and
  preserves selection instead of remounting on layout version changes.
- Behavior change (authorised by FE-03B): the Playground now loads the layout of
  the active shell view (`canvas`/`focus`/`cluster`/`sphere`) while projections
  remain FE-07 work; view switching therefore restores separate layouts.

### Shared contract additions

Documented in `docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md`: operation names map to
C05 `observations/connections.update`, `previewDelete`, `archive` and local
search; the new harness `runKnowledgeManagementContractTests` is separate from
`runRepositoryContractTests` so FE-03A adapter factories still compile.

### Files changed

```text
src/domain/graph.ts                                  update/archive/search schemas
src/application/ports/graph-repository.ts            GraphManagementRepository
src/application/services/knowledge-service.ts        management + layout methods
src/adapters/mock/indexeddb/mock-graph-repository.ts edit/archive/search
src/adapters/mock/indexeddb/mock-management.contract.test.ts NEW
src/tests/contracts/knowledge-management-contract.ts NEW shared suite
src/components/ui/textarea.tsx                       NEW primitive
src/features/knowledge/**                            NEW drawer, forms, queries,
                                                     mutations, archive, actions
src/features/playground/components/playground-canvas.tsx    layout persistence,
                                                     focus, selection, empty state
src/features/playground/queries/use-playground-graph.ts     per-view query key
src/features/playground/queries/use-layout-persistence.ts   NEW serial queue
src/features/shell/components/app-toolbar.tsx        functional Create action
src/features/shell/components/app-shell.tsx          mounts the editor drawer
src/features/shell/components/command-search.tsx     safe local search
src/features/shell/components/inspector-content.tsx  edit/archive/nudge
src/features/demo/components/demo-data-controls.tsx  reset clears all scopes
package.json                                         verify:fe03b script
scripts/verify-fe03b.mjs                             NEW Playwright acceptance
docs/DEVELOPMENT_LOG.md, README.md                   milestone documentation
docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md             NEW contract note
docs/FE-03A_REPOSITORY_CONTRACT_TESTS.md             pointer to the new suite
```

No dependency or lockfile changed. No schema migration was needed (no new store).

### Actual verification (Windows, Node 26.15.0)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit/contract | `npm test` | exit **0** — **16 files / 87 tests** (67 FE-03A + 20 FE-03B) |
| Build | `npm run build` | exit **0** — 9 static routes |
| Browser | `npm run build`, `npm run start -- -p 3100`, `npm run verify:fe03b` | exit **0** — **16 checks** in installed Chrome, 1440×900 then 390×844 |

Browser checks executed by `scripts/verify-fe03b.mjs`:

1. 14 nodes / 13 relationships load from IndexedDB;
2. Observation create writes immediately, selects the node and updates counts;
3. Self-Observation raw-only capture derives a deterministic title (no provider);
4. Connection create with ordered multi-member selection;
5. Self-String with exactly two endpoints and monochrome style;
6. selection-seeded connection includes the graph-selected observation;
7. parallel relationship warning appears and does not block creation;
8. expected-version edit persists and the inspector updates;
9. keyboard nudge persists across reload;
10. archive preview lists the incident relationship; confirmation archives both;
11. search never returns raw personal content or archived relationships;
12. second demo workspace stays empty across reload;
13. switching back restores the first workspace graph;
14. pointer drag position persists through save and reload;
15. debounced viewport pan is restored after reload;
16. 390px responsive toolbar opens the creation drawer without horizontal overflow.

### Decisions, limitations and outstanding risks

- **Layout writes:** the canvas uses a serial, merged layout queue; the inspector
  nudge writes directly. Both are version-checked, but a simultaneous drag/nudge
  can surface a typed `conflict` and refetch rather than overwrite. Documented as
  a known limitation.
- **Viewport heuristic:** a saved viewport is restored when it differs from
  `{0,0,1}`; a fresh/default layout uses `fitView`. Focus-from-search zoom is not
  persisted as the workspace viewport.
- **Archive visibility:** archived entities disappear from graph and search;
  historical membership, research, revisions, source links and layout positions
  remain stored and are counted in the preview. There is no restore UI yet.
- **Parallel relationships:** allowed; the UI only warns about identical
  membership. Duplicate members and self-loops remain validation errors.
- Membership edits intentionally clear `activeRevisionId` and set `draft`.
- Search is local/lexical over the safe graph projection, not a backend index.
- Dark mode remains default; light tokens exist but appearance settings stay
  FE-10. No shell redesign.
- The FE-03A PostgreSQL spike remains a blocker for FE-12 acceptance; FE-03B did
  not require or execute it.

### Information required by System 2 (BE-01)

- Implement the additive `GraphManagementRepository` methods with the C05 paths in
  `docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md`. DTO names, idempotency scope and
  routes are unchanged.
- `update*` and `archive*` must compare `expectedVersion` in the same transaction
  as every write; stale versions are typed `conflict`.
- Observation archival must archive all incident relationships atomically while
  retaining ordered membership, research, revisions, source links and layout
  rows. Relationship archival must leave endpoints active.
- Membership replacement must validate distinct IDs, Self-String cardinality,
  workspace membership and parent version atomically.
- A future backend search endpoint must preserve the FE-03B exclusion of raw
  context, rationale, revisions, sources and Stage 2 content.
- Run `runKnowledgeManagementContractTests` from
  `src/tests/contracts/knowledge-management-contract.ts` against the HTTP adapter
  in addition to SQL/RLS/pgTAP suites. The FE-03A harness signature is unchanged.
- No shared contract field, enum or table mapping was renamed; BE-01 can proceed
  on the same baseline.

### Next task

FE-04 — Observation and Self-Observation workspaces and the content system. Do not
start automatically.

---

## 2026-12-15 — BE-01: PostgreSQL schema and contract compatibility foundation

- **Task:** BE-01. **Branch:** `backend-dev`. No push, merge or deploy.
- **Environment re-verified:** Docker Desktop 4.102.0 / engine 29.10.1
  (`linux/amd64`), Supabase CLI `npx supabase@3.6.0`, local PostgreSQL **17.12**,
  pgTAP 1.3.3. Repository confirmed as `https://github.com/tan-1302/Symposium.git`
  on `backend-dev` at the FE-03A-synchronised baseline. The BE-00 disposable
  project was left untouched; BE-01 created its **own** local project
  (`supabase/`, `project_id = symposium`).

### What was implemented

| Group | Contents |
| --- | --- |
| 001 identity | `public.profiles`, `public.workspaces` (unique owner = one workspace per account), `private.workspace_members` (one owner per workspace), `private.is_workspace_member`, `private.provision_account`, `api.bootstrap_account` |
| 002 graph | `public.observations`, `public.connections`, `public.connection_members`, composite tenant FKs, deferred membership/cardinality guard, shared validators, C08 personal-document guard |
| 003 research | private `observation_revisions`, `connection_revisions`, `observation_reveals`, `connection_reveals`, `sources`, `observation_sources`, `connection_sources`; `public.research_entries`; active-revision pointer FKs; `api.get_learning`, `api.reveal_learning` |
| 004 idempotency | `private.idempotency_records`, `begin_idempotent`, retention purge, `api.create_observation`, `api.create_connection`, `api.create_research_entry`, `api.update_research_entry`, `api.delete_research_entry` |
| 005 layout | `public.graph_layouts`, `public.graph_layout_positions`, `api.get_layout`, `api.patch_layout`, `api.get_graph_snapshot` |

Also: `supabase/seed.sql` (two isolated users, all four entity kinds, a
three-member Connection, locked + revealed revisions, LaTeX documents, layouts),
7 pgTAP suites, `scripts/db/*` runners, `src/server/{config, database/{errors,
mappers, types.generated}}`, and the documentation set listed below.

### Commands and actual results

| Command | Result |
| --- | --- |
| `npx supabase@3.6.0 start` | stack ready; PostgreSQL 17.12 on 127.0.0.1:54322 |
| `npx supabase@3.6.0 db reset` | exit 0 — 5/5 migrations + seed from an empty DB, repeated after each edit |
| `npx supabase@3.6.0 test db` | **7 files / 161 assertions, all successful** |
| `node scripts/db/verify-mapping.mjs` | **12/12** mapping, DTO-key and canary checks |
| `node scripts/db/concurrency-probe.mjs` | **4/4** two-session scenarios (idempotent create, member ordinal, layout version, edit-vs-delete) |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 — **16 files / 87 tests** |
| `npm run build` | exit 0 — same 8 static routes; no frontend change |

### Decisions recorded

1. `api.auto_expose_new_tables = false` plus an explicit revoke-then-grant in every
   migration: deny by default is structural, not conventional.
2. Every RPC is `SECURITY DEFINER` with `search_path = ''`; it verifies membership
   through `private.require_workspace_member` and derives the actor from
   `auth.uid()`. The `api` schema is **not** exposed through PostgREST, so BE-01
   cannot accidentally become a public write surface.
3. Browser roles hold **SELECT only**; every write is an RPC. A direct Data API
   write is refused by privilege as well as by RLS.
4. Relationship cardinality is a deferrable constraint trigger that takes
   `FOR SHARE` on the parent row; the primary key makes duplicate members
   structurally impossible. No React Flow geometry is stored.
5. The C08 personal-document profile is enforced in SQL as well as in Zod, so a
   privileged path cannot store a document the app would refuse to render.
6. The idempotency ledger stores a hash and a result reference only; the entity
   and the ledger row share one identifier, so a replay returns the original row.
7. One additive, database-only value `delete:research` makes a retried versioned
   delete idempotent. No browser type changed (recorded in the BE-01 schema
   reference §8 and flagged for the owner rather than edited unilaterally).
8. pgTAP runs as a restricted role (`set local role authenticated` + JWT claims)
   because `postgres` bypasses RLS. `dblink` is unusable on this stack (trust auth
   on 127.0.0.1 plus a non-superuser caller), so concurrency uses independent psql
   sessions instead of claiming a dblink proof.

### Outstanding risks and open items

- **Archive policy (D03 vs Master Plan §5.2)** is still an owner decision; BE-01
  implements no archive semantics beyond excluding `status = 'archived'` from the
  graph projection.
- **How the server calls `api.*`** (forward the user JWT vs a privileged
  connection) must be decided in BE-02, because the RPCs derive the actor from
  `auth.uid()`.
- **Purge/export ordering** (clear pointer → purge revisions under the
  `symposium.allow_revision_purge` flag → delete entities) is documented, not
  implemented; it belongs with BE-06/BE-07.
- Transport-level leakage tests (RSC, prefetch, cache, search, export canaries)
  still require the HTTP API; only the database-level locked projection is proven.
- The local stack binds `0.0.0.0` with shared development keys. Never expose it.

### Files changed

```text
supabase/config.jsonc                                   NEW (supabase init + hardening)
supabase/README.md                                      NEW (local project guide)
supabase/migrations/20261215120000_be01_001_…sql        NEW
supabase/migrations/20261215120100_be01_002_…sql        NEW
supabase/migrations/20261215120200_be01_003_…sql        NEW
supabase/migrations/20261215120300_be01_004_…sql        NEW
supabase/migrations/20261215120400_be01_005_…sql        NEW
supabase/seed.sql                                       NEW
supabase/tests/01_identity_test.sql … 07_layout_test.sql NEW (7 files)
scripts/db/psql.mjs                                     NEW
scripts/db/generate-types.mjs                            NEW
scripts/db/verify-mapping.mjs                           NEW
scripts/db/concurrency-probe.mjs                        NEW
src/server/config.ts + config.test.ts                   NEW
src/server/database/errors.ts + errors.test.ts          NEW
src/server/database/mappers.ts + mappers.test.ts        NEW
src/server/database/types.generated.ts                  NEW (generated)
docs/BE-01-DATABASE_SCHEMA.md                           NEW
docs/BE-01-POSTGRES-COMPATIBILITY.md                    NEW
docs/FE-03A_POSTGRES_SPIKE.md                           rewritten: executed
docs/SYMPOSIUM_DATABASE_GUIDE.md                        status note only
docs/DEVELOPMENT_LOG.md                                 this entry
README.md, .env.example, package.json (scripts only)    updated
```

### Boundaries respected

No FE-03B or BE-02 work, no production authentication, no hosted project, no
provider integration, no frontend↔PostgreSQL connection, no change to
`src/domain/*` or to the normative text of the contract documents, no destructive
operation outside the disposable local database, no push/merge/deploy.

---

## 2026-12-14 — BE-00 environment verification integrated (System 2)

- **Task:** synchronize the BE-00 backend-environment report with the accepted
  FE-03A baseline (`76067af`) and record the verified environment gate.
- **Outcome:** the BE-00 environment gate **passed** on System 2's host — WSL 2
  starts, `vmcompute` is running, Docker Desktop 4.102.0 serves engine 29.10.1
  (`linux/amd64`), the Supabase CLI 3.6.0 ran local PostgreSQL **17.12** with
  the Studio responding `200`, and UUID/JSONB/LaTeX/FK/transaction/RLS checks
  all passed. Nothing beyond documentation changed in this repository.

### Integration note — object format

- The BE-00 work was committed in `https://github.com/Rizpal/Sympo1`, a **SHA-1**
  repository with a nested layout. This repository is **SHA-256** with a flat
  layout, and Git cannot fetch or merge across object formats
  (`fatal: mismatched algorithms: client sha1; server sha256`).
- The BE-00 commits `227b4a2` → `4b02da7` → **`9dba812`** remain intact and
  unmodified in that checkout on branch `backup/be00-9dba812` and tag
  `be00-9dba812`. They are not reachable from this repository's history and
  cannot be, by design of the object format.
- Integration here is documentation-only: `docs/BE-00-BACKEND_ENVIRONMENT_SETUP.md`
  (new) and this entry, plus a System 2 status note appended to
  `docs/FE-03A_POSTGRES_SPIKE.md`.
- **No FE-02 file was restored.** FE-03A moved `src/features/playground/data/*`
  to `src/application/ports/*` and `src/domain/contracts.ts`; the baseline's
  frontend files, contracts and tests were left exactly as they are. The older
  checkout's copy of the dev-kit folder was not re-introduced, because the same
  guides already live in `docs/`.

### Files changed

```text
docs/BE-00-BACKEND_ENVIRONMENT_SETUP.md  NEW: BE-00 report + §15 verification evidence
docs/DEVELOPMENT_LOG.md                  this entry + status/milestone refresh
docs/FE-03A_POSTGRES_SPIKE.md            appended System 2 status note
```

No source code, dependency, lockfile, contract, migration or schema changed.

### Verification run on this branch

Local run before the push, matching `.github/workflows/ci.yml` (Node 26 locally,
Node 22 on CI):

| Gate | Command | Result |
| --- | --- | --- |
| Install | `npm ci --no-audit --no-fund` | exit **0** (same ESLint-10 peer warnings as the baseline; no new ones) |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit | `npm test` | exit **0** — **13 files / 67 tests passed**, 2.97 s |
| Build | `npm run build` | exit **0** — Next.js 16.5.1 (Turbopack), 9 static routes (`/`, `/_not-found`, `/checklist`, `/icon.svg`, `/notes`, `/playground`, `/profile`, `/settings`) |


### Boundaries

BE-01 was not started: no PostgreSQL migration, no production table, no shared
TypeScript contract edit and no frontend component edit. The FE-03A PostgreSQL
spike still has to be executed and recorded before FE-12 acceptance.

---

## 2026-12-14 — CI SHA-256 checkout correction

- **Finding:** both GitHub Actions runs for `ceee1b9` failed at
  `actions/checkout@v4` with
  `fatal: couldn't find remote ref ceee1b9…`. The repository uses Git SHA-256
  object format, and checkout v4 initializes a SHA-1 repository and cannot fetch
  the SHA-256 commit refs.
- **Correction:** upgraded the workflow checkout action to
  **`actions/checkout@v7.0.1`**, which includes upstream SHA-256 checkout fixes
  (#2414/#2439). No application code, architecture or limits changed.
- **Verification:** local lint/typecheck/test/build remain green; new CI runs
  were triggered and monitored after pushing `frontend-dev` and `main`.

---


## 2026-12-13 — FE-03A-R2 final validation patch

- **Finding:** raw LaTeX and generic node-attribute payload both had a 4,000
  character limit, so a valid boundary LaTeX string could fail after JSON
  quoting/escaping.
- **Correction:** retained the 4,000-character raw LaTeX limit and added
  `LIMITS.mathNodeAttributePayload = 24_128` used only for `inlineMath` and
  `blockMath` node attrs. Generic node attrs remain 4,000; mark attrs remain
  1,000; serialized document remains 512,000.
- **Tests:** added boundary coverage for LaTeX below/exactly at/exceeding the
  maximum, LaTeX containing backslashes, newline and quoted text at exactly 4,000
  characters, exact mathematical round-trip, and proof that a valid boundary math
  node serializes above the generic 4,000 attr limit.
- **Docs:** C08 records the separate math attribute allowance.
- **Verification:** lint/typecheck/tests/build and brief browser regression run
  after the correction (results in final handoff report).

---


## 2026-12-13 — FE-03A-R2: contract hardening and integration readiness

- **Task:** FE-03A-R2. **Branch:** `frontend-dev`; not pushed/merged.
- **Review basis:** independent Codex review confirmed architecture, lint,
  typecheck, 50 tests/build, atomic layout transactions, concurrency and scoped
  queries; four contract gaps remained.

### Codex finding resolutions

1. **Idempotent creation — resolved.** Added `MutationOptions`/key/scope
   contracts. Observation, Self-Observation, Connection, Self-String and personal
   research creates now require a key; entity/join creation and the persistent
   idempotency record commit in one IndexedDB transaction. Same key + equivalent
   canonical request returns the original DTO; different request is typed
   `conflict`; concurrent same-key calls create one record; failed validation
   leaves no idempotency row; records survive reopen and are scoped by
   workspace+actor+operation. Services generate one key per logical operation
   when callers do not supply one.
2. **Versioned research deletion — resolved.** `deleteEntry` now requires
   `expectedVersion`; workspace ownership, version comparison and deletion share
   one transaction. Stale -> `conflict`, other workspace -> `not_found`;
   concurrent edit/delete cannot discard a newer edit.
3. **Personal-document hardening — resolved.** Explicit v1 node/mark allowlists,
   per-node/per-mark attrs, nesting rules, safe URL protocols (javascript/data/
   vbscript/file rejected), attr/serialized-size/depth/node/text/LaTeX limits.
   Validation runs in repository create/update and seed; exact LaTeX preserved.
   Incompatible stored documents are surfaced as typed `unsupported` without
   deletion or rewrite.
4. **Adapter-neutral composition — resolved.** Added `ApplicationRuntime` /
   `ApplicationProvider`; features use only mode, session, `KnowledgeServiceApi`,
   aliases/init and optional capabilities. Demo construction is isolated in
   `DemoApplicationProvider`; future HTTP construction can replace it. Runtime
   config distinguishes demo/api, requires an API base URL in API mode and fails
   closed for API/production+demo wiring.

### Additional work

- IndexedDB schema v3 adds the `idempotency` store and is additive/preserving;
  v2 layout index migration remains.
- Shared contract/Database Guide addenda C08/D13 document idempotency,
  mutation options, versioned deletion, TipTap profile, runtime config and
  System 2 responsibilities. ADR 0005 records the decisions. `.env.example`
  documents demo/api configuration; `.gitignore` keeps real env files out.
- Contract harness extended with idempotency, deletion, concurrency, workspace
  isolation and document validation scenarios.
- PostgreSQL spike remains an **unverified System 2 gate**; checklist updated
  with idempotency, versioned deletion, JSONB/LaTeX, RLS, multi-member and Stage
  2 projection.

### Actual verification

| Check | Result |
| --- | --- |
| `npm run lint` | exit 0, 0 warnings |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 — **13 files / 66 tests** |
| `npm run build` | exit 0 — all static routes |
| Browser CDP — Playground | 14 nodes/13 edges; node/edge selection, inspector, drag, pan, zoom, fit, minimap, keyboard; no current console errors |
| Browser CDP — demo | A 14/13 → B 0/0 → A 14/13; typed simulated failure; Retry and reset restore 14/13 |

### Remaining limitations

- Node drag positions remain in-session in the UI; the versioned layout patch
  API is tested but drag-end autosave belongs to FE-03B.
- PostgreSQL compatibility is still unverified; System 2 must execute the
  updated spike before BE-01.
- API-mode HTTP repositories are intentionally not implemented; API mode fails
  closed until that composition is added.
- Playwright suite remains a later browser-automation task; CDP verification was
  executed.

### Next task

Stop after FE-03A-R2. Owner approves/synchronizes this baseline; System 2 starts
BE-01 from this commit, System 1 may proceed to FE-03B only on owner approval.

---


## 2026-12-13 — FE-03A-R1: architecture corrections

- **Task:** FE-03A-R1. **Branch:** `frontend-dev`; no push/merge.
- **Scope:** fix reviewed defects without rewriting FE-03A or changing the
  approved PostgreSQL architecture.

### Corrections

- **Atomic layout patches:** version read/check, observation validation and all
  position/metadata writes now run in one IndexedDB read-write transaction. Any
  validation/write failure calls `tx.abort()` and rethrows, so no partial
  position commits. Regression test sends a valid position followed by an
  invalid observation and asserts the layout version and existing position are
  unchanged.
- **Optimistic concurrency:** layout and research version checks now occur inside
  the write transaction. Two concurrent updates with one expected version yield
  exactly one success, one typed `conflict`, and a single version increment.
  Research create/update enforce `parseRichDoc` bounds at the repository write
  boundary.
- **Layout ownership:** the IndexedDB layout index is now unique on
  `(workspaceId, userId, viewKey)`; v2 migration replaces the v1 index inside
  the upgrade transaction and preserves layout/position rows. Tests prove
  independent layouts per user and per view, plus migration/reopen persistence.
- **Reactive isolation:** graph query keys include workspace **and actor**; the
  query closure captures its starting demo session. Session switching clears the
  old cache before notifying the new session, and the demo controls remain
  mounted during loading/error so switching back is always possible. The reset
  control invalidates the current query instead of clearing it.
- **Restored FE-02 coverage:** graph projection (pairwise n-ary edges, counts,
  positions, aliases, selection), deterministic 14/13 fixture and referential
  integrity, React Flow mapping, unique IDs and facing handles.
- **Reusable contract harness:** `runRepositoryContractTests(environment)` in
  `src/tests/contracts/repository-contract.ts`, documented in
  `docs/FE-03A_REPOSITORY_CONTRACT_TESTS.md` for System 2's HTTP/PostgreSQL
  implementation. IndexedDB-specific tests are separate.
- **Quality:** cleared all 13 ESLint warnings; added `.github/workflows/ci.yml`
  (Node 22, `npm ci`, lint, typecheck, test, build); replaced generated
  `LayoutProps<"/">` so clean-checkout typecheck does not need `.next` types.
  Clean typecheck was exercised with `.next` and `next-env.d.ts` removed.

### Actual verification

| Check | Result |
| --- | --- |
| `npm run lint` | exit 0, **0 warnings** |
| `npm run typecheck` | exit 0 |
| Clean-checkout typecheck (no `.next`/`next-env.d.ts`) | exit 0 |
| `npm test` | exit 0 — **11 files / 50 tests** |
| `npm run build` | exit 0 — all static routes |
| Playground CDP | 14 nodes / 13 edges; node/edge selection, inspector, drag, pan, zoom, fit, minimap, keyboard, zero console errors |
| Demo controls CDP | A 14/13 → B 0/0 → A 14/13; simulated failure shows typed message; Retry restores 14/13; reset confirms and restores 14/13 |

### Outstanding

- Local PostgreSQL compatibility remains blocked/unverified and is assigned to
  System 2 before BE-01.
- Playwright is installed but the committed browser suite remains a later
  milestone task; this run used CDP.
- Demo mode is not production security; real auth/RLS/network adjustments are
  still expected during backend integration.

### Next task

Stop after FE-03A-R1. Owner approves/synchronizes the baseline; System 2 then
starts BE-01 from this commit, while System 1 may proceed to FE-03B only on
owner approval.

---

## 2026-12-13 — FE-03A: shared data and content architecture

- **Task ID:** FE-03A. **Branch:** `frontend-dev` from verified `main`
  (`d3db28d`). Not pushed; owner approval required.
- **Objective:** adopt the coordinated contract baseline, replace FE-02's
  synchronous fixture seam with asynchronous ports, add versioned IndexedDB,
  normalize UUID/kind/dimension/version semantics, establish research/content
  schemas and locked Stage 2 projection, and preserve the Playground.

### Dependencies

`zod ^4.6.7` (canonical runtime schemas), `idb ^8.0.4` (thin IndexedDB
wrapper), `@tanstack/react-query ^5.108.7` (async state), `katex ^0.19.1` +
`@types/katex` (safe math rendering), `fake-indexeddb` (tests). No production
database client, auth SDK or AI provider was added. Playwright is installed for
the next browser-test milestone; no browser binaries were downloaded.

### Implementation

- **Domain/contracts:** `domain/contracts.ts`, `content.ts`, `research.ts`,
  `graph.ts`, `identity.ts`, `database-mapping.ts`; Zod-inferred DTOs for
  observations, self-observations, connections, self-strings, layouts, graph
  snapshot, sources, Stage 1/2, learning, revisions, research entries and
  sessions. Dimensions are open strings; UUIDs are canonical; versions and
  `expectedVersion` are enforced.
- **Ports/services:** `application/ports/{graph,learning,research,identity}` and
  `application/services/knowledge-service.ts`. UI → service → port → adapter.
- **Mock adapter:** `adapters/mock/indexeddb/*` with 12 transactional stores,
  additive migration hook, fixed UUID fixture set (14 nodes/13 relationships),
  two demo sessions, deterministic first-run seed, explicit reset, typed errors,
  layout versioning and referential-integrity checks. No auto-seed on an empty
  workspace; no fixture import in UI components.
- **Content:** strict rich-block union, TipTap `RichDoc` wrapper, LaTeX source
  validation (length/command screening), KaTeX renderer with `trust:false`,
  copy utility and a shared minimal `ContentRenderer`.
- **Playground:** module-level fixture import removed. React Query loads the safe
  snapshot from IndexedDB; loading/error/retry states replace blank screens;
  selection resolves from safe DTOs; counts/zoom/minimap/keyboard retain FE-02
  behaviour. Demo panel exposes two simulated sessions, reset and a simulated
  read failure; switching scopes the query cache and clears selection.
- **Coordination:** guides copied into `docs/`; ADR 0004 supersedes ADR 0003's
  sequence only; C03 DB mapping module; PostgreSQL spike documented as blocked.

### Actual verification

| Gate | Result |
| --- | --- |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 — 5 files, 22 tests |
| `npm run build` | exit 0 — static routes build |
| Production browser run (CDP, 1440×900) | 14 nodes / 13 edges from IndexedDB; 10 observations, 4 self-observations, 8 connections, 5 self-strings; counts, minimap, zoom/fit, drag, node/edge selection, inspector, keyboard Enter/Escape all pass |
| Node/edge encoding | solid 7px rectangle vs dashed 16px rounded node; solid stepped vs dashed curved edge; labels CN-01/SS-01 aliases |
| Inspector | node title/origin/dimension/relationship count/status/UUID; relationship title/kind/status/UUID/members |
| Locked Stage 2 | unit test proves locked DTO has no canary or post-reveal source; explicit reveal returns content; reveal is idempotent |
| LaTeX | unit test proves exact `\frac{d}{dx}x^2=2x` round-trip and KaTeX render/copy/fallback |
| Persistence | create/reload/workspace-scope/layout version-conflict test passes on fake-indexeddb |
| Mock failure | simulated read failure rejects once and retries successfully (unit test) |

### Blockers and outstanding issues

- **Local PostgreSQL compatibility spike not executed:** no `psql`, Docker or
  Supabase CLI is installed. Documented in `docs/FE-03A_POSTGRES_SPIKE.md`; this
  gate remains blocked and must run before FE-12/BE-01 acceptance.
- Browser session-switch/reset/failure controls were implemented and exercised
  in unit tests but not re-driven through CDP in this milestone; the successful
  graph run used session A.
- First browser run caught an unbound `useSyncExternalStore` snapshot bug; fixed
  by arrow-bound runtime accessors. No current runtime exceptions remain in the
  loaded graph.
- Demo coordinates and aliases are presentation-only; real backend labels roll
  back to titles. No offline sync or production mock security is claimed.
- FE-03B must add entity mutations UI, archive rules and drag-save wiring; this
  milestone implements only the repository foundations.

### Next task

FE-03B — Knowledge Entity Management. Do not start without owner approval.

---


## 2026-12-13 — FE-02: interactive Playground foundation


- **Task ID:** FE-02 (intermediate frontend prototype; dossier Phase 03)
- **Objective:** prove the graph architecture and interaction model with
  synthetic data before M01/M02: renderer-neutral domain contracts, a synthetic
  repository, custom React Flow entities for all four knowledge kinds, pan/zoom/
  drag/selection, minimap, live counts, keyboard access, and inspector metadata
  driven by the canvas selection. No Supabase, authentication, AI provider,
  workspace routes or persistence.

### New dependencies

```text
@xyflow/react   ^12.12.1  canvas engine (pinned v12 API; v13 is newer but v12
                          is the documented stable line used by the master plan)
zustand         ^5.1.0    single-selection bridge between canvas and inspector
vitest          ^3.2.4    dev-only unit runner (Node environment, no jsdom)
```

No charting, colour, layout or animation library was added. `package-lock.json`
pins the resolved tree.

### Files changed

```text
package.json / package-lock.json               scripts + dependencies
vitest.config.ts                               NEW: node environment, "@" alias
src/domain/graph.ts                            NEW: Observation, Self-Observation,
                                               Connection, Self-String, GraphNode,
                                               GraphEdge, GraphLayout,
                                               GraphViewport, GraphSelection
src/domain/graph-projection.ts                 NEW: projection, counts, selection
                                               resolution (renderer-neutral)
src/features/playground/data/synthetic-graph.ts NEW: 14 nodes / 13 relationships
src/features/playground/data/graph-repository.ts NEW: GraphRepository seam
src/features/playground/adapters/flow-adapter.ts NEW: domain -> React Flow
src/features/playground/state/graph-selection-store.ts NEW: Zustand selection
src/features/playground/components/playground-canvas.tsx  replaced placeholder
src/features/playground/components/entity-node-frame.tsx  NEW: shared node chrome
src/features/playground/components/observation-node.tsx    NEW
src/features/playground/components/self-observation-node.tsx NEW
src/features/playground/components/connection-edge.tsx     NEW
src/features/playground/components/self-string-edge.tsx    NEW
src/features/playground/components/relationship-label.tsx  NEW
src/features/playground/components/graph-controls.tsx      NEW: zoom + fit
src/features/playground/components/graph-component-registry.ts NEW
src/features/playground/components/graph-entity-inspector.tsx NEW
src/features/shell/components/inspector-content.tsx  selection-aware body
src/config/site.ts                                  milestone label
src/app/globals.css                                 React Flow token bridge
src/domain/graph-projection.test.ts                 NEW (7 tests)
src/features/playground/data/synthetic-graph.test.ts NEW (6 tests)
src/features/playground/adapters/flow-adapter.test.ts NEW (8 tests)
src/features/playground/state/graph-selection-store.test.ts NEW (3 tests)
docs/adr/0003-frontend-first-sequence.md            NEW
README.md / docs/DEVELOPMENT_LOG.md                 docs
```



### Architectural decisions

- **Domain first, renderer second.** `src/domain/graph.ts` owns entities,
  relationships, layout, viewport, selection and the projected `GraphNode` /
  `GraphEdge` contracts. It imports no React or React Flow code. The adapter is
  the only module that turns domain entities into React Flow elements.
- **Synthetic repository seam.** `GraphRepository` (`source`,
  `loadDataset()`) is implemented by `createInMemoryGraphRepository`. The canvas
  and inspector read the default `syntheticGraphRepository`; M02 can swap in a
  Supabase implementation plus a query layer without touching components.
- **Pairwise rendering of n-ary domain data.** Relationships store
  `memberIds[]` with `>= 2` members. The projection expands each relationship
  from its first member to every other member, so a future multi-member
  relationship renders now without a domain migration. Each rendered edge keeps
  the relationship's own id (`CN-01`, `SS-01`) while the
  `relationshipId::source::target` edge id stays unique.
- **Zustand only for shared selection.** The canvas and the shell inspector are
  separate React trees, so the single inspected `GraphSelection` lives in a
  three-action store. Viewport, drag positions and React Flow's internal
  selection flags stay owned by React Flow. Nothing else is global.
- **Four custom entities, one encoding.** Observation: rectangular, solid
  border. Self-Observation: rounded, dashed border. Connection: solid stepped
  edge. Self-String: dashed curved edge. Every relationship label carries its
  identifier; the kind is repeated in the label and inspector. No hue is used.
- **Facing handles.** Every node exposes invisible source/target handles on all
  four sides. `chooseFlowHandles` picks the facing pair from node positions so
  vertical and horizontal neighbours connect cleanly.
- **Adaptive relationship labels.** HTML labels do not scale with the viewport,
  so below 75% zoom a label collapses to its mono identifier (solid vs dashed
  border still distinguishes the kind). Full titles return when zoomed in or
  selected. This keeps the fitted overview legible without hiding relationships.
- **React Flow is forced to dark.** React Flow's default `colorMode="light"`
  adds a `.light` class, which collided with the repository's light token class
  and rendered graph surfaces with inverted tokens. `colorMode="dark"` plus a
  token bridge in `globals.css` keeps the whole canvas monochrome.
- **Keyboard model.** React Flow keeps nodes/edges focusable; `Enter` selects a
  focused entity. The canvas adds `Escape` (clears both internal and store
  selection) and `F` (fit). Controls and counts have accessible labels; the
  counts region is `aria-live="polite"`.
- **Memoisation.** Node/edge components are `React.memo`; registries are module
  constants; the zoom control subscribes only to the zoom scalar; the inspector
  subscribes only to the selection object.

### Commands run and actual results

1. `npm run lint` → **exit 0**.
2. `npm run typecheck` (`tsc --noEmit`) → **exit 0**.
3. `npm test` (`vitest run`) → **exit 0**: 4 files, **24 tests passed**.
   - `graph-projection.test.ts` (7): saved/fallback positions, relationship
     counts for both kinds, n-ary pairwise expansion, curved self-strings,
     node/edge selection resolution, stale-id rejection.
   - `synthetic-graph.test.ts` (6): 10 formal + 4 self nodes, both relationship
     kinds, unique ids, resolvable distinct members, finite positions, no
     isolated entity.
   - `flow-adapter.test.ts` (8): node/edge type mapping, entity data, unique ids,
     handle assignment and facing-handle selection in all four directions.
   - `graph-selection-store.test.ts` (3): set/clear node and edge selections.
4. `npm run build` (`next build`, Turbopack) → **exit 0**. Routes: `/`,
   `/_not-found`, `/checklist`, `/icon.svg`, `/notes`, `/playground`, `/profile`,
   `/settings`; all prerendered static.
5. Production build served with `next start -p 3105`; headless Chrome 1440×900
   driven through the Chrome DevTools Protocol:

   | Check | Observed |
   | --- | --- |
   | Rendered entities | 14 nodes (10 observations, 4 self-observations), 13 edges (8 connections, 5 self-strings) |
   | Live counts | “14 nodes · 13 edges”, `aria-live="polite"` |
   | Initial view | fit-to-screen at `scale(0.616667)`, zoom readout 62% |
   | Entity encoding | observation `border-style: solid`, radius 7px; self-observation `dashed`, radius 16px; both achromatic `lab(… 0 0)` surfaces/text |
   | Edge encoding | one stroke token; dash arrays `none` and `5px, 4px`; 13 relationship labels; 13 edge aria-labels |
   | Node selection | click → 1 selected node; inspector badge “Observation”, title, origin “AI generated”, dimension “Physics”, 3 relationships |
   | Edge selection | click on the `SS-01` label → 1 selected self-string edge; inspector shows title, “Self-String”, identifier `SS-01`, both connected entities and rationale |
   | Drag | Light transform `translate(0,0)` → `translate(131.35, 81.08)`; selection preserved |
   | Pan | pane drag moved viewport from `translate(66, 269.37)` to `translate(136, 299.37)` |
   | Zoom | 62% → 74% (zoom in) → 62% (zoom out) |
   | Fit | viewport recentred and rescaled back to the fitted transform |
   | Keyboard | focus + `Enter` on Music selected it and populated the inspector; `Escape` cleared node and edge selection and restored the empty state |
   | Minimap / attribution | both present; minimap sits above the attribution line |
   | Console | **no errors or uncaught exceptions** |

6. Screenshot review found and fixed two visual defects: React Flow's light
   `colorMode` inverted graph tokens (fixed with `colorMode="dark"`), and large
   HTML edge labels crowded a fitted overview (fixed with identifier-only labels
   below 75% zoom, full labels on zoom/selection). The second screenshot run
   confirmed a monochrome dark canvas with legible labels.

7. Shell and responsive regression on the same production build:

   | Check | Observed |
   | --- | --- |
   | Sidebar `[` shortcut | `data-collapsed` false → true → false |
   | Inspector `]` shortcut | `data-state` open → closed → open |
   | Client navigation | Playground → `/notes` (“Research notebook”, `aria-current`) → `/playground` (14 nodes re-rendered) |
   | 768 px viewport | desktop sidebar `display: none`; mobile navigation button visible; 14 nodes; minimap present; no horizontal overflow |
   | Mobile navigation sheet | opens with 5 links and title “Symposium”; Escape closes it |

### Acceptance criteria checked

| Requirement | Status |
| --- | --- |
| Playground renders all four knowledge entity types | Done — 10 observations, 4 self-observations, 8 connections, 5 self-strings |
| Nodes drag smoothly | Done — verified with real mouse input; transform updates and selection survives |
| Pan, zoom and fit-to-screen work | Done — verified viewport transforms and readouts |
| Nodes and edges select independently | Done — node click and edge-label click each produce exactly one selected element |
| Inspector shows the selected entity's information | Done — title, kind, origin, dimension, description, relationship count; relationship title, kind, identifier, connected entities, description/rationale |
| Entity types distinguishable without colour | Done — rectangle/solid vs rounded/dashed nodes; stepped/solid vs curved/dashed edges; mono labels and identifiers |
| Existing navigation and shell controls keep working | Done — sidebar/inspector shortcuts, client navigation and the 768 px shell were re-verified in the production run |
| Tests, lint, typecheck and build pass | Done — lint 0, typecheck 0, 24/24 tests, build 0 |
| No real AI API or database dependency | Done — synthetic repository only; no provider or database client |

### Outstanding issues / risks

- Node positions are session-only. Reloading the Playground restores the
  hand-authored layout; layout persistence belongs to M02 (optimistic updates,
  versioning, drag-end batching).
- Edge handle sides are chosen when the projection is built. Dragging a node to
  the opposite side of its neighbour can leave an edge attached to a
  less-ideal side; it remains connected and selectable.
- HTML edge labels are constant-size. They collapse to identifiers below 75%
  zoom; at the 62% fitted overview the titles live in the inspector and tooltip.
- Multi-selection is enabled by React Flow but the inspector intentionally shows
  metadata only for a single entity; selecting several entities yields the empty
  inspector state.
- Automated tests cover the domain, dataset, adapter and selection store in a
  Node environment. There is no DOM/jsdom component test; React Flow behaviour
  was verified in a real browser through CDP and is not yet part of CI.
- React Flow's required attribution remains visible at the bottom-right of the
  canvas, styled to the monochrome tokens.
- Narrow-viewport behaviour was re-verified at 768 px. Chromium still enforces a
  500 px window floor on this platform, so a true sub-500 px emulation remains
  unavailable (same limitation recorded in FE-01).

### Decisions / ADR references

- **ADR 0003 — frontend-first delivery sequence.** Records the agreed order
  FE-01 → FE-01b → FE-02 → M01 → M02, the synthetic repository seam and the
  stop-after-FE-02 boundary.
- ADR 0001/0002 still govern colour and material. The graph bridge maps every
  React Flow variable onto the monochrome semantic tokens and uses only shape,
  border and typography to distinguish entity kinds.

### Next task

FE-02 ends here. Recommended next slice is **M01 — identity, private workspace
and relational core**: Supabase schema/migrations for workspaces, observations,
connections, membership and layouts; RLS and composite tenant foreign keys;
repository interfaces implemented server-side. Then **M02** replaces the
synthetic repository, adds entity workspace routes and persists node positions /
viewport. Do not start either milestone without an owner decision.

---

## 2026-12-12 — FE-01b: achromatic glass controls and pointer interactions



- **Task ID:** FE-01b (visual iteration on the Phase 01 shell; not a new
  milestone)
- **Objective:** restyle every interactive control with the glass material shown
  in the reference ("liquid glass" pills, stack, tabs, split confirm), using the
  existing greyscale sequence and adding no new colours; add hover, press,
  focus and pointer-tracked light interactions.

### Files changed

```text
src/app/globals.css                            glass tokens + 8 utilities + focus-ring
src/components/ui/button.tsx                   glass pill variants, pill sizes, outline focus
src/components/ui/glass-pointer.tsx            NEW: rAF pointer -> --glass-x/--glass-y
src/components/ui/input.tsx                    recessed glass search field
src/components/ui/badge.tsx                    glass pills
src/components/ui/kbd.tsx                      recessed glass keycaps
src/components/ui/tooltip.tsx                  floating glass panel
src/components/ui/sheet.tsx                    floating glass overlay + glass close
src/components/ui/empty-state.tsx              glass icon tile
src/features/shell/components/app-shell.tsx    mounts <GlassPointer/>
src/features/shell/components/app-sidebar.tsx  glass collapse/expand + glass footer well
src/features/shell/components/brand-mark.tsx   glass mark tile
src/features/shell/components/sidebar-nav.tsx  flat -> glass nav rows, glass active pill
src/features/shell/components/view-switcher.tsx liquid segmented control (sliding thumb)
src/features/shell/components/app-toolbar.tsx  glass icon controls
src/features/shell/components/toolbar-action.tsx glass icon control
src/features/shell/components/inspector-content.tsx glass wells + glass buttons
src/features/playground/components/playground-canvas.tsx glass canvas marker
next.config.ts                                 agentRules/agentUpgrade disabled (see below)
docs/adr/0002-achromatic-glass-material.md     NEW: material decision
README.md                                      design-system rules updated
```

### Material implementation

- `--glass-*` tokens for dark and light: fill, hover fill, pressed fill, line,
  strong line, sheen, soft sheen, three shadow stacks, primary (light) fills,
  track fill, thumb fill and inset fill. Every stop is achromatic.
- Utilities: `glass`, `glass-interactive`, `glass-primary`,
  `glass-primary-interactive`, `glass-nav`, `glass-inset`, `glass-panel`,
  `glass-track`, `glass-thumb`, plus `focus-ring`.
- `GlassPointer` writes `--glass-x`/`--glass-y` into the hovered `[data-glass]`
  element inside a single `requestAnimationFrame`, so the specular highlight
  follows the cursor without React renders.
- `backdrop-filter` is restricted to floating surfaces (tooltips, sheets);
  buttons use gradients and inset shadows only.
- Focus moved from `box-shadow` rings to a monochrome 2px `outline` so it never
  collides with the glass shadow stack.

### Commands run and actual results

1. `npm run lint` → **exit 0**; `npm run typecheck` → **exit 0**;
   `npm run build` → **exit 0** (routes `/`, `/_not-found`, `/checklist`,
   `/icon.svg`, `/notes`, `/playground`, `/profile`, `/settings`; all static).
2. Chrome DevTools Protocol, production build, 1440×900:

   | Check | Observed |
   | --- | --- |
   | Glass button rest | radial + linear sheen, 1px rim, inset top/bottom shading |
   | Hover (button) | `transform: matrix(1.012, 0, 0, 1.012, 0, -1)` (lift + scale), stronger shadow |
   | Press (button) | `transform: matrix(0.97, 0, 0, 0.97, 0, 0)`, pressed fill `lab(17.64 0 0 / 0.7)` |
   | Pointer specular | `--glass-x` / `--glass-y` written on hover (e.g. `50%`, `51.79%`) |
   | Nav hover | `translateX(1px)`, glass-nav fill `lab(18.8 0 0 / 0.42)` |
   | Tab hover | `translate: 0px -1px`, label brightened |
   | Tab press | `scale: 0.95` |
   | Tab click | thumb `translateX(60.5px)`, `aria-pressed` moves to Focus, canvas label "Focus · One-hop neighbourhood" |
   | Reduced motion | hover transform resolves to `none` under `prefers-reduced-motion: reduce` |
   | Keyboard focus | real Tab traversal yields `:focus-visible` with `outline: solid 2px` at 2px offset on nav links, search input and tabs |

3. Layout regression re-checked with screenshots at 1024 and 1440 px. The first
   pass squeezed the four view labels into each other; the track was widened to
   `252px` and the labels now fit around the sliding thumb.

### Decisions / ADR references

- **ADR 0002 — achromatic glass material.** Gradients are now allowed *only* as
  alpha-only specular shading inside the glass utilities; the palette rule from
  ADR 0001 is unchanged. No hue was added; every glass stop is derived from
  white/black alpha or an existing neutral token.
- Focus rings use `outline` rather than `box-shadow` because glass owns
  `box-shadow`; verified with real keyboard traversal.
- `next.config.ts` now sets `agentRules: false` and
  `experimental.agentUpgrade: false`. `next dev` was appending generated Next.js
  sections to the repository's canonical `AGENTS.md`; generation is disabled and
  the file was restored from the development kit.

### Blockers / risks / known failures

- Glass adds compositing work on hover. Only transform-type properties animate
  and blur is limited to floating panels, but the cost should be profiled once
  the graph renders many controls.
- Disabled glass controls (Filter, Layout, Create, Open workspace) keep the
  material at 60% opacity; they remain placeholders for later phases.
- Light-mode glass tokens exist but are not exercised while the shell is
  dark-only.
- Programmatic focus does not trigger `:focus-visible` in Chromium; keyboard
  checks must use real Tab key events.

### Next task

Unchanged from FE-01: an owner decision between M01 (identity/relational core)
and a Phase 03 playground spike. No data, auth or AI work has begun.

---

## 2026-12-12 — FE-01: monochromatic foundation and permanent shell

- **Date / task ID:** 2026-12-12 / FE-01 (frontend-first Phase 01)
- **Branch / PR:** `main` (local repository initialised in this working copy); no
  PR raised — review before merge per `AGENTS.md`.
- **Objective:** build a premium, strictly monochromatic frontend foundation and
  a permanent application shell: tokens, reusable primitives, collapsible
  sidebar, main toolbar, routed surfaces (Playground, Notes, Checklist, Profile,
  Settings), empty Playground canvas, collapsible right inspector and responsive
  layouts. No AI, backend, graph interaction or secondary features.

### Files changed

```text
package.json                                   scripts, pinned deps
components.json                                shadcn/ui configuration
src/app/globals.css                            tokens, theme bindings, base, utilities
src/app/layout.tsx                             Geist Sans/Mono, metadata, dark html
src/app/page.tsx                               redirect to /playground
src/app/not-found.tsx                          monochrome 404
src/app/icon.svg                               monochrome app mark
src/app/(workstation)/layout.tsx               TooltipProvider + ShellProvider + AppShell
src/app/(workstation)/playground/page.tsx      routed canvas surface
src/app/(workstation)/notes/page.tsx           scaffolded destination
src/app/(workstation)/checklist/page.tsx       scaffolded destination
src/app/(workstation)/profile/page.tsx         scaffolded destination
src/app/(workstation)/settings/page.tsx        scaffolded destination
src/components/ui/button.tsx                   shadcn-convention primitive
src/components/ui/input.tsx                    shadcn-convention primitive
src/components/ui/separator.tsx                shadcn-convention primitive
src/components/ui/tooltip.tsx                  shadcn-convention primitive
src/components/ui/sheet.tsx                    overlay panels (mobile nav/inspector)
src/components/ui/kbd.tsx                      shortcut legend
src/components/ui/badge.tsx                    mono status/metadata badge
src/components/ui/empty-state.tsx              shared empty state
src/components/layout/page-placeholder.tsx     scaffold for unbuilt routes
src/config/site.ts                             product identity and copy
src/config/navigation.ts                       five primary destinations
src/config/views.ts                            graph view union + labels
src/features/shell/shell-provider.tsx          layout state (useSyncExternalStore)
src/features/shell/hooks/use-shell-shortcuts.ts  `[` and `]` shell shortcuts
src/features/shell/components/app-shell.tsx    shell composition + skip link
src/features/shell/components/app-sidebar.tsx  collapsible desktop sidebar
src/features/shell/components/sidebar-nav.tsx  shared nav (rail, desktop, sheet)
src/features/shell/components/brand-mark.tsx   SVG mark
src/features/shell/components/app-toolbar.tsx  main toolbar
src/features/shell/components/command-search.tsx  search field + Cmd-K focus
src/features/shell/components/view-switcher.tsx   Canvas/Focus/Cluster/Sphere
src/features/shell/components/toolbar-action.tsx  icon action + tooltip legend
src/features/shell/components/inspector-content.tsx  inspector body
src/features/shell/components/inspector-panel.tsx    collapsible inline panel
src/features/shell/components/mobile-nav-sheet.tsx   overlay navigation
src/features/shell/components/mobile-inspector-sheet.tsx  overlay inspector
src/features/playground/components/playground-canvas.tsx  empty canvas
src/lib/utils.ts                               cn()
README.md                                      setup, structure, design rules
docs/DEVELOPMENT_LOG.md                        this entry
docs/adr/0001-monochrome-visual-system.md      palette decision
AGENTS.md, CLAUDE.md, docs/*                   copied from the development kit
```

### Migrations / contracts affected

None. No database, API route, browser-safe DTO or shared contract exists yet.
Nothing in this milestone constrains the later schema.

### Commands run and actual results

1. `npx create-next-app@latest . --ts --tailwind --eslint --app --src-dir
   --import-alias "@/*" --use-npm --empty --no-agent-feedback --yes`
   - First attempt inside `Symposium Updated` failed: *npm naming restrictions*
     (folder name contains a space and capitals). Scaffolded into a temporary
     `symposium-tmp` directory with the same flags, then moved every artifact
     (including `.git`, `node_modules`, `.next`) into the target directory and
     renamed the package to `symposium`.
   - Resulting versions: Next 16.5.1, React 19.3.1, Tailwind CSS 4.3.3 via
     `@tailwindcss/turbopack`, ESLint 10, TypeScript 5 (strict).
2. `npm install geist clsx tailwind-merge class-variance-authority lucide-react
   tw-animate-css @radix-ui/react-slot @radix-ui/react-tooltip
   @radix-ui/react-dialog @radix-ui/react-separator`
   - Succeeded, `found 0 vulnerabilities`.
3. `npx shadcn@latest init -b radix -y --no-monorepo`
   - **Did not complete:** the CLI stalled on an interactive prompt and never
     wrote `components.json` (killed after ~2 minutes; no files changed). The
     primitives were therefore written by hand against the shadcn/ui
     "new-york" conventions (cva variants, `data-slot`, `cn()`, Radix
     primitives, committed `components.json`) so a future
     `npx shadcn add <component>` targets the same structure.
4. `npm run lint` → **exit 0**.
   - First run failed with one `react-hooks/set-state-in-effect` error in
     `shell-provider.tsx` (localStorage restore inside `useEffect`). Fixed by
     moving shell preferences to a module-level external store consumed through
     `useSyncExternalStore` (server snapshot = defaults, client snapshot =
     persisted values), which also removes the post-mount cascading render.
5. `npm run typecheck` (`tsc --noEmit`) → **exit 0**.
6. `npm run build` (`next build`, Turbopack) → **exit 0**.
   - First build failed with `@utility cannot be nested` because the utility
     block was inserted before the closing brace of `@layer base`; the CSS was
     restructured and the build re-ran clean.
   - Static routes: `/`, `/_not-found`, `/checklist`, `/icon.svg`, `/notes`,
     `/playground`, `/profile`, `/settings`.
7. Production smoke test (`next start -p 3101`, `Invoke-WebRequest`):

   | Path          | Status | Note                              |
   | ------------- | ------ | --------------------------------- |
   | `/`           | 307    | redirects to `/playground`        |
   | `/playground` | 200    | response contains "Empty canvas"  |
   | `/notes`      | 200    | scaffold rendered                 |
   | `/checklist`  | 200    | scaffold rendered                 |
   | `/profile`    | 200    | scaffold rendered                 |
   | `/settings`   | 200    | scaffold rendered                 |
   | `/nope`       | 404    | custom not-found                  |
   | `/icon.svg`   | 200    | monochrome app mark               |

8. Visual verification with headless Chrome at 500, 768, 1024, 1280 and 1440 px
   widths (screenshots, not committed).
   - Chromium clamps its window to a 500 px minimum, so a requested 390 px
     capture rendered a 500 px layout and was cropped; mobile behaviour was
     therefore verified at 500 px.
   - Two issues found and fixed: the sidebar tagline truncated behind the
     collapse control (replaced with a short `WORKSTATION` mono caption), and
     the 768–1023 px toolbar was overcrowded (view switcher moved to `lg`,
     Filter/Layout/Create moved to `xl`, search widened).
   - Re-verified at 768/1024/1280/1440: no clipping, no horizontal overflow,
     collapse affordances present at the correct breakpoints.

9. Interaction verification against the production build through the Chrome
   DevTools Protocol (`Runtime.evaluate`, headless Chrome, `next start -p 3103`):

   | Check | Observed |
   | --- | --- |
   | Initial shell state | 5 nav links, active route `/playground`, inspector `open`, canvas label "Canvas · Full unified network" |
   | Collapse sidebar | `data-collapsed="true"`, width 248 → **64 px**, 5 accessible labels retained in rail |
   | Persistence | `localStorage["symposium.shell.v1"] = {"sidebarCollapsed":true,"inspectorOpen":true,"view":"canvas"}` |
   | Expand sidebar | `data-collapsed="false"`, width **248 px** |
   | Hide inspector | `data-state="closed"`, width **0 px**, content unmounted (no hidden focus targets) |
   | Show inspector | `data-state="open"`, width **320 px**, Properties section present |
   | Switch view to Focus | `aria-pressed` moves to Focus, canvas label becomes "Focus · One-hop neighbourhood", stored `"view":"focus"` |
   | Client navigation | click Notes → `/notes`, `aria-current="/notes"`, toolbar "Notes", heading "Research notebook" |
   | Search shortcut target | `input[aria-label="Search workspace"]` receives focus programmatically (the ⌘K handler calls the same element) |

10. Narrow-viewport overlay verification (headless Chrome at a 500 px window,
    production build, CDP):

    | Check | Observed |
    | --- | --- |
    | Desktop sidebar hidden below `lg` | `display: none` |
    | Mobile navigation sheet | opens as `role="dialog"`, title "Symposium", 5 nav links |
    | Sheet navigation | click Notes → `/notes`, sheet unmounts, heading "Research notebook" |
    | Mobile inspector sheet | opens, contains Properties, 320 px wide |
    | Escape key | closes the inspector sheet (Radix focus management intact) |
    | Horizontal overflow | `scrollWidth === clientWidth === 500` — none |



### Acceptance criteria checked

| Requirement | Status |
| --- | --- |
| Project initialised (Next.js, React, TypeScript, Tailwind, shadcn/ui, Lucide, Geist / Geist Mono) | Done |
| Modular folder structure (`app`, `components`, `config`, `features`, `lib`) | Done |
| Semantic design tokens, two-layer, achromatic, dark by default | Done — `globals.css`, ADR 0001 |
| Reusable UI components | Done — Button, Input, Separator, Tooltip, Sheet, Kbd, Badge, EmptyState, PagePlaceholder |
| Collapsible navigation sidebar (icon rail, persisted) | Done |
| Main application toolbar (search, view, filter, layout, create, inspector) | Done |
| Routing for Playground, Notes, Checklist, Profile, Settings | Done — route group `(workstation)` |
| Empty Playground canvas | Done — dot lattice, active view, 0 nodes / 0 edges chrome |
| Collapsible right inspector (inline at `xl`, overlay below) | Done — persisted |
| Responsive layouts | Done — sidebar `lg`, inspector `xl`, nav/inspector sheets below |
| Interaction verified in a real browser (collapse, inspector, view, client routing, persistence) | Done — CDP run recorded above |
| No AI APIs, backend, graph functionality or secondary features | Confirmed — unimplemented actions are disabled and labelled with their delivery phase |
| Build, lint, type check | All green (exit 0) |

### Decisions / ADR references

- **ADR 0001 — strictly monochromatic visual system.** The dossier and master
  plan §3.3 propose violet/blue/teal accents; the Phase 01 brief requires a
  strictly monochromatic interface. The conflict is recorded in the ADR, which
  supersedes those colour values for the frontend. Entity kinds will be
  distinguished by labels/icons, never hue alone.
- **Next.js App Router at repository root** (no pnpm workspace yet). The master
  plan sketches `apps/web` + `apps/worker`; only one runtime exists in this
  milestone, so a single app root keeps the tree honest. Introduce the workspace
  when the worker is actually created (M04), with a migration note.
- **Tailwind CSS 4 with `@tailwindcss/turbopack`.** No PostCSS config; tokens are
  declared with `@theme inline`, so utility names map onto semantic CSS
  variables (`bg-surface`, `border-hairline`, `text-subtle-foreground`).
- **shadcn/ui primitives vendored, not CLI-generated** because `shadcn init`
  hung non-interactively (see commands). `components.json` is committed so a
  later CLI add targets the same conventions.
- **Shell state** (`sidebarCollapsed`, `inspectorOpen`, `view`) lives in a small
  external store with `useSyncExternalStore` and `localStorage` persistence. No
  Zustand, no domain data in client state. Overlay and active-navigation state
  remain component state.
- **Disabled placeholders carry their phase** in tooltips (Filter/Layout →
  Phase 03, Create → Phase 04, Open workspace → Phase 03) instead of pretending
  to work.
- **No new service dependencies**: runtime additions are Radix primitives
  (slot, tooltip, dialog, separator), cva/clsx/tailwind-merge, lucide-react,
  tw-animate-css and geist. No state, chart, icon or animation framework beyond
  what the UI uses.

### Blockers / risks / known failures

- `npx shadcn@latest init` cannot run non-interactively in this environment; it
  stalls before writing config. Workaround recorded above. Revisit if a future
  component should be pulled from the registry.
- No automated tests exist yet (no unit/component runner was configured in this
  milestone and none was specified). Verification is lint + typecheck + build +
  route smoke test + headless screenshots. Vitest/Playwright arrive with the
  data and graph milestones.
- Headless Chromium cannot emulate a viewport narrower than 500 px on this
  platform; sub-500 px behaviour is driven by standard Tailwind breakpoints and
  was reviewed in code. A real device check is recommended before beta.
- The light token set is defined but not selectable; appearance settings are a
  later milestone.
- `--destructive` is a grey placeholder until destructive flows add iconography
  and confirmation copy (see ADR 0001).
- `localStorage` stores layout preferences only. Private payload caching remains
  unimplemented and must follow the master plan when introduced.

### Next task

Dossier Phase 02 (shell) is folded into this milestone. The next coherent slice
is a product-owner choice between:

1. **M01 — identity and relational core** (Supabase auth, workspace membership,
   RLS, graph schema), which the master plan recommends before graph UI; or
2. **Phase 03 — Playground foundation** (React Flow canvas, node and edge
   primitives, pan/zoom, selection) using synthetic fixtures while AI stays off.

Recommendation: M01 first if real data is the priority; otherwise run a Phase 03
canvas spike with fixture nodes to validate the interaction model, keeping every
new surface on the tokens defined here. Do not begin either without an owner
decision.


### DEV-ENV-001 � Restore missing Next.js command (2026-12-13)

- Symptom: next dependency existed but node_modules/.bin/next.cmd was missing.
- Action: npm.cmd install restored local dependency executables; no tracked package files changed.
- Verification: next.cmd --version reported 16.5.1; npm.cmd run dev reported Ready and served on http://localhost:3000.
- Outstanding: npm reported ESLint peer warnings, a locked SWC cleanup file, and 3 audit findings (1 moderate, 2 critical). Dependency remediation is a separate task.
- Next: continue local development; review dependency audit findings separately.
