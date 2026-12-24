# FE-10 + FE-11 Shared-Contract / BE-06 Integration Addendum (C11)

- **System:** System 1 — Frontend, branch `frontend-dev`
- **Status:** Additive frontend contract alignment. **BE-06 handoff was not supplied** in the repository or separately; no unaccepted backend code or migrations were merged. Confirm names/shapes with BE-06 acceptance before HTTP adapter implementation (FE-12).
- **Architecture:** New browser DTOs live in `src/domain/account.ts` and `src/domain/admin.ts`; application ports are `AccountServiceApi`, `AdminServiceApi`, `AuthServiceApi`; the demo adapter (`MockAccountRepository`, `MockAdminRepository`, `MockAuthRepository`, `DemoRuntime`) implements them over the existing IndexedDB v9 `meta` store. No existing BE-02/BE-05/BE-06 DTO was modified; existing `profileSchema` in `src/domain/identity.ts` remains unchanged.

## 1. DTOs introduced (additive, strict Zod)

### Account/profile/preferences (`src/domain/account.ts`)

- `accountSchema`: `userId, email, username, displayName, workspaceId, workspaceName, platformRole: "user"|"admin", status: "active"|"disabled", version, createdAt, updatedAt`. No password/token/hash field. Platform role is independent of workspace ownership.
- `userProfileSchema`: `userId, email, username, displayName, bio, avatarPath, version, createdAt, updatedAt`. Note: extends the existing BE-02 `profileSchema` shape with `displayName`; BE-06/FE-12 should expose `displayName` on the profile projection (or join from account) to avoid schema divergence.
- `updateUserProfileInputSchema`: `{ expectedVersion, username?, displayName?, bio?, avatarPath? }` strict, at least one field. Never accepts role/status/email/workspace.
- `profileStatsSchema`: counts `observations, selfObservations, connections, selfStrings, researchEntries, notes, checklists, collections` (active only, workspace-scoped).
- `userPreferencesSchema` / `userSettingsSchema` / `updateUserSettingsInputSchema`: language, generation (providerMode, mode, cacheReuse, privateContextConsent), notifications, privacy (includeActivityInExport, includeRevealedStageTwoInExport); optimistic version.
- `credentialStatusSchema`: `provider, configured, enabled, maskedSuffix, lastTestStatus, lastTestedAt, version, updatedAt`. **No secret/ciphertext field.** `setCredentialInputSchema` is write-only request-only; `credentialTestResultSchema` has `simulated: true`.
- `sponsorGrantSchema`: `userId, provider, active, dailyUnits, monthlyUnits, concurrencyLimit, version, grantedBy, createdAt, updatedAt`; monthly ≥ daily, bounded ints.
- `userUsageSummarySchema`: simulated quota DTO (reuses existing `generationQuotaDtoSchema`), local job counts, per-provider sponsorship status (`active|revoked|not_granted`) with grant, provider enabled/availability, personal credential configured/enabled, explicit note. **No admin credential metadata.**
- `accountExportPreviewSchema`: `symposium.export.v1`, counts, excluded reasons, data. Export DTO excludes unrevealed Stage 2, credentials, admin/audit and attachment binaries; revealed Stage 2 included only when preference allows and reveal exists.
- `authStateSchema`: loading/anonymous/expired/authenticated safe account context; `passwordResetResultSchema`: `simulated: true, delivered: false`.

### Administration (`src/domain/admin.ts`)

- `providerConfigSchema`: provider, enabled, credentialConfigured, maskedSuffix (synthetic), lastTestStatus, lastTestedAt, version, updatedBy, updatedAt.
- `adminAuditEventSchema`: `id, actorId, action enum, targetType enum, targetId, metadata (primitive-only record), createdAt`.
- `adminUserSummarySchema`: safe account fields + sponsorships; no research content.
- `adminUsersQuerySchema` / `adminUserListSchema`: search, status, sponsorship filters, limit 1–100, offset; `{ items, total, revision }`.
- `adminSetUserStatusInputSchema`: `{ userId, expectedVersion, status }`.
- Provider inputs: toggle (provider/expectedVersion/enabled), credential (provider/expectedVersion/apiKey write-only), remove (provider/expectedVersion), test (provider).
- `sponsorshipChangeInputSchema`: userId, provider, active, expectedVersion (0 = none), daily/monthly/concurrency with bounds and active-requires-limits + monthly ≥ daily.
- `usagePolicyValuesSchema` / `usagePolicySchema` / `updateUsagePolicyInputSchema`: global/per-user/sponsored/provider-specific daily/monthly limits and concurrency; strict integer bounds and cross-field checks. Repository additionally enforces grant limits against `min(sponsored, provider)` ceilings.
- `adminJobSummarySchema` (redacted job projection; no target content/prompt/fixture/content), `adminJobListSchema` with `{ items, total, revision, summary }` (state/error summaries), `adminJobsQuerySchema`.
- `adminAuditListSchema` `{ items, total, revision }`, `adminAuditQuerySchema` (action/actorId/limit/offset).
- `adminOverviewSchema`: users, sponsorships, providers, job summary, simulated usage aggregates, health flags (`mockRuntime: "operational"`, `storage: "indexeddb-local-demo"`, `liveProviderHealth: "unavailable"`, `liveUsageBilling: "unavailable"`), recent audit.

## 2. Required server operations for FE-12 / BE-06 alignment

Confirm endpoint names against BE-06. Minimum semantics required:

1. **Auth/session**: `POST sign-in`, `POST sign-up`, `POST sign-out`, `POST password-reset`, verified callbacks/reauth; session returns safe account context incl. platform role; disable revokes sessions.
2. **Profile**: `GET/PATCH /me/profile` with optimistic version, unique username, strict allowed fields, displayName support; stats endpoint or projection computed from authorized active workspace records.
3. **Preferences**: `GET/PUT /me/preferences` versioned; per-account persistence.
4. **BYOK credentials**: `GET /me/credentials` (status/masked metadata only), `PUT /me/credentials/:provider` (write-only secret), `DELETE /me/credentials/:provider`, `POST /me/credentials/:provider/test` (real validation server-side; response message must reflect real outcome). Secrets encrypted at rest server-side (Vault/KMS), never returned/logged/audited.
5. **Usage/sponsorship**: `GET /me/usage` returning production/simulated quota distinction, usage periods, personal availability, provider eligibility, active/revoked grant limits, provider availability; never admin masked metadata.
6. **Export/delete**: server export job/download honoring reveal + activity preferences and excluding credentials/admin/attachments unless explicitly supported; account deletion requiring verified reauth with cascade + audit.
7. **Admin authorization**: every admin endpoint requires server-verified platform admin role (RLS/service policy + service-layer check); workspace ownership must not grant admin; no self-promotion/role mutation endpoints; disable/self-admin protections; sponsorship target must not be admin.
8. **Admin users**: bounded server paginated list/search/filters with authoritative revision/keyset consistency; safe projections; status mutation with optimistic version + audit in same transaction.
9. **Provider config**: admin-only enable/disable, write-only credential configure/replace/remove/test with encrypted storage and real health checks; safe masked metadata for admins only.
10. **Sponsorship**: admin grant/revoke with version, limits validated against approved policy ceilings, audit in same transaction, eligibility reflected in `/me/usage`.
11. **Usage policy**: admin config with strict validation, versioned updates, approved-policy provenance (not dev defaults), audit; server enforcement at generation time.
12. **Monitoring/audit**: redacted job summaries with server-side filtering/pagination/consistency, error aggregation, provider health, operational health; immutable audit query with filters/pagination and metadata allowlist without secrets/tokens/research content.
13. **Consistency**: authoritative dataset revisions/keysets for list continuations; atomic mutation + revision + audit; no head-page fingerprints; explicit bounded limits/errors instead of silent truncation.

## 3. BE-06-specific uncertainties to resolve

- Exact BE-06 table/endpoint names for profiles/preferences/credentials/sponsorship/provider config/usage policy/audit/runtime health.
- Whether BE-06 exposes `displayName` on profiles or only on accounts; whether registration accepts optional `displayName`/`workspaceName` (frontend registration currently sends `email, password, username, workspaceName?`).
- Whether provider `enabled` and `credentialConfigured` are separate fields and how credential test results are represented (`simulated` flag may not apply in production; server should return real status).
- Sponsorship grant field names (`daily_units`, `monthly_units`, `concurrency_limit`, `active`, version) and whether revoked grants are soft-revoked (frontend expects revoked status preserved).
- Usage policy provider-specific shape and whether policy caps are hard ceilings for grants (frontend currently enforces `min(sponsored, provider)` ceilings on grant).
- Job monitoring projection fields and safe error-code taxonomy; admin jobs revision/keyset contract.
- Export format/versioning and attachment handling; account deletion flow/reauth requirements.
- Provider health source (live check vs cached status) and unavailable-state shape.

Until confirmed, the frontend continues to operate against the IndexedDB mock adapter; no live HTTP, Supabase or provider integration was activated.


## 4. R1 security corrective addendum (BE-06 / C11 alignment)

**Availability status (rechecked during R1):** no BE-06 handoff or C11 integration-contract addendum is available locally. Repository docs contain only BE-02/BE-03/BE-04/BE-05 documentation; `origin/backend-dev` points at `45ef5dd` (BE-05 acceptance era) with no `BE-06`/C11 documents, and `C:\Sai Tanishq Raavi\GenHacks\Symposium-verification-evidence` contains only FE-04..FE-11 evidence. BE-06 has received independent conditional acceptance per the R1 brief, but its accepted handoff/C11 addendum was not supplied to this workspace. No backend migrations, services or backend-dev files were modified; no live HTTP integration was activated.

**Production backend support that must be confirmed / implemented before FE-12 acceptance.** Mock disablement and mock export projection do **not** prove equivalent production behavior:

1. **Account disablement and immediate session revocation**
   - Server-authoritative account status must be checked on every protected read/write endpoint (profile, settings, credentials, graph entities/layout/search, research entries, learning/reveal, sources, notes, checklists, collections, activity, attachments, generation, usage/sponsorship, export, admin).
   - Disable must revoke/invalidate active Supabase sessions or tokens (or reject via authoritative per-request account-status check) immediately, not only on next sign-in/restore.
   - Protected writes must check active account status in the same database transaction as the write (or via enforceable DB policy/guard) so a write cannot commit on stale eligibility after a concurrent disable commits.
   - Reads in flight around disablement must fail closed or be explicitly bounded before disablement takes effect; verify server transaction/lock semantics.
   - Re-enablement policy: explicit reauthentication required; old tokens/sessions remain invalid.
   - Preserve admin self-disable prevention, admin-target protection and role boundaries server-side.

2. **Export authorization**
   - Server export preview and downloaded export must use the same server-authorized projection; actor/workspace/entity/revision/reveal/visibility must be evaluated server-side before serialization (never rely on client filtering).
   - Export must include only source records referenced by authorized links; `post_reveal` links require an exact reveal for the actor/workspace/entity/revision; unknown/malformed visibility/source/reveal metadata must fail closed; exports must respect the user's revealed-Stage-2 privacy preference consistently for Stage 2 text, post-reveal sources/links and reveal metadata.
   - Reveal-state changes during export must produce a consistent result (transaction/snapshot isolation); preview and download parity must be verified against production RLS/service layer.
   - Export jobs/downloads must be authorized at request time and re-authorized/signed; no cross-workspace or other-actor export access.

3. **Account deletion**
   - Verified reauthentication (or recent auth) before destructive action; server cascade across observations, connections, members, layouts, revisions, reveals, sources, source links, research entries, notes, note entities, checklists, checklist items/links, collections/members, activity, attachments/bytes, generation jobs/quota/cache, credentials, settings, profile, sponsor grants/usage, and audit record creation. Demo reset is not a substitute.

4. **Profile, settings, credentials and sponsorship policies**
   - Profile/settings endpoints must enforce strict allowlists, optimistic concurrency, unique username constraints, and reject role/status changes.
   - Credential endpoints must be write-only, server-encrypted (Vault/KMS), return only masked metadata, never expose admin credentials to sponsored users, and perform real connectivity checks where claimed; audit must never include secrets/ciphertext.
   - Sponsorship grants must validate limits against approved policy ceilings server-side, enforce provider eligibility at generation time, never grant admin privileges, and record audit atomically.
   - Usage policy approval/versioning and enforcement must be server-side; development defaults are not approved billing policy.
   - Usage/billing/health must distinguish production accounting from simulated demo quota.

5. **Authorization/consistency infrastructure**
   - Server-side platform-admin checks (not workspace ownership), RLS/service-role boundaries, authoritative revision/keyset pagination for admin lists/audit, redacted job/error/health projections, immutable secret-free audit storage, and transactionally consistent account-status checks.

Until BE-06 handoff/C11 addendum is supplied and these operations are verified on System 2, FE-12 acceptance must treat production support for disablement, session revocation and export authorization as **unconfirmed**.
