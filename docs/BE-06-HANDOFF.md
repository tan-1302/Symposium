# BE-06 — Profile, Settings, Administration & Credential Management Handoff

**Milestone:** BE-06
**Branch:** `backend-dev`
**Baseline:** `419eb40` (accepted FE-07 integration baseline; `origin/main`)
**Status:** implementation and local verification complete; local commits only
(no push, merge, deployment or frontend integration).

Authoritative sources: `AGENTS.md`, `docs/SYMPOSIUM_DATABASE_GUIDE.md` (D01,
D02, D09), `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` (C05, C11),
`docs/SYMPOSIUM_MASTER_PLAN.md` (M08/T08.1–T08.3) and
`docs/BE-06-REQUIREMENTS-MATRIX.md`.

This milestone establishes secure account/settings/administration/credential
infrastructure. It does **not** execute Exa or Groq requests, measure or bill
live provider usage, run an AI worker, activate the frontend HTTP adapter or
implement FE-10/FE-11 UI.

---

## 1. Implemented functionality

### 1.1 Profile and settings

- Existing BE-02 profile flow is preserved:
  `GET /api/v1/profile` / `PATCH /api/v1/profile` (`username`, `bio`,
  `avatarPath`, `expectedVersion`). Protected attributes such as `role`,
  `isAdmin`, sponsorship and quota are not part of `updateProfileInputSchema`;
  unknown fields are rejected with `422 validation`.
- `GET /api/v1/settings` and `PATCH /api/v1/settings` expose versioned typed
  preferences stored in `profiles.preferences`:
  - `schemaVersion: 1`
  - `appearance: { theme: "obsidian" | "pearl" | "sand" }`
  - `locale` (lowercase BCP47-like tag, ≤35 chars)
  - `generation: { defaultProviderMode: "byok" | "sponsored", language: string | null }`
  - `notifications: { productUpdates, researchComplete, weeklyDigest }` (booleans; notification delivery is not implemented)
- Defaults: `obsidian`, `en`, `byok`, `language: null`, all notifications `false`.
  Legacy/default stored `{"schemaVersion":1}` remains valid and is merged with
  defaults on read. PATCH merges partial changes over the current document and
  requires `expectedVersion`; stale versions return `409 conflict`.
- Direct authenticated writes to `profiles.preferences` are revoked. Writes go
  through `account_api.update_settings` and a `SECURITY DEFINER` validation
  trigger (`profiles_validate_preferences_trg`); ordinary profile column grants
  (`username`, `bio`, `avatar_path`) are preserved. Administrative roles,
  sponsorship and quotas live in separate private tables with no browser grants.
- Avatar lifecycle is unchanged from BE-02: `avatarPath` remains a validated
  optional profile reference; no new storage subsystem is introduced by BE-06.

### 1.2 Research statistics and activity

- `GET /api/v1/profile/statistics` returns derived counts scoped to the actor's
  authorized workspace (`private.actor_workspace_id()`; owner membership first):
  observations (total/active/archived/formal/self-observations), connections
  (total/active/archived/structured/self-strings), research entries, notes
  (total/active/archived), checklists (total/active/archived, item totals/open/
  completed), collections (total/active/archived), sources, the actor's ready
  attachments, activity total/last timestamp and `generatedAt`. No stored
  counters and no private research content are exposed.
- Bounded research activity reuses the accepted BE-05
  `GET /api/v1/activity` (`workspace_api.list_activity`), which remains
  actor/workspace-scoped and metadata-only.

### 1.3 Credential encryption architecture

- Server-only module `src/server/crypto/credential-vault.ts` implements
  AES-256-GCM using Node.js `node:crypto` primitives (no custom cipher):
  - 32-byte high-entropy keys supplied by `CREDENTIAL_ENCRYPTION_KEYS`, a JSON
    object `{"1":"<base64 32-byte key>","2":"..."}` (version → base64 key);
  - `CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION` selects the active version
    (must exist in the key ring);
  - fresh 12-byte CSPRNG nonce per encryption; 16-byte auth tag stored
    separately; `key_version` and `algorithm = aes-256-gcm` stored per record;
  - AAD binds ciphertext to context:
    `symposium:v1:user_credential:aes-256-gcm:<userId>:<provider>` for personal
    credentials and `symposium:v1:provider_credential:aes-256-gcm:<provider>`
    for sponsored credentials. Substitution between users, providers or
    credential types fails authentication;
  - strict configuration validation: missing config, malformed JSON, wrong key
    length/invalid base64, non-positive versions, >20 versions and missing
    active version are rejected with safe errors that never echo key material.
- Missing encryption configuration maps to safe `503 transient`; invalid
  configuration/decrypt failures map to safe `500 internal`
  (`"The stored credential could not be decrypted."`). Failed authentication
  never succeeds silently.
- No plaintext key, ciphertext, nonce, tag, encryption key or raw provider
  payload is logged or returned by any public endpoint. `.env.example` documents
  placeholders only; local verification used an isolated process-only test key.

### 1.4 Key-version and rotation strategy

- **Supported and tested now:**
  - decryption always selects the key by the stored `key_version`, so adding a
    new active key version never makes old ciphertext unreadable;
  - encryption always uses the active version;
  - `CredentialVault.reencrypt` and `needsRotation` re-encrypt old records with
    the active version;
  - `CredentialService.rotateStoredCredentials()` iterates personal credential
    ciphertexts via service-role-only RPCs, decrypts with the stored version and
    re-encrypts with the active version using `expectedVersion` optimistic
    checks (unit-tested with a two-version key ring);
  - `AdminService.rotateProviderCredentials()` performs the equivalent for
    sponsored credentials and requires the verified admin actor (the database
    re-verifies admin on every service-role RPC).
- **Operational procedure (manual, not automated):**
  1. Add the new 32-byte key to `CREDENTIAL_ENCRYPTION_KEYS` under version `N+1`
     while keeping existing versions; deploy/restart with the expanded ring.
  2. Set `CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION=N+1` and deploy/restart.
     Existing ciphertext remains readable with old versions.
  3. Invoke the trusted server-side rotation helper(s) with an authenticated
     service context (personal rotation uses each record's owner id as audit
     actor; sponsored rotation requires a verified admin context). Rotation is
     idempotent at the row level via `expectedVersion`.
  4. Confirm no stored record reports `key_version < N+1`, then remove the old
     key from the environment and redeploy.
- **Explicitly deferred:** there is no HTTP rotation endpoint, scheduler, cron
  job or CLI runner in BE-06. Automatic/scheduled rotation and ops tooling are
  future work; old keys must be retained until rotation is verified complete.

### 1.5 Personal credentials (BYOK)

- Supported providers: `exa`, `groq`. One effective row per `(user_id, provider)`
  in `private.user_credentials`.
- Endpoints:
  - `GET /api/v1/credentials` → metadata for both providers (unconfigured entries
    filled with `configured:false`).
  - `PUT /api/v1/credentials/{provider}` → write-only `{apiKey, expectedVersion?}`;
    validates provider-specific bounds (printable ASCII, no whitespace, Exa ≤256,
    Groq ≤512, min 8), encrypts before persistence, returns metadata only.
  - `DELETE /api/v1/credentials/{provider}` → idempotent removal; returns
    `configured:false`; removes stored ciphertext and records audit when a row
    existed.
  - `POST /api/v1/credentials/{provider}/test` → local validation only: with
    `{apiKey}` validates format without storage; with `{}` decrypts the stored
    credential and validates format. Always `connectivityTested:false`; no Exa or
    Groq request is made.
  - `GET /api/v1/credentials/availability` → safe source resolution per provider.
- Responses never include plaintext, ciphertext, nonce or auth tag. The
  credential-handling endpoints are write-only and owner-scoped; users cannot
  read/modify another user's credentials or raw private tables.
- Service-role-only `account_api.save_credential` / `delete_credential` /
  `load_credential_ciphertext` / `list_credential_ciphertexts` accept the
  verified actor id from the trusted server; browser roles have no EXECUTE
  privilege. Concurrency uses a per-user/provider advisory lock, row locks and
  optional optimistic `expectedVersion`.

### 1.6 Administrator-managed (sponsored) provider credentials

- Stored encrypted in `private.provider_credentials` (one row per provider),
  using the same vault with provider-bound AAD. `admin_settings` only holds
  typed provider availability policy, never secrets.
- Endpoints (admin-only; database re-verifies admin inside every RPC):
  - `GET /api/v1/admin/providers` → status metadata only (configured, masked
    suffix, credential update time/version, policy flags).
  - `PUT /api/v1/admin/providers/{provider}/credential` → write-only
    `{apiKey, expectedVersion?}`; returns metadata (`version` included).
  - `DELETE /api/v1/admin/providers/{provider}/credential` → idempotent
    revocation; returns `configured:false`.
  - `PATCH /api/v1/admin/providers/{provider}` → `{expectedVersion, enabled?,
    sponsoredEnabled?}` updates provider policy.
- No admin read endpoint returns plaintext or ciphertext. Future authorized
  workers resolve/decrypt internally through trusted server service-role RPCs
  (`admin_api.load_provider_credential_ciphertext`,
  `account_api.load_credential_ciphertext`) after verifying actor/entitlement.

### 1.7 Sponsorship rules and credential-selection policy

- `private.sponsor_grants` has primary key `(user_id, provider)`, `active`,
  optional non-negative `daily_units`, `monthly_units`, `concurrency_limit`,
  `version`, timestamps and `updated_by`. Sponsorship is never inferred from
  account existence; it never grants administrative privileges and never exposes
  the sponsor's credential.
- Admin endpoints:
  - `PATCH /api/v1/admin/sponsors/{userId}` → one `(user, provider)` grant:
    `{provider, active, dailyUnits?, monthlyUnits?, concurrencyLimit?,
    expectedVersion?}`. Omitted limit fields preserve existing values on update;
    explicit `null` clears (inherit configured policy defaults). Identical
    active/limit state is an idempotent replay with no version bump/audit
    duplicate; `active:false` revokes. Advisory lock + row lock serialize
    grant/revoke races.
  - `GET /api/v1/admin/sponsors?limit=&cursor=&userId=&provider=` → bounded
    cursor list.
- User endpoint `GET /api/v1/sponsorship` returns own entitlement metadata and
  per-provider sponsored eligibility/reason.
- **Credential-selection precedence** (identical in
  `src/domain/credential-policy.ts` and
  `private.resolve_credential_source`):
  1. provider globally disabled → unavailable `provider_disabled`;
  2. effective usage policy disabled → unavailable `usage_policy_disabled`;
  3. configured personal credential → `personal` (always preferred);
  4. sponsored availability disabled → `sponsored_disabled`;
  5. no active sponsor grant → `sponsorship_not_active`;
  6. no sponsored credential configured → `sponsored_credential_unavailable`;
  7. otherwise → `sponsored`.
- A personal credential is never silently replaced by sponsored fallback when
  the provider/policy is disabled or decryption fails. Revoking sponsorship
  affects subsequent availability immediately.

### 1.8 Usage-policy configuration

- `private.usage_policies` stores global/provider/per-user limits with
  `daily_units`, `monthly_units`, `concurrency_limit` (all non-negative integers,
  bounded to 7 digits in DB validation), `enabled`, `version`, `updated_by`,
  unique scope `(user_id, provider)` using `UNIQUE NULLS NOT DISTINCT`.
  Seeded global default: 100 daily / 2000 monthly / 2 concurrency, enabled,
  period `utc_day`. This is configuration, not a live accounting engine.
- Effective limit precedence: `(user, provider)` > `(user, all)` >
  `(global, provider)` > `(global, all)`; sponsor grants separately carry
  per-user/provider sponsored budgets.
- Admin endpoints:
  - `GET /api/v1/admin/usage-policies?limit=&cursor=`
  - `PUT /api/v1/admin/usage-policies` (upsert; required
    `dailyUnits`, `monthlyUnits`, `concurrencyLimit`, `enabled`; optional
    `userId`, `provider`, `expectedVersion`). Negative/fractional limits are
    rejected; stale versions conflict; identical replay at current state is
    idempotent.
- User `GET /api/v1/usage` returns configured effective limits, personal
  credential status and sponsorship grants, with `liveUsageAvailable:false` and
  period `utc_day`.
- Admin `GET /api/v1/admin/usage` returns honest summary:
  `{liveUsageAvailable:false, period:'utc_day', usageRecords:[],
  configuredPolicyCount, activeSponsorGrantCount,
  configuredProviderCredentialCount}`.
- The FE-06 demo allowance of 5 simulated units per actor per UTC day is **not**
  used as production policy. No usage rows are fabricated; live reservations,
  settlement, provider cost accounting and worker execution remain AI-01+ work.

### 1.9 Administrative services and authorization

- Global admin role is a separate server-managed table `private.admin_roles`
  (`role = 'admin'`, `granted_by`, `created_at`). Workspace membership roles
  (including `owner`/`admin`) never imply global administrative privileges.
  There is no self-promotion endpoint; roles are provisioned via trusted SQL/
  service administration only.
- Every `admin_api` function is `SECURITY DEFINER` with fixed `search_path`,
  derives the actor from `auth.uid()` and calls `private.require_admin_actor()`
  (raises `SY001`/`SY002`). Service-role-only secret RPCs re-verify the explicit
  actor id with `private.require_admin_id`.
- Bounded cursor lists (limit 1–100, default 50, opaque base64url cursor
  validated by strict schemas; malformed/tampered cursor → `400 invalid_request`;
  timestamp cursors compare at millisecond precision matching shared ISO output
  to avoid skip/repeat defects):
  - `GET /api/v1/admin/users` → safe summaries (no auth email, no private
    research content): `{items:[{userId,username,createdAt,updatedAt,isAdmin,
    activeSponsorships}], nextCursor}`.
  - `GET /api/v1/admin/sponsors`, `/admin/audit`, `/admin/usage-policies`.
- `GET /api/v1/admin/settings` / `PATCH` manage typed provider policy:
  `{schemaVersion:1, exa:{enabled,sponsoredEnabled}, groq:{...}}` with versioned
  optimistic concurrency and atomic audit. Identical replay at the current
  version is idempotent.
- `GET /api/v1/admin/jobs` returns an accurate unavailable empty state
  (`available:false, items:[], nextCursor:null`); no generation-job table exists
  yet. `GET /api/v1/admin/health` returns
  `{status:'ok', checkedAt, liveAiWorker:'not_configured',
  usageAccountingEnabled:false}`.
- Admin responses expose only operation-necessary metadata; admin read paths
  never query personal research bodies, note content, self-observation raw
  contexts, self-string rationales or attachment bytes. RLS remains enforced on
  existing public tables; new private tables have RLS enabled with no browser
  grants.

### 1.10 Audit logging and redaction

- `private.audit_logs`: append-only (`BEFORE UPDATE OR DELETE` trigger raises
  `SY002`; service_role has only `SELECT, INSERT`), RLS enabled, no browser
  grants, 4 KiB metadata bound. Fields: `id`, `actor_id`, `action`,
  `target_type`, `target_id`, `redacted_metadata`, `created_at`.
- Actions recorded atomically in the same RPC transaction:
  `credential.personal.configured`, `credential.personal.replaced`,
  `credential.personal.removed`, `provider.credential.configured`,
  `provider.credential.replaced`, `provider.credential.revoked`,
  `sponsor.granted`, `sponsor.updated`, `sponsor.revoked`,
  `admin.settings.updated`, `usage_policy.updated`.
- Metadata contains only safe fields (`provider`, `maskedSuffix`, `active`,
  limits, `key`, `enabled`, etc.). It never contains API keys, encryption keys,
  ciphertext, nonce/tag, auth tokens, authorization headers or private research
  content.
- `GET /api/v1/admin/audit?limit=&cursor=&action=&targetType=` is admin-only,
  bounded, newest-first cursor pagination with safe event projection.

### 1.11 Database schema changes (forward-only migrations 019–020)

- `supabase/migrations/20261220090000_be06_profile_settings_and_credential_storage.sql`
  - profile preferences validator + trigger, revokes direct authenticated
    `preferences` update grant;
  - `private.user_credentials`, `private.provider_credentials`,
    `private.admin_roles`, `private.sponsor_grants`, `private.admin_settings`,
    `private.usage_policies`, `private.audit_logs`;
  - RLS enabled on all seven tables, explicit deny-by-default browser grants,
    append-only audit trigger, provider-policy validation/seed, global usage
    policy seed, helpers (`is_admin`, `require_admin_actor`, `require_admin_id`,
    `actor_workspace_id`, `record_audit`, `parse_usage_limit`,
    `effective_usage_policy`, `credential_resolution_state`,
    `resolve_credential_source`, `resolve_sponsorship_source`);
  - `account_api` schema with 12 narrow RPCs (settings, statistics, credential
    metadata/availability/sponsorship/usage, and service-role-only credential
    ciphertext/resolution APIs).
- `supabase/migrations/20261220090100_be06_admin_services_and_audit.sql`
  - `admin_api` schema with 16 narrow admin RPCs (context, users, sponsors,
    settings, provider status, sponsored credential writes/loads, usage
    policies, admin usage/health, audit list); every admin-scoped function
    verifies admin in DB; secret writes are service-role-only with explicit
    actor re-verification.
- `supabase/config.jsonc` exposes only `account_api` and `admin_api`
  additionally; `api` and `private` stay unexposed. Generated
  `src/server/database/types.generated.ts` updated (20 migrations total).

---

## 2. Frontend integration reference (FE-10 / FE-11)

All responses use the existing envelope: success `{ "data": ... }`; failure
`{ "error": { "code": "<ApiErrorCode>", "message": string, "fieldErrors"?: Record<string, string[]> } }`.
Mutations require the existing BE-02 session cookies and exact `Origin`
(`APP_ORIGIN`); missing/mismatched Origin → `403`. Do not implement frontend
network integration until FE-10/FE-11/FE-12 sequencing authorizes it.

### 2.1 Shared error semantics

| HTTP | `error.code` | Typical causes |
|---|---|---|
| 400 | `invalid_request` | malformed provider path, bad UUID path, malformed/oversized pagination cursor, malformed JSON |
| 401 | `unauthenticated` | no/expired session, missing verified actor |
| 403 | `forbidden` | non-admin on any admin route/RPC, CSRF origin mismatch, direct browser call to service-role-only RPC (PostgREST 42501), missing column privilege |
| 404 | `not_found` | admin sponsorship target account missing, missing profile/setting |
| 409 | `conflict` | stale `expectedVersion` (settings/grant/policy/admin settings/provider credential), credential replacement version conflict |
| 422 | `validation` | invalid settings theme/locale, protected/extra fields, invalid/missing API key format, negative/fractional limits, malformed provider policy |
| 500 | `internal` | invalid encryption configuration, decrypt/auth-tag failure, unexpected server error |
| 503 | `transient` | missing credential encryption configuration, missing server privileged DB configuration, transient database failure |

Database SQLSTATEs map `SY001`→401, `SY002`→403, `SY003`→404, `SY004`→409,
`SY005`→422, `SY006`→400; `42501`→403; constraint violations→422/409 as mapped
in `src/server/database/errors.ts`. Error messages never include secrets or
cryptographic internals.

### 2.2 Operational account endpoints (for FE-10)

| Endpoint | Request | Response `data` |
|---|---|---|
| `GET /api/v1/profile` | — | existing `Profile` DTO |
| `PATCH /api/v1/profile` | existing `{expectedVersion, username?, bio?, avatarPath?}` (strict) | existing `Profile` |
| `GET /api/v1/profile/statistics` | — | `ProfileStatistics` (see §1.2; counts are integers, `lastActivityAt`/`generatedAt` ISO UTC) |
| `GET /api/v1/settings` | — | `{version, settings: Settings, updatedAt}` |
| `PATCH /api/v1/settings` | `{expectedVersion, appearance?:{theme?}, locale?, generation?:{defaultProviderMode?, language?}, notifications?:{productUpdates?, researchComplete?, weeklyDigest?}}` (strict, ≥1 field) | same `SettingsEnvelope` |
| `GET /api/v1/credentials` | — | `{items:[{provider, configured, maskedSuffix, updatedAt}], total:2}` |
| `PUT /api/v1/credentials/{provider}` | `{apiKey, expectedVersion?}` (write-only; never store/display API key state in logs/localStorage) | `{provider, configured:true, maskedSuffix, updatedAt}` |
| `DELETE /api/v1/credentials/{provider}` | — | `{provider, configured:false, maskedSuffix:null, updatedAt:null}` (idempotent) |
| `POST /api/v1/credentials/{provider}/test` | `{apiKey?}` | `{provider, formatValid:true, stored, connectivityTested:false}` |
| `GET /api/v1/credentials/availability` | — | `{items:[{provider, available, source:"personal"\|"sponsored"\|null, reason: AvailabilityReason\|null}], total:2}` |
| `GET /api/v1/sponsorship` | — | `{eligible, grants:[{provider, active, dailyUnits|null, monthlyUnits|null, concurrencyLimit|null, updatedAt}], providers:[{provider, sponsoredEligible, reason}]}` |
| `GET /api/v1/usage` | — | `{liveUsageAvailable:false, period:"utc_day", limits:[{provider,dailyUnits,monthlyUnits,concurrencyLimit,enabled}], personalCredentials:[{provider,configured,updatedAt}], sponsoredGrants:[{provider,active,dailyUnits,monthlyUnits,concurrencyLimit}]}` |

`AvailabilityReason` = `provider_disabled | usage_policy_disabled |
sponsored_disabled | sponsorship_not_active |
sponsored_credential_unavailable | personal_credential_unavailable`.
`provider` = `exa | groq`; `theme` = `obsidian | pearl | sand`.

FE-10 notes: settings UI should present current values, send partial patches
with `expectedVersion` from the last GET, and surface `409` by reloading. The
credential input is write-only: after PUT show only masked suffix/status; never
prefill, cache or log the API key. `test` is format/decryption validation only,
not provider connectivity; label it accordingly. `liveUsageAvailable:false`
means no measured provider usage is available yet.

### 2.3 Administrative endpoints (for FE-11)

All require a verified account with `private.admin_roles` membership and
server-side admin verification; non-admin responses are `403 forbidden`.

| Endpoint | Request/query | Response `data` |
|---|---|---|
| `GET /api/v1/admin/users` | `limit` 1–100 (default 50), `cursor` | `{items:[{userId, username, createdAt, updatedAt, isAdmin, activeSponsorships: Provider[]}], nextCursor: string\|null}` |
| `GET /api/v1/admin/sponsors` | `limit`, `cursor`, optional `userId`, `provider` | `{items:[{userId, username|null, provider, active, dailyUnits|null, monthlyUnits|null, concurrencyLimit|null, version, updatedAt}], nextCursor}` |
| `PATCH /api/v1/admin/sponsors/{userId}` | `{provider, active, dailyUnits?, monthlyUnits?, concurrencyLimit?, expectedVersion?}` (strict) | one admin sponsor grant DTO |
| `GET /api/v1/admin/settings` | — | `{providers:{schemaVersion:1, exa:{enabled,sponsoredEnabled}, groq:{...}}, version, updatedAt}` |
| `PATCH /api/v1/admin/settings` | `{expectedVersion, providers:{exa?:{enabled?,sponsoredEnabled?}, groq?:{...}}}` (strict, ≥1 flag) | updated admin settings |
| `GET /api/v1/admin/providers` | — | `{items:[{provider, enabled, sponsoredEnabled, credentialConfigured, maskedSuffix|null, credentialUpdatedAt|null, credentialVersion|null}], total:2}` |
| `PATCH /api/v1/admin/providers/{provider}` | `{expectedVersion, enabled?, sponsoredEnabled?}` | updated admin settings |
| `PUT /api/v1/admin/providers/{provider}/credential` | `{apiKey, expectedVersion?}` write-only | `{provider, configured:true, maskedSuffix, updatedAt, version}` |
| `DELETE /api/v1/admin/providers/{provider}/credential` | — | `{provider, configured:false, maskedSuffix:null, updatedAt:null, version:null}` |
| `GET /api/v1/admin/usage-policies` | `limit`, `cursor` | `{items:[{id,userId|null,provider|null,dailyUnits,monthlyUnits,concurrencyLimit,enabled,version,createdAt,updatedAt}], nextCursor}` |
| `PUT /api/v1/admin/usage-policies` | `{userId?: uuid\|null, provider?: exa\|groq\|null, dailyUnits, monthlyUnits, concurrencyLimit, enabled, expectedVersion?}` (limits required non-negative ints) | one usage policy DTO |
| `GET /api/v1/admin/usage` | — | `{liveUsageAvailable:false, period:"utc_day", usageRecords:[], configuredPolicyCount, activeSponsorGrantCount, configuredProviderCredentialCount}` |
| `GET /api/v1/admin/health` | — | `{status:"ok", checkedAt, liveAiWorker:"not_configured", usageAccountingEnabled:false}` |
| `GET /api/v1/admin/jobs` | — | `{available:false, items:[], nextCursor:null}` |
| `GET /api/v1/admin/audit` | `limit`, `cursor`, optional `action`, `targetType` | `{items:[{id,actorId,action,targetType,targetId|null,metadata,createdAt}], nextCursor}` |

FE-11 notes: implement cursor-based pagination using `nextCursor` (never
offset); reset pagination when filters change. Sponsorship revocation is
`PATCH` with `active:false`; limits omitted preserve existing values, explicit
`null` clears to inherit policy defaults. Provider credential input is
write-only and never returned; provider status shows only masked metadata.
Usage/jobs screens must display accurate “not available / no live accounting
configured” states rather than fabricated charts or job tables. Admin screens
must not display private research content or ask for client-supplied roles;
authorization is always server-side.

### 2.4 What is operational now vs future milestones

**Operational now:** profile/settings contracts and persistence; derived
statistics; personal BYOK credential storage/test/availability; admin provider
credential storage/status; sponsor grants/revocation; credential-source
precedence; usage-limit configuration; admin settings/users/sponsors/usage/
health/jobs/audit endpoints; atomic audit logging; all DB/RPC/RLS boundaries.

**Requires BE-07+ / AI-01–AI-04:** live Exa retrieval and Groq generation;
provider credential consumption/worker decryption pipeline; live usage
metering, UTC-day/monthly accounting, atomic reservations/settlement, provider
costs and real quota enforcement; generation job queue/status/cancellation and
admin job statistics; automated key rotation operations/scheduler and any
paid KMS integration; notification delivery; account deletion/export and
reauthentication flows; live frontend HTTP adapter activation. No paid provider
calls or billing were introduced.

---

## 3. Verification summary

Executed on Windows, local disposable Supabase stack (20 migrations + seed) and
Docker PostgreSQL 17.12, Node v26.15.1 (Node 22 is not installed locally; CI
targets Node 22 and no Node-22-incompatible APIs or dependency changes were
introduced).

- `npm run lint`: exit 0 — **0 errors, 25 pre-existing warnings**; BE-06 files
  lint clean.
- `npm run typecheck`: exit 0.
- `npm test`: **64 passed | 1 skipped files / 419 passed | 1 skipped tests**
  (BE-06 adds 49 unit tests: vault 12, contracts/policy 18, pagination 3,
  services 16; the existing 1 skipped gated PostgreSQL placeholder remains).
- `npm run build`: exit 0.
- Local PostgreSQL reset: 20/20 forward migrations + deterministic seed.
- `npm run db:test`: **19 files / 731 pgTAP assertions PASS** (17 prior files /
  575 assertions preserved; BE-06 suites add 78 + 78 = 156 assertions).
- `npm run db:types:check`: up to date (types match clean migration schema).
- `npm run db:verify`: **20/20 mapping/security checks PASS** (19 prior preserved
  + BE-06 credential/admin/audit boundary).
- `npm run db:concurrency`: **19/19 two-session scenarios PASS** (15 prior
  preserved + 4 BE-06: credential replacement race, update-vs-removal,
  sponsor grant/revoke race, admin settings race).
- `npm run db:contracts` (gated, fresh seed): **37/37 PASS** (29 prior
  preserved + 8 BE-06 PostgreSQL contract tests).
- `npm run verify:be06` (api-mode server + fresh seed + isolated process-only
  encryption keys): **34/34 HTTP/PostgreSQL checks PASS**.
- Regression on fresh seeds: `verify:be02` **51/51**, `verify:be03` **13/13**,
  `verify:be04` **19/19**, `verify:be05` **34/34** PASS.

Detailed evidence, security matrix and actual outputs:
`docs/BE-06-VERIFICATION-REPORT.md`.

---

## 4. Environment and operations

- Required server-only runtime configuration (see `.env.example`):
  `CREDENTIAL_ENCRYPTION_KEYS` (JSON map version→base64 32-byte key),
  `CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION`. Never `NEXT_PUBLIC_*`; never
  commit real values or local `.env` files. Use isolated test keys for automated
  verification.
- Existing BE-02/BE-05 environment requirements remain: api mode requires
  `SYMPOSIUM_DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; service-role operations require
  `SUPABASE_SECRET_KEY` (or `SYMPOSIUM_SERVICE_ROLE_KEY`), strictly server-side;
  production requires explicit `APP_ORIGIN`.
- CSRF: all mutating BE-06 routes use the existing exact-origin check via
  `createAccountRouteContext`/`createAdminRouteContext`.
- Before running gated/HTTP verification, use a disposable local database
  (`supabase db reset`) and optimize ordering: reset seed before each mutating
  verification script that assumes fresh seed state.

---

## 5. Limitations, risks and deferred work

- No live provider execution, billing, usage measurement, atomic quota
  reservation/settlement or generation job infra (AI-01+ / BE-07).
- Key rotation helpers are implemented and unit-tested; operational scheduling/
  CLI tooling and automatic rotation are not implemented. Old key versions must
  be retained until rotation is confirmed complete.
- Admin role provisioning has no HTTP endpoint intentionally; it is managed via
  trusted SQL/service administration. Audit logs are append-only and have no
  deletion/retention job yet.
- Agent/provider failures, connectivity checks, timeout/retry policy and real
  rate limiting belong to AI milestones. Current credential `test` validates
  format and stored decryption only.
- Admin job statistics/health are intentionally accurate unavailable/empty
  states until real job data exists. Admin user listing covers profiles plus
  admin/sponsor metadata; it does not expose auth emails or support user
  mutation/deletion.
- No frontend UI or HTTP adapter activation in BE-06; FE-10/FE-11 consume the
  documented contracts when authorized.
- Node 22 is not installed on this local Windows machine (v26.15.1 used);
  Node 22 GitHub CI remains the integration gate. Docker/Supabase local stack,
  WSL2 availability and all PostgreSQL/HTTP verifications were exercised
  locally.
- Local Git `origin` currently points to a local mirror
  (`C:/Users/Ashutosh/Projects/.\Symposium-mirror.git`), not the GitHub URL;
  no push was performed or authorized.
