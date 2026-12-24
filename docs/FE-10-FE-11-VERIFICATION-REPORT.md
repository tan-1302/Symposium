# FE-10 + FE-11 Combined Verification Report

- **System:** System 1 — Frontend, branch `frontend-dev`
- **Project:** Symposium — Learning Across Dimensions
- **Starting baseline:** `9cd1ff82fab4367db79b7fe798d86dd04604c44ee59265beb3ad1e1121ebb12a` (FE-08/FE-09 conditionally accepted; 436 automated tests previously passing; 13 FE-08 + 15 FE-09 browser groups previously passing).
- **FE-10 checkpoint commit:** `0e508403dbf1f8134bc2e53ca73e6a2210a462e26bab7e484d9d910807d71890`
- **FE-11 checkpoint commit:** `70b5d3472012e3416568fb5db7b32ac99ebfd3f93cd0c28810d9ed9986233ed0`
- **FE-10/FE-11 closure commit:** `914d0251777bdbbdf0a28b0d47deeece1f5917af6002141d495739ec8003ab14`
- **R1 security corrective starting commit:** `914d0251777bdbbdf0a28b0d47deeece1f5917af6002141d495739ec8003ab14`
- **R1 corrective commit:** the commit containing this updated report (`git log -1` on `frontend-dev`; not pushed or merged).
- **Combined requirements matrix:** `docs/FE-10-FE-11-REQUIREMENTS-MATRIX.md`
- **Handoffs:** `docs/FE-10-HANDOFF.md`, `docs/FE-11-HANDOFF.md`, `docs/FE-10-FE-11-BE06-INTEGRATION-ADDENDUM.md`
- **Verdict:** **COMPLETE** for the combined FE-10 + FE-11 assignment. Independent acceptance is not claimed.

## 1. Requirements-matrix compliance

All mandatory requirements from the assignment brief and authoritative guides are mapped to implementation and verification in `docs/FE-10-FE-11-REQUIREMENTS-MATRIX.md`:

- **FE-10 Profile:** identity/username/display name/bio/avatar reference, editing with optimistic concurrency + validation + conflict recovery, persisted research statistics for all eight categories, bounded recent activity from safe metadata, account information, navigation links, collections CRUD/typed membership reusing accepted FE-08 panel, lifecycle/workspace/privacy scoping.
- **FE-10 Settings:** Appearance (existing Obsidian/Pearl/Sand system), Account, Research/generation preferences, Notification preferences (delivery deferred), Privacy preferences, BYOK provider configuration, Usage/sponsorship. Preferences versioned and persisted; conflict recovery; loading/error/save feedback.
- **FE-10 BYOK:** Exa and Groq configure/replace/remove/status/enabled/masked metadata/simulated test/availability; write-only inputs cleared after success; canaries verified absent from DOM, query cache, localStorage/sessionStorage, IndexedDB and errors; repository stores only synthetic metadata status records; never claims live Exa/Groq verification.
- **FE-10 Usage/sponsorship:** persisted simulated quota + local job counts + per-provider personal availability/sponsorship/limits/revoked states; clear distinction from production usage accounting/billing; administrator credentials never exposed to users.
- **Auth/account:** mock sign-in, registration, sign-out, session restoration, loading/protected/unauthorized/expired states, honest reset/callback, existing demo account switching preserved and cache-isolated, cross-tab session sync, no parallel auth system.
- **FE-11 Administration:** separate `/admin` area; overview with real persisted user/sponsorship/job/simulated-usage stats, provider status, honest unavailable health; user management search/filter/safe summaries/bounded revision-validated pagination/status actions; Exa/Groq provider enable/disable/write-only credentials/replace/remove/simulated check; sponsorship grants/revocations/limits/confirmation/eligibility without admin escalation; validated usage policy (global, provider, per-user, sponsored, daily/monthly) with ceilings enforced; redacted job monitoring with filters/pagination/full-dataset consistency; append-only safe audit with filters/pagination.
- **Authorization/privacy:** route guards + persisted-role checks inside every admin repository transaction; valid-input direct service-call authorization tests; workspace ownership not global admin; no self-promotion/self-sponsorship; sponsored users denied admin and never receive admin credentials; cache scoping/clearing on session changes; FE-12 server enforcement documented.
- **Design:** existing typography/tokens/themes/cards/dialogs/primitives reused; keyboard-accessible tabs/controls; responsive/mobile checks; reduced-motion preserved; accepted Playground/Notes/Checklist interfaces unchanged.
- **Persistence/consistency:** no unnecessary schema migration; IndexedDB remains v9; additive idempotent `meta` initialization preserves FE-08/FE-09 dataset revisions, attachments, pending jobs, research revisions/reveals and quota state; bounded lists use authoritative revisions/full-dataset fingerprints, no head-page fingerprints or silent truncation; atomic mutation + revision + audit transactions.
- **Documentation:** required matrix, handoffs, verification report, shared-contract addendum, development log and README updates.

## 2. Implementation summary

| Area | Files (primary) |
| --- | --- |
| Domain contracts | `src/domain/account.ts`, `src/domain/admin.ts`, `src/domain/contracts.ts` (`isConflictError` helper) |
| Application ports | `src/application/services/account-service.ts`, `auth-service.ts`, `admin-service.ts`; `src/application/runtime/application-runtime.ts` |
| Mock repositories | `src/adapters/mock/indexeddb/account-meta.ts`, `account-seed.ts`, `mock-auth-repository.ts`, `mock-account-repository.ts`, `mock-admin-repository.ts`; `src/adapters/mock/demo-runtime.ts` |
| Demo composition | `src/adapters/mock/demo-application-provider.tsx` (shared runtime, auth storage sync, synchronous actor-cache reset, storage listener, instrumentation) |
| Profile/Settings UI | `src/features/profile/**`, `src/features/settings/**`, `src/features/account/account-sync.ts` |
| Auth UI/guards | `src/features/auth/**`, `src/app/(auth)/**`, `ProtectedArea`, `src/app/(workstation)/layout.tsx` |
| Admin UI | `src/features/admin/**`, `src/app/admin/**` |
| Existing surfaces touched minimally | `src/features/shell/components/sidebar-nav.tsx` (admin-only link), `src/features/notes/queries/notes-queries.ts` (additive profile stats/activity invalidation), `src/adapters/mock/indexeddb/schema.ts` (`MetaRecord.value` widened to unknown for additive `fe10:` metadata; no schema version change) |
| Verification scripts | `scripts/verify-fe10.mjs`, `scripts/verify-fe11.mjs`, npm scripts `verify:fe10`, `verify:fe11` |
| Tests | `src/domain/account.test.ts`, `src/adapters/mock/indexeddb/mock-account.test.ts`, `src/adapters/mock/indexeddb/mock-admin.test.ts` |

## 3. Functional verification

| Check | Result | Evidence |
| --- | --- | --- |
| Profile updates persist | PASS | `mock-account.test.ts`; `verify:fe10` edit → reload shows updated display name, username, bio, avatar reference |
| Research statistics reflect persisted records | PASS | Seeded 10/4/8/5/1/0/0/0; create + archive note/checklist/collection verified in unit; browser collection creation updates stats 0→1 |
| Theme preferences survive reload | PASS | Sand applied, reload retains Sand; Obsidian/Pearl/Sand switching in `verify:fe10`; FE-03C 14 groups |
| Settings conflict recovery | PASS | Unit stale conflict; `verify:fe10` two-tab stale save → conflict → Reload latest → save succeeds version 4 |
| Authentication/session transitions | PASS | Sign-out redirects; direct protected route redirects to `/login?next=...`; sign-in restores; expiry → `/login?expired=1` → sign-in restores |
| Credential input write-only | PASS | Input empty after save; never repopulated; canary absent from body/cache/storage/all IDB stores in both user and admin scripts |
| Credential removal/replacement | PASS | Unit + browser Exa configure → replace → remove; admin configure → test → remove; synthetic masked metadata changes |
| Sponsored access changes correctly | PASS | `verify:fe11`: admin grants exa 10/100/2 to Rowan → Rowan settings shows active limits; revoke → Rowan shows revoked |
| Admin operations persist | PASS | User disable/enable, provider toggle/credential, policy version 2 persists across reload; audit reflects actions |
| Usage policies validate | PASS | Unit invalid matrix + browser negative/`abc`/over-global rejected with persisted version unchanged; valid policy saved/reloaded; ceilings enforced on grants |
| Audit records reflect simulated actions | PASS | Append + revision in same transaction; browser audit includes provider enabled, sponsorship granted/revoked, user disabled, registered account events |

## 4. Adversarial verification

| Attack / risk | Test | Result / evidence |
| --- | --- | --- |
| Cross-account access | Direct repository scoped to user B/workspace A, user A/workspace B, unknown user; user B export/profile | Denied `forbidden`; B sees only own profile/export (no A data) — `mock-account.test.ts` |
| Unauthorized admin operations | All 13 admin methods called directly by workspace owner Avery with **valid** inputs; disabled admin | All rejected `forbidden`; no mutation/audit leaked; disabled admin also rejected — `mock-admin.test.ts` |
| Direct protected-route navigation | Regular owner `/admin`; anonymous `/admin`; expired session; direct `/profile` signed-out | Access denied without admin content/admin queries; anonymous redirected with `next`; expired state; workstation direct access redirects/blocked — `verify:fe11`, `verify:fe10` |
| Self-promotion attempts | Profile update with `platformRole: "admin"`; registration with role; no role mutation API | Strict validation rejected; persisted role unchanged; registered account role `user` — unit tests |
| Self-sponsorship attempts | Non-admin direct `setSponsorship`; admin target sponsorship; sponsored user tries admin | Non-admin forbidden; admin target forbidden; sponsored Rowan denied `/admin` with no admin queries — unit + browser |
| Stale updates | Profile, settings, policy, sponsorship, user status, provider config optimistic versions | Conflicts rejected; reload-latest recovers/updates draft; persisted state not overwritten — unit + browser two-tab tests |
| Duplicate submissions | Pending/disabled submit buttons; idempotent same-status/same-limit/provider state, keyed audit sequence | UI disables during pending; idempotent no-op paths do not bump version/duplicate audit; browser repeated clicks do not duplicate records |
| Concurrent administrative mutations | Two-tab provider toggle; two-tab policy update; held mutable job list; concurrent user/audit revisions | Conflicts surfaced with reload latest; stale continuation raises `ListConsistencyError`; UI auto-recovery/jobs coherent 12/12 unique — unit + browser |
| Cross-tab account/settings changes | Two-tab profile edit; two-tab settings save; cross-tab account switch via existing demo controls; `storage` auth sync | Conflicts recover via reload latest; cross-tab account switch remounts keyed settings, cancels/clears caches and contains no previous actor keys — `verify:fe10` 3 groups |
| Outstanding requests during account switching | Synchronous runtime subscription cancels/clears before next-scope render; existing held-read/session-switch FE-08/09 groups | Preserved FE-08 Scenario G/J/K and FE-09 E/H/I all pass; FE-03C large-workspace switch passes after fix |
| Credential canaries in caches/storage/logs/rendered output | User canary + replacement canary + admin canary + short validation canary; exports; audit; console errors | Absent from DOM/body, TanStack Query cache JSON, localStorage/sessionStorage, full IndexedDB dump, export preview, audit list, error payloads, browser console; **positive controls**: configured status/masked suffix/feedback present and credential table metadata changed |
| Large populated administrative lists | 25 seeded accounts + 3 seeded = 28 UI list (23 unit); 18 seeded audit + real; 12–16 jobs; FE-08/09 201 notes/checklists remain | Bounded pages load to complete with accurate counts (`10→20→28`, audit `15→total`, jobs `10→12`); no silent truncation |
| Pagination under concurrent mutations | Users revision bump; audit append; job mutation between pages; FE-08/09 R3 authoritative revision | Stale continuations rejected via `fetchConsistentListPage`; browser jobs reloads coherently with 12 unique rows; FE-08/09 R3 preserved |
| Existing dataset revision/IDB transaction guarantees | Additive init test compares dataset revision, observations, connections, revisions, reveals, notes, attachments, jobs before/after account seed; second init preserves edits | Unchanged before/after; marker makes seed idempotent; existing populated v8→v9 migration test still passes; no schema version bump |

## 5. Automated tests

Command: `npm test` (Vitest; one gated PostgreSQL integration suite remains skipped as in the baseline and was not weakened).

- **Result: 73 passed test files | 1 skipped (74 total); 461 passed tests | 1 skipped (462 total).**
- Baseline was 436 automated tests; **25 new tests added across 3 files**:
  - `src/domain/account.test.ts` (5 tests): profile/preferences/credential/sponsorship/admin-policy/audit-metadata strict validation.
  - `src/adapters/mock/indexeddb/mock-account.test.ts` (8 tests): profile persistence/conflict/role protection/username uniqueness; persisted stats + archive lifecycle; preferences persistence/conflict/validation; credential write-only canaries/replace/test/remove/error non-echo; cross-account/workspace/disabled denial; usage/sponsorship from persisted quota/jobs/grants/disabled provider; safe export (locked Stage 2 canary excluded, revealed included only per privacy, no credentials); additive idempotent initialization preserving R3 revisions/attachments/jobs/revisions/reveals; auth repository (fake identities/no password storage, registration regular-user/unique/audit, disabled rejection, honest password reset).
  - `src/adapters/mock/indexeddb/mock-admin.test.ts` (9 tests): all-method authorization with valid inputs + disabled admin; accurate overview/unavailable live states; 26-user bounded pagination/search/filters/revision conflict/safe summaries; user status disable/enable/conflict/self-admin/audit/disabled access; sponsorship grant/revoke/invalid limits/policy ceilings/conflict/admin-target/user summary/audit/no escalation; provider credentials write-only canary/test/conflict/toggle/remove/audit; usage policy validation matrix/concurrency/audit; 16-job redaction/filter/full-fingerprint conflict; audit filter/pagination/revision/safe metadata.
- **Skipped test:** the existing gated PostgreSQL integration/parity test from prior milestones requires System 2/local Docker PostgreSQL; not run and not reported as passed. PostgreSQL execution remains a coordinated integration gate.

## 6. Browser verification (production build)

Production build served with `npx next start -p 3100`; scripts run with `SYMPOSIUM_URL=http://localhost:3100`.

### New milestone suites

- `npm run verify:fe10` → **16/16 groups PASS**:
  1. Profile statistics reflect seeded persisted workspace records.
  2. Profile edit persists; cross-tab stale edit recovers via reload latest.
  3. Profile collections update persisted statistics and recent activity.
  4. Settings appearance integrates existing themes and survives reload.
  5. Preferences persist across reload with stored version.
  6. Settings stale save surfaces conflict and recovers by reloading latest.
  7. BYOK credentials are write-only; canaries never leak into UI/cache/storage/IndexedDB.
  8. Usage and sponsorship distinguish simulated quota from live accounting.
  9. Export preview excludes locked Stage 2 and credential canaries.
  10. Demo account deletion requires confirmation, resets data and signs out.
  11. Auth recovery is honest and callback never exposes tokens.
  12. Account switching isolates caches/settings/credentials/sponsorship.
  13. Cross-tab account switch clears caches and isolates new actor.
  14. Expired session redirects to sign-in and restores authorized access.
  15. Registration creates a regular account with isolated empty workspace.
  16. Profile and settings mobile layouts avoid horizontal overflow.
  - Screenshots: `docs/screenshots/fe-10/` (profile desktop/mobile, settings desktop/mobile).
- `npm run verify:fe11` → **15/15 groups PASS**:
  1. Regular workspace owner denied admin route; no admin queries fire.
  2. Admin sign-in restores protected route; overview reflects persisted data honestly.
  3. User listing bounded pages loads 28 users to completion.
  4. User disable/enable requires confirmation, persists and updates audit.
  5. Sponsorship validation/grant/revoke confirmation and audit persist.
  6. Admin provider credential input write-only; canary never leaks; simulated check.
  7. Concurrent provider changes surface conflict and recover from latest config.
  8. Usage policy rejects negative/malformed/inconsistent limits and persists valid config.
  9. Concurrent policy update surfaces conflict and reloads latest version.
  10. Job monitoring redacted, filtered and recovers from concurrent job mutation.
  11. Audit list filters, paginates and contains only safe metadata.
  12. Admin tabs keyboard navigation and mobile layouts avoid overflow.
  13. Sponsorship grant reflected in sponsored user's settings; admin credential metadata not exposed.
  14. Sponsored user cannot open administration or trigger admin queries.
  15. Sponsorship revocation reflected in user-facing settings.
  - Screenshots: `docs/screenshots/fe-11/` (access denied, desktop overview, mobile overview).

### Affected/preserved regression suites

| Suite | Result |
| --- | --- |
| `npm run verify:fe08` | **13/13 groups PASS** (0 console errors) — Notes/Collections/backlinks/R1–R3 |
| `npm run verify:fe09` | **15/15 groups PASS** (0 console errors) — Checklist/backlinks/R1–R3 |
| `npm run verify:fe03c` | **14/14 checks PASS** — themes, glass, motion, accessibility, performance, large 120-node workspace switch |
| `npm run verify:regression` | **18/18 final regression checks PASS** — three themes × navigation/motion/entity management/console-hydration |

## 7. Lint, typecheck and production build

Final run on the closure tree:
- `npm run lint` → exit 0, **0 errors, 25 pre-existing warnings** (only legacy debug/verification scripts; zero warnings from new FE-10/FE-11 source/tests/scripts).
- `npm run typecheck` → exit 0.
- `npm run build` → exit 0 (Next.js production build successful).
- `npm test` → 461 passed, 1 skipped (gated PostgreSQL test, unchanged).

## 8. Persistence and migration verification

- **No schema migration introduced.** `DEMO_DB_VERSION` remains v9; all accepted stores/indexes and R3 `dataset-revision:*` records are untouched.
- FE-10/FE-11 records reuse the transactional `meta` store under `fe10:` prefixes (see handoffs §3). Additive seed runs once after original fixture seed on fresh and populated v9 DBs; it does not overwrite existing workspaces or subsequent edits.
- Unit test `initializes account metadata additively without touching existing dataset revisions or workspace state` compares dataset revision, observations, connections, revisions, reveals, notes, attachments and generation jobs before/after seed and verifies idempotent second run preserves edited profile.
- Existing populated v8→v9 migration test and FE-08/FE-09 R3 browser suites still pass.
- All admin mutation + revision + audit writes use one readwrite transaction; list consistency uses authoritative revisions/full-dataset fingerprint inside one readonly transaction.

## 9. Adversarial self-review defects found and corrected

1. **Actor cache reset race:** initial passive effect cleared cache after next-scope render, cancelling newly created queries when switching workspaces (surfaced by FE-03C large-workspace switch). Fixed by synchronous subscription to the shared runtime store that cancels/clears before React renders the next scope; FE-03C and FE-10/FE-11 reran green.
2. **Cross-layout auth consistency:** separately bundled route layouts could retain stale auth state; hidden/suspended route trees replayed stale redirects. Fixed with shared `globalThis` runtime singleton, provider-mount storage restoration, and guards reading live `runtime.auth.getState()`; admin sign-in flow and cross-tab account switch verified.
3. **Profile local edit state across account switch:** `ProfileScreen` was not remounted by actor scope, allowing local editor state to survive an account switch. Fixed by keying profile content on `workspaceId:userId` (matching settings).
4. **Sponsorship limits ignored policy ceilings:** grants could exceed sponsored/provider policy ceilings. Added transaction-level validation against `min(sponsored, provider)` policy ceilings and matching UI policy hints; unit/browser tests updated.
5. **Export preview omitted schema version:** preview JSON showed only data payload; fixed to display the full `symposium.export.v1` envelope (and test asserts it).
6. **Admin provider conflict recovery in modal:** reload action was only behind the modal; added in-dialog reload control; browser two-tab provider conflict test passes.
7. **Credential canary coverage:** ensured credential inputs avoid React Query mutation variable caches and verified all canaries across DOM/cache/web storage/IndexedDB/audit/export/console.

## 10. Actual remaining limitations

- No live Supabase/HTTP/provider integration activated; PostgreSQL/BE-06 integration gates remain on System 2. BE-06 handoff was not supplied; see addendum for exact alignment questions.
- Real auth (session cookies, verified email/recovery/reauth, password updates), server-side authorization/RLS, session revocation on disable, encrypted credential storage/tests, real provider health/usage/billing, production job workers, approved usage policy workflow, server pagination/audit retention, server export and cascade deletion are FE-12/backend work.
- Avatar binary upload/storage is not implemented (validated reference + monogram only).
- Language preference persists but UI copy remains English; notifications are preference-only (delivery deferred).
- Account deletion is a confirm-gated demo reset; production deletion requires verified reauth/cascade/audit.
- Profile display name in in-memory shell session refreshes on session restore/reload, while profile/account records and admin listings update immediately in the current profile view.
- Export excludes attachment binaries/admin/credential data by design; local export is JSON download only.
- Profile recent activity shows latest 20 with total, not an unbounded full feed.
- Production usage accounting/billing and approved policy provenance are not represented; demo defaults are development configuration only.
- Browser suites use installed Chrome channel; PostgreSQL gated test skipped; Node 22 CI remains the integration gate from prior milestones.
- Authorization guarantees for FE-12 requiring actual server enforcement are enumerated in both handoffs and the addendum.

## 11. Git status

- Branch: `frontend-dev` (no push/merge/force-push; `main`/`backend-dev` untouched; accepted backend migrations untouched; no credentials/secrets committed; FE-12 not started).
- Logical local commits: FE-10 checkpoint `0e50840`, FE-11 checkpoint `70b5d34`, final closure commit (docs + final self-review corrections) on `frontend-dev`.
- Final working tree clean after closure commit.

## 12. Verdicts

- **FE-10:** **COMPLETE** — all mandatory profile, settings, BYOK credential privacy, usage/sponsorship and account/auth frontend requirements implemented and verified; mock-only limitations documented; independent acceptance not claimed.
- **FE-11:** **COMPLETE** — all mandatory admin dashboard, user management, sponsored provider management, sponsorship, usage policy, monitoring/audit, authorization/privacy and documentation requirements implemented and verified; mock-only limitations and FE-12 server-enforcement requirements documented; independent acceptance not claimed.
- **Combined:** **COMPLETE — All mandatory frontend requirements and verification satisfied.**


## 13. R1 security corrective verification update (supersedes earlier counts)

Independent acceptance identified two P1 defects (locked Stage 2 source leakage through export; disabled accounts retaining protected access). Both were reproduced, root-caused and corrected. Full detail: `docs/FE-10-FE-11-R1-SECURITY-CORRECTIVE-REPORT.md`.

### Corrective changes

- **Export (P1-A):** centralized authorized research projection shared by `MockLearningRepository` and export (`research-projection.ts`); strict reveal record validation; strict source visibility/source record validation with fail-closed behavior for malformed metadata; link-level authorization; export only references sources/link records authorized for the actor/workspace/entity/revision; `includeRevealedStageTwoInExport` applied consistently to Stage 2 text, post-reveal sources/links and reveal metadata; single readonly snapshot with snapshot-isolation test; preview and downloaded JSON use the same payload. No export-specific reveal approximation remains.
- **Disabled accounts (P1-B):** centralized transaction-bound active-account authorization (`authorized-database.ts`) wraps every protected mock repository transaction with persisted account/status/workspace/role checks in the same IndexedDB transaction (meta included => protected writes serialize with admin disable writes); read post-check; runtime session epoch guard before/after service calls; authoritative account reload during session restoration; disabled accounts persist `expired` + clear session, re-enable requires explicit sign-in; BroadcastChannel status ping + focus/visibility/route revalidation; cache clear on auth transitions; reset/open serialization fix for demo deletion; auth-state equality removed refresh loops.

### Updated test and browser results

| Verification | Previous | Final R1 closure |
| --- | --- | --- |
| Automated tests (`npm test`) | 461 passed / 1 skipped | **467 passed / 1 skipped** (74 passed files / 1 skipped; 6 new deterministic tests in `fe10-fe11-r1-security.test.ts`; gated PostgreSQL test still skipped, not reported passed) |
| `verify:fe10` | 16 groups | **17 groups PASS** (added source canary checks in preview & downloaded JSON bytes, preference-off consistency, actor switch with open export) |
| `verify:fe11` | 15 groups | **17 groups PASS** (added disabled account with notification and without notification/restore/SPA/reload/re-auth lifecycle) |
| `verify:fe04` | 20 checks | **20 checks PASS** on R1 wrapper build |
| `verify:fe05` | 21 groups | **21 groups PASS** on R1 wrapper build |
| `verify:fe06` | 16 groups | **16 groups PASS** on R1 wrapper build |
| `verify:fe08` | 13 groups | **13 groups PASS** (final closure build) |
| `verify:fe09` | 15 groups | **15 groups PASS** (final closure build) |
| `verify:fe03c` | 14 checks | **14 checks PASS** (final closure build) |
| `verify:regression` | 18 checks | **18 checks PASS** (final closure build) |
| `npm run lint` | 0 errors, 25 warnings | **0 errors, 25 pre-existing legacy-script warnings** (no new warnings from R1 code) |
| `npm run typecheck` / `npm run build` | pass | **pass** |

### New deterministic R1 tests (`fe10-fe11-r1-security.test.ts`)

1. P1-A export/learning spoiler matrix: locked Stage 2 text canaries; locked source titles/URLs/snippets/publishers/authors; historical locked revision; regenerated revision on revealed entity; locked connection vs revealed connection; mixed pre/post source; manual pre/post links; malformed visibility; malformed source record; malformed reveal; missing revision/entity/source; other actor with independent reveal in same workspace; cross-workspace export; positive controls for Stage 1, pre-reveal sources, revealed Stage 2/sources, mixed authorized source/link filtering.
2. P1-A privacy preference consistency: preference off removes revealed Stage 2, post-reveal sources/links and reveal metadata while preserving Stage 1/pre-reveal sources; preference on restores authorized revealed data only.
3. P1-A reveal change during export: deterministic snapshot barrier — in-flight export stays locked; fresh export after reveal includes authorized content/source.
4. P1-B exhaustive disabled-account coverage: positive controls before disable for every repository family; admin disable; all protected reads/writes rejected with valid inputs using previously constructed repository instances; all persisted stores/profiles/settings/credentials byte-identical before/after; admin idempotent repeat disable; re-enable positive controls.
5. P1-B concurrency/session: held graph read during disable rejected; generation publishing held before publish then disabled → publish rejected, job/revisions unchanged; fake-browser runtime restoration invalidates to expired, persists expired, re-enable requires explicit sign-in, old epoch services remain invalid, actor switch/sign-out/expiry invalidate services and in-flight read rejected.
6. P1-B fail-closed/privacy: wrong workspace, unknown account, malformed account and regular admin call rejected; legacy fixture DB without account seed marker preserved; workspace isolation intact.

### BE-06 / production enforcement note

No BE-06 handoff or C11 addendum is present locally (`origin/backend-dev` at `45ef5dd` predates BE-06 docs). BE-06 conditional acceptance does not establish production support for disablement/session revocation/export authorization/deletion. Required server operations are documented in `docs/FE-10-FE-11-BE06-INTEGRATION-ADDENDUM.md`; mock corrections do not prove production backend behavior.

### R1 verdicts

- **FE-10:** COMPLETE — export reveal/source authorization corrected and verified; account/credential/export protection enforced; independent acceptance not claimed.
- **FE-11:** COMPLETE — disabled-account and stale-session authorization corrected and verified across all protected families; independent acceptance not claimed.
- **Combined R1:** COMPLETE — All identified P1 defects and mandatory corrective verification are resolved.
