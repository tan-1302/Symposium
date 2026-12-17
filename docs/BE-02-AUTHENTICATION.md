# BE-02 — Authentication, Workspace Isolation and Security

**Milestone:** BE-02 + BE-02-R1. **Branch:** `backend-dev`, reviewed and merged
into `main` (2026-12-17) alongside FE-03C and FE-03D.
**Status:** implemented, verified locally against the Supabase local stack and
re-verified on the merged `main` tree; frontend integration (FE-11) remains
deferred.

This document describes the server-side authentication foundation added on top
of BE-01/BE-01-R1 and FE-03B. The demo frontend still runs on IndexedDB and is
not connected to PostgreSQL or Supabase Auth. Existing browser DTO field names
and `GraphManagementRepository` contracts are unchanged.

---

## 1. Architecture

```text
Browser / future FE-11
  -> Next.js Route Handlers (/api/v1/auth/*, /api/v1/profile)
       -> @supabase/ssr createServerClient (per request, PKCE, HttpOnly cookies)
            -> Supabase Auth (email + password, confirmation, reset)
            -> Supabase PostgREST
                 -> public tables (RLS) + api schema RPCs (security definer)
       -> AuthService + provisioning/authorization helpers (src/server/auth)
            -> api.get_session_context / api.bootstrap_account (user JWT)
            -> public.profiles self read/update (RLS + column grants)
```

- Supabase Auth is the only identity/password authority. No password, token,
  refresh token or service-role key is stored in Symposium application tables,
  returned in a response body, put in a URL or logged.
- `src/server/auth/*` and `src/server/http/*` are server-only; browser modules
  never import them. The demo composition (`DemoApplicationProvider`) is
  untouched.

### Dependencies added

| Package | Version | Purpose |
| --- | --- | --- |
| `@supabase/supabase-js` | `2.120.1` (exact) | Auth + PostgREST client |
| `@supabase/ssr` | `0.12.7` (exact) | Official Next.js cookie-based SSR session integration |

No new auth provider, database or architectural framework was introduced.

---

## 2. Environment variables

All placeholders are in `.env.example`; real values belong in an ignored
`.env.local`. **Never commit keys or local secrets.**

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE` | no (default `demo`) | `api` enables server auth/database composition; `demo` keeps IndexedDB and never composes real auth |
| `NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL` | in `api` mode | future HTTP adapter base URL (existing BE-01 rule) |
| `SYMPOSIUM_DATABASE_URL` | in `api` mode | server-only database configuration (existing BE-01 rule) |
| `NEXT_PUBLIC_SUPABASE_URL` | in `api` mode | public Supabase project URL (local `http://127.0.0.1:54321`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | in `api` mode | public publishable key from `npx supabase@3.6.0 status` |
| `APP_ORIGIN` | in production `api` mode | canonical origin for email redirects and origin validation (local optional, e.g. `http://localhost:3000`) |
| `SUPABASE_SECRET_KEY` / `SYMPOSIUM_SERVICE_ROLE_KEY` | no | server-only privileged tasks only; not used by normal auth or provisioning |
| `SYMPOSIUM_DEPLOYMENT` | no (default `development`) | `production` forces secure cookies and requires `APP_ORIGIN`; production + demo fails closed |
| `SYMPOSIUM_SUPABASE_URL` | legacy/optional | BE-01 server database URL fallback; `NEXT_PUBLIC_SUPABASE_URL` is canonical for auth |

`resolveServerConfiguration` (unit-tested) validates absolute HTTP(S) URLs,
rejects embedded credentials, requires the Auth URL/key in `api` mode, requires
`APP_ORIGIN` for production `api`, and keeps `auth` null in demo mode. Auth
configuration errors never echo secret values.

---

## 3. Server auth modules

| File | Responsibility |
| --- | --- |
| `src/server/config.ts` | fail-closed runtime/database/auth configuration |
| `src/server/auth/server-client.ts` | per-request `createServerClient` (PKCE, cookies), `buildAuthCookieOptions` |
| `src/server/auth/service.ts` | `AuthService`: register/login/logout/session/refresh/verify/reset/password/profile |
| `src/server/auth/provisioning.ts` | `deriveProvisioningNames`, `mapSessionContext`, `ensureAccountProvisioned` |
| `src/server/auth/authorization.ts` | derived request context, role permissions, workspace/entity access helpers |
| `src/server/auth/errors.ts` | Supabase Auth error → shared `SymposiumError` (safe messages only) |
| `src/server/auth/redirect.ts` | `safeNextPath`, `resolveAppOrigin`, `buildAuthCallbackUrl` |
| `src/server/auth/route-support.ts` | per-route auth config, CSRF check, client/service construction |
| `src/server/http/csrf.ts` | exact same-origin check for cookie mutations |
| `src/server/http/responses.ts` | `{data}`/`{error}` envelopes, no-store headers, JSON body limits |
| `src/app/api/v1/auth/**/route.ts`, `src/app/api/v1/profile/route.ts` | thin HTTP route handlers |

---

## 4. Session management

- Each request constructs a fresh `createServerClient` with `flowType: "pkce"`,
  `detectSessionInUrl: false`, `persistSession: true`, `autoRefreshToken: true`.
- Cookies: `Path=/`, `SameSite=Lax`, `HttpOnly=true`, `Secure` only when
  `SYMPOSIUM_DEPLOYMENT=production` (so local production-build smoke tests over
  HTTP work while real production is strict). `@supabase/ssr` writes the session
  in its standard possibly-chunked cookie format.
- Server identity verification uses `auth.getUser()` (validated against the
  Supabase Auth server), never client-supplied ids or an unverified session
  object.
- `GET /api/v1/auth/session` restores the context (and repairs provisioning if
  needed). `POST /api/v1/auth/refresh` forces session refresh and rotates the
  stored cookies. Expired/tampered/invalid cookies result in a typed 401
  `unauthenticated` envelope; Supabase `getUser`/refresh enforces token expiry.
- Logout calls `auth.signOut({ scope: "local" })`, clears the stored session
  cookies and rejects later access to the old cookie.
- Tokens never appear in JSON bodies. Responses set `Cache-Control: private,
  no-store, max-age=0`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`
  and `Referrer-Policy: no-referrer`.

### CSRF, origins and redirects

- All mutating auth/profile routes require an exact `Origin` header matching the
  request origin or configured `APP_ORIGIN`; missing or cross-site origins get a
  403 envelope. Safe GET routes do not require Origin.
- Auth email links always carry `next` as a site-relative path. `safeNextPath`
  rejects external URLs, protocol-relative URLs, backslashes, control characters
  and origin escapes; the callback falls back to `/`.
- `buildAuthCallbackUrl` uses the validated app origin; production requires
  `APP_ORIGIN`, local development may derive a localhost/127.0.0.1 origin.

---

## 5. Authentication endpoints

All responses use `{ "data": ... }` or
`{ "error": { "code", "message", "requestId", "fieldErrors?" } }` and are
dynamic/no-store.

| Method & path | Auth | Origin | Request | Success |
| --- | --- | --- | --- | --- |
| `POST /api/v1/auth/register` | none | required | `{email, password, username, workspaceName?}` | `202 {data:{status:"verification_required"}}` (or `201 SessionContext` if confirmation disabled) |
| `POST /api/v1/auth/login` | none | required | `{email, password}` | `200 SessionContext` |
| `POST /api/v1/auth/logout` | cookie | required | — | `200 {data:{signedOut:true}}` |
| `GET /api/v1/auth/session` | cookie | not needed | — | `200 SessionContext` or `401 unauthenticated` |
| `POST /api/v1/auth/refresh` | cookie | required | — | `200 SessionContext`, rotated cookies |
| `POST /api/v1/auth/verify-email` | none | required | `{email, token}` (OTP) | `200 SessionContext` |
| `POST /api/v1/auth/resend-verification` | none | required | `{email}` | `202 {data:{status:"accepted"}}` |
| `POST /api/v1/auth/password-reset` | none | required | `{email}` | `202 {data:{status:"accepted"}}` (generic) |
| `POST /api/v1/auth/password-update` | cookie | required | `{password}` | `200 {data:{updated:true}}` |
| `GET /api/v1/auth/callback` | PKCE verifier cookie | not needed | Supabase verification redirect (`code`, or `token_hash` + `type`; `?format=json`) | `303` to safe `next` (default `/playground`; recovery `/reset-password`) or JSON envelope |
| `GET /api/v1/profile` | cookie | not needed | — | `200 Profile` |
| `PATCH /api/v1/profile` | cookie | required | `{expectedVersion, username?, bio?, avatarPath?}` | `200 Profile` |

`AuthService` maps Supabase errors to shared codes: invalid credentials/session
→ `unauthenticated` (401), unconfirmed email/reauth → `forbidden` (403), weak
password/OTP/same-password → `validation` (422), rate limits → `rate_limited`
(429), 5xx → `transient` (503), unknown → `internal` (500). Provider messages
are never copied into responses. Registration, password reset and resend use
generic outcomes to avoid account enumeration.

Local Supabase Auth config: email confirmations **enabled**, minimum password
**8** with `letters_digits`, `secure_password_change` enabled, refresh-token
rotation enabled; local Mailpit receives signup confirmation and recovery
emails at `http://127.0.0.1:54324`. Local `email_sent` limit is raised to 50 so
deterministic tests can request multiple emails; production keeps strict limits.

---

## 6. Profile and identity contracts

Additive schemas in `src/domain/identity.ts` (existing `appSessionSchema` is
unchanged and strict):

- `profileSchema`: `{ userId, email, username, bio, avatarPath|null, version,
  createdAt, updatedAt }` — `email` comes from verified Supabase Auth and is
  returned only to that same user; it is never stored in `public.profiles`.
- `sessionContextSchema`: `{ session: AppSession, profile: Profile }` — returned
  by auth endpoints.
- Input schemas: `registerInputSchema`, `loginInputSchema`,
  `verifyEmailInputSchema`, `resendVerificationInputSchema`,
  `passwordResetInputSchema`, `passwordUpdateInputSchema`,
  `updateProfileInputSchema`.
- `usernameSchema` mirrors the database format; `passwordSchema` mirrors the
  local Supabase policy (8–72 chars, letter + digit); email is trimmed/lowercased.

Editable profile fields in BE-02: `username`, `bio`, `avatarPath` only.
`PATCH /api/v1/profile` requires `expectedVersion`, updates with `.eq("version",
expectedVersion)` under RLS + column grants, maps stale versions to `conflict`
(409), rejects extra fields such as `userId` (422), and relies on the database
trigger to bump `version`/`updated_at`. Preferences/settings and admin controls
remain later milestones.

---

## 7. Registration, verification and workspace provisioning

1. `POST /api/v1/auth/register` validates input and calls Supabase
   `signUp({ email, password, options: { data: { username, workspace_name },
   emailRedirectTo } })`. No password or token is stored or logged.
2. With email confirmations enabled, Supabase creates the auth user, sends a
   confirmation email through local Mailpit, and returns no session. The API
   responds `202 {data:{status:"verification_required"}}`. Duplicate email
   responses are generic (no account enumeration).
3. The user follows the email link to Supabase `/auth/v1/verify`; Supabase
   redirects to `/api/v1/auth/callback?code=…&next=/playground` (or
   `/reset-password` for recovery). The callback exchanges the PKCE code (or
   verifies `token_hash`), sets the HttpOnly session cookies and calls
   `ensureAccountProvisioned`.
4. `ensureAccountProvisioned` reads `api.get_session_context()`. If NULL, it
   calls `api.bootstrap_account(username, workspaceName)` with the verified user
   JWT. `private.provision_account` serializes concurrent attempts with an
   advisory lock, commits profile + private workspace + owner membership in one
   transaction, repairs a missing owner membership/profile on retries, and is
   idempotent. If the preferred metadata username conflicts, the server retries
   once with a deterministic `user_<12hex>` fallback; 409/validation errors are
   handled safely.
5. `POST /verify-email` supports the 6-digit email OTP route; `resend-verification`
   resends the signup email; `login` rejects unconfirmed email with 403 and
   maps bad credentials to a generic 401. After login/session restore the same
   provisioning recovery applies.
6. Password reset sends a recovery email via Supabase; the recovery callback
   establishes a short-lived authenticated session, and `password-update` calls
   Supabase `updateUser({password})` (the local config also enables
   `secure_password_change`). The integration test verifies the old password
   stops working.

---

## 8. Authorization architecture

`createAuthorizedContext(session)` derives `{ userId, workspaceId, role,
permissions }` from the server-verified session context. `permissionsForRole`
maps owner/admin/member to `{canRead, canWrite, canArchive,
canRevealOwnResearch, canManageWorkspace}` (only owner can manage the workspace;
no collaboration roles beyond the existing schema).

Helpers in `src/server/auth/authorization.ts`:
- `resolveAuthorizedWorkspace(context, requestedId?)` — never trusts a client
  workspace id; mismatches return `not_found` (404).
- `requirePermission(context, permission)` — typed `forbidden` when denied.
- `requireEntityAccess(supabase, context, table, entityId)` and convenience
  wrappers for observations/connections/research entries — queries the
  user-scoped Supabase client filtered by the derived workspace while RLS
  remains the final enforcement; absent/other-workspace entities are `not_found`.
- `requireSessionContext()` (AuthService) is the protected-operation gate used by
  all auth/profile routes; future services must call it (or consume an
  authorized context built from it) before touching data.

Client-supplied user ids, workspace ids and role fields are never used for
authorization. The profile API rejects unknown fields; all RPCs derive the actor
from `auth.uid()`.

---

## 9. PostgreSQL RLS, grants and migration 007

Migration `20261216120000_be02_authentication_and_authorization.sql` is additive
(001–006 untouched; no table dropped):

- **Provisioning recovery:** `private.provision_account` skips an existing
  profile instead of re-inserting, repairs a missing owner membership for an
  existing owned workspace, and preserves the advisory lock + single transaction.
- **New RPC `api.get_session_context()`:** security definer, `search_path = ''`,
  derives actor from `auth.uid()`, returns only the actor's own allowlisted
  profile/workspace/role JSON (or NULL when unprovisioned). Execute granted to
  `authenticated`/`service_role`; revoked from `public`/`anon`.
- **Stricter layout RLS:** `graph_layouts_select_own` requires both
  `user_id = auth.uid()` and `private.is_workspace_member(workspace_id)`;
  `graph_layout_positions_select_own` also requires workspace membership.
- **Workspace identity trigger:** `workspaces_identity_guard` rejects changes to
  `id`, `owner_id` or `created_at` with `SY002`, including privileged paths.
- **Function privileges:** every function in `private` has PUBLIC/anon/
  authenticated execute revoked (fixing default-PUBLIC execution on helpers and
  trigger functions); only `private.is_workspace_member(uuid)` is re-granted to
  `authenticated` for RLS, and provisioning/purge helpers are limited to
  `service_role`. BE-02-R1 additionally restores explicit `service_role` execute
  on the constraint/trigger validation helper chain (see §12) and replaces the
  ineffective schema-scoped default-privilege statements with a role-level
  default revoke.

> **BE-02-R1 corrections:** the original migration 007 claim that
> `api` schema default privileges were "locked down" was inaccurate; see §12.

RLS/grant audit of existing tables:

| Object | Policies/grants |
| --- | --- |
| `public.profiles` | RLS self SELECT + self UPDATE policies; column grants only username/bio/avatar_path/preferences; `user_id`, version/timestamps server-owned; DB trigger bumps version |
| `public.workspaces` | RLS member SELECT; SELECT-only grant for authenticated; no UPDATE/INSERT/DELETE grants; owner_id/id/created_at immutable trigger |
| `private.workspace_members` | RLS enabled, no policies, no browser grants; provisioning only |
| `observations`, `connections`, `connection_members` | RLS workspace-member SELECT; SELECT-only grants; writes only through RPCs with actor/membership/version checks |
| `research_entries` | RLS workspace-member SELECT; SELECT-only grant; mutations via RPCs |
| `graph_layouts`, `graph_layout_positions` | RLS personal + workspace membership SELECT; SELECT-only grants; layout RPCs enforce expected version |
| `private` revision/reveal/source/idempotency tables | RLS enabled (no policies), no anon/authenticated table privileges; service-role/security-definer only |

`private` remains outside `api.schemas`. BE-02 originally exposed the whole `api`
schema so server clients could forward the verified user JWT; BE-02-R1 narrowed
this to the dedicated `auth_api` schema (§12) so only the two session-bootstrap
wrappers are reachable over PostgREST. Anonymous execute is revoked, and every
exposed function is security definer with explicit membership/actor checks.
Normal auth/provisioning uses the publishable key + user JWT, never the
service/secret key.

---

## 10. Stage 2 research security

- `api.get_learning` remains the only browser-accessible research projection and
  is allowlisted; locked Stage 2 responses contain `{state:"locked",
  revisionId}` with no content and no post-reveal sources. Canaries
  `STAGE2_CANARY_DO_NOT_LEAK` / `POST_REVEAL_SOURCE_CANARY` are asserted absent
  in pgTAP, `db:verify`, and the authenticated direct-RPC integration checks.
- `api.reveal_learning` requires exact `(workspace, actor, entity, revision)`
  membership; the integration test verifies user B cannot reveal or read user A
  learning and that A's locked state remains unchanged after the failed attempt.
- `private` revision/reveal/source tables are not exposed through PostgREST and
  have no authenticated grants. Direct API calls to `rpc/get_learning` for
  another workspace are refused; direct `api` calls without a verified JWT are
  refused.
- BE-02 does not implement the full research/reveal workflow (BE-04); it only
  preserves and tests the existing gate under authenticated access.

---

## 11. Demo and production separation

- Demo mode remains the default and uses the existing IndexedDB runtime. Real
  auth config is never composed in demo mode (`resolveServerConfiguration`
  returns `auth: null`); auth/profile route handlers return a 503 envelope when
  auth is not configured instead of falling back to demo identities.
- API mode fails closed when `SYMPOSIUM_DATABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is
  missing; production api additionally requires `APP_ORIGIN` and uses Secure
  cookies; production + demo is rejected.
- No frontend source was modified; the Playground/demo controls and existing
  IndexedDB data remain untouched. Actual FE-11 auth UI/route guards are future
  frontend work (`docs/BE-02-HANDOFF.md`).

---

## 12. BE-02-R1 security corrections

Migration `20261216130000_be02_r1_security_corrections.sql` is forward-only
(001–007 untouched) and corrects the findings raised by the independent BE-02
review.

**Narrow exposed surface (`auth_api`).** `supabase/config.jsonc` no longer lists
`api` in `api.schemas`; it exposes `public`, `graphql_public` and the new
`auth_api` schema. `auth_api` contains exactly two `security definer` wrappers
with `search_path = ''` that forward to the existing implementations:

| Function | Purpose | Execute granted to |
| --- | --- | --- |
| `auth_api.get_session_context()` | thin wrapper over `api.get_session_context()` | `authenticated`, `service_role` |
| `auth_api.bootstrap_account(text, text)` | thin wrapper over `api.bootstrap_account()` | `authenticated`, `service_role` |

Schema `usage` and function `execute` are revoked from `public`/`anon`. The
broad `api` schema (all BE-01/BE-02 business RPCs, including graph/research/
layout writes) and `private` stay unexposed, so `create_observation`,
`create_connection`, `create_research_entry`, `update_*`/`delete_*`,
`patch_layout`, `get_graph_snapshot`, `get_learning` and `reveal_learning` are
**not** reachable over PostgREST. Server provisioning calls
`supabase.schema("auth_api")`; generated types now describe `public + auth_api`.

**`service_role` helper privileges restored.** Migration 007 revoked PUBLIC
execute on every `private` helper, which also removed `service_role`'s inherited
execution and broke privileged table operations that evaluate those helpers in
CHECK constraints and triggers. Migration 008 grants explicit `service_role`
execute for the complete chain: `tags_within_limits`,
`text_array_within_limits`, `link_style_is_valid`, `viewport_is_valid`,
`latex_violation`, `doc_url_is_safe`, `tiptap_node_allowed`,
`tiptap_child_allowed`, `tiptap_node_violation`, `tiptap_attrs_violation`,
`tiptap_marks_violation`, `rich_doc_violation`, `assert_rich_doc`.
`anon`/`authenticated` remain denied on all of them, and `private` stays
unexposed.

**Effective default privileges.** The schema-scoped
`ALTER DEFAULT PRIVILEGES IN SCHEMA private/api ... REVOKE EXECUTE` statements in
migration 007 had no effect in this stack: new functions were still created with
`proacl = NULL` and were executable by `anon`, `authenticated` and
`service_role`. Migration 008 uses
`alter default privileges for role postgres revoke execute on functions from public;`.
A rollback-safe pgTAP probe creates throwaway functions in `private`, `auth_api`
and `api` and asserts `anon`/`authenticated`/`service_role` cannot execute them
while the owner still can, then drops them. **Future migrations must therefore
grant execution explicitly.**

**NULL-safe validation (previously open BE-01 findings).**

| Function | Change |
| --- | --- |
| `private.link_style_is_valid(jsonb)` | returns an explicit boolean: `null` style stays valid for structured Connections, but a JSON `null`/missing/wrong-type `tone`, `weight` or `dash` returns `false` (previously SQL `NULL`, which passes `CHECK`/`IF NOT`) |
| `private.tiptap_attrs_violation(jsonb)` | `entityRef` must be exactly `{type, id}` with string `type` in `observation|connection` and UUID `id`; missing/null/invalid values or extra keys return `invalid_entity_ref` |
| `private.tiptap_marks_violation(jsonb)` | requires an explicit allowlisted mark `type` (previously `NULL NOT IN (...)` bypassed), object-or-absent `attrs`, safe link `href`, and explicit `_blank`/`_self` targets |
| `api.create_research_entry(...)` | requires explicit non-null `entityRef.type`/`entityRef.id` (`SY006`) and a research `type` (`SY005`) instead of letting `NULL NOT IN (...)` fall through |

These are covered by `supabase/tests/09_be02_r1_security_test.sql` (61
assertions) plus the existing suites.

**Audit of remaining `NOT IN` sites.** Every remaining `not in (...)` occurrence
in `private`/`api` was re-checked and is already NULL-safe:
`api.create_observation`/`api.create_connection` guard `v_kind is null or ...`
(BE-01-R1 F1), `api.get_layout`/`api.patch_layout` guard `p_view_key is null or`,
`private.begin_idempotent` guards `p_operation is null or`, and
`private.rich_doc_violation`/`private.tiptap_node_violation` apply `not in` only
to `jsonb_object_keys(...)`, which never yields NULL. The new
`link_style_is_valid`, `tiptap_attrs_violation`, `tiptap_marks_violation` and
`create_research_entry` bodies check `jsonb_typeof`/`is null` before every list
comparison.

---

## 13. Local verification

```powershell
# 1. Local database + Auth stack (Docker Desktop)
npx --yes supabase@3.6.0 start
npx --yes supabase@3.6.0 db reset        # 8 migrations + deterministic seed

# 2. Database gates
npm run db:test                          # pgTAP 9 files / 287 assertions
npm run db:verify                        # 18/18 mapping + FE-03B compatibility
npm run db:concurrency                   # 5/5 two-session scenarios
npm run db:types && npm run db:types:check

# 3. Build and run the production server in api mode (PowerShell example)
npm run build
$env:NEXT_PUBLIC_SYMPOSIUM_DATA_MODE = "api"
$env:NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL = "http://127.0.0.1:3000/api/v1"
$env:SYMPOSIUM_DEPLOYMENT = "development"
$env:SYMPOSIUM_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
$env:NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "<from npx supabase@3.6.0 status>"
$env:APP_ORIGIN = "http://127.0.0.1:3000"
npm run start -- -p 3000                 # separate terminal

# 4. Authenticated acceptance (separate terminal with the same key/URL env)
npm run verify:be02                      # 51 checks (narrow auth_api surface)
```

`verify:be02` creates timestamped synthetic users, reads confirmation/reset
emails from local Mailpit, follows real Supabase Auth links with a cookie jar,
runs direct PostgREST isolation checks with real user JWTs, and verifies locked
Stage 2 canaries. `npm run db:reset` removes all synthetic accounts. No real
secret or key is committed; only placeholder env names are in `.env.example`.

Unit/contract tests: `npm test` (29 files / 182 tests) cover configuration
fail-closed behavior, redirect safety, auth error mapping, provisioning recovery,
authorization helpers, CSRF/response envelopes, identity schemas and AuthService
flows alongside all existing FE-03A/FE-03B/BE-01 suites. `npm run lint`,
`npm run typecheck` and `npm run build` pass. Existing frontend browser
regression `npm run verify:fe03b` passed **22/22 checks** in demo mode against
the production build (Playground/IndexedDB experience preserved).

---

## 14. Known limitations and deferred work

- **FE-11 UI/proxy not implemented:** no actual login/register/reset pages or
  page-level session proxy were added; the demo frontend remains untouched.
  `docs/BE-02-HANDOFF.md` documents the integration procedure and DTOs.
- **No graph/research write RPCs or HTTP endpoints were added in BE-02.** The
  compatibility checks for FE-03B's `GraphManagementRepository` remain
  schema-level; BE-03/BE-04 own the management/update/archive/search endpoints.
- **Email OTP `verify-email` route:** local default email templates use the
  confirmation link/PKCE flow (tested end-to-end). The OTP endpoint is
  implemented for templates that include a code; an invalid-code test is
  included, while a successful OTP code flow depends on template configuration.
- **Session expiry:** token expiry/refresh validation is delegated to Supabase
  Auth (`getUser`/refresh) and covered by tampered/expired-token rejection and a
  forced refresh test; a wall-clock 1-hour expiry wait is not part of local CI.
- **Rate limits:** Supabase Auth rate limits are the primary throttle; the local
  email limit is raised for deterministic tests. No additional custom rate
  limiter or CAPTCHA was added.
- **BE-01-R1 NULL-validation follow-ups were fixed in BE-02-R1** (migration 008,
  §12): `link_style_is_valid`, `tiptap_attrs_violation` entityRef checks, marks
  validation and `create_research_entry` entity/type validation. Broad write RPCs
  remain unexposed over HTTP, so this fix is defense-in-depth until BE-03/BE-04
  add write endpoints.
- **Exposed `auth_api` surface is deliberately minimal:** adding another
  PostgREST-reachable RPC in future requires either extending `auth_api` with an
  explicit wrapper + grant or a separately reviewed schema-exposure decision; the
  broad `api` schema must stay out of `api.schemas`.
- **Future functions are deny-by-default:** the role-level default-privilege
  revoke means every new migration must `grant execute` explicitly, otherwise
  even the intended role cannot call the function.
- **Local keys/services bind `0.0.0.0`** with shared development keys; never
  expose the local stack or reuse its keys in production. No hosted project or
  production email/provider credentials exist.
- Password reset/update relies on Supabase Auth and a recovery session; a
  mandatory current-password re-entry is not required in BE-02 (`secure_password_change`
  is enabled in local Auth). Account deletion/export remain later milestones.

