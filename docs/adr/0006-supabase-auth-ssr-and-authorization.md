# ADR 0006 — Supabase Auth SSR, user-JWT RPC access and authorization context

- **Status:** Accepted (BE-02 assignment, 2026-12-16)
- **Scope:** backend authentication/authorization foundation; no frontend UI
  rewrite and no change to FE-03A/FE-03B browser DTO field names.
- **Relates to:** ADR 0004, ADR 0005, C02/C03/C05, database guide D01/D02/D09,
  `docs/BE-02-AUTHENTICATION.md`, `docs/BE-02-HANDOFF.md`.

## Context

BE-01 provided profiles, workspaces, membership, RLS, security-definer RPCs and
an idempotent `api.bootstrap_account`. It deliberately left open how the Next.js
server calls `api.*` because the RPCs derive the actor from `auth.uid()`, and it
used no real authentication or session handling. BE-02 must add secure
registration/email/password/session/reset flows, private workspace provisioning
and a reusable authorization layer without connecting the demo frontend to the
database or exposing the service-role credentials to the browser.

## Decision

1. **Supabase Auth only, email/password initially.** Registration, login, logout,
   email confirmation (local Mailpit), resend verification, password reset,
   authenticated password update and identity retrieval use
   `@supabase/supabase-js` + `@supabase/ssr` (`0.12.7` / `2.120.1`). No OAuth,
   social login, MFA, custom auth provider or password storage in Symposium
   tables. Supabase Auth remains the password authority.
2. **Server-side SSR sessions with verified identity.** Every request creates a
   new `createServerClient` using the PKCE flow and Next.js cookies. Cookies are
   `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` when
   `SYMPOSIUM_DEPLOYMENT=production`. Identity is always checked with
   `auth.getUser()` on the server; `getSession`/client-supplied ids are never
   trusted for authorization. Sessions are restored/refreshed through the
   server client and `POST /api/v1/auth/refresh`; logout revokes locally and
   clears cookies. JWTs/refresh tokens never appear in response bodies or logs.
3. **CSRF, origin and redirect safety.** Cookie-authenticated mutations require
   an exact `Origin` match against the request origin or configured
   `APP_ORIGIN`; missing/cross-origin requests are rejected. Auth callbacks only
   accept site-relative `next` paths (no external/protocol-relative/backslash/
   control-character redirects). Production api deployments require
   `APP_ORIGIN`.
4. **Expose only a narrow `auth_api` schema, forward the user JWT.**
   `supabase/config.jsonc` exposes `public`, `graphql_public` and `auth_api` only
   (BE-02-R1). `auth_api` holds exactly two thin security-definer wrappers —
   `get_session_context()` and `bootstrap_account(text, text)` — that forward to
   the corresponding `api.*` RPCs, so the actor is still derived from `auth.uid()`
   inside the underlying function. The broad `api` schema (all BE-01/BE-02
   business RPCs, including graph/research/layout writes) and `private` stay
   outside `api.schemas`. The server calls `auth_api` through the user-scoped
   Supabase client with the publishable key. Anonymous execute is revoked on
   `api`/`private`/`auth_api`; every `private` function has PUBLIC execute
   revoked. Future-function default privileges are removed globally (role-level
   `ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`) because
   the schema-scoped form used in migration 007 did not take effect. Normal auth
   and provisioning never use the service role/secret key.
5. **Recoverable idempotent provisioning through the database transaction.**
   Signup stores `username`/`workspace_name` in Supabase user metadata.
   `private.provision_account`/`api.bootstrap_account` runs after a verified
   session or on first session restore, serialized by an advisory lock, and
   commits profile + private workspace + owner membership. Migration 007 repairs
   a missing owner membership or profile on retry; the server retries once with a
   deterministic UUID-derived fallback username if metadata collides.
6. **Server-derived authorization context.** `api.get_session_context()` returns
   only the actor's allowlisted profile/workspace/role fields. The server maps it
   through additive identity Zod schemas (`SessionContext`, `Profile`) and derives
   permissions from the stored role. Future services use the reusable
   `requireEntityAccess`/`resolveAuthorizedWorkspace`/`requirePermission` helpers;
   client-supplied workspace/entity/user ids are only checked against the derived
   context.
7. **Demo and production isolation.** Demo mode remains the frontend default and
   keeps IndexedDB identities. Real auth configuration is populated only in
   `api` mode; missing URL/publishable key fails closed, auth routes return 503
   in demo/unconfigured mode, and no path falls back to demo identities.
8. **Local email and password policy.** Local Supabase enables email
   confirmations, minimum 8 characters with `letters_digits`,
   `secure_password_change`, and raises the local email rate limit for
   deterministic tests. Mailpit (`http://127.0.0.1:54324`) replaces production
   email infrastructure locally.

## Consequences

- BE-02 adds `@supabase/ssr` and `@supabase/supabase-js`; lockfile is updated
  and the frontend demo bundle is unchanged.
- Server auth routes live under `/api/v1/auth/*` and `/api/v1/profile`; the
  actual FE-11 login/register/reset UI and page-level session proxy remain
  frontend work (`docs/BE-02-HANDOFF.md`).
- `GraphManagementRepository` management RPCs and `/api/v1/graph|observations|
  connections|research-entries` endpoints remain BE-03/BE-04 work.
- Existing pre-BE-02 R1 review items (NULL-sensitive style/entityRef validation)
  remain tracked for a follow-up migration.