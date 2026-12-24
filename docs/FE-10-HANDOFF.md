# FE-10 Handoff — Profile and Settings

- **Branch:** `frontend-dev`
- **FE-10 checkpoint:** `0e508403dbf1f8134bc2e53ca73e6a2210a462e26bab7e484d9d910807d71890`
- **Final closure commit:** the commit introducing this handoff (`git log -1` on `frontend-dev`).
- **Scope:** FE-10 Profile, Settings, personal BYOK credential interfaces, user-facing usage/sponsorship, and the authentication/account experience shared with FE-11.
- **Status:** Implementation complete on `frontend-dev`; independent acceptance not claimed.

## 1. Implemented surfaces

### Profile (`/profile`)

- `src/app/(workstation)/profile/page.tsx` → `src/features/profile/components/profile-screen.tsx`
- Preserved the accepted FE-03 regression contract (`h1` "Researcher identity").
- Identity card: monogram avatar (with optional stored avatar reference), display name, username, email, biography, platform/workspace role, status, workspace and member-since details.
- Profile editor: display name, username, biography and avatar reference. Strict Zod validation (`updateUserProfileInputSchema`), unique username enforcement, optimistic version (`expectedVersion`), field errors, saved feedback, and cross-tab/stale conflict recovery via **Reload latest**. Extra privileged fields such as `platformRole` are rejected; status/email/workspace cannot be changed through profile editing.
- Research statistics: computed from actual persisted workspace records in a single readonly transaction (`MockAccountRepository.getStats`), not fabricated:
  - observations, self-observations, connections, self-strings (active graph entities only);
  - research entries (only entries whose parent observation/connection is active);
  - notes, checklists, collections (active only).
  - Seeded Avery workspace renders `10 / 4 / 8 / 5 / 1 / 0 / 0 / 0`; creation/archival changes are reflected.
  - Stat cards navigate to associated surfaces (`/playground`, `/notes`, `/checklist`, `#collections`).
- Recent activity: bounded latest 20 workspace activity events via `runtime.workspace.listActivity({ limit: 20 })`, showing safe metadata only, with honest `Showing the latest N of total` copy and links to associated entities.
- Collections: reuses the accepted `CollectionsPanel` (create/edit collection, ordered typed observation/connection members, archive/restore with version checks); collection mutations also invalidate profile statistics and activity.
- The entire profile surface is remounted by actor scope (`workspaceId:userId`) so local edit state cannot leak across account switches.

### Settings (`/settings`)

- `src/app/(workstation)/settings/page.tsx` → `src/features/settings/components/settings-screen.tsx`
- Preserved `h1` "Workspace configuration" and the existing `section[aria-labelledby="appearance-heading"]` theme-card contract (FE-03C).
- Sections:
  1. **Appearance** — existing `ThemeSwitcher variant="cards"`; Obsidian, Pearl and Sand continue to use the application-wide theme provider/localStorage system and persist across reloads. Theme remains a device-level preference in the existing theme architecture.
  2. **Account** — safe account identity, workspace, platform role, links to Profile/Login (switch account), Sign out (cancels queries, clears cache/stores, persists signed-out state, redirects to `/login`).
  3. **Research, notification and privacy preferences** — persisted per user in IndexedDB with optimistic version and conflict recovery:
     - language (`en`/`hi`/`es`), explicitly labelled as not yet localising all UI copy;
     - default provider mode (`byok`/`sponsored`), generation mode (`standard`/`thorough`), cache reuse, default private-context consent (off by default; per-request consent remains mandatory);
     - notification preferences (`generationComplete`, `weeklyReview`, `checklistReminders`) with explicit "delivery not wired" notice;
     - privacy/export preferences (`includeActivityInExport`, `includeRevealedStageTwoInExport`).
     - Save/Discard, field validation, saved version feedback, loading/error/retry, stale-version conflict with **Reload latest**, and cross-tab external-change notice preserving drafts.
  4. **Privacy export preview** — dialog builds a versioned `symposium.export.v1` JSON preview from the actor's own workspace:
     - includes own profile/preferences, workspace, observations, connections, Stage 1 revision content, **only revealed** Stage 2 content when enabled, research entries, notes, checklists, collections, reveals, pre-reveal/revealed source links, and optional safe activity events;
     - excludes locked Stage 2 content for unrevealed revisions, provider credentials/metadata, admin config/grant/audit records and attachment binaries (documented);
     - download uses a local Blob; no network.
  5. **Account deletion (demo-only)** — confirmation dialog requires typing `DELETE`; signs out, resets local IndexedDB demo data and returns to `/login`. Explicitly labelled demo-only; production deletion requires verified reauthentication and backend cascade/audit (FE-12).

### Personal API credentials (BYOK)

- `src/features/settings/components/credentials-section.tsx`
- Cards for **Exa** (research retrieval) and **Groq** (generation): configured/not-configured, enabled/disabled, masked fixture metadata, last simulated check, updated timestamp, version.
- Actions: configure, replace, remove (confirmation dialog), run simulated check. Status refreshes and usage section updates after each mutation.
- **Write-only guarantees:**
  - inputs are uncontrolled `type="password"` refs, `autoComplete="off"`, `data-1p-ignore`, never populated from stored metadata;
  - value is cleared after successful submission;
  - credentials are not sent through TanStack Query mutation variables/cache (direct service call followed by query invalidation);
  - the mock repository parses the input, discards it, and stores only `{ userId, status }` at `fe10:credential:<userId>:<provider>`;
  - masked suffix comes from a synthetic fixture list (rotates with metadata version), never derived from submitted input;
  - validation errors do not echo the value; nothing logs the value;
  - simulated check returns `simulated: true`, `status: "simulated_pass"` and explicitly states that no Exa/Groq request was sent and connectivity was not verified.
- **No real provider call exists**; real credential encryption/rotation/server-side validation is FE-12 work.

### User-facing usage and sponsorship

- `src/features/settings/components/usage-section.tsx`
- Displays:
  - persisted simulated generation quota for the current UTC-day actor-period bucket (`generationQuota`) — remaining/allowance/used/reserved/workspace usage/reset time;
  - persisted local generation job counts for actor + workspace (`generationJobs` by workspace/actor index);
  - per-provider access card (Exa/Groq): provider enabled, sponsored provider availability, personal credential configured/enabled, sponsorship status `active` / `revoked` / `not_granted`, active grant limits (daily/monthly/concurrency), and unavailable/revoked messaging;
  - explicit distinction between simulated demo allowance/local job counts and future production usage accounting/billing. No fabricated live provider usage, cost ledger or currency is shown.
- Sponsored access never shares administrator credentials; the user-facing DTO has no administrator masked suffix or secret field.

## 2. Authentication and account experience (shared with FE-11)

- Routes under `(auth)` layout: `/login`, `/register`, `/reset-password`, `/callback`.
- `src/features/auth/components/login-screen.tsx`:
  - explicit mock-authentication banner, fake identities only, no password verification/storage;
  - seeded demo identities (Avery Chen regular user, Rowan Diaz regular user, Morgan Vale administrator) can be used directly or through the form;
  - form validates email/password shape via `loginInputSchema`; unknown/disabled account errors are specific; password field cleared after attempts;
  - signed-in state offers Continue, Sign out, Open administration (admin only), and switching identities (clears actor cache first);
  - honours safe `next` path (path-only, no protocol-relative URLs).
- `src/features/auth/components/register-screen.tsx`: creates a regular-user account with its own empty workspace/profile/settings; rejects duplicate email/username via typed conflict field errors; strict schema rejects any attempted role field; synthetic password is validated for the contract policy and discarded (never stored).
- `src/features/auth/components/reset-password-screen.tsx`: validates email and returns an honest simulated result — no email was sent; password update requires a verified Supabase recovery session (FE-12).
- `src/features/auth/components/callback-screen.tsx`: never renders `code`/token query values; explains mock callback and current session status only.
- Session restoration:
  - `DemoRuntime` persists auth status in `symposium.demo.auth.v1` (`authenticated` with userId, `signed-out`, `expired`) and legacy session key `symposium.demo.session.v1`; with no auth key (existing tests/first run) defaults to the accepted Avery demo session.
  - If a restored account is disabled, state becomes `expired`; sign-in is rejected by the auth repository.
  - `DemoApplicationProvider` restores from storage on mount and listens to cross-tab `storage` events, so layouts/routes across auth, workspace and admin boundaries stay consistent. The demo runtime singleton is shared through `globalThis` so separately bundled route chunks observe one runtime.
  - Route guards read the live auth service state when redirecting, preventing suspended/hidden route trees from replaying stale redirects.
- Protected routes:
  - `ProtectedArea` wraps the `(workstation)` shell: loading state while restoring, redirect + explicit access-required state for anonymous, redirect + expired state for expired, children only mounted when authenticated.
  - `AdminArea` independently guards `/admin` (see FE-11 handoff).
- Cache isolation:
  - `useAuthActions` cancels queries, clears TanStack Query cache and resets graph/knowledge UI stores before sign-out.
  - `DemoApplicationProvider` subscribes directly to the demo runtime session store and, on any authenticated actor/workspace change or sign-out, synchronously cancels queries, clears cache and resets transient stores **before** React renders the next scope's queries (this avoids cancelling newly created queries during a switch).
  - New account/settings/usage query keys include `workspaceId` and `userId`; `ProfileScreen` and `SettingsScreen` remount by actor scope.
  - Outstanding requests are cancelled and removed from cache; old-scope keys cannot be read by the new actor.
  - Account/profile/settings/provider/sponsorship/admin mutations use scoped BroadcastChannel invalidation where relevant; conflicting saves recover via reload-latest without overwriting.

## 3. Persistence and compatibility

- **No IndexedDB schema migration was required.** The accepted schema remains **v9**, preserving:
  - FE-08/FE-09 R3 `dataset-revision:*` metadata untouched;
  - attachment bytes and metadata;
  - pending generation jobs and quota reservations/settlement logic;
  - research revisions and reveal state.
- FE-10/FE-11 records reuse the existing transactional `meta` key-value store:
  - `fe10:account:<userId>`, `fe10:account-email:<email>`, `fe10:account-username:<username>`;
  - `fe10:profile:<userId>`, `fe10:settings:<userId>`;
  - `fe10:credential:<userId>:<provider>` (metadata only);
  - `fe10:provider-config:<provider>`, `fe10:sponsor-grant:<userId>:<provider>`, `fe10:usage-policy`;
  - `fe10:audit:<createdAt>:<sequence>:<id>`, `fe10:admin-revision:<accounts|audit>`;
  - idempotent seed marker `fe10:seed:v1`.
- `initializeAccountData` runs once after the original fixture seed on fresh and existing populated v9 databases, only adding missing FE-10/FE-11 base records and the admin demo workspace; it never overwrites existing workspace data or later user edits (verified by unit test).
- Atomicity: each mutation + dataset revision bump + audit insert executes in one readwrite transaction; list reads execute in one readonly transaction.

## 4. Mock versus live

| Area | Current frontend behavior | FE-12 / server requirement |
| --- | --- | --- |
| Authentication | Mock identities, no password storage/verification; honest simulated recovery | Supabase Auth sign-in/up/out, session cookies, verified recovery/email callbacks/reauth; server-side Route/service protection |
| Profile/avatar | IndexedDB profile + avatar reference/monogram | Profile API + Storage upload/signed URLs; `displayName` compatibility alignment |
| Preferences | Per-account IndexedDB record | `user_preferences`/profile preferences API, validation, optimistic concurrency |
| BYOK credentials | Write-only simulated metadata, synthetic suffix, discarded input | Server-side encrypted storage (Vault/KMS), server-only decrypt, configure/replace/remove/test with real provider check, never return secret/ciphertext |
| Provider admin config | Metadata-only admin store, simulated check | Admin-managed encrypted credentials, provider health/latency checks, enable/disable enforced server-side |
| Usage/quota | Simulated demo allowance from FE-06; local job counts | Production usage accounting, cost ledger, quota enforcement, billing; never represent demo allowance as production plan |
| Sponsorship | Grant/revoke/limits in mock metadata; reflected in user summary | Server-authoritative grants, provider-specific eligibility, enforcement at generation time, audit |
| Usage policies | Validated development config; ceilings enforced on mock grants | Approved policy versioning, server enforcement, admin-only mutation with audit |
| Export/delete | Local JSON preview/download and demo reset | Server export jobs/object download honoring reveals; verified reauth + cascade deletion with audit |
| Monitoring/audit | Local redacted job summaries, full-dataset fingerprint, append-only mock audit | Server job/worker/error/health projections, keyset/page consistency, immutable server audit without secrets/research |

## 5. Verification evidence (see full report)

- Unit: `src/domain/account.test.ts`, `src/adapters/mock/indexeddb/mock-account.test.ts` (profile/stats/settings/credentials/auth/cross-account/usage/export/additive-init).
- Browser: `npm run verify:fe10` → `scripts/verify-fe10.mjs` — 16 groups (profile stats/edit/conflict, collections/activity, themes, preferences/conflict, BYOK canaries, usage, export, deletion, recovery/callback, account isolation, cross-tab account switch, expiry, registration, mobile).
- Preserved regressions: `verify:regression` 18, `verify:fe03c` 14, `verify:fe08` 13, `verify:fe09` 15.

## 6. Known limitations / outstanding FE-12 work

- No live Supabase/HTTP adapter or real provider call is activated; all auth/credentials/usage provider behavior is mock.
- Passwords are intentionally not verified or stored; real auth/reauth/email verification/recovery are FE-12.
- Avatar upload/storage is not implemented; only a validated reference string/monogram exists.
- Language preference is stored but UI copy is not yet localised.
- Notification delivery is not implemented.
- Account deletion is a confirm-gated demo reset; production deletion requires verified reauth and backend cascade/audit.
- Profile display-name changes persist in the profile/account record (and admin listing), while the in-memory shell session display name refreshes on session restore/reload; a server-backed session refresh will make this immediate in FE-12.
- Export omits attachment binaries and admin/credential data by design; production export requires server-side streaming, reveal enforcement and retention policy.
- Client guard + mock repository checks are not production security; server-side authorization/RLS/service boundaries are mandatory in FE-12.
- BE-06 handoff was not supplied; confirm endpoint/DTO alignment using `docs/FE-10-FE-11-BE06-INTEGRATION-ADDENDUM.md` once available.


## 7. R1 security corrective addendum (export reveal authorization + active-account enforcement)

- **Export authorization:** `MockAccountRepository.getExportPreview` no longer reconstructs reveal logic or exports all workspace sources. It now reuses the centralized authorized research projection in `src/adapters/mock/indexeddb/research-projection.ts` (`projectAuthorizedRevision`, `isRevisionRevealed`, `normalizeAuthorizedSourceLink`) also used by `MockLearningRepository`. Export is built from one readonly snapshot; only validated, authorized revisions/sources/links are serialized; locked Stage 2 text and locked post-reveal sources/titles/URLs/snippets are excluded; malformed visibility/source/reveal metadata fails closed; manual pre-reveal sources retained; revealed Stage 2 and revealed post-reveal sources included only when the `includeRevealedStageTwoInExport` privacy preference is enabled. Preview and downloaded JSON share the same payload; preference changes remove stale export preview caches.
- **Active-account enforcement:** all account/export/settings/credential/profile operations go through `openAuthorizedDemoDatabase`, which verifies persisted active account + workspace inside the same transaction as the data access (including post-read revalidation), and runtime-created account services are bound to the session epoch with in-flight completion checks. Disabled accounts cannot read/export account data or modify profile/settings/credentials; old service instances fail after disable/sign-out/expiry/account switch; explicit re-authentication is required after re-enablement.
- **Credential privacy re-verified:** the active-account gate protects credential metadata reads/writes; after disable, list/set/remove/test reject and persisted credential metadata stays unchanged; write-only canaries remain absent from DOM/cache/storage/IndexedDB/export/audit.
- **Related account lifecycle fix:** demo account deletion resets data before sign-out navigation and `DemoDatabase`/`DemoRuntime` serialize deletion against concurrent initialization/re-open, preventing transient blocked-delete errors; refresh loop from repeated revalidation was removed via auth-state equality and storage-write no-ops.
- **Updated verification:** `verify:fe10` now 17 groups including source-leak canaries in preview and actual downloaded bytes, revealed-Stage-2 preference consistency and actor switch with open export; new `fe10-fe11-r1-security.test.ts` covers the full export spoiler matrix, historical/regenerated/connection reveal independence, other-actor/cross-workspace isolation, malformed metadata and snapshot isolation. Total automated tests: **467 passed / 1 skipped**.
- **Remaining production requirements:** FE-12 server must enforce export projection authorization server-side for preview and download, apply reveal/preference transactionally across revision/source/link records, and enforce credential/profile/settings sponsorship authorization from a verified server session. BE-06 handoff/C11 addendum was unavailable locally; see `docs/FE-10-FE-11-BE06-INTEGRATION-ADDENDUM.md`.
