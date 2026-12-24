# FE-11 Handoff — Administrative Interface

- **Branch:** `frontend-dev`
- **FE-11 checkpoint:** `70b5d3472012e3416568fb5db7b32ac99ebfd3f93cd0c28810d9ed9986233ed0`
- **Final closure commit:** the commit introducing this handoff (`git log -1` on `frontend-dev`).
- **Scope:** Protected administration: dashboard, user management, sponsored provider configuration, sponsorship management, usage policies, generation monitoring and audit. Includes auth/protected-route foundation shared with FE-10.
- **Status:** Implementation complete on `frontend-dev`; independent acceptance not claimed.

## 1. Entry points and layout

- `/admin` (`src/app/admin/layout.tsx`, `src/app/admin/page.tsx`) is a separate protected area with its own header (brand, account identity, Back to workspace, Sign out) and tabbed `AdminScreen` (`src/features/admin/components/admin-screen.tsx`):
  - Overview, Users, Providers, Sponsorship, Usage policies, Monitoring & audit.
  - Tabs are keyboard accessible (`ArrowLeft/Right`, `Home`, `End`) and expose `role="tablist"/"tab"/"tabpanel"`.
- Administration is **not** in the primary workstation navigation. `SidebarNav` appends an Administration link only when the authenticated account's `platformRole === "admin"`. Regular users never see it.
- Admin role is a **platform role** on the account record, independent of `AppSession.role: "owner"` (workspace ownership). Seeded demo administrator: Morgan Vale (`admin@symposium.test`, `@morgan.admin`, `platformRole: "admin"`). Regular seeded users: Avery Chen and Rowan Diaz (`platformRole: "user"`).

## 2. Authorization and security boundary

### Route protection

`AdminArea` (`src/features/admin/components/admin-area.tsx`) checks live auth state:

- `loading` → "Verifying administrator session..." (no admin screen mounted).
- `anonymous` → redirects to `/login?next=%2Fadmin` and renders sign-in required; no admin queries mount.
- `expired` → redirects to `/login?expired=1&next=%2Fadmin`; no admin queries mount.
- authenticated regular user → renders `admin-access-denied` with explanation; **children/admin screen are not mounted**, so no administrative data/queries are instantiated and no buttons are available. Includes link back to workspace / switch account.
- authenticated admin → renders admin chrome + children.

Redirect effects read `runtime.auth.getState()` (live shared runtime state) rather than a stale effect closure, preventing suspended/hidden Next.js route trees from replaying an outdated redirect after sign-in.

### Repository/service authorization

`MockAdminRepository` (`src/adapters/mock/indexeddb/mock-admin-repository.ts`) implements `AdminServiceApi`. Every public method:

1. Parses/validates input with strict Zod schemas (so tests use valid inputs for authorization checks).
2. Opens a transaction scoped to the required stores.
3. Re-reads the **persisted actor account** (`fe10:account:<actorId>`) inside the transaction via `assertActiveAdmin`, requiring `platformRole === "admin"` and `status === "active"`.
4. Fails closed with `forbidden` for unknown, disabled or regular-user actors.

No client-supplied role flag is trusted. Regular workspace owners calling admin methods directly are rejected for all 13 admin operations; a disabled administrator is also rejected.

### Self-promotion, sponsorship and privilege separation

- No API or UI can change `platformRole`; `updateProfile` uses `.strict()` and rejects `platformRole`/status-like fields; registration forces `platformRole: "user"`; role is not editable in admin.
- `setUserStatus` rejects changing the actor's own status and rejects changing any administrator account status; regular account disable/enable is confirmed and versioned.
- `setSponsorship` rejects targeting administrator accounts; granting sponsorship changes only a separate grant record and never changes the account's platform role. Sponsored users continue to receive `forbidden` from administration.
- Sponsored users never receive administrator credential metadata or values: the user-facing usage DTO has no admin masked suffix/secret fields; only admin provider endpoints return masked suffix.
- Protected research content is never loaded by admin code: user summaries contain account metadata + sponsorships; jobs are redacted summaries; audit stores primitive safe metadata only; overview reads only meta, `generationJobs`, `generationQuota` (no observations/connections/revisions/research/notes/attachments).

### Session/cache boundary

- Admin queries are keyed by actor ID and live in the route's provider QueryClient; sign-out clears/cancels queries and stores before redirect.
- Admin mutations bump authoritative revisions and invalidate admin queries; cross-tab admin mutations broadcast and invalidate same-actor admin queries.
- Sponsorship changes broadcast an account-scoped `usage` invalidation for the affected user's workspace/actor (best-effort cross-tab freshness); user-facing queries also refetch on mount/session restore.

## 3. Administrative functionality

### Overview

`AdminOverviewPanel` + `getOverview` (single readonly transaction over `meta`, `generationJobs`, `generationQuota`):

- User statistics: total/active/disabled/administrators.
- Sponsorship statistics: active/revoked grants, distinct sponsored users, per-provider breakdown.
- Provider configuration status: enabled, credential configured, synthetic masked suffix, simulated test status, availability = enabled && configured.
- Generation monitoring summary: total/active/retry_wait/succeeded/failed/cancelled and counts by state/safe error code.
- Usage summary: aggregate simulated quota buckets (count, allowance, used, reserved) explicitly labelled simulated demo usage, **not** production usage/billing.
- Operational health: mock runtime `operational`, storage `indexeddb-local-demo`, live provider health `unavailable`, live usage/billing `unavailable`, with explanation.
- Recent administrative activity: latest 10 audit events (or honest empty state).

### User management

`AdminUsersPanel` + `listUsers` / `setUserStatus`:

- Safe `AdminUserSummary`: account identity/workspace/status/version + sponsorship grants; no research content.
- Search over display name/username/email/workspace; status filter (all/active/disabled); sponsorship filter (all/sponsored/unsponsored); bounded page size 10 in UI (repository limit 1–100).
- Authoritative consistency: dataset revision `fe10:admin-revision:accounts` is bumped in the same transaction as registration, profile updates, status changes and sponsorship changes. Each list page returns `{ items, total, revision }`; `fetchConsistentListPage` rejects stale revision/total continuation; UI shows Load more / conflict reload / accurate counts / empty state.
- Status actions: confirmation dialog; optimistic `expectedVersion`; self/admin protections; disable causes account to fail-closed in sign-in and account services; re-enable restores; audit recorded; idempotent same-status returns unchanged without new audit.

### Sponsored provider management

`AdminProvidersPanel` + `getProviderConfigs` / `setProviderEnabled` / `setSponsoredCredential` / `removeSponsoredCredential` / `testSponsoredCredential`:

- Exa and Groq cards show availability, enabled/disabled, credential configured/no credential, synthetic masked suffix, simulated check status, updated time/version.
- Enable/disable with confirmation and optimistic version conflict recovery.
- Credential configure/replace: **write-only** password ref, cleared after success, never repopulated; submitted value is discarded and never persisted/cached/logged/returned. Only metadata `{provider, enabled, credentialConfigured, maskedSuffix, lastTestStatus, lastTestedAt, version, updatedBy, updatedAt}` is stored. Masked suffix is synthetic (`EXA•…` / `GROQ•…`) and rotates with version; it is never derived from submitted input.
- Remove credential requires confirmation and makes provider unavailable for sponsored access.
- Simulated check requires configured credential, returns `simulated: true`, `status: "simulated_pass"` and explicit "No external request was sent and live connectivity was not verified."
- Every mutation appends an audit event atomically with safe metadata (no key). Browser and unit canary dumps verify submitted canaries never appear in IndexedDB, DOM, query cache, web storage or audit.

### Sponsorship management

`SponsorDialog` (opened from Users rows or Sponsorship tab) + `setSponsorship`:

- Provider selection (Exa/Groq), current grant state/version, limits (daily units, monthly units, concurrency), policy ceilings displayed from current usage policy.
- Numeric validation rejects negative, zero, decimal, malformed and over-ceiling limits; monthly must be ≥ daily; schema bounds 1..1,000,000 daily, 1..10,000,000 monthly, 1..100 concurrency; repository additionally enforces effective ceilings `min(policy sponsored/user/provider ceilings)` inside the transaction.
- Grant/update and revoke require explicit confirmation panel; optimistic `expectedVersion` (0 for new grant, existing version for changes); stale version → conflict with reload action; idempotent unchanged update returns existing; revoke preserves record as `active: false` so user-facing status is `revoked`.
- Audit `sponsorship.granted` / `sponsorship.revoked` records provider/limits only; never grants role; rejects admin targets.
- User-facing reflection verified in browser: Rowan settings show active exa limits (10/day, 100/month, 2 concurrent) after grant and "Sponsorship revoked" after revocation; admin credential canary/masked suffix not exposed.

### Usage policies

`AdminPoliciesPanel` + `getUsagePolicy` / `updateUsagePolicy`:

- Fields: global daily/monthly, per-user daily/monthly, sponsored daily/monthly, default concurrency, provider-specific daily/monthly/max-concurrent for Exa and Groq (daily and monthly periods).
- Strict validation: positive whole numbers only; bounded maxima; cross-field checks (global monthly ≥ daily, per-user ≤ global and monthly ≥ daily, sponsored ≤ global and monthly ≥ daily, provider ≤ global and ≥ daily). Negative, zero, decimal, malformed strings, out-of-range and inconsistent values are rejected; UI preserves the draft and reports field/form errors; persisted policy unchanged on rejection.
- Optimistic version; two-tab stale save shows conflict with Reload latest; reload restores latest persisted values.
- Configuration panel is visibly separated from actual simulated usage aggregate; explicit statement that live usage/billing/health are unavailable and that these are development defaults, **not approved production billing policy**.
- Policy ceilings are enforced when granting/updating sponsorship; audit `usage_policy.updated` stores numeric config only.

### Monitoring and audit

`AdminMonitoringPanel` + `listJobs` / `listAudit`:

- Provider health: honest unavailable for live health checks; mock runtime/storage operational; provider config status shown; no fake uptime/latency.
- Error summary: counts by safe error code from persisted jobs; explicit empty state.
- Generation job summaries: `adminJobSummarySchema` contains id, operation, target type, state, attempt/max, retryable, safeErrorCode, cacheStatus, quotaUnits/state, timestamps — **no target content, titles, fixtures, prompts, sources or research**. State and operation filters; bounded page size 10 UI / 1–100 repository.
- Job pagination consistency: revision is a deterministic full-dataset fingerprint over safe job fields computed inside the same readonly transaction (not a head-page fingerprint). Concurrent job mutation changes the fingerprint; stale continuation raises `ListConsistencyError`; UI auto-restarts/reloads coherently or offers conflict reload. Snapshots above 5,000 jobs throw explicit `unsupported` rather than silently truncating.
- Audit events: append-only keys `fe10:audit:<createdAt>:<sequence>:<id>`; sequence from authoritative audit revision bump in the same write transaction ensures deterministic ordering. Filters: action enum and actor ID; bounded page size 15 UI / 1–100 repo; revision-validated continuation + conflict reload; counts reflect persisted events. Metadata schema accepts primitive values only; UI renders key/value pairs; no credentials, tokens, encryption material or private research content is stored/displayed. Real simulated admin actions (user status, sponsorship, provider config/credential/test, policy update, user registration) record audit events atomically.

### Mock administration interface

- `src/features/admin/queries/admin-queries.ts`: overview/providers/policy queries, consistent infinite lists for users/jobs/audit (`useConsistentInfiniteList`), invalidation helper + scoped BroadcastChannel.
- No direct IndexedDB access from components; all calls go through `runtime.admin` (`AdminServiceApi`).

## 4. Persistence and consistency

- No IndexedDB schema migration; reuses transactional `meta` store under `fe10:` prefixes (see FE-10 handoff §3).
- Accounts revision: bumped atomically with registration, account profile update, status change, sponsorship change. `listUsers` reads accounts, grants and revision in one transaction.
- Audit revision: bumped atomically in `appendAdminAudit`; audit key includes revision sequence; `listAudit` reads all matching audit + revision in one transaction.
- Jobs fingerprint: computed from full safe job set inside one readonly transaction; UI/infinite-list continuation validates revision and total.
- Admin mutations/revision bumps/audit appends happen in one readwrite transaction; failures roll back (including credential metadata/audit).
- Existing FE-08/FE-09 R3 dataset revisions are untouched (different `fe10:` namespace; no schema version bump). Existing dataset revision records verified preserved by additive-init unit test.

## 5. Mock versus live / BE-06 alignment

- BE-06 handoff was unavailable. Implemented admin DTOs are additive frontend contracts; required server operations and alignment points are documented in `docs/FE-10-FE-11-BE06-INTEGRATION-ADDENDUM.md`.
- No live HTTP/Supabase/provider integration was activated; no backend migrations or unaccepted backend code were imported.
- **FE-12 must add server enforcement** (not achievable in trusted client):
  - verified session authentication and server-side platform-admin authorization on every admin endpoint/service (do not trust client guards or row ownership);
  - database transactions/RLS/service-role checks for users, grants, provider config, policies, audit;
  - server-side encrypted administrator/user provider credentials (Vault/KMS) with write-only APIs, replace/remove/test, server-only decryption, no ciphertext returned;
  - authoritative server-revision/keyset pagination for user/audit/job lists and consistent snapshots;
  - provider health checks, queue/worker monitoring, error aggregation, production usage accounting/billing and policy enforcement at generation time;
  - session revocation when an account is disabled; verified reauth for sensitive changes;
  - approach/policy approval workflow (development defaults are not approved policy).
- Real provider connectivity/health/usage/billing were never claimed verified; simulated check messages say so explicitly.

## 6. Verification evidence

- Unit: `src/domain/account.test.ts` (admin policy/sponsorship/audit validation), `src/adapters/mock/indexeddb/mock-admin.test.ts` (authorization on all methods with valid inputs, overview, 26-user pagination + revision conflict, status protections/audit, sponsorship limits/conflict/user summary/no escalation, provider credentials canary/test/conflict/remove, policy validation/conflict/audit, 16-job redaction/filter/fingerprint conflict, audit filter/pagination/secret-free).
- Browser: `npm run verify:fe11` → `scripts/verify-fe11.mjs` — 15 groups: owner denied/no admin queries, unauthenticated direct redirect + admin overview, 28-user bounded pagination/search/filter, status disable/enable + confirmation, sponsorship validation/grant/revoke + confirmation, provider write-only canary + simulated test + cross-tab conflict + remove, policy negative/malformed/cross-field rejection + persistence + two-tab conflict, job monitoring redaction/filter/concurrent mutation recovery, audit pagination/filter/safe metadata, keyboard tabs + mobile overflow, sponsorship grant reflection to sponsored user without admin credential exposure, sponsored user denied admin, sponsorship revocation reflection.
- Screenshots: `docs/screenshots/fe-11/` (admin access denied, desktop overview, mobile overview).
- Preserved regressions: `verify:fe03c` 14, `verify:regression` 18, `verify:fe08` 13, `verify:fe09` 15, plus FE-10 script 16.

## 7. Known limitations / outstanding FE-12 work

- All admin behavior and authorization is client/mock only; production security requires server enforcement (above).
- No real provider credentials/connectivity/health/usage/billing; simulated check is not connectivity verification.
- Admin provider credential metadata uses synthetic masked suffixes; no real rotation/encryption.
- Job monitoring is local IndexedDB with a full-dataset fingerprint and explicit 5,000-job mock cap; production requires server pagination/keyset/indexing.
- Usage policy defaults are development configuration, not approved billing policy; full policy layer (grace periods, per-provider billing, sponsored account caps, approval audit) is backend work.
- User management covers search/status/sponsorship; advanced roles/invites/profile moderation are not in this milestone and no role escalation interface exists.
- Audit retention/export/tamper-evident server storage are deferred.
- Avatar/profile/session refresh limitations from FE-10 apply.
- BE-06 endpoint/column naming alignment remains to be confirmed once BE-06 acceptance/handoff is available.


## 8. R1 security corrective addendum (disabled-account authorization closure)

- **Centralized transaction-bound authorization:** every mock repository now opens through `src/adapters/mock/indexeddb/authorized-database.ts` (`openAuthorizedDemoDatabase`). Each protected transaction includes the `meta` store and verifies the persisted actor account inside that transaction: valid account schema, `status === "active"`, workspace match, and (for the admin repository) `platformRole === "admin"`. Account-enabled databases fail closed for missing/malformed/disabled/wrong-workspace actors; legacy fixture DBs without the FE-10 seed marker keep compatibility for accepted repository tests.
- **Write/disable boundary:** protected writes run in readwrite transactions that also read `meta`, so they serialize against `MockAdminRepository.setUserStatus` (which writes `meta`). A write either commits before disablement or observes the disabled account and fails closed without forwarding writes. Rejected operations leave all persisted stores byte-for-byte unchanged (verified across every family). Read-only transactions also perform a fresh post-read authorization check, so results committed/delivered after disablement fail closed.
- **Session restoration and invalidation:** `DemoRuntime.refreshAuthorizationFromPersistence`/`restoreAuthFromStorage` reload account cache from IndexedDB before applying auth state; disabled accounts are persisted as `expired` with session key cleared and cannot sign in. Re-enabling does not auto-resume; explicit sign-in is required. A monotonic session epoch invalidates all previously created runtime services before and after method completion, so old services/in-flight reads reject after disable/sign-out/expiry/account switch. Provider focus/visibility/route revalidation plus `ProtectedArea` refresh provide prompt UX; BroadcastChannel `symposium.account.status.v1` pings target tabs after admin status changes, but authorization remains correct without notification delivery.
- **Admin disablement behavior:** `setUserStatus` continues to enforce admin role/self/admin protections and audit, and now broadcasts the persisted status change after commit. Disabled accounts lose all protected reads/writes across graph, learning/reveal, research, sources, attachments, generation, clusters, suggestions, notes, checklists, collections, activity, account, export and admin operations. Browser verification covers disablement with notification (cache/DOM cleared, login rejected, active account switch works) and without notification (restore, SPA protected navigation, reload fail closed; re-enable + explicit sign-in restores access).
- **Updated verification:** new `fe10-fe11-r1-security.test.ts` exhaustively verifies all families with valid inputs, unchanged persistence, in-flight read/publish barriers, session epoch/restoration policy, malformed accounts/workspace isolation. `verify:fe11` is now 17 groups; preserved regressions FE-04/05/06/08/09/03C/regression all pass. Total automated tests: **467 passed / 1 skipped**.
- **Production enforcement still required (FE-12):** server-side active-account/status checks and immediate session/token revocation on disable; server authorization for admin/account operations; server-side export reveal authorization; server deletion with verified reauth; encrypted credential/sponsorship policy enforcement. BE-06 handoff/C11 addendum unavailable locally (`origin/backend-dev` at `45ef5dd`); exact required operations are in `docs/FE-10-FE-11-BE06-INTEGRATION-ADDENDUM.md`.
