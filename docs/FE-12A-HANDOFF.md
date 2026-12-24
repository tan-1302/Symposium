# FE-12A Handoff — Frontend HTTP Runtime and Non-AI Repository Integration

- **Branch:** `frontend-dev`
- **Starting state:** `203e752` (FE-10/FE-11 R1 closure) plus supplied accepted BE-06 handoff and C11 contract addition
- **Checkpoints:**
  - `2ffc3df` — accepted BE-06 handoff/C11 baseline and supplied screenshot changes preserved
  - `961f32d` — typed HTTP runtime, auth, repositories and API-mode UI integration
  - `9965539` — FE-12A verification tests, `verify:fe12a`, and documentation
  - **FE-12A-R1 corrective commit** at HEAD — session-bound HTTP operation contexts, monotonic auth operation ordering, end-to-end request deadlines/cancellation, 43 new regressions and R1 documentation (not pushed or merged). See `docs/FE-12A-R1-CORRECTIVE-REPORT.md`.
- **Scope:** Reconcile accepted BE-02 … BE-06/C11 backend contracts with the accepted frontend application/domain contracts; implement centralized HTTP infrastructure, real HTTP auth/session wiring, non-AI HTTP repositories, API-mode composition and UI mode differences; add authorized HTTP test-double verification; document backend dependencies. **No backend migration, route, RLS policy, server service or seed was changed.**
- **R1 status:** Independent acceptance defects P1-A/P1-B/P2 are fixed at the centralized client/runtime/auth boundaries and verified locally (5 files / 74 FE-12A tests; original 4 probes pass; full suite 541 passed +1 skipped gated PostgreSQL; browser FE-10/FE-11/regression/FE-03C pass). Live PostgreSQL/Supabase/BE-06 execution and FE-12B remain pending external verification.

## 1. Architecture

```text
src/features/demo/app-providers.tsx  (single composition root)
  ├─ mode=demo → DemoApplicationProvider → DemoRuntime → IndexedDB mock adapter (unchanged)
  └─ mode=api  → ApiApplicationProvider
                   ├─ ApiRuntime (per-baseUrl browser singleton; no server sharing)
                   │    ├─ HttpClient (validation, errors, retry, timeout, abort, 401)
                   │    ├─ ApiAuthClient (session store, refresh, expiry, role probe, cross-tab ping)
                   │    ├─ HttpGraphRepository / HttpLearningRepository / HttpResearchRepository
                   │    ├─ HttpSourceRepository / HttpAttachmentRepository
                   │    ├─ HttpNotesRepository / HttpChecklistRepository / HttpCollectionRepository / HttpActivityRepository
                   │    ├─ HttpAttachmentService
                   │    ├─ HttpAccountRepository
                   │    ├─ HttpAdminRepository (+ admin.native BE-06 cursor API)
                   │    └─ Unsupported Generation/Cluster/Suggestion ports (explicit fail-closed)
                   └─ ApplicationProvider runtime:
                        mode "api", server session, authState, session-bound services,
                        empty demo relationship aliases/capabilities
```

- API mode never imports or falls back to mock repositories/fixtures at runtime. `ApiRuntime` validates configuration via `assertApiWiringAllowed`; demo mode is still guarded by `assertDemoWiringAllowed`.
- **R1 originating-session binding:** Each top-level protected service invocation captures one immutable `BoundAuthContext` (`src/adapters/http/request-context.ts`) via `ApiAuthClient.beginProtectedOperation` and builds a fresh operation-scoped service graph whose repositories share `client.bindAuthContext(context)`. Every request/retry/body read and signed Storage upload/download (`HttpClient.requestMedia`) validates that context before dispatch, after headers, during/after body consumption, before/after retry delay, before 401 callbacks and before returning. Context carries session epoch, protected-context generation, actor/workspace, lifecycle, cancellation `AbortSignal`, auth-operation sequence and live `isActive()`. Sign-out starts by aborting/invalidating old contexts; sign-in/verify/expiry/401 expiry/actor or workspace change supersede them; legitimate same-account token refresh keeps them active. Old service instances reject with `forbidden` before any dispatch. Pending FE-04 upload tickets are scoped to the session epoch.
- **R1 auth ordering:** `ApiAuthClient` assigns a monotonic `authOperationSeq` token before any async auth work. Newer operations abort/supersede older ones; session restore, refresh, login, register, verify-email, sign-out, expiry, initialize and admin role probe re-check token currency after every async boundary before applying state/broadcast/epoch changes. Superseded restorations wait for the superseding operation and return authoritative state. Background refresh never overtakes a pending explicit auth mutation. `handleUnauthenticated` only expires the active originating context and ignores stale/older 401 responses. No tokens/roles stored in browser storage; cookie/server session authority remains server-side (frontend cannot order/roll back server cookie rotation or committed server work).
- **R1 deadlines/cancellation:** `HttpClient.withDeadline` keeps one AbortController, timeout timer and caller/context listeners active through request dispatch, delayed headers, success/error body consumption, processing and cleanup. Fetch and chunked body reads race against abort/timeout/context signals, so delayed/stalled bodies reject promptly even if a transport ignores AbortSignal; the signal is still forwarded to real fetch for transport cancellation. Timeout budgets are per attempt; retries remain bounded and unsafe mutations never retry. Timers/listeners clean up on all paths.
- `ApiApplicationProvider` restores the session on mount, revalidates on focus/visibility and cross-tab auth pings, cancels/clears React Query caches and graph/editor/view/draw stores synchronously on auth scope transition, and wires existing workspace mutation sync.

## 2. Runtime configuration

Required for API mode (already documented in `.env.example`):

```powershell
NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=api
NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL=http://localhost:3000/api/v1   # or same-origin /api/v1; production requires HTTPS or relative
SYMPOSIUM_DEPLOYMENT=development                                   # production demo mode fails closed
```

Server-side BE-02 … BE-05 routes also require their existing server environment (`SYMPOSIUM_DATABASE_URL`, `SYMPOSIUM_SUPABASE_URL`, Supabase Auth keys, etc.). BE-06 server routes and migrations are owned by System 2 and were not available in this checkout; live API mode against the full backend cannot be declared verified from System 1.

- Missing base URL in API mode → configuration error, no demo fallback.
- Production deployment with demo mode → error.
- Production API base URL must be HTTPS or same-origin relative (`assertApiWiringAllowed`, tests in `fe12a-auth-runtime.test.ts`).
- `HttpClient` uses `credentials: "same-origin"`, `cache: "no-store"`, `Accept: application/json`, `Content-Type: application/json` for bodies, `Idempotency-Key` when supplied; no tokens are stored in browser storage.

## 3. Key files

| Area | Files |
| --- | --- |
| HTTP infrastructure | `src/adapters/http/http-client.ts` |
| Backend DTO validation | `src/adapters/http/contracts.ts` |
| Reconciling mappers | `src/adapters/http/mappers.ts` |
| Auth/session/role probe | `src/adapters/http/api-auth-client.ts` |
| Composition runtime/provider | `src/adapters/http/api-runtime.ts`, `api-application-provider.tsx`; `src/features/demo/app-providers.tsx`; `src/config/runtime.ts` |
| Non-AI repos | `graph-repository.ts`, `learning-repository.ts`, `research-repository.ts`, `source-repository.ts`, `attachment-repository.ts`, `workspace-repositories.ts`, `account-repository.ts`, `admin-repository.ts`, `unsupported-repositories.ts` (all under `src/adapters/http/`) |
| Domain/service additive contracts | `src/domain/account.ts` (API usage/test-result/reset branches, password updates), `src/domain/admin.ts` (backend-native admin DTOs, provider version fields, backend audit actions/targets), `src/domain/identity.ts` (existing auth schemas reused), `src/application/services/auth-service.ts` (`RegisterOutcome`, optional verification/password methods), `account-service.ts` (`AccountUsageSummary`), `admin-service.ts` (`AdminNativeServiceApi`) |
| Auth/guard UI | `src/features/auth/components/login-screen.tsx`, `register-screen.tsx`, `reset-password-screen.tsx`, `callback-screen.tsx`, `protected-area.tsx`; `src/features/admin/components/admin-area.tsx` |
| Settings/profile/usage/credential UI | `src/features/settings/components/settings-screen.tsx`, `credentials-section.tsx`, `usage-section.tsx`; `src/features/profile/components/profile-screen.tsx`; `src/features/settings/queries/settings-queries.ts` |
| Admin UI adjustments | `src/features/admin/components/admin-providers.tsx`, `admin-monitoring.tsx` |
| Tests / test double | `src/adapters/http/http-client.test.ts`, `fe12a-auth-runtime.test.ts`, `fe12a-repositories.test.ts`, `fe12a-account-admin.test.ts`, `testing/http-test-backend.ts` |
| Verification command | `package.json`: `"verify:fe12a": "vitest run src/adapters/http"` |
| Documentation | `docs/FE-12-REQUIREMENTS-MATRIX.md`, `docs/FE-12A-CONTRACT-COMPATIBILITY.md`, `docs/FE-12A-HANDOFF.md`, `docs/FE-12A-VERIFICATION-REPORT.md` |

## 4. Behavior and security notes

### Auth/session

- `ApiAuthClient` maintains the external-store auth state (`loading` → `anonymous`/`authenticated`/`expired`). `ApiAuthClient` uses the same shape as `AuthServiceApi` plus store subscriptions needed by `ApiApplicationProvider`.
- Registration returns `verification_required` (202) without creating a session; UI shows a check-email state and resend action. Email verification/password reset use existing server routes; recovery callback establishes a cookie session and `/reset-password` shows a set-new-password form when authenticated, then signs out.
- Session restore calls `GET /auth/session`; on 401 it tries `POST /auth/refresh` once. Any other protected 401 triggers `handleUnauthenticated` → `expired` retaining non-sensitive last account for UI; caches/stores clear via provider. `GET /auth/session`/refresh/login/register/recovery/logout use `handleUnauthenticated:false` so ordinary auth failures do not mark an existing session expired.
- Admin role for UI visibility is derived only from a server-authorized probe (`GET /admin/settings`; 403 = user, 200 = admin). Failure defaults to non-privileged UI; every admin endpoint independently requires server authorization. No role is persisted client-side.
- Cross-tab sync uses `BroadcastChannel("symposium.api.auth.v1")` carrying only `{kind:"auth-changed",senderId}`; receiving tabs re-fetch the server session. No auth data is stored in `localStorage`/`sessionStorage`/IndexedDB.

### Secrets and privacy

- Provider credential APIs (`PUT /credentials/{provider}`, `PUT /admin/providers/{provider}/credential`) send `apiKey` only in the request body, validate request shape, never return it in mapped DTOs, never cache it in React Query variables or storage, and UI password inputs clear after success.
- Credential responses map only server-provided metadata (`configured`, `maskedSuffix`, `updatedAt`, availability/source/reason); no suffix is fabricated from a secret. `testCredential` calls the backend validation endpoint with `{}` and maps `connectivityTested:false` honestly; UI labels it format/decryption validation and notes that results are not persisted and no provider request is made.
- Stage 2 content is returned only by the backend learning projection after explicit `POST /learning/{type}/{id}/reveal`; adapters add no reveal path. Attachment reads verify the server-returned parent matches the requested entity before downloading bytes.
- Export preview in API mode fails `unsupported`; no client-side export is generated from production data.

### Retry, timeout, cancellation

- `HttpClient` validates outgoing bodies and incoming `{data}` envelopes; malformed/contract-invalid responses become typed `internal` errors (never partial data).
- Each attempt's timeout and caller/context cancellation cover fetch dispatch, headers, response/error body consumption and cleanup. GET retries once on network/timeout/429/502/503/504; mutations retry only when an idempotency key is present (same key reused); unsafe mutations never retry. Timeouts are per attempt. External `AbortSignal` aborts reject with typed transient cancellation; auth-context invalidation rejects `forbidden`; timeout rejects with typed transient timeout. 401 handling is normalized only for the active originating context.
- No files in `src/adapters/http/` import `src/adapters/mock`, IndexedDB, React or Next.js server modules.

### Pagination / consistency

- HTTP list adapters validate and pass through optional R3 `revision`/`total` unchanged. Existing BE-05/BE-06 list endpoints omit `revision`; R3's `fetchConsistentListPage` therefore rejects multi-page legacy results explicitly (`ListConsistencyUnavailableError`) and rejects changed revisions (`ListConsistencyError`), verified against test-double HTTP responses. Single complete legacy pages remain safe. Checklist backlinks use the existing bounded R3 fallback; no indexed HTTP backlink endpoint exists.

## 5. Deliberate explicit gaps / unsupported operations

All are typed `SymposiumError("unsupported", ...)` (or explicit unavailable UI); none returns demo data.

- Graph `cursor`, `focusId` (BE-03 route returns full snapshot; BE-07 dependency); `limit` is advisory.
- Manual source listing/update (no entity-link listing or source update endpoint); unlink only works for adapter-created link keys in the current session.
- Research `resolveCreateEntry` recovery lookup endpoint; server-only unavailable descriptors not exposed by route.
- Attachment cleanup queue listing; knowledge-upload pending ticket stored in memory only (reload between intent/finalize requires restart).
- Generation jobs/quota, clusters, suggestions (no HTTP contracts; FE-12B/AI backend).
- Export preview and account deletion (no endpoints).
- Profile displayName editing (backend profile has no field; derived from username); settings fields outside language/provider mode/weekly digest; personal credential version/test-status/raw enabled metadata; admin credential test; admin user status mutation; aggregated admin overview; legacy offset admin lists/policy aggregate (native methods provided for BE-06 cursor/scoped endpoints).
- Admin UI panels for overview/users/policies/audit/jobs remain FE-11-shaped and show explicit errors in API mode; providers and sponsorship actions are wired. Follow-up UI wiring can consume `runtime.admin.native` or backend additions, likely alongside BE-07.

See `docs/FE-12A-CONTRACT-COMPATIBILITY.md` for exact endpoint-level decisions and `docs/FE-12-REQUIREMENTS-MATRIX.md` §3 for ownership/dependencies.

## 6. Running verification

```powershell
npm run verify:fe12a   # 5 files / 74 focused HTTP client + runtime + adapter + R1 regression tests
npm run typecheck
npm run lint           # 0 errors; existing legacy-script warnings only
npm test               # 79 passed files + 1 skipped; 541 passed +1 skipped tests
npm run build
```

R1 regressions live in `src/adapters/http/fe12a-r1-regressions.test.ts` (43 tests incl. preserved original 4 independent probes, P1-A request-family isolation, P1-B auth ordering, P2 deadline/cancellation/cleanup). Details and actual counts: `docs/FE-12A-VERIFICATION-REPORT.md` and `docs/FE-12A-R1-CORRECTIVE-REPORT.md`.

`verify:fe12a` uses `src/adapters/http/testing/http-test-backend.ts`, an authorized in-process HTTP test double implementing the accepted BE-02 … BE-06 endpoints on real `Request`/`Response` objects through fetch injection. It checks server-side session/admin authorization, CSRF-relevant same-origin credentials mode, expected-version conflicts, cursor pagination, write-only credential handling and secret absence from responses/state. It is **not** a live PostgreSQL/Supabase/BE-06 test and is not reported as one.

To verify against a real backend later (System 2):

1. Use the merged BE-02 … BE-06 backend with the 20 BE-06 migrations and server routes available.
2. Configure `.env.local` with server Supabase/PostgreSQL/encryption keys and set frontend `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=api`, `NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL=/api/v1` (or full HTTPS/HTTP localhost URL).
3. Exercise sign-up verification, login, refresh/expiry, profile/settings/credentials/usage, graph/learning/research/workspace/attachments, admin native endpoints, and R3 list revision responses if BE-07 provides them. Record actual output; do not substitute the test double for live evidence.

## 7. Git and preservation

- Pre-existing working tree changes (BE-06 handoff, C11 addendum, regenerated screenshots) were committed as baseline `2ffc3df`; nothing was reset, discarded, pushed or merged.
- FE-12A-R1 corrective commit at HEAD adds session-bound operation contexts, auth ordering, end-to-end deadlines/cancellation, 43 regressions and R1 report on `frontend-dev`; accepted screenshots were restored after browser runs.
- No changes to `main`, `backend-dev`, `origin/*`, migrations, RLS, server routes, server services, seeds or graph hot-path files.
- Working tree is clean after the final commit.
