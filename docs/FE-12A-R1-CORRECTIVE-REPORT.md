# FE-12A-R1 — HTTP Runtime and Session Consistency Corrective Report

- **System:** System 1 — Frontend, branch `frontend-dev`
- **Starting commit:** `9965539dedade409cf64d7d2fca919853b510a5c82e415857d5f3bffbc9efdcc`
- **Final commit:** local corrective commit at HEAD on `frontend-dev` (see `git log -1` / §10 below; not pushed or merged)
- **Scope:** Resolve all three mandatory independent-acceptance defects (P1-A session-bound HTTP operations; P1-B authentication operation ordering; P2 end-to-end HTTP timeout/cancellation) in one coordinated architectural correction, preserve accepted FE-08 … FE-11 behavior, add durable regressions, run focused browser verification, assess FE-03C performance, and document remaining backend guarantees.
- **Verdict:** **COMPLETE — all three mandatory FE-12A defects and corrective verification requirements satisfied** for the frontend boundary. Independent acceptance is not self-claimed; live PostgreSQL/Supabase/BE-06/production server guarantees remain external verification items (see §8).

## 1. Root causes of the three defects

### P1-A — Session-bound HTTP operations

**Root cause:** Service methods were wrapped by an epoch check only before and after the top-level method call, while every individual HTTP request went through one shared, unbound `HttpClient` using ambient browser session cookies. Multi-request adapter operations (`updateProfile`: preflight `GET /profile` then `PATCH /profile`; `updateSettings`: `GET /settings` then `PATCH /settings`; `createManualSource`: `POST /sources` then `POST /sources/links`; admin credential set: `GET /admin/providers` then `PUT`; attachment intent/finalize/upload/download; checklist backlink fallback multi-GET) captured no immutable originating auth context. If auth changed after a preliminary await, the next request was dispatched under the newly authenticated account's cookies; the post-method epoch check rejected only after the unauthorized mutation had already occurred. Retries and upload/download continuations had the same gap, and shared attachment pending state was not epoch-scoped.

**Correction:** Each top-level protected operation captures one immutable `BoundAuthContext` (`src/adapters/http/request-context.ts`) through `ApiAuthClient.beginProtectedOperation` and constructs an operation-scoped service graph with an `HttpClient` bound to that context via `bindAuthContext`. The context contains session epoch, protected-context generation, actor ID, workspace ID, lifecycle (`authenticated`), a cancellation `AbortSignal`, live `isActive()` check, and the auth-operation sequence at capture. `HttpClient` validates it before every attempt dispatch, after fetch/headers, during/after body consumption, before and after retry backoff, before a 401 callback, after response processing and before delivering results. `HttpClient.requestMedia` applies the same context/deadline checks to signed Storage upload/download continuations. `ApiRuntime` now builds a fresh context-bound graph per invocation, rejects old service instances before any request, and scopes pending knowledge-upload tickets to the session epoch. Sign-out starts by superseding/aborting outstanding contexts immediately; sign-in/verification/expiry/401 expiry/actor or workspace change increment both epoch and context generation; same-account token refresh preserves epoch/context.

### P1-B — Authentication operation ordering

**Root cause:** `ApiAuthClient` had no ordering identity for asynchronous auth work. A delayed `GET /auth/session`, `POST /auth/refresh`, or admin-role probe applied its result whenever it completed, overwriting a newer sign-out or account switch. A delayed restoration could restore A after sign-out, overwrite B, or apply an obsolete platform role.

**Correction:** Every auth operation establishes a monotonic `authOperationSeq` token (`beginAuthOperation`) before any asynchronous work, with an abort controller and completion promise. Starting a newer auth operation aborts and supersedes all older auth operations. Session restoration, token refresh, sign-in, registration, email verification, sign-out, expiry, initialization and admin role probing re-check token currency after every async boundary and before applying any state. Superseded restorations wait for the superseding operation to settle and return the authoritative state (never an intermediate stale authenticated snapshot). Background `refreshAuthorization` never overtakes a pending explicit auth mutation. Sign-out and expiry supersede auth operations and invalidate protected contexts immediately; late logout/refresh/restore results do not apply or broadcast when stale. `handleUnauthenticated` validates the request's originating context and ignores responses from superseded contexts or older explicit transitions so an old 401 cannot expire a new account. `updatePassword` is context-bound like other protected mutations. No tokens/roles are persisted in browser storage; cross-tab messages remain change pings.

**Server boundary:** frontend ordering cannot control server-side cookie rotation/revocation ordering or roll back a request already accepted by the server under its original authenticated identity. Client abort/ordering stops new dispatches and late application of responses; server authorization/session revocation/CSRF remain backend authority.

### P2 — End-to-end HTTP timeout and cancellation

**Root cause:** `HttpClient.fetchWithTimeout` cleared its timeout timer in `finally` immediately after response headers arrived. Body consumption (`response.text()`) then ran with no active deadline and without racing caller/context cancellation; a 5 ms timeout returned a 60 ms-delayed body successfully.

**Correction:** `withDeadline` now owns one AbortController, timeout timer and caller/context listeners across the complete attempt: request dispatch, delayed headers, response/error body reading, response processing and cleanup. Both the fetch promise and chunked body reads are raced against the abort signal, so timeouts/cancellation/context invalidation reject promptly even when an injected transport ignores `AbortSignal`; the same AbortSignal is still forwarded to fetch for real transport cancellation. Timeouts apply per attempt; retries remain bounded (GET once; idempotent mutations once with same key; unsafe mutations never), with context/caller checks before and during backoff. `HttpClient.requestMedia` uses the same pipeline for signed upload/download response bodies. Timers and event listeners are removed on every exit path; no unhandled rejection from raced abort promises.

## 2. Originating-session request architecture

```text
runtime service proxy (captured service sessionEpoch)
  → assertSessionActive before operation
  → authClient.beginProtectedOperation(session, epoch)
       BoundAuthContext {
         sessionEpoch, contextGeneration, userId, workspaceId,
         lifecycle: "authenticated", signal, createdAtAuthOperationSeq,
         isActive()
       }
  → client.bindAuthContext(context)
  → factory(boundClient) builds fresh operation-scoped repositories/services
  → all requests/retries/media/body-consumption validate the same context
  → post-method context.isActive() check before returning result
```

- Context invalidation: sign-out start; sign-in/verification success (explicit new epoch); expiry/401 expiry; actor switch; workspace switch; protected-context generation increment aborts previous controller. Same-account `/auth/refresh` keeps epoch/generation/controller active.
- `HttpClient` checks context before dispatch, after `fetch` resolves (headers), during body reads via signal race, after body consumption, before/after retry delay, before 401 callback, and after response validation. A stale request throws typed `forbidden` ("This operation belongs to a session that is no longer active.") and never invokes `onUnauthenticated` or dispatches a follow-up request.
- Media upload/download (`HttpClient.requestMedia`) uses the same bound context; `HttpAttachmentRepository`/`HttpAttachmentService` route storage operations through it and no longer call an unbound fetch directly.
- Pending FE-04 knowledge-upload signed tickets are shared in a session-epoch-scoped map owned by `ApiRuntime`; switching/signing out discards the session's pending map so tickets cannot cross actors while active split intent → finalize still works.

## 3. Authentication ordering architecture

- Monotonic `authOperationSeq`; every auth operation starts with `beginAuthOperation(explicit?)`, creating a token with controller + completion promise. The newest operation aborts/supersedes older tokens before awaiting.
- Checked async boundaries: `/auth/session` response, `/auth/refresh` response, admin-role probe response, `/auth/login`, `/auth/register`, `/auth/verify-email`, `/auth/logout` (sign-out/expiry), initialization, overlapping restorations, cross-tab refresh.
- Only the current token may call `applySessionContext`, mutate `authState`/session/role, broadcast auth change, or update epoch/context. Stale restorations await the current authoritative operation and return current state without applying stale results.
- `signOut`/`expireSession` increment sequence and abort restorations immediately; logout result applies only if still current. Failed sign-out leaves authenticated state but old in-flight contexts remain invalid and fresh operations work (verified).
- `handleUnauthenticated(error, context)` gates expiry by active originating context and newer explicit auth operation check; stale 401 ignored.
- `refreshAuthorization` returns current state without issuing another request while an explicit auth mutation (sign-in/register/verify/signOut/expire) is pending.

## 4. Cancellation and timeout semantics

- Timeout budget is **per attempt**, not across the entire retry operation. A retry gets a fresh deadline; retry count remains bounded as above.
- Caller cancellation (`AbortSignal`) and auth-context cancellation are forwarded to fetch and raced for header receipt and body/error-body consumption; cancellation after headers rejects promptly as transient `"The request was cancelled."`; context invalidation rejects as `forbidden` session-superseded; timeout rejects as transient `"The request timed out. Please try again."`.
- On timeout/cancel/context abort, own timer and listener cleanup runs in `finally`; the reader race rejects without waiting for a stalled/synthetic stream. The underlying transport receives the aborted signal so real fetch cancels transport/stream where supported; the client does not claim rollback of server-side work already committed.
- Session invalidation during response-body consumption rejects the operation before returning data and cannot expire the new account via a late 401.

## 5. Deterministic reproduction results

Original independent probes (`C:\Users\tanis\AppData\Local\Temp\symposium-fe12a-review\review.test.ts`, executed unchanged via its vitest config), preserved durably in `src/adapters/http/fe12a-r1-regressions.test.ts`:

| Probe | Before R1 | After R1 |
| --- | --- | --- |
| Delayed session response must not restore signed-out identity | FAIL (authenticated) | **PASS** (anonymous; returned state authoritative) |
| Delayed session response must not overwrite switched identity | FAIL (regular user A) | **PASS** (admin B retained; admin role/workspace retained) |
| Account A update paused after preflight must not patch account B | FAIL (B bio became draft) | **PASS** (A op rejects `forbidden` before PATCH; B bio unchanged; draft never transmitted; zero PATCH `/profile`) |
| Timeout must cover response body consumption after headers (5 ms vs 60 ms) | FAIL (resolved `{signedOut:true}`) | **PASS** (rejects transient timeout) |

Durable regressions also assert dispatch counts, persisted backend state (`users` profile/settings/password/workspace, `sourceLinks`, `adminCredentials`, attachments), and subsequent B operations remain functional.

## 6. Affected request-family coverage

| Family | Representative related paths / dispatch evidence |
| --- | --- |
| Account profile & settings | Original profile preflight race; settings GET→PATCH sign-out race; expiry before PATCH; account switching with multiple outstanding reads; failed sign-out context invalidation. Assertions: zero unauthorized PATCH, draft absent from all request bodies, A settings/profile unchanged, B operations work. |
| Credential management | Multi-outstanding `listCredentials` (credentials + availability) cancelled on switch; admin `setSponsoredCredential` preliminary `GET /admin/providers` race asserts zero `PUT /admin/providers/exa/credential` and no secret in requests/state; recovery password-update dispatched-before-switch cancelled before backend (`count=0`, A password unchanged). |
| Observations / Connections / Graph | Multi-outstanding `getPlaygroundData` cancelled; old knowledge service `updateObservation`/`updateConnection` rejected before dispatch after switch; workspace switch during profile op invalidates old service/context. |
| Research | Multi-outstanding `listResearch` cancelled; old service `createResearch` rejected before dispatch; active research/attachment/graph/workspace flows continue. |
| Notes / Checklists / Collections | Multi-outstanding `listNotes`/`listCollections` cancelled; checklist backlink multi-request fallback held after first `/checklists` GET rejects before follow-up detail GET; old service `createNote`/`createChecklist`/`createCollection` rejected before dispatch. |
| Administration | Admin credential continuation blocked; old admin service instance after switching to regular rejected before dispatch; B regular user admin calls remain server-forbidden. |
| Attachments | Split knowledge intent → upload PUT → finalize POST: switch during upload cancels both continuation and finalize (`finalize` POST count 0, attachment stays pending); active split flow succeeds; download content continuation after switch rejects without delivering bytes. Storage/media requests bound through `requestMedia`. |
| Future generation boundary | Active-session `requestGeneration` reaches fail-closed `unsupported`; old service instance after switch rejects `forbidden` before reaching generation port. |
| Auth operations | Original restore races; overlapping restorations; delayed sign-in/register/verify-email superseded by sign-out; delayed restore during loading; delayed admin probes; token refresh superseded by sign-out/switch; background refresh skipped during pending sign-in; late 401 from old session; cross-tab transition; ordinary sequential flow; failed sign-out. |

## 7. FE-03C performance assessment

- Independent acceptance recorded large-graph drag 25 FPS and isolated rerun 26 FPS against a 30 FPS threshold. This assignment inspected FE-12A/R1 changes: **no files in graph rendering/graph projection/playground layout/adapters were modified** since starting baseline `9965539` (R1 changes are confined to `src/adapters/http/*` and tests; FE-12A changes did not touch graph hot-path files).
- Focused comparable verification on this machine after R1 (`npm run verify:fe03c`, production build, Chrome headless, 120 nodes/110 relationships): **14 checks passed**; seeded graph pan 121.8 / drag 125.4 / zoom 125.3 FPS; large pan 89.9 FPS; **large drag 53.4 FPS (p95 gap 24.2 ms, max gap 32 ms)** — above the unchanged 30 FPS threshold. Full metrics saved during execution (`perf-fe03c.json` then removed as a generated artifact).
- Finding: the earlier 25/26 FPS observation is not reproduced by this run and is not attributable to FE-12A/R1 from code-path evidence or measurement; it is likely environment/load variance from the review run. Threshold was not lowered, nothing concealed, no unrelated FE-07 performance investigation launched, and no baseline comparison was required because current focused verification passes and hot-path files are unchanged. Integration implication: CI/review should use an equivalent isolated machine/browser run; keep threshold ≥30 FPS.

## 8. Frontend guarantees vs remaining server-side requirements

**Frontend can enforce:** immutable originating context checks across every request/retry/body/continuation; stale operations rejected before dispatch and late results suppressed; old service instances rejected; context abort propagation; monotonic auth operation application; no stale identity/role/workspace restored; stale 401 ignored; no secret/token browser persistence; bounded per-attempt deadlines and cancellation cleanup; session-epoch-scoped pending tickets.

**Requires backend/server verification:** Supabase cookie rotation/revocation ordering; a request already committed server-side under its original identity cannot be rolled back by client abort; server-side authorization/RLS/CSRF enforcement; concurrent login/logout cookie race outcomes across tabs/processes; signed Storage CORS/upload/read semantics; PostgreSQL BE-06/BE-07 revision/authorization behavior. Live BE-06/Supabase/PostgreSQL execution was not available locally (no Docker/psql/.env.local; local checkout retains 18 BE-05 migrations, BE-06 backend source absent); gated PostgreSQL test remains skipped and is not claimed passed. BE-07 corrective closure, AI-01/AI-02, FE-12B, Exa enablement and all previously documented contract gaps remain untouched/outstanding as recorded in the FE-12 requirements matrix; Groq remains the only mandatory future provider and Exa stays optional/disabled for initial release.

## 9. Verification performed

> Final counts below reflect the final code state; the gated PostgreSQL test remains skipped and is not claimed passed.

| Command / suite | Result |
| --- | --- |
| `npm run lint` | PASS — exit 0, 0 errors, 25 pre-existing legacy warnings (no new warnings; focused eslint on adapters 0 warnings/errors). |
| `npm run typecheck` | PASS — exit 0. |
| `npm test` | PASS — **79 passed files / 1 skipped (80); 541 passed tests / 1 skipped (542)**. Baseline 498 + 43 new R1 tests. Gated `src/tests/integration/postgres-contracts.test.ts` skipped (not passed). |
| `npm run verify:fe12a` | PASS — **5 files / 74 tests** (31 original FE-12A + 43 R1 regressions). |
| Independent probes (temp review config, unchanged `review.test.ts`) | PASS — **4/4**. |
| `npm run build` | PASS — Next.js production build, 44 pages/routes. |
| `verify:fe10` (browser, production server) | PASS — **17 checks**. |
| `verify:fe11` (browser) | PASS — **17 checks**. |
| `verify:regression` (browser) | PASS — **18 checks**. |
| `verify:fe03c` (focused browser/perf) | PASS — **14 checks**; large-graph drag 53.4 FPS (finding in §7). |
| Live PostgreSQL / `db:*` / `verify:be*` | NOT RUN — no local stack/BE-06 migrations/routes; not claimed. |

## 10. Git

- Starting commit: `9965539dedade409cf64d7d2fca919853b510a5c82e415857d5f3bffbc9efdcc`
- Final corrective commit: `fix(fe12a): bind HTTP operations to sessions and enforce auth ordering and request deadlines` on `frontend-dev` (local only; not pushed or merged; exact hash via `git log -1`).
- Preserved all prior accepted commits (`203e752`, `2ffc3df`, `961f32d`, `9965539`); no reset/discard/force-push; `main` and `backend-dev` untouched; workspace clean; accepted screenshots restored after browser runs (no visual contract change).
- Changes confined to `src/adapters/http/api-auth-client.ts`, `api-runtime.ts`, `attachment-repository.ts`, `http-client.ts`, new `request-context.ts`, new `fe12a-r1-regressions.test.ts`, and documentation. No graph hot-path file changed; no backend/server/migration/RLS change; no FE-12B feature added.

## 11. Outstanding defects / limitations

- No known mandatory FE-12A-R1 frontend defects remain within the accepted HTTP test-double boundary.
- Previously documented FE-12A explicit gaps remain intentionally unchanged (no backend contract invented): export/account deletion, graph cursor/focus, manual source listing/update, research recovery lookup, cleanup queue listing, admin aggregate/offset legacy panels, displayName/settings subset/credential metadata projections, BE-07 R3 revision omission on current HTTP list routes, and FE-12B AI/generation/clusters/suggestions/live usage/jobs.
- Real BE-06/Supabase/PostgreSQL + production cookie/Storage/CSRF guarantees require System 2 live verification; frontend ordering/cancellation does not control or roll back server-side committed state. Browser verification was run on demo mode against the production build; API-mode browser verification requires a configured live backend.

## 12. Readiness

Ready for targeted independent acceptance of FE-12A-R1 on `frontend-dev` at the final local commit. No independent acceptance is claimed by System 1.
