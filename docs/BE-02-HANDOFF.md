# BE-02 — Frontend (FE-11) Integration Handoff

**From:** System 2 (backend). **To:** System 1 (frontend, FE-11 authentication
interfaces). **Status:** backend foundation complete, verified locally and merged
into `main` (2026-12-17); no frontend source was changed and the running demo
still uses IndexedDB.

Read alongside `docs/BE-02-AUTHENTICATION.md` (architecture and RLS) and
`docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` C05.

---

## 1. What exists now

- Server-side Supabase Auth (email + password) with registration, email
  confirmation, login, logout, session restore/refresh, password reset, secure
  password update and verified identity retrieval.
- Private workspace provisioning (`profiles` + `workspaces` +
  `private.workspace_members` owner row) through an idempotent, recoverable
  transaction.
- Additive browser-safe schemas in `src/domain/identity.ts` (no existing field,
  enum or `AppSession` change).
- Server authorization context/helpers in `src/server/auth/authorization.ts` for
  future graph/research/notes endpoints.
- No frontend provider change: `DemoApplicationProvider` and IndexedDB demo
  identities are untouched and remain the default. API mode still fails closed
  and no FE-11 screens exist yet.

---

## 2. HTTP interfaces (relative to `/api/v1`)

All responses use `{ "data": ... }` or
`{ "error": { "code", "message", "requestId", "fieldErrors?" } }`. Headers:
`Cache-Control: private, no-store, max-age=0`, `X-Content-Type-Options:
nosniff`. Auth cookies are `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` only
for production deployments.

| Method & path | Auth | Origin | Body | Success data |
| --- | --- | --- | --- | --- |
| `POST /auth/register` | none | required | `RegisterInput` | `202 {status:"verification_required"}` (or `201 SessionContext` if confirmations disabled) |
| `POST /auth/login` | none | required | `LoginInput` | `SessionContext` |
| `POST /auth/logout` | cookie | required | none | `{signedOut:true}` |
| `GET /auth/session` | cookie | not required | none | `SessionContext` |
| `POST /auth/refresh` | cookie | required | none | `SessionContext` (rotates cookies) |
| `POST /auth/verify-email` | none | required | `{email, token}` | `SessionContext` |
| `POST /auth/resend-verification` | none | required | `{email}` | `{status:"accepted"}` (202) |
| `POST /auth/password-reset` | none | required | `{email}` | `{status:"accepted"}` (202) |
| `POST /auth/password-update` | cookie | required | `{password}` | `{updated:true}` |
| `GET /auth/callback?code=…&next=…` | PKCE cookie | GET | query | `303` redirect to safe internal `next` (default `/playground`; recovery `/reset-password`) or JSON with `?format=json` |
| `GET /profile` | cookie | not required | none | `Profile` |
| `PATCH /profile` | cookie | required | `{expectedVersion, username?, bio?, avatarPath?}` | `Profile` |

Because the session is cookie-based, browser requests must be same-origin; the
browser automatically sends `Origin` on POST/PATCH/DELETE, which the server
checks. Direct server-to-server/curl tests must send an explicit matching
`Origin`. Do not send or store tokens in JS/localStorage — the server keeps them
in HttpOnly cookies.

### Shared additive schemas (`src/domain/identity.ts`)

```ts
// Existing unchanged:
// AppSession { userId, workspaceId, role, displayName, workspaceName }

// Additive:
type Profile = {
  userId: UUID; email: string; username: string; bio: string;
  avatarPath: string | null; version: number;
  createdAt: ISODate; updatedAt: ISODate;
};

type SessionContext = { session: AppSession; profile: Profile };
type RegisterInput = { email: string; password: string; username: string; workspaceName?: string };
type LoginInput = { email: string; password: string };
type UpdateProfileInput = {
  expectedVersion: number;
  username?: string; bio?: string; avatarPath?: string | null;
};
```

Rules: email is trimmed/lowercased; username matches the DB format
(2–32 lowercase letters/numbers/dot/underscore/hyphen, start/end alphanumeric);
password 8–72 chars with a letter and digit; profile PATCH accepts only
`username`, `bio`, `avatarPath` plus `expectedVersion`. `AppSession`/`SessionContext`
contain no password or token fields.

---

## 3. Session and error behaviour

- After login/verification the safe context is `{ session, profile }`. Map it to
  `AppSession`/runtime session for FE-11; `displayName` is the profile username
  and `workspaceName` the private workspace name. There is no collaboration/
  workspace switching in BE-02 (one private workspace per account).
- On page load call `GET /auth/session`. A 401 `unauthenticated` means render the
  auth flow; on success restore the context. Call `POST /auth/refresh` when you
  need a forced rotation before sensitive actions; the server client also
  refreshes automatically when `getUser()` runs on any API route.
- Logout clears the session; always clear frontend query/cache/editor state on
  logout or account switch (C06 T10). Demo mode session switching remains
  separate and must not call these endpoints.
- CSRF: any POST/PATCH without an allowed `Origin` returns `403 forbidden`; no
  state changes occur. Never bypass by calling Supabase directly from the
  browser for mutations.
- Safe redirects: email links carry `next` as an internal path; callbacks reject
  external/protocol-relative/backslash/control-character values and fall back to
  `/`. Keep `next` values internal.
- Error codes/statuses: `invalid_request` 400 (malformed JSON/body), `validation`
  422 (schema/weak password/OTP), `unauthenticated` 401 (bad credentials, expired
  or tampered session), `forbidden` 403 (CSRF/origin, unconfirmed email,
  reauthentication/role), `conflict` 409 (stale profile version), `rate_limited`
  429 (Supabase Auth limits), `transient` 503 (Auth not configured/unavailable).
  Messages are safe generic strings; branch on `code` and `fieldErrors`, never
  parse provider text.

---

## 4. Registration / verification / provisioning workflow

1. FE calls `POST /auth/register` with email/password/username/workspaceName.
   Server stores username/workspace name in Supabase user metadata and sets the
   email redirect to `/api/v1/auth/callback?next=/playground`. Response is
   `202 {status:"verification_required"}` (generic even for duplicate email).
2. Show the "check your email" screen; offer resend via
   `POST /auth/resend-verification`.
3. The user opens the Mailpit/Supabase confirmation link. Supabase verifies and
   redirects to the backend callback; the backend exchanges PKCE, sets HttpOnly
   session cookies, provisions profile + private workspace + owner membership
   idempotently and redirects to the safe `next` route. For FE-11 this means a
   route handler redirect lands on `/playground` (or the `next` path); FE-11 may
   add its own post-auth landing once wired, keeping `next` internal.
4. `GET /auth/session` returns the provisioned `SessionContext`. If a verified
   user somehow lacks provisioning (e.g., direct Supabase signup or interrupted
   earlier call), the same session/login call repairs it automatically.
5. Recovery: `POST /auth/password-reset` sends a Mailpit/Supabase recovery link
   with `next=/reset-password`; the callback establishes a recovery session; the
   reset page calls `POST /auth/password-update` with the new password, then
   logout/login.
6. Login: `POST /auth/login`; unconfirmed email → `forbidden`; invalid
   credentials → generic `unauthenticated`.

---

## 5. Required environment configuration

Server (`.env.local`, never committed):
`NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=api`, `NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL`,
`SYMPOSIUM_DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; production additionally
`SYMPOSIUM_DEPLOYMENT=production` and `APP_ORIGIN`. `SUPABASE_SECRET_KEY` is
server-only and not required for user flows. Demo mode ignores auth config and
must remain the default for the current demo build.

Local values (placeholders only in `.env.example`): obtain the publishable key
from `npx supabase@3.6.0 status`; Mailpit is at `http://127.0.0.1:54324`; the
local Auth site URL/redirect allowlist includes localhost/127.0.0.1:3000 and
callback paths. Do not add real keys to tracked files.

---

## 6. Frontend integration procedure (FE-11)

1. Keep the existing demo provider and `ApplicationRuntime` for demo mode. Add
   an API-mode auth adapter/port that calls the `/api/v1/auth/*` endpoints with
   `credentials: "same-origin"` and maps envelope errors to `SymposiumError`.
2. Extend `IdentityPort` (or add an auth port) with register/login/logout/session/
   verify/reset/resend/password-update/profile methods; the mock implementation
   can simulate outcomes, while API mode uses HTTP. Do not import `src/server/*`
   or Supabase keys into browser modules; only public env names belong in the
   client config.
3. Add `/login`, `/register`, `/reset-password` pages outside the workstation
   shell (FE-11), loading/error/verification states, no real emails from demo.
   Add a server-side proxy/middleware refresh only when page-level SSR auth is
   introduced; API routes already restore/refresh cookies server-side.
4. On boot in API mode call `GET /auth/session` before protected screens; clear
   query cache/editor state on logout/account switch; never trust URL/body
   `userId`/`workspaceId` — use the returned `session`/`profile`.
5. Add FE contract tests for the HTTP adapter using the local backend or a
   deterministic fetch fake; keep existing demo/IndexedDB tests passing. Run
   `npm run verify:be02` locally as the backend acceptance reference.
6. Do not modify backend migrations/keys; coordinate any shared DTO addition
   through `src/domain/identity.ts` and the contract docs.

---

## 7. Remaining backend dependencies / deferred items

- **BE-03/BE-04:** graph entity management/update/archive/search HTTP endpoints
  and research/reveal HTTP endpoints are not implemented; FE-03B screens remain
  demo/IndexedDB until those backend services exist. `GraphManagementRepository`
  compatibility is schema-level only.
- **FE-11:** actual auth UI, route guards and optional page-level proxy/session
  refresh are frontend work.
- **Password update reauth:** local Supabase has `secure_password_change`
  enabled; recovery sessions work for reset. FE-11 can add a current-password
  prompt if product requires it.
- **BE-01-R1 follow-ups fixed in BE-02-R1:** migration 008 makes
  `link_style_is_valid`, the TipTap entityRef/marks checks and
  `create_research_entry` entity/type validation NULL-safe, and the exposed
  PostgREST surface is narrowed to the `auth_api` schema (two session-bootstrap
  wrappers). The broad `api` write/read RPCs are **not** reachable over HTTP, so
  FE-11 needs no changes: the HTTP routes documented above are unchanged.
- No account export/deletion, admin/roles, MFA/OAuth or hosted Supabase in BE-02.
- Auth/profile routes are backend APIs only; no frontend provider was replaced
  and no Playground/IndexedDB data was changed.
