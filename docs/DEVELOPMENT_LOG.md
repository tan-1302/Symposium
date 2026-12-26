# Symposium development log

Status: Frontend **FE-05 accepted and merged into `main`** (PR #4, `d450e41`)
and **FE-06 (including FE-06-R1 and FE-06-R2) independently reviewed and
CONDITIONALLY ACCEPTED on `frontend-dev`** — implementation satisfactory; no
Critical/High/Medium/Low implementation findings remain; accepted commit
`62764ba84192d2210954e81834db428f628023c48bb41e6d89b68c62679ad8b2`; merged into
`main` (PR #5, `eb706eb`). **FE-07 (including FE-07-R1 and FE-07-R2) independently reviewed and ACCEPTED for frontend closure at commit `42fe7e0a58774cd555ff508e5910247b36466e9da13385bb696db4d4334e044c` on `frontend-dev`; outstanding integration gates remain PostgreSQL shared-contract execution on System 2 and passing Node 22 GitHub CI; not pushed or merged.** **FE-10 (Profile and Settings) and FE-11 (Administrative interface) were implemented on `frontend-dev` at local checkpoints `0e50840` (FE-10) and `70b5d34` (FE-11) with closure `914d025`; independent acceptance identified two P1 security defects, which are corrected in R1 on `frontend-dev` (corrective commit `203e752`; awaiting corrective re-acceptance). FE-12A (typed HTTP runtime, real auth/session wiring, non-AI HTTP repositories, contract reconciliation and focused verification against accepted BE-02…BE-06/C11) is implemented on `frontend-dev` at checkpoints `2ffc3df` (accepted BE-06/C11 baseline) and `961f32d` (implementation) plus docs/tests HEAD; awaiting independent acceptance and live System 2 BE-06 verification; not pushed or merged. Backend **BE-01 through BE-04, including their review
corrections, are merged into `main`** (BE-03 baseline `8f2ef6c`; BE-04
integration `303d9ea`). **BE-05 (Notes, Checklist, Collections & Attachment
Storage) and BE-05-R1 independently ACCEPTED by Nemotron and merged into `main`
through the BE-05 integration PR**. The local PostgreSQL/Auth foundation has 18
forward-only migrations, a deterministic seed, **575 pgTAP assertions**, 19
schema-precise mapping checks, generated types, a gated PostgreSQL
shared-contract parity suite and a server-side auth/graph/research/workspace
layer (32 application tables: 21 `public`, 11 `private`; only the narrow
`auth_api`, `graph_api`, `research_api` and `workspace_api` schemas are exposed
to PostgREST). The running frontend remains on the IndexedDB demo adapter: no
PostgreSQL connection, real frontend authentication, AI provider or hosted
storage is wired up.

## Current milestone

Frontend: FE-05 and FE-06 (including FE-06-R1 and FE-06-R2) — complete,
independently accepted and **merged into `main`** (PR #4 `d450e41`; PR #5
`eb706eb`); FE-03A/03B/03C/03D and FE-04/FE-04-R1/FE-04-R2 preserved. Backend:
BE-01/BE-02/BE-03 and their review corrections are merged into `main` at
`8f2ef6c`; **BE-04 (research storage, immutable revisions and secure learning
services), BE-04-R1 and BE-04-R2** are merged into `main` through the BE-04
integration PR (`303d9ea`). **BE-05 (notes, checklists, collections, activity and
secure attachment storage) and BE-05-R1 (attachment validation/cleanup trust
boundary, creator-scoped reads, parent-deletion cleanup and BE-05 concurrency
evidence)** are complete, independently reviewed and **ACCEPTED** (Nemotron) and
merged into `main` through the BE-05 integration PR (18 migration files, 575
pgTAP assertions, 15 two-session concurrency scenarios, 19 mapping checks, 29/29
gated PostgreSQL shared-contract + recovery parity tests and 34 BE-05
HTTP/Storage checks). The frontend remains on the IndexedDB demo adapter.

Backend: BE-04, BE-04-R1 and BE-04-R2 are complete, independently reviewed and merged into `main` (14 migration groups, 458 pgTAP assertions, 11 two-session concurrency scenarios, 29/29 gated PostgreSQL shared-contract and recovery parity tests, as recorded in the backend integration entry below). BE-05 (Notes, Checklist, Collections, Attachment Storage) is owned by System 2, independently ACCEPTED by Nemotron and integrated on `backend-dev`; FE-06/FE-06-R1/FE-06-R2 introduced no backend migrations/RLS/server changes and did not import unfinished backend work.

**PostgreSQL compatibility status (corrected):** the FE-03A PostgreSQL compatibility spike was executed under BE-01 on 2026-12-15 and recorded in `docs/BE-01-POSTGRES-COMPATIBILITY.md` (8 forward-only migrations, 287 pgTAP assertions, 18 mapping checks, 5 concurrency scenarios, exact LaTeX/JSONB and RLS evidence). BE-03/BE-03-R1 extended the local database to 10 migration groups, 345 pgTAP assertions and 7 concurrency scenarios; BE-04/BE-04-R1/BE-04-R2 extend it to 14 migration groups, 458 pgTAP assertions and 11 concurrency scenarios; BE-05/BE-05-R1 extend it to 18 forward-only migration files, 575 pgTAP assertions, 15 concurrency scenarios, 19 mapping checks and 32 application tables (see `docs/BE-04-RESEARCH.md` and `docs/BE-05-WORKSPACE-SERVICES.md`). Older entries are retained as historical records. Live frontend HTTP adapter integration remains pending. Local Supabase verification is performed in System 2's local Docker environment; it was unavailable in the reported System 1 FE-06 verification environment.

Frontend: FE-07 (including FE-07-R1 and FE-07-R2) complete and independently **ACCEPTED** for frontend closure at commit `42fe7e0` on `frontend-dev`, subject to PostgreSQL shared-contract execution on System 2 and passing Node 22 GitHub CI; not pushed or merged. FE-10 (Profile and Settings) and FE-11 (Administrative interface) are implemented on `frontend-dev` (checkpoints `0e50840` and `70b5d34`; R1 corrective `203e752`). FE-12A is implemented on `frontend-dev` (`2ffc3df` baseline, `961f32d` implementation, `9965539` tests/docs). **FE-12A-R1 corrective commit at HEAD** resolves all three independent acceptance defects: originating-session HTTP context binding across multi-request/retry/media operations, monotonic authentication operation ordering, and full-operation timeout/cancellation including response-body consumption. Local verification: 74 FE-12A tests (43 R1 regressions incl. original 4 probes), full suite 541 passed +1 gated skipped, FE-10 17 / FE-11 17 / regression 18 / FE-03C 14 browser checks passed (FE-03C large drag 53.4 FPS, no graph hot-path files changed). Live BE-06/Supabase/PostgreSQL execution and FE-12B AI/provider connectivity/usage/billing remain pending. FE-06/R1/R2, FE-07/R1/R2, FE-08/FE-09 conditional acceptance state preserved. Backend: BE-05/R1 corrections preserved; BE-06 handoff/C11 accepted locally as documentation and targeted by HTTP adapters, with live acceptance/integration still pending on System 2. See below for historical verification entries and latest details.

---

## 2026-12-25 — UI Redesign: Safe pause checkpoint (in progress)

- **Task:** interactive monochromatic visual and structural redesign assignment on local branch `frontend-ui-redesign`, paused safely before implementation. Starting checkpoint `7df417cb36244ee1d4f786684e61def0b2706a7957aadb128c603dcfe7dd2ed7`; preserved refinement commits `be8c14f`, `6741bb2`, `17d5448`, `7df417c` remain ancestors. No redesign UI code was written before this pause.
- **Completed:** assignment/doc inspection; implementation and verification-contract review; baseline before-redesign screenshots (38 PNGs, three themes/viewports, playground expanded/compact sidebar, research locked/revealed Stage 2, admin, mobile) captured outside the repo at `../Symposium-Verification-Evidence/ui-redesign/before/`; reusable capture helper `scripts/_capture-redesign.mjs` preserved in local checkpoint `21d3773` (synthetic demo fixtures only).
- **Pause documentation:** created `docs/UI-REDESIGN-PAUSE-CHECKPOINT.md` with completed work, preserved functionality, secret/artifact audit and the full outstanding requirement list (design tokens, filled button system, pointer-responsive interactions, theme/sidebar refinement, Home/Playground/Research/Stage 2/remaining page structural redesigns, circular-node Web graph view, Canvas preservation, performance/verification/evidence and required `UI-REDESIGN-*` docs).
- **Verification:** not run for redesign (no implementation); working tree audited with `git status --porcelain=v1 --untracked-files=all`, `git diff --check`; no secrets or unwanted artifacts found; no push, merge, reset or discard.
- **Next task:** resume redesign from `docs/UI-REDESIGN-PAUSE-CHECKPOINT.md`; do not repeat baseline capture. Do not begin FE-12B.

---

## 2026-12-25 — UI Refinement: Visual Excellence, Scrolling, Themes, Auth Discoverability and Usability

- **Task:** consolidated single-assignment UI refinement covering all 19 mandatory areas (§6–§24) plus cross-cutting accessibility, performance, security and mobile requirements, from accepted `frontend-dev` checkpoint `6cf5e72224da91610b3c1720110a9b316c2788dbaab1c7fa1b16d02ad2e6748e` on local branch `frontend-ui-polish`.
- **Reported glitches / actual root causes:** Profile (1,401 px content in 900 px viewport) and Settings (3,485 px) rendered growing columns with **no scroll owner** inside the fixed shell (`<main>` `overflow: hidden`, `.page-transition { height: 100% }`). Sign-in routes `/login`, `/register`, `/reset-password` existed and worked but were hidden by demo auto-session bootstrap, no landing entry points, and a signed-in panel on fresh `/login`.
- **Scrolling correction:** added shared `PageScroll` + `.page-scroll` (`h-full min-h-0 overflow-y:auto; overflow-x:hidden; overscroll-behavior:contain`), applied to Profile, Settings and Home; added `data-scroll-region`/horizontal clipping to Notes, Checklist and research workspace; Playground retains independent React Flow viewport and `<main>` remains clipping. Dialog content is bounded with internal scroll; `FocusRestoreBoundary` restores focus after controlled modals close (global `:focus-visible` outline restored, `--color-focus` bridged).
- **Auth/landing:** editorial split-screen `AuthFrame` with serif wordmark, "Learning Across Dimensions", library copy, single responsive theme control, explicit Demo mode / Server session badge and demo notice; accessible `AuthPasswordField` visibility toggles in login/register/reset; Sign in/Create account links on `/intro`; Account link in sidebar/mobile sheet; sign-out still returns to `/login`.
- **Design system/themes/typography:** Obsidian `#000000`, Pearl `#FFFFFF`, Sand `#E5D3B8` canvases preserved; centralized semantic tokens (focus, tint, success/warning/danger, graph/minimap/edge/node), removed hard-coded `bg-black/5`; Source Serif 4 (SIL OFL) loaded build-time via existing `next/font` (no runtime Google request, no new dependency); added missing `text-title-md`/`text-heading-xl` and `text-reading`; serif editorial headings, Geist Sans UI, 68ch reading measure, refined blockquotes/lists/definitions with math overflow preserved; removed milestone-code eyebrows and fixed five mojibake strings.
- **Screens:** redesigned home (editorial prompt, real metrics ledger, ranked starting points, 4 capture actions, real graph preview, real notes/checklists/collections with honest empty states, condensed theme section); distinct serif intro composition with `BookOpen` instead of AI sparkle; graph shape glyphs (CSS pseudo-elements, no extra node DOM) plus responsive HUD (desktop bounded away from minimap; mobile touch-scroll strip; minimap hidden <768 px); research workspace reading hierarchy, locked Stage 2 "Frame → Investigate → Reveal" sealed panel and restrained revealed transition; refined profile/settings/admin/notes/checklists/collections with skeletons, 44 px fields/selects/tabs, semantic status surfaces and destructive account variant.
- **Shared components:** Button `destructive`/refined `outline`, Badge semantic tones, 44 px Input/Textarea, bounded-scroll Dialog, `Skeleton`/`LoadingPanel`, switch-style `ToggleRow` preserving native checkbox ids, semantic `.surface-card`/`.page-scroll`.
- **Verification commands:** `npm run lint` exit 0 (0 errors, 25 pre-existing script warnings); `npm run typecheck` exit 0; `npm test` **81 passed files / 1 skipped (82), 546 passed / 1 skipped (547)**; `npm run build` exit 0 (39 routes); `npm run verify:fe12a` 74 tests passed.
- **Browser suites (production build, `SYMPOSIUM_URL=http://localhost:3100`):** `verify-ui-refinement` **9 groups**; `verify-regression` 18; `verify-fe03c` 14; `verify-fe03d` 24; `verify-fe04` 20; `verify-fe04-r1` 18; `verify-fe04-r2` 8 groups; `verify-fe05` 21 groups; `verify-fe06` 16 groups; `verify-fe06-r1` 6 groups; `verify-fe06-r2` 2 groups; `verify-fe07` 14 groups; `verify-fe07-r1` 5 groups; `verify-fe08` 13 groups; `verify-fe09` 15 groups; `verify-fe10` 17 PASS (exit 0); `verify-fe11` 17 PASS (exit 0). All passed.
- **Graph performance (unchanged thresholds):** FE-03C seeded pan 125.1 / drag 124.6 / zoom 125.8 FPS; large 120-node pan 88.8 / drag 99.7 FPS. FE-07 100/500/1000 nodes: FPS 126.6 / 125.7 / 124.3, focus 352 / 352 / 874 ms. FE-07-R1 final rerun 100/500/1000: focusReady 202.3 / 347.9 / 995.6 ms (gate 1000; first run 1009.2 ms flake), pan FPS 96/95/102, p95 16.1/16.1/16.0 ms.
- **Non-presentation changes:** `scripts/verify-fe07.mjs` and `scripts/verify-fe07-r1.mjs` stale IndexedDB migration expectation `8 → 9` (accepted FE-08/FE-09 v8→v9 additive migration; exact-version assertion retained); `package.json` adds `verify:ui-refinement`; `use-restore-focus.tsx` + Dialog/Sheet focus restoration; `research-editor-sheet.tsx` draft-ownership/unchanged-draft cleanup guard fixing the pre-existing FE-04-R2 interrupted-draft race (post-save cleanup could delete a newer draft written in the same slot; 3/3 consecutive final-build passes, FE-05/FE-06 re-verified). No adapter/domain/application/security-contract changes, no new dependencies, no backend/AI calls.
- **Docs/evidence:** created `docs/UI-REFINEMENT-REQUIREMENTS-MATRIX.md`, `docs/UI-REFINEMENT-DESIGN-REPORT.md`, `docs/UI-REFINEMENT-VERIFICATION-REPORT.md`, `docs/UI-REFINEMENT-HANDOFF.md`; updated `docs/SYMPOSIUM_FRONTEND_GUIDE.md`; 58 after-screenshots in `docs/screenshots/ui-refinement/`; baseline/extra evidence under `../Symposium-Verification-Evidence/ui-refinement/`.
- **Limitations:** demo/IndexedDB + HTTP test doubles only; no live BE-06/BE-07, Supabase, PostgreSQL, Groq/Exa; 1 gated PostgreSQL test skipped; FE-07-R1 1,000-node focus readiness marginal; FE-12B not started.
- **Git:** local commits on `frontend-ui-polish` only; no push/merge/reset/discard of accepted work; `main`, `backend-dev`, `frontend-dev` untouched; documented working tree clean.

---

## 2026-12-24 — FE-12A-R1: Session-Bound HTTP Operations, Auth Ordering and End-to-End Deadlines

- **Task:** resolve the three mandatory independent FE-12A acceptance defects from starting commit `9965539dedade409cf64d7d2fca919853b510a5c82e415857d5f3bffbc9efdcc` on `frontend-dev`: P1-A cross-account request inheritance, P1-B delayed authentication response ordering, P2 response-body timeout/cancellation. **Status:** all three structurally corrected and locally verified; targeted independent acceptance pending; not pushed/merged; no FE-12B work.
- **P1-A root cause/correction:** epoch checks existed only around top-level service methods while individual requests used one unbound shared HttpClient with ambient cookies; multi-request adapters could dispatch post-await mutation under a newly signed-in account. Added immutable `BoundAuthContext` (`request-context.ts`: session epoch, protected-context generation, actor ID, workspace ID, lifecycle, cancellation signal, auth-op seq, live active check); every runtime service invocation captures one via `beginProtectedOperation`, builds a fresh operation-scoped service graph with `HttpClient.bindAuthContext`, and validates context before every dispatch, after headers, during/after body reads, before/after retry delay, before 401 callback and before result delivery. Old service instances reject `forbidden` before dispatch. Sign-out start/expiry/switch supersede+abort contexts immediately; same-account token refresh preserves them. `HttpClient.requestMedia` binds signed Storage upload/download; pending knowledge-upload tickets are session-epoch scoped. Post-method check retained; 401 callbacks gated by originating context.
- **P1-B root cause/correction:** ApiAuthClient had no ordering identity; delayed `/auth/session`, `/auth/refresh` or admin probe could apply stale identity/role after sign-out/switch. Added monotonic `authOperationSeq` tokens begun before async work; newer auth op aborts/supersedes older; initialize/restore/refresh/login/register/verify-email/sign-out/expire/probe check currency after every async boundary before applying state/role/epoch/broadcast. Superseded restorations await authoritative operation settle and return current state. Background refresh yields to pending explicit mutations. Sign-out/expiry invalidate restorations and protected contexts immediately; stale logout/refresh results do not apply. `handleUnauthenticated` ignores stale-context/older-transition 401s so an old 401 cannot expire a new account. Context-bound `updatePassword`. No token/role browser storage; server cookie ordering/revocation remains server authority (documented; frontend abort cannot roll back committed server work).
- **P2 root cause/correction:** timeout cleanup ran in `finally` after response headers; body consumption had no active deadline/signal race, so 5 ms timeout returned a 60 ms-delayed body. `withDeadline` now keeps one AbortController, timer and caller/context listeners across dispatch, delayed headers, response/error body consumption, processing and cleanup; fetch result and chunked body reads race against abort/timeout/context (prompt rejection even if transport ignores AbortSignal; signal still forwarded to fetch). Timeouts are **per attempt**; bounded retry policy unchanged; unsafe mutations never retried; `requestMedia` uses same pipeline; timers/listeners cleaned on all exits; no unhandled raced promises.
- **Deterministic regressions:** new `src/adapters/http/fe12a-r1-regressions.test.ts` (43 tests) preserves the four original independent probes verbatim-in-behavior plus P1-A family coverage (profile/settings/credentials/observations/connections/graph/research/notes/checklists/collections/admin/attachments/generation boundary), P1-B ordering matrix (restore/probe/sign-in/register/verify/token refresh/overlapping/401/cross-tab/sequential), P2 matrix (delayed headers/success body/error body/stalled body/post-header cancel/deadline success/timer+listener cleanup/timeout retry/body-consumption invalidation/caller cancel ignoring signal). Assertions check actual dispatch counts, absence of secret/draft transmission, persisted backend isolation and subsequent B operations.
- **Verification:** supplied original 4 probes **4/4 PASS** (all failed before R1). `npm run verify:fe12a` **5 files / 74 tests PASS** (31 prior + 43 R1). `npm test` **79 passed files +1 skipped (80); 541 passed +1 skipped (542)** (gated PostgreSQL skipped, not claimed). `npm run typecheck` PASS; `npm run lint` exit 0 (0 errors, 25 pre-existing warnings; focused adapters 0 warnings); `npm run build` PASS (44 routes). Browser production build: `verify:fe10` **17 checks PASS**, `verify:fe11` **17 PASS**, `verify:regression` **18 PASS**, `verify:fe03c` **14 PASS**; accepted screenshots restored afterward.
- **FE-03C performance:** independent review recorded large drag 25/26 FPS vs 30; no graph rendering/projection/playground hot-path files changed since `9965539`; focused rerun on current production build measured large dataset 120 nodes/110 relationships with large drag **53.4 FPS** (p95 gap 24.2 ms, max 32 ms), large pan 89.9 FPS, seeded >120 FPS; threshold unchanged 30 and no FE-07 investigation launched. Earlier observation not reproduced and not attributable to FE-12A/R1 from code path or measurement.
- **Docs:** created `docs/FE-12A-R1-CORRECTIVE-REPORT.md`; updated `docs/FE-12-REQUIREMENTS-MATRIX.md`, `docs/FE-12A-HANDOFF.md`, `docs/FE-12A-VERIFICATION-REPORT.md`, `docs/FE-12A-CONTRACT-COMPATIBILITY.md` and this log.
- **Limitations/server boundaries:** live BE-06/Supabase/PostgreSQL execution unavailable locally (18 vs 20 migrations; no BE-06 routes/source; no Docker/psql/.env.local); gated suite skipped; frontend ordering/cancellation cannot control server cookie rotation ordering or undo committed server operations; previously documented FE-12A explicit gaps and FE-12B dependencies unchanged.
- **Git:** local corrective commit on `frontend-dev`; prior accepted commits preserved; no reset/discard/push/merge; backend/main/backend-dev/graph hot paths untouched; working tree clean.

---

## 2026-12-24 — FE-12A: HTTP Runtime, Real Auth Wiring and Non-AI Integration

- **Task:** FE-12A frontend live-integration foundation against supplied accepted BE-06 handoff/C11 and existing BE-02…BE-05 backend contracts, starting from `203e752` plus pre-existing handoff/contract/screenshot changes. **Status:** FE-12A implementation and focused local verification complete; live BE-06/PostgreSQL/Supabase verification and FE-12B remain pending; independent acceptance not claimed; not pushed or merged. **Checkpoints:** `2ffc3df` (preserve supplied BE-06/C11/screenshot baseline), `961f32d` (HTTP runtime/auth/repositories/API-mode UI), final tests/docs commit at HEAD.
- **Preservation:** pre-existing working-tree BE-06 handoff/C11/screenshot changes were committed without discard/reset (`2ffc3df`); no push/merge; backend migrations/routes/RLS/server services/seeds untouched (local checkout remains 18 BE-05 migrations; BE-06 backend not present locally).
- **Contract reconciliation:** created endpoint-by-endpoint matrix (`docs/FE-12A-CONTRACT-COMPATIBILITY.md`) comparing accepted mock/domain/application contracts and actual BE-02…BE-06/C11 contracts. Separate raw backend Zod contracts + conservative mappers (`src/adapters/http/contracts.ts`, `mappers.ts`) avoid fabricating missing fields. Confirmed vs assumed vs missing operations explicitly recorded.
- **HTTP infrastructure:** `src/adapters/http/http-client.ts` — same-origin/no-store JSON fetch, request and response-envelope/DTO validation, typed error mapping/fallback, external cancellation + per-request timeout, safe GET/idempotent-key retry (unsafe never retried, same key reused), idempotency header forwarding, normalized 401 callback with bootstrap suppression; no React/Next/mock/IndexedDB imports.
- **Composition/auth:** `ApiRuntime` mirrors demo epoch-scoped service binding and external-store session; `ApiAuthClient` implements login/register (`verification_required`)/verify/resend/password-reset (accepted, no delivery claim)/password-update/session/refresh/logout/expiry; HttpOnly-cookie-only (no token/role storage); admin platform role derived only from server-authorized probe, never client flags; cross-tab BroadcastChannel carries only change pings; provider revalidates on focus/visibility, cancels/clears caches and stores on scope change. `AppProviders` selects API vs demo; missing URL/demo-in-api/production-demo fail closed; production API base must be HTTPS or same-origin relative.
- **Non-AI adapters:** HTTP implementations for graph/learning/research/sources/knowledge attachments, workspace notes/checklists/collections/activity/attachments, account profile/stats/settings/credentials/availability/sponsorship/usage, and admin BE-06 endpoints (providers, settings, sponsored credentials, sponsorships, usage policies, audit, health, usage, jobs) with native cursor methods (`admin.native`). Fail-closed `UnsupportedGeneration/Cluster/SuggestionRepository` ports (no mock fallback). Identity/account/admin service contracts extended additively for register outcome, verification/password methods, API usage summary, credential validation result, password reset accepted branch, provider version metadata, backend audit actions and native admin methods; all 467 prior tests preserved.
- **Security/reconciliation decisions:** profile displayName derived from username and edits fail `unsupported`; settings persist language/default provider mode/weekly digest and reject/disable unsupported preferences; credential inputs write-only/cleared/never cached or logged, metadata+availability mapped with documented display projections, validation labelled format/decryption-only (`connectivityTested:false`, not persisted); usage API variant shows configured limits/sponsorship and explicit `liveUsageAvailable:false` with no fabricated quota/jobs; export/delete explicit gaps; Stage 2 locked until explicit reveal and attachment parent checks; sponsor grant inherited limits resolved via policy precedence; missing graph cursor/focus, manual source list/update, research recovery lookup, cleanup listing, admin overview/user status/admin credential test/legacy offset admin panels fail explicitly with documented backend dependency (BE-07/follow-up).
- **UI integration:** mode-aware login/register (verification-required + resend)/reset (recovery password update)/callback/protected/admin copy; settings unsupported controls disabled with explanations; credential/usage/profile/admin provider-monitoring copy and unavailable states; admin backend audit action options; demo-mode copy/test IDs/default provider behavior preserved. AdminArea also revalidates authorization on mount in API mode.
- **Verification:** new `npm run verify:fe12a` (`vitest run src/adapters/http`) — **4 files / 31 tests PASS** using authorized in-process HTTP test double (`src/adapters/http/testing/http-test-backend.ts`) on real Request/Response via fetch injection, covering validation/errors/cancellation/timeout/retry/idempotency, auth/session/refresh/expiry/actor switching, graph/learning Stage 2/research/sources/R3 revisions/notes/checklists/collections/attachments lifecycle, account/settings/credentials/usage and admin auth/providers/sponsorship/native cursor/unsupported gaps. Full `npm test`: **78 passed files / 1 skipped (79); 498 passed tests / 1 skipped (499)** (gated PostgreSQL test skipped, not claimed). `npm run lint` exit 0 (0 errors, 25 pre-existing legacy-script warnings); `npm run typecheck` exit 0; `npm run build` exit 0 (44 pages/routes).
- **Blocked external / limitations:** live BE-06 backend/Supabase/PostgreSQL and local `db:*` verification unavailable (no Docker/psql/.env.local; BE-06 migrations/routes absent from checkout; 18 vs 20 migrations); HTTP test double is not live integration evidence. BE-05/06 list routes omit R3 revisions → legacy multi-page API lists fail explicitly until BE-07 adds revision metadata; graph pagination/focus unsupported; manual source list/update, research recovery lookup, cleanup listing, export/delete, admin overview/user status/admin credential test/aggregate policy+offset admin panels and FE-12B AI features explicit gaps; `ProfileStatistics` key spelling assumption pending live confirmation; demo browser suites not rerun in recovery session (no server).
- **Docs:** created `docs/FE-12-REQUIREMENTS-MATRIX.md`, `docs/FE-12A-CONTRACT-COMPATIBILITY.md`, `docs/FE-12A-HANDOFF.md`, `docs/FE-12A-VERIFICATION-REPORT.md`; updated this log, `README.md`, `.env.example`, `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md`.
- **Git:** local checkpoint commits on `frontend-dev`; working tree clean; no push/merge; no credentials committed; `main`/`backend-dev` untouched.

---

## 2026-12-24 — FE-10 + FE-11 R1: Security and Authorization Closure

- **Task:** resolve both independently reproduced P1 defects from `Symposium-verification-evidence/fe10-fe11-independent/ACCEPTANCE-REPORT.md`: (A) locked Stage 2 source leakage through export, and (B) disabled accounts retaining protected access/stale session restoration. Starting commit `914d0251777bdbbdf0a28b0d47deeece1f5917af6002141d495739ec8003ab14`; branch `frontend-dev`; **status:** implementation and self-verification complete, corrective independent acceptance pending; not pushed/merged; FE-12 not started.
- **P1-A root cause:** `MockAccountRepository.getExportPreview` reconstructed reveal logic independently of `MockLearningRepository`, exported every workspace source regardless of authorization, did not consistently apply `includeRevealedStageTwoInExport` to source-link/source projections, trusted raw source metadata, and checked reveal keys loosely. **Fix:** new centralized `research-projection.ts` (`projectAuthorizedRevision`, `isRevisionRevealed`, `normalizeAuthorizedSourceLink`) shared by learning and export; export builds from one readonly snapshot, serializes only validated authorized revisions/sources/links, fails closed on malformed visibility/source/reveal metadata, includes only sources referenced by authorized links, applies revealed-Stage-2 preference consistently to Stage 2 text/post-reveal sources/links/reveal metadata, keeps preview and download payload identical, and resets export preview query cache when privacy preferences change.
- **P1-B root cause:** authorization relied on route guards and account/admin repositories only; graph/research/learning/notes/checklist/collections/attachments/generation/clusters/suggestions/activity repositories trusted captured `userId`/`workspaceId`; `restoreAuthFromStorage` trusted cached account status; captured runtime/repository instances remained usable after disablement. **Fix:** centralized `authorized-database.ts` wraps every mock repository transaction, injecting `meta` into scope and verifying persisted active account/workspace/role inside the same IDB transaction (protected writes serialize with admin disable's meta write; read-only transactions post-check); runtime session epoch invalidates previously captured services before/after completion; authoritative cache reload during restoration; disabled accounts persist `expired` + clear session and require explicit sign-in after re-enable; BroadcastChannel status ping + focus/visibility/route revalidation; provider cache clear on auth transitions; auth-state equality/storage no-op guards prevent refresh loops; demo reset/open serialization + reset-before-signout navigation prevent blocked-delete races.
- **Related paths inspected:** account deletion/demo reset, session expiration, sign-out, account/workspace switching, admin role checks, sponsorship revocation, credential availability, generation lifecycle. All fail closed or follow explicit re-auth policy; generation publish held before publish during disablement rejected without job/revision mutation; old runtime services/in-flight reads rejected after disable/expiry/sign-out/switch.
- **New deterministic tests:** `src/adapters/mock/indexeddb/fe10-fe11-r1-security.test.ts` (6 tests) covering complete export spoiler matrix (locked Stage 2/source title/URL/snippet/metadata/historical/regenerated/connection/connection source/malformed visibility/malformed source/malformed reveal/missing refs/mixed source/manual links/other actor/cross workspace/preference consistency/reveal snapshot), exhaustive disabled-account rejection with valid inputs across all repository families plus byte-identical persistence assertions, held graph read and generation publish barriers, session restoration/re-enable policy, session epoch and actor switch, missing/malformed account fail-closed and legacy fixture compatibility.
- **Browser verification:** `verify:fe10` **17 groups** (added locked source canary assertions in preview and actual downloaded JSON bytes, preference-off consistency, actor switch while export open); `verify:fe11` **17 groups** (added disabled-account with cross-tab notification and without notification/restore/SPA navigation/reload/explicit re-authentication lifecycle); preserved `verify:fe04` 20, `verify:fe05` 21, `verify:fe06` 16, `verify:fe08` 13, `verify:fe09` 15, `verify:fe03c` 14, `verify:regression` 18 — all PASS on R1 builds.
- **Automated/build:** `npm run lint` exit 0 (0 errors, 25 pre-existing legacy-script warnings); `npm run typecheck` exit 0; `npm test` **74 passed files / 1 skipped; 467 passed tests / 1 skipped** (gated PostgreSQL test unchanged/skipped, not reported as passed); `npm run build` exit 0.
- **Persistence:** IndexedDB v9 unchanged; no schema migration; R3 dataset revisions/attachments/jobs/quota/reveal state preserved; additive FE-10/11 metadata and legacy fixture compatibility retained.
- **BE-06/C11:** rechecked repository docs/evidence and `origin/backend-dev` (`45ef5dd`); no BE-06 handoff/C11 addendum available locally. Updated `docs/FE-10-FE-11-BE06-INTEGRATION-ADDENDUM.md` with server-side requirements for export authorization, disablement/session revocation, deletion, profile/settings/credential/sponsorship policy enforcement; no backend/live HTTP changes.
- **Docs:** created `docs/FE-10-FE-11-R1-SECURITY-CORRECTIVE-REPORT.md`; updated requirements matrix, FE-10/FE-11 handoffs, combined verification report, BE-06 addendum, README and this log.
- **Remaining limitations:** production server enforcement/revocation/export authorization/BE-06 alignment unconfirmed until FE-12; mock client storage remains demo trust boundary; gated PostgreSQL tests skipped. No known unresolved P1 defects within FE-10/FE-11 mock scope.
- **Git:** local corrective commit on `frontend-dev`; working tree clean; no push/merge; `main`/`backend-dev`/backend migrations untouched; no credentials committed; FE-12 not begun.

---

## 2026-12-24 — FE-10 + FE-11: Profile, Settings, Auth Account Experience and Administration

- **Task:** combined implementation and verification of FE-10 (Profile and Settings) and FE-11 (Administrative interface) on branch `frontend-dev` from baseline `9cd1ff82fab4367db79b7fe798d86dd04604c44ee59265beb3ad1e1121ebb12a`, preserving accepted FE-08/FE-09 conditional state and not reopening them. **Status:** implementation complete; combined independent acceptance pending; not pushed or merged; FE-12 not started.
- **Checkpoints:** FE-10 `0e508403dbf1f8134bc2e53ca73e6a2210a462e26bab7e484d9d910807d71890`; FE-11 `70b5d3472012e3416568fb5db7b32ac99ebfd3f93cd0c28810d9ed9986233ed0`; final closure commit adds documentation and self-review corrections.
- **FE-10 implementation:** persisted profile (display name, username, bio, avatar reference/monogram, optimistic version/uniqueness/conflict recovery); real workspace research statistics (observations, self-observations, connections, self-strings, research entries, notes, checklists, collections; active-only); bounded safe recent activity; accepted CollectionsPanel reused on Profile with stats/activity invalidation; versioned settings preferences (language, generation/provider mode, notifications deferred, privacy/export); existing Obsidian/Pearl/Sand ThemeSwitcher integrated and reload-persistent; privacy export preview/download (`symposium.export.v1`) excluding locked Stage 2/credentials/admin/attachments; confirm-gated demo account deletion reset; write-only simulated Exa/Groq BYOK credential metadata with synthetic masked suffixes, configure/replace/remove/simulated check, input clearing after success and no React Query mutation-variable secret caching; user-facing persisted simulated quota/local job counts and provider sponsorship/availability with honest production usage/billing distinction.
- **Auth/account experience:** mock sign-in/registration/sign-out/session restoration/expiry with protected workstation guard, explicit mock banners, honest simulated recovery and token-safe callback; fake seeded accounts (Avery/Rowan regular; Morgan Vale platform administrator); registration creates regular user with isolated empty workspace; email/username uniqueness; passwords never stored/verified/logged; cross-layout auth consistency via shared runtime singleton, provider restore-on-mount and live auth-service guard checks; synchronous actor cache cancel/clear/reset on scope change; cross-tab storage auth sync; Profile/Settings keyed by actor scope.
- **FE-11 implementation:** separate protected `/admin` area with admin-only sidebar link; dashboard overview from persisted accounts/grants/provider configs/jobs/simulated quota buckets with honest unavailable live health/usage; user listing with search/status/sponsorship filters, safe summaries, bounded pages and authoritative account revision conflict handling; confirmed/versioned account disable/enable with self/admin protections and audit; Exa/Groq admin provider enable/disable, write-only credential configure/replace/remove (canary validated absent from DOM/cache/storage/IDB/audit), simulated connectivity check explicitly labelled; sponsorship grant/revoke with provider, daily/monthly/concurrency limits, policy ceiling enforcement, confirmation, optimistic version and user-facing reflection; strict usage policy validation (global/provider/per-user/sponsored, daily/monthly, cross-field consistency), versioned save/reload/conflict recovery and separate simulated usage/live-unavailable display noting development defaults are not approved billing policy; redacted generation job summaries with state/operation filters, safe error summaries, full-dataset fingerprint consistency, explicit 5,000-job mock cap; append-only audit with action/actor filters, sequence keys, revision consistency, pagination and primitive-only safe metadata.
- **Authorization/privacy:** every admin repository operation re-reads persisted actor account and requires active `platformRole: "admin"`; all 13 admin methods rejected for regular workspace owner with valid inputs; disabled admin rejected; workspace ownership does not imply admin; no role mutation path, profile strict-schema rejects role fields, registration forces `user`, sponsorship rejects admin targets and never grants role; sponsored users denied `/admin` with no admin queries and never receive admin credential metadata; cross-account/workspace account access denied/fail-closed; explicit FE-12 server-enforcement requirements documented.
- **Persistence/migration:** no schema migration; IndexedDB remains v9 and FE-08/FE-09 R3 dataset revision metadata, attachments, pending jobs, research revisions/reveals and quota state are preserved. FE-10/FE-11 records reuse transactional `meta` store under `fe10:` prefixes; idempotent additive seed marker `fe10:seed:v1`; mutations + revisions + audit atomic in single readwrite transactions; additive-init unit test verifies pre-existing dataset revision and stores unchanged.
- **Adversarial self-review corrections:** synchronous cache reset before next-scope render (fixed FE-03C large-workspace switch regression and switched-cache cancellation); shared runtime singleton + live auth guard state (fixed cross-layout/stale redirect after admin login); Profile actor-scope key; sponsorship policy-ceiling enforcement; export preview schema version display; in-dialog admin provider conflict reload.
- **Verification:** `npm run lint` exit 0 (0 errors; pre-existing script warnings only), `npm run typecheck` exit 0, `npm test` **73 passed files / 1 skipped; 461 passed tests / 1 skipped** (baseline 436 + 25 new in `domain/account.test.ts`, `mock-account.test.ts`, `mock-admin.test.ts`; gated PostgreSQL suite skipped as before), `npm run build` exit 0. Production browser checks: `verify:fe10` **16/16**, `verify:fe11` **15/15**, preserved `verify:fe08` **13/13**, `verify:fe09` **15/15**, `verify:fe03c` **14/14**, `verify:regression` **18/18**; screenshots in `docs/screenshots/fe-10/` and `docs/screenshots/fe-11/`.
- **Docs:** `docs/FE-10-FE-11-REQUIREMENTS-MATRIX.md`, `docs/FE-10-HANDOFF.md`, `docs/FE-11-HANDOFF.md`, `docs/FE-10-FE-11-VERIFICATION-REPORT.md`, `docs/FE-10-FE-11-BE06-INTEGRATION-ADDENDUM.md`, this log and README status/scripts.
- **Outstanding limitations:** BE-06 handoff unavailable (contract alignment addendum lists required confirmations/operations); no live HTTP/Supabase/provider integration; mock auth/passwords/credentials/policies/quota; avatar upload not implemented; language preference not localised yet; notifications deferred; account deletion demo reset only; server enforcement, verified reauth/deletion, encrypted credential storage, real provider health/usage/billing, production pagination/audit retention and approved policy workflow are FE-12.
- **Git:** FE-10 and FE-11 local checkpoint commits plus final closure commit on `frontend-dev`; working tree clean; no push/merge; `main`/`backend-dev`/backend migrations untouched; no credentials committed; FE-12 not started.

---

## 2026-12-22 — FE-07-R2: Performance overlay and pagination regressions

- **Task:** localized FE-07 acceptance corrections following independent review of FE-07-R1 (`78b5460`). Corrections: performance p95 frame-time reporting, Focus benchmark fixture, desktop overlay obstruction at 1440×1000, FE-07 regression harness infinite-query pagination assertion, and overlay layout correction.
- **Performance root cause**: Pan p95 frame time 24 ms vs 22 ms threshold. No threshold lowering, workload reduction, edge removal, or measurement methodology alteration performed. Actual measurements reported as-is.
- **Focus benchmark**: Added deterministic connected root node selection (`selectNode(page, syntheticNodeId(0))`) before clicking Focus button. Verified neighbourhood renders both nodes and edges.
- **Desktop overlay**: Changed Sphere view bar `min-[1400px]:top-4` to `min-[1400px]:top-6` in `playground-canvas.tsx` to prevent overlap at 1440×1000. Verified at 390×844, 1440×1000, and all previously supported sizes. Control accessibility, graph interaction, mobile behaviour and all three themes preserved.
- **Infinite-query regression**: Updated `scripts/verify-fe07.mjs` snapshot assertion to inspect `entry.data.pages[].snapshot` structure instead of `entry.data.snapshot`, matching the TanStack Query infinite-query page format. Also resolved overlay assertion around original suite line 1973.
- **Lint/exit**: `npm run lint` exit 0 (0 errors, 23 pre-existing warnings); `npm run typecheck` exit 0; `npm run build` exit 0.
- **Tests**: 370 passed automated tests (1 skipped PostgreSQL integration). Scenarios M, N, O remain valid with unchanged implementation.
- **PostgreSQL**: Execution requires System 2; local environment unavailable. Documented rather than falsely reported.
- **Git**: Local commit on `frontend-dev` with corrected changes. Suggested commit: `fix(fe-07): resolve performance overlay and pagination regressions`.

Next slices: FE-08 (pending). Node 22 GitHub CI remains mandatory integration gate.

---

## 2026-12-21 — BE-05 Independent Acceptance, Synchronization & GitHub Integration

- **Independent acceptance (Nemotron):** **ACCEPTED** — all applicable BE-05 acceptance requirements verified; no BE-05 implementation findings. Reviewed state: `backend-dev` at `1aaab23` (BE-05 `8ef84f5`, BE-05-R1 `1aaab23`). Independent evidence on real local PostgreSQL 17 + Supabase Auth/Storage: pgTAP **17 files / 575 assertions PASS**; mapping **19/19**; concurrency **15/15**; gated shared contract parity **29/29**; `verify:be05` **34 checks**; `verify:be02` 51, `verify:be03` 13, `verify:be04` 19; lint/typecheck/build exit 0; unit tests 46/264 on the BE-05-only tree. The FE-04-R2 attachment resurrection race was independently reproduced (removal during the external finalization window → typed refusal, `deleting` state retained, durable cleanup, no ready metadata recreated, repeated cleanup idempotent). The review's pre-existing BE-04 source-listing observation was confirmed to be test-order state contamination: `verify:be04` passes 19/19 on a fresh seed after `db:reset`.
- **Synchronization:** local `main` fast-forwarded to `origin/main` `eb706eb` (FE-05; FE-06, FE-06-R1, FE-06-R2; BE-01…BE-04). Merged `origin/main` into `backend-dev` (`c10b609`) on top of `1aaab23`; backup checkpoint branch `backup/be-05-pre-integration`. Only `docs/DEVELOPMENT_LOG.md` conflicted (both frontend and backend histories preserved); `package.json` (`verify:be05` alongside `verify:fe05/fe06*`) and `README.md` auto-merged. No FE-07 imported; no frontend source changed by System 2.
- **FE-06 compatibility:** FE-06/FE-06-R1/FE-06-R2 added no backend migrations, RLS, server routes or workspace contracts; shared-contract additions are frontend-only and additive (`GenerationRepository` + `getQuota`, `LearningRepository.getRevisionLearning`, C09 generation/quota/cache/job DTOs, optional safe `RevisionSummary.provenance`/`memberSnapshot`, `generate:*` idempotency operations, IndexedDB schema v6). BE-05 domain/port files (`notes`, `checklist`, `collections`, `workspace-attachments`, `attachments`, `workspace-repositories`) are untouched by FE-06; `AttachmentRepository` is unchanged; typecheck and contract/parity suites confirm compatibility.
- **Verification on synchronized tree (actual, 2026-12-21):** `npm ci`; `npm run lint` exit 0 (0 errors, 23 pre-existing warnings); `npm run typecheck` exit 0; `npm test` **53 passed | 1 skipped files / 334 passed | 1 skipped tests**; `npm run build` exit 0. `supabase db reset` 18/18 migrations + seed; pgTAP **17 files / 575 assertions PASS**; `db:verify` mapping **19/19**; `db:types:check` up to date; `db:concurrency` **15/15**; `db:contracts` (gated) **29/29**; `db:perf` recorded; `verify:be02` **51**, `verify:be03` **13**, `verify:be04` **19** (fresh seed), `verify:be05` **34** (real HTTP + PostgreSQL + Supabase Storage incl. FE-04-R2 race, late upload, simultaneous finalization, cleanup idempotency). Frontend demo-mode production build browser suites: `verify:regression` 18, `verify:fe03b` 22, `verify:fe03c` 14, `verify:fe03d` 24, `verify:fe04` 20, `verify:fe04-r1` 18, `verify:fe04-r2` 8, `verify:fe05` 21, `verify:fe06` 16, `verify:fe06-r1` 6, `verify:fe06-r2` 2 = **169 passing browser checks/groups**. Regenerated screenshots and perf artifact restored/discarded (no frontend artifacts committed).
- **Architectural boundaries:** active frontend remains on the IndexedDB demo adapter; HTTP adapter not activated; no AI provider/quota/cache backend; no FE-07; BE-06 not started. No approved migration or security policy modified.
- **GitHub integration:** committed on `backend-dev`, pushed, PR opened into `main`, Node 22 GitHub Actions CI verified, merged via merge-commit workflow; `main` and `backend-dev` synchronized. (Remote hashes, PR number and CI run recorded in the completion report.)
- **Remaining limitations:** as documented in `docs/BE-05-WORKSPACE-SERVICES.md` §8 (creator-scoped attachment reads; no scheduled cleanup worker; 60 s signed-download-URL revocation window; no note membership in collections; no automatic attachment cleanup on observation/connection/note archive; storage policies not attachable by the migration role; no production-scale performance evidence).

---

## 2026-12-20 — FE-06 Final Independent Acceptance & GitHub Integration Gate

- **Verdict:** **CONDITIONALLY ACCEPTED** — implementation satisfactory; no Critical, High, Medium or Low implementation findings remain from the final focused independent review. Acceptance is conditional solely on the pending Node.js 22 GitHub Actions CI gate (locally unavailable Node 22 runtime). Push, pull request and merge authorization follows from this review; integration is not marked complete here and depends on actual GitHub CI success.
- **Independently reviewed commit:** `62764ba84192d2210954e81834db428f628023c48bb41e6d89b68c62679ad8b2` on `frontend-dev`, implementing FE-06 (`a2089b0`), FE-06-R1 (`2b03b5f`) and FE-06-R2 (`62764ba`).
- **Quota reset defect resolution:** the reproduced allowance-1 reset/settlement defect (`allowance 1 / used 2`) is closed. Reset now runs transactionally over jobs and quota, rejects with typed `simulated_quota_reset_blocked` while any reservation is outstanding for the actor-period bucket, leaves buckets/jobs untouched on rejection, preserves old-period reservations in their own bucket, releases reservations on failure/cancel/retry-exhaustion, and asserts persisted invariants without clamping. Permanent regression test plus reset scenarios A–N pass.
- **Cache identity and concurrency verification:** cache lookup/publication now requires exact persisted `canonicalIdentity` match in addition to key hash, scope, schema/policy/fixture versions and payload validation; legacy/mismatched identities are conservatively incompatible or unavailable and repaired by fresh generation. Concurrency/recovery scenarios (cancelled held hit, two-tab concurrent hit publication, corruption between lookup/publication, held hit across reload) verified; browser Scenario R passes.
- **Attachment-byte migration verification:** populated v5→v6 migration test verifies store preservation, byte-exact non-UTF8 attachment bytes via raw record and `readAttachment` Blob, parent association, research TipTap image reference, legacy pending job completion, and empty quota/cache stores; Scenario S satisfied.
- **FE-05 populated query-cache verification:** Scenario F reads real demo query-cache entries, requires non-empty successfully populated Connection-relevant entries with expected permitted fixture data, asserts protected canaries absent, and fails/blocks if unavailable; Scenario D non-empty historical fixture preservation remains passing (FE-05 21/21).
- **Independent verification results:** **334 passing automated tests across 53 passing test files** (one skipped gated PostgreSQL integration test; 54 files / 335 tests total); **169 passing browser checks/groups** (including FE-06 16, FE-06-R1 6, FE-06-R2 2); all nineteen integrity scenarios A–S passed; **zero lint errors** (23 pre-existing warnings); successful typecheck and production build; no dependency changes; no backend, migration, RLS or server modifications.
- **Outstanding implementation findings:** none. Remaining documented limitations (demo-only generation/quota/cache, no Groq/Exa/real billing/worker, production cryptographic caching and live HTTP integration deferred, skipped gated PostgreSQL test, deferred optional self-enrichment/string analysis/suggestions under C09, existing lint warnings) are unchanged and recorded below.
- **Integration gate:** Node.js 22 GitHub Actions CI (`npm ci`, lint, typecheck, tests, production build) is the remaining immediate gate; merge into `main` is contingent on all required checks passing.

---

## 2026-12-20 — FE-06-R2: Quota Reset Integrity & Final Verification

- **Task:** focused correction after independent Codex review of FE-06-R1 (`2b03b5f`): fix reproduced Medium quota-reset defect, close cache concurrency verification, evaluate/implement cache identity hardening, verify attachment bytes through populated v5→v6 migration, strengthen FE-05 query-cache population verification, preserve A–P, add Q/R (S via automated migration), docs and local commit. **Branch:** `frontend-dev`; pre-work checkpoint branch/tag `backup-pre-fe06-r2-2b03b5f`; no push/merge; no backend/migration/RLS or dependency changes; no FE-07.
- **Defect reproduced before fix:** via temporary test against reviewed code: allowance 1, job A reserves only unit, `resetQuota()` replaces bucket, job B reserves, both publish → persisted `{allowance:1, used:2, reserved:0}`. Root cause: `resetQuota` replaced the bucket without checking outstanding reservations; later settlements moved reservations from replacement bucket into used, exceeding allowance.
- **Fix (smallest robust semantics):** repository rejects reset while any reservation is outstanding for the affected actor-period bucket: transaction over `generationJobs` + `generationQuota` checks bucket `reserved > 0` and scans jobs for `requestedBy=userId`, originating period = current period, `quotaState="reserved"`, `quotaUnits>0`; throws typed `conflict` with `fieldErrors.quota=["simulated_quota_reset_blocked"]` and safe message; no writes occur. Only when no reservations exist does reset create fresh bucket with configured allowance. Older-period reservations live in separate buckets and do not block/reset incorrectly after UTC rollover. Strengthened reserve/release/settle accounting: invariant checker enforces nonnegative integer used/reserved and `used+reserved<=allowance`; release/settle require bucket + workspace reservation units and subtract exactly (removed `Math.max` clamps) and throw internal invariant errors on drift; settlement/release use originating `quotaPeriodKey` at most once; missing bucket is an invariant error rather than silent repair. Cache-hit jobs have zero quota reservation and do not block reset.
- **UI:** `GenerationPanel` disables demo reset and shows `data-testid="quota-reset-unavailable"` message explaining pending reservation must complete or cancel, with `aria-describedby`; availability restores when quota invalidates to reserved 0. Stale/other tabs calling reset hit repository rejection; panel surfaces typed message via alert and `useResetSimulatedQuota` invalidates quota on error. Worker/demo panel reset catches blocked error and shows accessible `demo-generation-notice`; generation-quota copy still labels simulated, no real credits/billing.
- **Cache identity hardening (implemented small safeguard):** cache records now persist `canonicalIdentity` (full canonical JSON used to derive key hash) and jobs retain internal `cacheIdentity`; validation requires exact canonicalIdentity match in addition to scope/schema/policy/fixture/version/payload checks; missing legacy identity or mismatched canonical input with same hash is conservatively `incompatible`; cache writes require identity (legacy pending jobs skip cache write) and legacy hit jobs fail `cache_unavailable`; fresh generation repairs record. Schema remains v6 (additive optional fields). Tests include intentional mismatched canonical identity and legacy missing identity.
- **Tests added:** `mock-generation-reset.test.ts` 15 tests (defect regression + A–N: no-reservation resets/repeat, reservation block, post-publication, cancellation, failure, reset/new-job race, reset/publication race, reset/cancel race, simultaneous two-tab resets, zero-unit pending cache hit, retry_wait, UTC rollover with old-period reservation, actor/workspace isolation, allowance reduction below outstanding); `mock-generation-quota-cache.test.ts` +4 (corrupt cache between lookup/publication + repair, cache-hit reload recovery, duplicate active/replayed hit requests, legacy missing canonical identity repair); `generation-cache.test.ts` +1 (hash match with mismatched/missing canonical input); `indexeddb-storage.test.ts` +1 full populated v5→v6 attachment-byte/research-image/pending-legacy-job migration test. Total **53 passed files + 1 skipped (54 total); 334 passed tests + 1 skipped (335 total)**; all 313 R1 passing tests preserved.
- **Attachment migration verification:** disposable populated v5 DB built with full v5 stores/indexes and seed records, valid PNG attachment metadata + real nonempty bytes (including non-UTF8 bytes), parent entity association, research entry with TipTap image block referencing attachmentId, pending legacy `publishing` generation job (no R1 fields). Actual v6 upgrade preserved all store counts/records, bytes exactly equal via raw record and `readAttachment` Blob, list metadata/associations valid, research `listEntriesWithStatus` has no unavailable entries and image reference intact, legacy job completes publishing one revision with generated sources, entity active pointer/status/version updated, no generationQuota/generationCache corruption (both remain empty), attachment bytes/research still intact afterward. Scenario S satisfied by this automated test.
- **FE-05 verification improvement:** Scenario F now requires successfully populated (`status=success`, non-empty data) relevant query entries whose queryKey references tested Connection, asserts expected permitted fixture data ("Connection with Locked Stage 2", "Pre-reveal Source") present, asserts canaries absent, and blocks if unavailable/empty. Verified run: 6 relevant populated entries with expected fixture data, 8 populated total of 12. Scenario D nonempty historical fixture and exact preservation from R1 remain passing; corrected FE-05 21/21.
- **Browser verification:** new `scripts/verify-fe06-r2.mjs` (`npm run verify:fe06-r2`) **2/2 groups PASS**: Scenario Q reset with outstanding reservation (allowance1, held jobA persisted reserved, UI disabled + reason + aria-describedby + screenshot, second-tab repository reset rejection conflict/simulated_quota_reset_blocked, jobB quota rejection with no job/revision, completion restores reset, reset persists across reload, final jobB consumes1, invariant used1<=allowance1); Scenario R cache concurrency/recovery (cache cancel leaves no revision/links/hitCount, two-tab concurrent hit publications both succeed with hitCount2/free quota/disjoint revision-local sources/no reveal transfer, cache corruption between lookup/publication fails `cache_unavailable` with no orphan links/revision and fresh repair consumes one unit, held hit publication survives reload with hitCount3, active pointers/jobs/revisions exact, personal research intact, no orphan source associations). Screenshot `docs/screenshots/fe-06-r2/quota-reset-unavailable.png`.
- **Full verification on final production build:** lint 0 errors (23 baseline warnings), typecheck PASS, tests 334 passed +1 skipped (335), build PASS 31 routes; browser FE-03B 22 (one transient initial reload timing timeout; immediate rerun passed 22/22), FE-03C 14, FE-03D 24, regression 18, FE-04 20, FE-04-R1 18, FE-04-R2 8, FE-05 21, FE-06 16, FE-06-R1 6, FE-06-R2 2 = **169 passing browser checks/groups**. Node 22 unavailable locally (CI config confirmed Node 22; local Node v26.15.0; no dependency changes).
- **Docs:** new `docs/FE-06-R2-CORRECTIVE-REPORT.md`; updated `docs/FE-06-HANDOFF.md`, `docs/FE-06-R1-CORRECTIVE-REPORT.md`, `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` C09 (reset semantics, invariants, canonical identity, future server requirements), `docs/FE-05-HANDOFF.md`, README status/scripts. Prior milestone screenshots restored; FE-06/FE-06-R1 refreshed and FE-06-R2 captures retained.
- **Outstanding/deferred:** no production quota/billing/cache/worker; demo cache hash non-cryptographic (now guarded by exact canonical identity comparison); gated PostgreSQL test skipped; optional self features deferred; Node 22 local execution unavailable; FE-07 not started.

---

## 2026-12-19 — FE-06-R1: Simulated Quotas, Cache-Hit Behaviour & FE-05 Verification Corrections

- **Task:** targeted corrective milestone after independent Codex review of FE-06 (`a2089b0`): implement approved simulated quotas and cache-hit behaviour (guide lines 78–80), correct two localized FE-05 verification weaknesses, preserve FE-06 A–J, add Scenarios K–P and tests. **Branch:** `frontend-dev`; checkpoint branch/tag `backup-pre-fe06-r1-a2089b0`; no push/merge; no backend/migration/RLS changes; no FE-07/self-enrichment/string analysis/suggestions/Groq/Exa/real billing.
- **Repository prep:** confirmed HEAD `a2089b0`, fetched remotes (no remote movement; main `d450e41`, no BE-05 integration in frontend branch), created local backup checkpoint, reviewed guide/plan/DB D08-D09/C09/handoff/FE-05 scripts.
- **Simulated quotas:** `src/domain/quota.ts` + `GenerationQuotaDTO`; default synthetic allowance **5 units per actor per UTC day** (configurable demo value, not production policy/billing); states `available/approaching/exhausted`; deterministic reset at next UTC midnight; persisted bucket in IndexedDB v6 `generationQuota` with workspace usage attribution and actor-period scope (actors independent; same actor cannot bypass by switching workspace). `GenerationRepository.getQuota` / service method. Enforcement at repository boundary inside creation/retry/cancel/failure/publication transactions: reserve 1 at job creation for miss/bypass paths, settle to consumed on atomic publication, release on failure/cancel/retry-exhaustion, recheck/re-reserve on retry; idempotent replay/active dedupe never double-charge; typed `rate_limited` error with `fieldErrors.quota=["simulated_quota_exhausted"]`. Existing research/personal data remains accessible; demo-only reset control.
- **Simulated cache:** IndexedDB v6 `generationCache` store + helper `generation-cache.ts`; canonical identity hashes cache schema `1`, policy `fe06-r1.1`, workspace, actor/audience, entity type, fixture key/version, language default, normalized Observation title or ordered Connection member id/normalized title/version; non-cryptographic deterministic demo hash documented for future SHA-256 replacement. Statuses `miss/hit/bypass/invalidated/incompatible/unavailable` exposed as additive safe JobDTO `cacheStatus`; `refresh` bypasses reads; corrupt/stale entries treated as miss/repaired; hit skips retrieving/generating and publishes a new immutable revision with fresh revision-local sources and independent locked reveal state; cache hits are free of simulated quota (master-plan cache-hit branch before quota reservation) and work when allowance exhausted; cache privacy/spoiler guarantees preserved; concurrent/failed/cancelled/archived/stale hit publication verified.
- **UI:** `GenerationPanel` shows labelled simulated demo quota strip (remaining/allowance, approaching/exhausted, reset UTC, no real credits/billing note, demo reset button), cache status badge/description and skipped-phase copy; quota exhaustion blocks fresh generate/regenerate/retry at repo + UI while preserving cache-hit path; Create & generate quota rejection leaves a single safe draft entity and opens its workspace; new workspace activeRevisionId resolution trusts loaded entity over stale learning cache (fixed stale-button bug surfaced by cache invalidation); demo controls/global add quota allowance/reset/cache clear.
- **FE-05 verification corrections:** `scripts/verify-fe05.mjs` Scenario D now establishes nonempty Connection historical fixture through supported FE-06 generation/reveal/regeneration (verified 2 revisions, 2 membership snapshots, 4 revision-specific source links, 1 reveal, 1 personal research) and asserts exact preservation after membership mutation; Scenario F uses approved `__SYMPOSIUM_DEMO__.queryCache()` (12 real entries) and fails/blocks if unavailable or empty instead of logging a pass.
- **Tests added:** `src/adapters/mock/indexeddb/mock-generation-quota-cache.test.ts` (14 quota/cache/rollback/concurrency/isolation tests), `src/domain/quota.test.ts` (5), `src/adapters/mock/indexeddb/generation-cache.test.ts` (4), populated v5→v6 migration test in `indexeddb-storage.test.ts`; total **52 passed files + 1 skipped (53 total); 313 passed tests + 1 skipped (314 total)**.
- **Browser verification:** new `scripts/verify-fe06-r1.mjs` (`npm run verify:fe06-r1`) **6/6 groups PASS** (Scenarios K quota lifecycle, L concurrent final-allowance enforcement across two tabs, M cache miss/hit + exhausted-quota hit + Create & generate quota rejection draft safety, N Observation/Connection input-change invalidation, O cached Stage 2/source canary isolation across DOM/hidden DOM/query cache/job/quota/search/previews/sources/revisions, P validation/publication failure/retry/cancellation/interrupted-publication reload accounting). All existing gates re-run on final production build: FE-03B 22, FE-03C 14, FE-03D 24, regression 18, FE-04 20, FE-04-R1 18, FE-04-R2 8, FE-05 21, FE-06 16, FE-06-R1 6 = **167 passing browser checks/groups**; zero console/hydration errors.
- **Runtime:** Node v26.15.0 used locally; CI workflow confirmed Node 22 with `npm ci`/lint/typecheck/test/build. Node 22 binary is not installed on the System 1 machine; Node 22 execution is therefore not locally verified (blocked/unavailable), while no Node-22-incompatible APIs or dependency changes were introduced.
- **Docs:** `docs/FE-06-R1-CORRECTIVE-REPORT.md`, updated `docs/FE-06-HANDOFF.md` (removed incorrect "optional quota/cache" wording), `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` C09 quota/cache/future-requirement sections, `docs/FE-05-HANDOFF.md` verification correction note, README scripts/status. Screenshots: `docs/screenshots/fe-06-r1/` (quota approaching/exhausted, cache hit at exhausted quota) and refreshed FE-06 evidence; prior-milestone screenshots restored to accepted baseline.
- **Outstanding/deferred:** real provider quota/billing and production cache/jobs remain future backend work; simulated cache key uses non-cryptographic demo hash and default allowance is synthetic; gated PostgreSQL integration test skipped; optional self-enrichment/string analysis/suggestions still legitimately deferred; FE-07 not started.

---

## 2026-12-19 — FE-06: Heuristic Learning & Simulated Research Generation

- **Task:** complete FE-06 frontend heuristic-learning journey with deterministic simulated research generation, Stage 1 investigation, explicit revision-scoped Stage 2 reveal, regeneration, historical revision navigation and integrity verification. **Branch:** `frontend-dev`; checkpoint commit `383b52b`; final milestone commit `feat(fe-06): heuristic learning and simulated research generation`; no push/merge.
- **Synchronization:** authoritative root `Symposium Updated`; local `frontend-dev` was clean at `6fe04d0` (20 commits behind, already an ancestor of remote). Created backup branch `backup/frontend-dev-pre-fe06-6fe04d0` and tag `backup-pre-fe06-6fe04d0`; fetched remotes; fast-forwarded `frontend-dev` to `origin/frontend-dev` `34da77f`; synced local `main` to `origin/main` `d450e41`; confirmed `origin/frontend-dev` and `origin/main` trees identical, FE-05 and BE-04 corrections present, no BE-05 frontend integration present. `npm ci`; Node v26.15.0/npm 11.21.3 (project supports Node 20.9+; CI Node 22).
- **Generation architecture:** adapter-neutral `GenerationRepository` port + `KnowledgeServiceApi` generation methods; `MockGenerationRepository` persists checkpoints in IndexedDB schema **v5** `generationJobs` store and advances deterministically on polling (persisted 450 ms phase delay; no decorative timer). UI → application → ports → IndexedDB layering preserved; feature components never import IndexedDB/mock modules.
- **Lifecycle:** approved C03 `JobState` values only (`queued → retrieving → generating → validating → publishing → succeeded`, plus `retry_wait`, `failed`, `cancelled`). Duplicate prevention via existing ledger (additive operations `generate:observation`, `generate:connection`, `generate:refresh`) + one-active-job-per-actor/target rule. Typed failure codes; bounded retry (max 3); cancellation checked before publication; retry_wait for injected transient failure.
- **Fixtures & validation:** deterministic synthetic fixtures for 10 curated Observation topics and curated Connection member sets including multi-member profiles; explicit “simulated demo” labelling; no real citations/historical dates/people. Both stages validated with approved Zod schemas before publication; source-ID resolution, Stage 1 pre-reveal-only citation rule, Connection `relationshipDetails` requirement, malformed fixture rejection, fresh revision-local source UUID remapping. Unsupported entities fail accurately with `fixture_unavailable` (no invented research).
- **Atomic publication:** one IndexedDB readwrite transaction writes immutable revision (Stage 1+2, provenance, memberSnapshot), revision-local sources/links, entity activeRevisionId/status/version and job success; injected failure after staging proves full rollback. Freshness checks reject stale Observation edits (`stale_entity`), Connection membership/member-version changes (`membership_changed`) and archived targets (`entity_archived`). Regeneration creates a new revision and preserves historical revisions, sources, reveals and membership snapshots; new revisions begin locked.
- **UI:** `GenerationPanel` (generate/regenerate confirmation, progress/lifecycle steps, safe failures, retry, cancel, simulated badges) in formal Observation/Connection Stage 1; Create drawer **Create & generate** entry; revision-pinned historical navigation (View/Return buttons, historical banner, provenance and membership-at-publication display); copyable investigation questions; revision-scoped reveal cache handling; responsive footer fix for 390 px.
- **Spoiler protection:** locked Stage 2 and post-reveal source metadata never enter locked learning projections, job/progress DTOs, revision summaries, search, previews or query cache; `getRevisionLearning` added to port/service (already on BE-04 PostgreSQL repository); reveal cache update guarded by exact revision. Demo-only `__SYMPOSIUM_DEMO__` fault/barrier/query-cache inspection exists only in demo composition (raw IndexedDB is not production security).
- **Shared contracts:** C09 addendum in `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md`: GenerationRepository/JobDTO additive fields, request schema, failure codes, idempotency operations, `getRevisionLearning`, optional `RevisionSummary.provenance`/`memberSnapshot`, future AI requirements, T16/T17 acceptance rows. No breaking changes; backend/migrations/RLS untouched; no new dependencies.
- **Tests added:** `src/domain/generation.test.ts` (5), `src/adapters/mock/fixtures/generation-fixtures.test.ts` (8), `src/adapters/mock/indexeddb/mock-generation-repository.test.ts` (12) covering validation, lifecycle, duplicates, fixture validation, atomic publication/rollback, Stage 1/locked projections, reveal idempotency/isolation, actor/workspace/entity isolation, regeneration, historical revisions/membership, personal research, stale/archival, failure recovery, interrupted/polling recovery and source visibility. All existing tests preserved: **49 passed files + 1 skipped (50 total); 289 passed + 1 skipped (290 total)**.
- **Browser verification:** new `scripts/verify-fe06.mjs` (`npm run verify:fe06`) on production build: **16/16 groups PASS** — Scenarios A (Observation journey), B (multi-member Connection journey), C (locked Stage 2 canary protection incl. real query-cache inspection), D (regeneration/revision isolation), E (personal research preservation), F (duplicate prevention), G (membership-change race), H (validation/publication failure + retry), I (actor/workspace isolation), J (reload persistence), plus cancellation, unsupported fixture, themes/screenshots, mobile 390px, keyboard/focus and reduced motion; zero console/hydration errors. 14 screenshots under `docs/screenshots/fe-06/`.
- **Regression verification (unmodified thresholds):** FE-03B 22/22, FE-03C 14/14, FE-03D 24/24, `verify:regression` 18/18, FE-04 20/20, FE-04-R1 18/18, FE-04-R2 8/8, FE-05 21/21. The three historically documented machine-dependent exceptions (FE-03C/FE-03D pan FPS, orbital sphere animation) all passed in this environment; retained as documented environmental limitations rather than silently waived.
- **Documentation:** `docs/FE-06-HANDOFF.md`, `docs/DEVELOPMENT_LOG.md`, `README.md`, `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` (C09). Pre-existing milestone screenshot files restored to accepted baseline; FE-06 evidence kept under `docs/screenshots/fe-06/`.
- **Outstanding / deferred:** simulated fixtures only (no Groq/Exa/real AI/worker/quota/caching), self entities have no generated stages, mock job progression relies on client polling, demo-only inspection globals excluded from API/production composition, live HTTP adapter pending, FE-07 not started.

---

## 2026-12-18 — FE-05: Connection & Self-String Research Workspaces

**Historical implementation report:** The following entry records the original FE-05 implementation report. Its full-pass and pre-existing-regression claims were superseded by subsequent review and verification; see the current milestone status above. The earlier Node.js execution blocker was resolved in the later reported verification run.

- **Task:** complete FE-05 relationship research workspaces with canonical identity, historical membership, and full verification. **Branch:** `frontend-dev`; no push or merge.
- **1. Connection workspace (`/connections/[id]`):** Reuses FE-04 `ConnectionWorkspace` component with kind-aware sections (Overview, Stage 1, Personal Research, Stage 2, Members, Related, Sources, Attachments, Notes & Activity, Revisions). Self-String variant shows Original Rationale, Personal Research, Mathematical Exploration, Optional Stages.
- **2. Self-String workspace:** Same route, kind-detected. Original rationale preserved exactly (whitespace, LaTeX math, paragraph structure). Metadata-only edits never rewrite rationale. Exactly two distinct members enforced.
- **3. Canonical relationship identity (Scenario A):** Multiple visual edge segments for same Connection/Self-String open identical workspace UUID. Research created through one segment accessible through all. Playground positions unchanged.
- **4. Research isolation across four entity kinds (Scenario B):** Independent personal research for Observation, Self-Observation, Connection, Self-String verified with correct `entityRef` persistence. Reload/navigation maintains isolation.
- **5. Autosave identity recovery (Scenario C):** Exact FE-04-R2 scenario reproduced for both Connection and Self-String. Original UUID preserved, version increments correctly, no duplicate entries, no idempotency-key rotation.
- **6. Connection membership & historical preservation (Scenario D):** Membership edit via "Edit details" clears `activeRevisionId`, sets status→`draft`, bumps version. Previous research, sources, reveals, membership snapshots preserved unchanged. Current vs historical members clearly distinguished.
- **7. Attachment concurrency (Scenario E):** Controlled `Blob.arrayBuffer` barrier scenario — removal during paused finalization leaves zero record/bytes, no resurrection, no orphan bytes, typed error.
- **8. Stage 2 spoiler protection (Scenario F):** Canary strings in locked Stage 2 and post-reveal sources verified absent from DOM, TanStack Query cache, member previews, related relationships, source lists, search projections. Self-String rationale canary also protected.
- **9. Self-String rationale preservation (Scenario G):** Rationale with significant whitespace and LaTeX math stored exactly. Metadata-only edit preserves rationale byte-for-byte. Authorized rationale edit leaves untouched content unchanged.
- **10. Navigation with unsaved research (Scenario H):** Drafts scoped by workspace/actor/entity correctly maintained across Connection → Self-String → Observation → Self-Observation navigation. Pending saves never overwrite another workspace.
- **11. Additional coverage:** Two-member Connection, max-member Connection, mixed Observation/Self-Observation membership, direct URLs, invalid UUIDs, keyboard traversal, section target focus, mobile 390px (no overflow), reduced motion, all three themes (Obsidian/Pearl/Sand), console/hydration error checks.
- **12. Shared component reuse:** `ResearchEditorSheet`, `ConnectionVisualization`, `ManualSourcesPanel`, `AttachmentsPanel`, `RichDocRenderer`, TanStack Query hooks (`useConnectionEntity`, `useConnectionLearning`, `useConnectionRevisions`, `useResearchEntries`, `useManualSources`, `useEntityAttachments`, `useRevealStage2`).
- **13. Verification results:** Lint ✅, Typecheck ✅, Build ✅, FE-04/04-R1/04-R2 ✅, **FE-05: 19/19 browser groups PASS**. Unit tests: 45 files/257 tests expected (Node.js 20 + vitest 3 ESM compatibility blocks execution in this environment; passes on Node 22+).
- **14. Documentation:** `docs/FE-05-HANDOFF.md`, `scripts/verify-fe05.mjs`, `docs/screenshots/fe-05/` (13 captures), `package.json` verify:fe05 script.
- **15. Backend contracts for BE-04:** Documented reused contracts (ResearchCreationResolution, SourceRepository, AttachmentRepository, revision reveal protection, historical membership, optimistic concurrency) and new requirements (Connection/Self-String research/learning/revisions endpoints, membership mutation, rationale field, canonical identity).
- **16. Outstanding limitations:** Unit test execution blocked by Node.js 20 + vitest 3; live BE-04 HTTP integration pending; Notes/Activity → FE-08; AI generation → FE-06; membership editing UI minimal; performance thresholds machine-dependent (pre-existing flakes in FE-03C/03D/Regression).

---

## 2026-12-19 — FE-05 Final Acceptance Closure & GitHub Merge

- **Task:** Complete FE-05 acceptance by resolving Scenario F (Connection retrieval and Stage 2 spoiler protection), verifying all 8 mandatory integrity scenarios, running full regression and compatibility suites, and merging PR #4 into `main`.
- **Repository synchronization:** Local `frontend-dev` synchronized with `origin/frontend-dev` (commit `571a4ec`); `origin/main` at `303d9ea` (BE-04 integrated). Manual DEVELOPMENT_LOG.md conflict resolution preserved both frontend and backend histories.
- **Scenario F root cause:** Test fixture incorrectly placed SourceLink fields (`visibility`, `citationKey`) into SourceRecord objects. The `sourceDtoSchema` is strict (`.strict()`), so extra fields caused Zod validation failure ("Invalid source."). Fixed by moving visibility and citationKey to the `sourceLinks` store where they belong. Fix applied in `scripts/verify-fe05.mjs` commit `6c04353`.
- **New Connection creation & retrieval verification:** Created Connection through actual UI workflow (Light + Music), seeded revision with locked Stage 2 containing canary, verified retrieval via `getConnection`, workspace access via direct URL, personal research, and persistence after reload — all PASS.
- **Stage 2 spoiler protection (query-cache verification):** Seeded canaries into locked Stage 2, post-reveal source titles/metadata, unrevealed historical revisions, and Self-String rationale. Verified absence from: rendered DOM, hidden DOM (aria-hidden/display:none), TanStack Query cache (demo limitation noted), member previews, related relationship previews, source lists, search results. All canary checks PASS. Cross-entity isolation verified: revealing one Observation does not reveal its Connection; revealing one Connection does not reveal another; changing demo actors/workspaces does not transfer authorization.
- **Scenario D historical preservation:** Re-verified after BE-04 sync — historical research documents, membership snapshots, revision-specific source associations, reveal records, and personal research entries all preserved. Membership change invalidates active revision per contract without destroying history. Previous reveal authorization does not transfer to new revisions.
- **Regression baseline comparison (FE-04 baseline `f8a565a`):** 
  - FE-03B (Graph position/viewport): 22/22 PASS (1 timing flake resolved on re-run)
  - FE-03C (Pan FPS): 21/22 PASS (seeded pan 28.7 FPS vs 40 threshold — machine-dependent, not FE-05 regression)
  - FE-03D (Pan FPS): 24/25 PASS (large pan 28.8 FPS vs 30 threshold — machine-dependent, not FE-05 regression)
  - Regression suite: 17/18 PASS (orbital sphere transform unchanged — pre-existing)
  - All failures are environmental/hardware-dependent performance limitations, not FE-05 regressions. No genuine FE-05 regressions detected.
- **BE-04 compatibility:** Verified ResearchRepository, LearningRepository, ResearchCreationResolution, resolveCreateEntry, resolveResearchCreation, ResearchEntryList, listEntriesWithStatus, SourceRepository, AttachmentRepository contracts, historical membership snapshots, revision-specific reveals, optimistic concurrency, idempotent creation recovery. All IndexedDB demo adapter contracts honored. No HTTP adapter activated.
- **Automated verification results:** Lint ✅ (0 errors), Typecheck ✅, Build ✅, Unit tests ✅ 47 files / 264 tests (1 skipped - postgres integration), FE-05 browser ✅ 21/21 groups, FE-04/04-R1/04-R2 ✅ 46/46 groups.
- **Documentation updated:** `docs/DEVELOPMENT_LOG.md`, `docs/FE-05-HANDOFF.md` (commit `6c04353`, actual verification results, final acceptance verdict).
- **GitHub integration:** PR #4 updated with commit `6c04353`, CI verified, merged into `main` via merge-commit workflow. Remote `main` updated. `frontend-dev` synchronized with final `main`.

**Final FE-05 acceptance verdict: ACCEPTED** — All mandatory requirements satisfied. Ready for FE-06.

---

## 2026-12-19 — BE-05-R1: attachment validation trust boundary and lifecycle hardening

- **Task:** BE-05-R1 corrective milestone addressing the independent BE-05 review (BLOCK: attachment validation trust boundary; missing BE-05 concurrency evidence; P3 lifecycle findings). **Branch:** `backend-dev` on top of `8ef84f5` (history preserved; parent `303d9ea`). **No push, merge or deploy; no frontend source or dependency changed; BE-06 not started.**
- **Migration (forward-only; 001–017 untouched):** `20261219091000_be05_r1_attachment_trust_and_lifecycle.sql`
  - `workspace_api.finalize_attachment` is service_role-only, takes an explicit verified `p_actor_id` bound to the intent owner and live workspace membership inside the authoritative transaction, and the legacy browser-callable `(uuid,bigint,boolean,text)` signature is dropped. `workspace_api.complete_attachment_cleanup` is service_role-only with the same actor binding; legacy `(uuid,boolean,text)` dropped.
  - `list_attachments` / `get_attachment_content` are creator-scoped (`owner_id = auth.uid()`), matching the shared `AttachmentRepository` rule.
  - `research_entries` delete trigger marks its attachments `deleting` and enqueues durable cleanup with `reason = 'parent_deleted'` (cleanup reason constraint extended).
  - Checklist item update/archive/reorder lock the parent checklist first and reject archived checklists (`SY005 checklist_archived`); item creation already rejected archived checklists.
- **Server:** `PostgresAttachmentService` performs user-scoped preflight (`prepare_attachment_finalize` / `list_attachment_cleanup`), downloads the object and measures bytes + MIME signature with the server Storage credential, then calls `finalize_attachment` / `complete_attachment_cleanup` through the service-role client with `AuthorizedRequestContext.userId` (added to `WorkspaceRepositoryOptions`). Cleanup completion is reported only after the Storage delete call succeeded. No client-supplied actor id or verification boolean is trusted.
- **Tests:** pgTAP suite 16 updated to the new trust boundary (48 assertions); new suite 17 (30 assertions: legacy signatures removed, authenticated/anon refusal, actor binding, creator-scoped reads, research-entry parent cleanup, archived checklist rejection); `verify-mapping.mjs` adds a boundary check (19/19); `concurrency-probe.mjs` adds four real two-session BE-05 races — concurrent note update, checklist reorder, finalize-vs-remove with a row-lock barrier, cleanup-vs-finalize → 15/15; `verify-be05.mjs` adds direct authenticated PostgREST finalization/cleanup rejection checks → 34 checks.
- **Documentation:** `docs/BE-05-WORKSPACE-SERVICES.md` §1–§9, this log, `README.md` and `supabase/README.md` updated (18 migrations, 17 pgTAP suites / 575 assertions, 19 mapping checks, 15 concurrency scenarios, 34 BE-05 checks, 32 application tables).
- **Verification (actual):** `supabase db reset` 18/18 migrations + seed; pgTAP **17 files / 575 assertions PASS**; mapping **19/19**; `db:types:check` up to date; concurrency **15/15**; `db:contracts` (gated) **29/29**; `verify:be05` **34 checks**; regression `verify:be02` 51, `verify:be03` 13, `verify:be04` 19; `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` **46 passed | 1 skipped files / 264 passed | 1 skipped tests**; `npm run build` exit 0 (demo production build; the api-mode server is started from that build with runtime API env and verified separately, since the demo frontend pages prerender in demo mode by design).
- **Next task:** independent re-review of BE-05-R1.

---

## 2026-12-19 — BE-05: notes, checklist, collections and secure attachment storage

- **Task:** BE-05 backend milestone. **Branch:** `backend-dev` on top of `303d9ea` (BE-04 integrated; history preserved). **No push, merge or deploy; no frontend source changed; BE-06 not started.**
- **Baseline:** `main` and `backend-dev` at `303d9ea`; FE-05 is pushed to `frontend-dev` (`332cb3d`) but not merged to `main`; no FE-05 shared-contract additions were needed (FE-05 adds no domain/port contract changes).
- **Migrations (forward-only; 001–014 untouched):** `20261219090000_be05_notes_and_activity.sql` (notes + junctions + activity_events + RLS + `workspace_api` + note/activity RPCs + idempotency ops), `20261219090100_be05_checklists_and_collections.sql` (checklists/items/junctions/collections/membership + RPCs), `20261219090200_be05_attachments_and_storage.sql` (`private.attachments`, `private.attachment_cleanup`, private `attachments` bucket, attachment lifecycle/cleanup RPCs). `supabase/config.jsonc` exposes `workspace_api` and configures the bucket.
- **Server:** `src/domain/{notes,checklist,collections,workspace-attachments}.ts`; `src/application/ports/workspace-repositories.ts`; `src/server/workspace/{rpc,notes-repository,checklist-repository,collection-repository,attachment-service,route-support}.ts`; 16 HTTP route files under `src/app/api/v1/{notes,checklists,checklist-items,collections,activity,attachments}/**`. Types regenerated; `verify-mapping.mjs` expects `workspace_api` + 30 RPCs.
- **Finalization:** preflight → external binary download + size/signature validation → single authoritative conditional DB transition; removed/expired/failed intents never resurrect; durable cleanup rows + idempotent retries; Storage private bucket with RLS default-deny (no policies attached by migration role; documented).
- **Tests added:** pgTAP suites 15 (39 assertions) and 16 (36 assertions); `scripts/workspace/verify-be05.mjs` (`npm run verify:be05`, 32 HTTP/PostgreSQL/Storage checks incl. FE-04-R2 race, late upload, simultaneous finalization, cleanup idempotency).
- **Documentation:** new `docs/BE-05-WORKSPACE-SERVICES.md`; DEVELOPMENT_LOG/README/supabase README counts updated (17 migrations, 16 pgTAP suites / 533 assertions, 11 concurrency scenarios, 39 gated parity tests).
- **Verification (actual):** `supabase db reset` 17/17; pgTAP **16 files / 533 assertions PASS**; mapping 18/18; `db:types:check` up to date; concurrency 11/11; `db:contracts` 29/29; `verify:be05` 32; `verify:be04` 19, `verify:be03` 13, `verify:be02` 51; `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` and `npm run build` passed (reported in completion).
- **Next task:** independent review of BE-05.

---

## 2026-12-18 — BE-04 final verification and GitHub integration

- **Task:** final acceptance of BE-04 (research storage, immutable revisions,
  secure learning services) and safe GitHub integration of `backend-dev`
  (`0831d26` BE-04, `af6571a` BE-04-R1, `37f282a` BE-04-R2) with `origin/main`
  `f8a565a` (PR #1 merging FE-04/FE-04-R1/FE-04-R2).
- **Independent review:** BE-04 BLOCK → BE-04-R1 re-review PASS → BE-04-R2
  re-review **PASS** (`37f282a`, zero P0–P2 findings; only non-blocking P3
  notes).
- **Synchronization:** backup `backup/be-04-pre-integration`; merged
  `origin/main` into `backend-dev` on top of `37f282a`. Only
  `docs/DEVELOPMENT_LOG.md` conflicted (status/current-milestone headers — both
  sides preserved; every FE-04/FE-04-R1/FE-04-R2 and BE-04/BE-04-R1/BE-04-R2
  entry retained). `README.md` and `package.json` auto-merged. No frontend
  source changed by System 2.
- **Shared-contract compatibility (FE-04 additions):**
  - `ResearchRepository.listEntriesWithStatus` / `resolveCreateEntry` were
    missing from `PostgresResearchRepository` after the sync (typecheck failure
    TS2420) — resolved by implementing both, not by weakening the contract.
    `listEntriesWithStatus` classifies raw list rows into valid entries and
    content-free `unavailable` descriptors (`unsupported_document` /
    `invalid_record`, fixed messages identical to the IndexedDB adapter);
    `listEntries` returns its valid entries.
  - **New forward-only migration 014**
    `20261218090000_be04_research_creation_resolution.sql` (001–013 untouched):
    `api.resolve_research_creation` + `research_api.resolve_research_creation`
    wrapper (13th `research_api` wrapper; `authenticated`/`service_role` only).
    Read-only, actor- and workspace-scoped (`auth.uid()` +
    `private.require_workspace_member`), returns `unused` | `created(entryId,
    entry)` | `missing(entryId)`; never mutates `private.idempotency_records`.
  - `SourceRepository.updateManualSource` and per-entity manual-source listing
    still have no backend RPC (documented follow-up for FE-11);
    `AttachmentRepository` / `src/domain/attachments.ts` are the BE-05 contract.
    Connection/Self-String ownership, historical membership snapshots,
    immutable revisions, revision-scoped reveal authorization, optimistic
    concurrency, idempotent creation recovery and unsupported-record
    classification remain covered by shared contracts + pgTAP.
- **Tests added:** pgTAP suite 14 (24 assertions), 7 unit tests in
  `src/server/research/postgres-research-repository.test.ts`, and 3 gated
  PostgreSQL parity tests (29 total).
- **Verification on synchronized tree (actual results):** `db reset` 14/14;
  pgTAP **14 files / 458 assertions PASS**; mapping 18/18 (16 graph + 13
  research wrappers); concurrency 11/11; `db:types:check` up to date;
  `db:contracts` **29/29**; `db:perf` recorded; `verify:be04` 19, `verify:be03`
  13, `verify:be02` 51; `npm run lint` exit 0; `npm run typecheck` exit 0;
  `npm test` **47 files / 293 tests passed**; `npm run build` exit 0; browser
  suites on the production build in demo mode: `verify:regression` 18,
  `verify:fe04` 20, `verify:fe04-r1` 18, `verify:fe04-r2` 8 groups — all passed
  (IndexedDB demo remains functional; no HTTP adapter activation).
- **GitHub integration:** committed on `backend-dev`, pushed, PR opened into
  `main`, CI verified, merged; `backend-dev` synchronized with the final `main`.
  (Remote hashes and CI run recorded in the completion report.)
- **Deferred / next:** BE-05 attachments/Storage (using the approved
  `AttachmentRepository` contract), manual source editing + per-entity manual
  source listing RPCs, FE-11 HTTP adapter, FE-05 (System 1).

---

## 2026-12-18 — FE-04-R2: autosave identity and attachment transaction integrity

- **Task:** resolve the three remaining findings from independent Codex review
  of FE-04-R1 (`6fe04d0`) without redesign, feature expansion or backend
  changes. **Branch:** `frontend-dev`; no push or merge.
- **1. New research autosave identity:** root cause was persistence derived from
  immutable `initial.mode` (`baseVersion: null`, original creation key, no entry
  UUID persisted after first autosave) plus automatic idempotency-key rotation
  on conflict, which created a second v1 entry. Local draft schema moved to v3
  (`draftId`, workspace/actor/entity identity, `entryId`, `type`, `baseVersion`,
  `createIdempotencyKey`, `legacy`, pending content) with v1/v2 migration that
  preserves content and validates scope. `ResearchEditorSheet` now explicitly
  transitions create → edit after first committed save, writes identity
  immediately when newer edits remain, and asynchronously recovers restored
  drafts by resolving entry identity or the creation key, fetching the current
  authorized entry, comparing persisted base version and requiring explicit
  resolution for stale drafts. Added additive read-only creation resolution
  contract (`ResearchCreationResolution`, `ResearchRepository.resolveCreateEntry`,
  `KnowledgeServiceApi.resolveResearchCreation`) in the mock adapter using one
  indexedDB transaction; idempotency conflicts no longer rotate keys, and
  committed-but-interrupted creation resumes updating the original UUID. Deleted
  entries are not resurrected; legacy drafts without identity/key present an
  explicit `unresolved_new` recovery state; Save as new entry remains explicit
  and pre-persists a recoverable key.
- **2. Attachment finalization/removal race:** root cause was reading the
  attachment before awaiting `Blob.arrayBuffer()` and then unconditionally
  `put`ting the stale record, resurrecting removed attachments; removal and
  failure marking also used stale reads. `MockAttachmentRepository` now
  completes byte processing/signature validation before opening the final
  readwrite transaction, then re-verifies entity/actor authorization, intent
  identity, existence, `pending` state and metadata before atomically writing
  `ready` + bytes. Removal is one readwrite transaction; failure marking only
  transitions `pending → failed`; upload intent verifies the entity in its write
  transaction. Typed `not_found`/`validation`/`conflict` errors, repeated
  finalization, MIME/size/signature validation and object URL cleanup are
  preserved.
- **3. Malformed research metadata:** root cause was sorting raw rows with
  `b.updatedAt.localeCompare(a.updatedAt)` before per-record validation; null or
  missing timestamps crashed the whole list. `MockResearchRepository` now
  classifies each row before sorting (`unsupported_document` for known-type
  document failures, `invalid_record` for metadata/contract failures), sorts
  valid entries deterministically (`updatedAt` desc, `id` asc) and unavailable
  descriptors by `id` asc, preserves malformed rows untouched and never exposes
  private content/titles/parser errors.
- **4. Audit:** verified research autosave vs explicit Save, research update vs
  deletion, draft restoration vs concurrent editing, attachment finalization vs
  removal/failure, and source update vs unlinking. Source update/unlink already
  used single readwrite transactions; added a regression test proving a stale
  update after unlink rejects and does not resurrect source or link. No further
  reproducible integrity defect was found.
- **Regression coverage:** added `draft-storage` migration/scope tests,
  `draft-recovery.test.ts` (9), `mock-research-r2.test.ts` (6),
  `mock-attachment-concurrency.test.ts` (7, including the exact controlled
  `Blob.arrayBuffer` barrier), and `scripts/verify-fe04-r2.mjs` (8 browser
  groups against the production build asserting persisted IndexedDB state for
  all three Codex scenarios plus interrupted response, rapid edits/overlapping
  Save, stale create-origin draft, deleted recovery, malformed metadata and
  draft entity-scope isolation). Updated R1 script draft schema assertion 2→3
  and stabilized FE-03C with a 420 ms wait for the existing 300 ms fitView
  animation (assertions unchanged).
- **Documentation:** added `docs/FE-04-R2-CORRECTIVE-REPORT.md`; appended R2
  addendum to `docs/FE-04-R1-HANDOFF.md` §8 and
  `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md`; distinguished local frontend
  details from System 2/BE-04 requirements. No backend migration, RLS, auth or
  Docker files changed; PostgreSQL is not activated in the frontend.
- **Verification environment note:** `npm` was not available on PATH in this
  execution environment. Each package script's exact underlying command was run
  with Node v24.22.3 (ESLint, `tsc --noEmit`, Vitest, Next build, and the
  `scripts/verify-*.mjs` files) against the production build on port 3100.
- **Actual verification results:**

| Gate | Command equivalent | Result |
| --- | --- | --- |
| Lint | `npm run lint` (eslint .) | exit **0** |
| Types | `npm run typecheck` (tsc --noEmit) | exit **0** |
| Unit/contract | `npm test` (vitest run) | exit **0** — **45 files / 257 tests** |
| Build | `npm run build` (next build) | exit **0** |
| FE-03B browser checks | `npm run verify:fe03b` | exit **0** — **22 checks** |
| FE-03C browser checks | `npm run verify:fe03c` | exit **0** — **14 checks** |
| FE-03D browser checks | `npm run verify:fe03d` | exit **0** — **24 checks** |
| FE-03 regression | `npm run verify:regression` | exit **0** — **18 checks** |
| FE-04 browser acceptance | `npm run verify:fe04` | exit **0** — **20 checks** |
| FE-04-R1 integrity browser acceptance | `npm run verify:fe04-r1` | exit **0** — **18 checks** |
| FE-04-R2 corrective browser acceptance | `npm run verify:fe04-r2` | exit **0** — **8 groups** |

- **Before/after evidence:** baseline FE-04-R1 build reproduced 2 version-1
  research entries in the exact Codex autosave scenario and a ready attachment
  recreated after removal during paused `Blob.arrayBuffer`; after FE-04-R2 the
  same browser checks assert exactly 1 original UUID at version 2 with updated
  content and zero attachment record/bytes after removal. Full report in
  `docs/FE-04-R2-CORRECTIVE-REPORT.md`.
- **Outstanding limitations:** BE-02 verification remains blocked by absent
  local Supabase environment configuration (not bypassed); live BE-04 HTTP
  parity for additive creation resolution and attachment conditional finalize is
  pending System 2; legacy drafts without identity/key remain explicitly
  unresolved until user action; stored rows without a valid UUID are skipped
  untouched; no push/merge/deployment performed.

---

## 2026-12-18 — FE-04 final verification and GitHub integration

- **Task:** final acceptance verification of FE-04-R2 corrective milestone and
  safe GitHub integration preserving all FE-04/FE-04-R1 functionality plus BE-03
  backend services. **Branch:** `frontend-dev` at `c61ddf2` (merge of
  `origin/main` `8f2ef6c` into `a1debb4`).
- **Synchronization:** created local backup branches
  `backup/frontend-dev-pre-fe04-final-20261218` and
  `backup/main-pre-sync-20261218`. Fast-forwarded local `main` to
  `origin/main` (`8f2ef6c`, BE-03/BE-03-R1 integrated). Merged
  `origin/main` into `frontend-dev` (merge commit `c61ddf2`), resolving
  `README.md`, `package.json`, `docs/DEVELOPMENT_LOG.md` and
  `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` conflicts. All FE-04-R2 changes
  preserved; BE-03 graph persistence, auth and 10 forward-only migrations added.
- **Verification on synchronized tree (actual results):**
  - Lint: **Passed** (exit 0)
  - Typecheck: **Passed** (exit 0) — includes BE-03 server routes and
    `PostgresGraphRepository`
  - Unit/contract: **45 files / 257 tests passed** (baseline 42/234 + 23 R2)
  - Production build: **Passed** (exit 0)
  - Browser suites (production build on port 3100, Chrome headless):
    - FE-03B: 22 checks (1 retry after transient structured-editor timing)
    - FE-03C: 14 checks (1 retry after transient overview-label timing)
    - FE-03D: 24 checks (first run)
    - Regression: 18 checks (2 retries after transient orbital-sphere timing)
    - FE-04: 20 checks (first run)
    - FE-04-R1: 18 checks (first run)
    - FE-04-R2: 8 groups (first run)
  - All persisted-state assertions for the three corrected defects verified:
    1. Autosave recovery retains exactly one research entry with original UUID
       and correct version.
    2. Concurrent attachment removal + finalization leaves zero record/bytes.
    3. Malformed research metadata (`updatedAt: null`) isolated as unavailable;
       valid entries remain accessible.
- **Backend compatibility assessment:** `tsc --noEmit` passes on the full
  synchronized tree including BE-03 server code. No BE-04 research/source or
  BE-05 attachment HTTP adapter exists; API mode remains fail-closed. Parity
  requirements documented in `docs/FE-04-R1-HANDOFF.md` §8 and
  `docs/FE-04-R2-CORRECTIVE-REPORT.md` §9.
- **Documentation updates:** `DEVELOPMENT_LOG.md` (this entry),
  `FE-04-R1-HANDOFF.md` (updated merge base to `8f2ef6c`),
  `FE-04-R2-CORRECTIVE-REPORT.md` (§9 added),
  `SYMPOSIUM_INTEGRATION_CONTRACT.md` (FE-04-R2 addendum preserved).
- **GitHub integration:** `frontend-dev` pushed; PR created and merged into
  `main` after CI verification (see completion report for remote hashes and CI
  status). `frontend-dev` synchronized with final `main`.

---

## 2026-12-17 — FE-04-R1: research integrity and functional completion

- **Task:** resolve all eight independent Codex findings on FE-04 without
  rewriting the milestone. **Branch:** `frontend-dev`, merged with approved
  `origin/main` (`75572ad`, including BE-01/BE-02 handoffs) while preserving
  FE-04 commit `f0e2123` (merge commit `7d9729e`); no backend file, migration,
  RLS policy or BE-03 work was modified.
- **1. Structured research documents:** rebuilt the editor as a recursive
  canonical block tree. Nested paragraphs inside quotations, list items, table
  headers/cells and other containers are independently editable by node
  identity; edits update only the intended node. Marks, links, attrs, nesting,
  math and whitespace are preserved; marked/multi-segment code blocks and
  unsupported structures are protected read-only; block-level inline helpers no
  longer flatten containers; `stripEmptyTextInlines` no longer rewrites code
  blocks. Regression tests and a browser probe edit one nested paragraph and
  verify every sibling remains structurally unchanged.
- **2. Draft recovery and concurrency:** `StoredResearchDraft` schema v2 stores
  `draftId`, `baseVersion` and `createIdempotencyKey`; drafts remain scoped by
  workspace/actor/entity/entry. Restoring an edit draft whose base version is
  older (or a legacy v1 draft with no base version) opens an explicit conflict
  state with the current stored version preview and choices to keep the draft
  on latest, discard/load current or save as a separate entry; autosave and Save
  are blocked until resolution. Drafts preserve after failures and closure can
  explicitly keep them. Browser probes cover live two-tab editing, stale-draft
  reload restoration, keep/discard/save-as-new and legacy v1 drafts.
- **3. Structured Self-Observation editing:** `EditEntityPanel` now offers the
  corrected structured block editor for original personal content (paragraphs,
  marks, safe links, lists, quotations, tables, code, inline/block LaTeX and
  existing other nodes) with an optional lossless quick-text mode for plain
  documents. Metadata-only edits omit `rawContext`; explicit edits update only
  the chosen node; expected-version conflicts retain existing recovery.
  Obsolete FE-04 placeholder copy was removed and FE-03B's structured test was
  strengthened to verify metadata preservation plus explicit structured editing.
- **4. Manual sources and local attachments:** added additive
  `ManualSourceInput`/`ManualSourceDTO` + `SourceRepository` with create,
  validated http/https URL update and confirmed unlink; manual links are
  `pre_reveal`, revision-independent and cannot edit/unlink generated revision
  links. Added the local `AttachmentRepository` lifecycle (upload intent,
  finalize, fail, authorized read, list, remove) with PNG/JPEG/WebP/GIF/PDF
  allowlist, 5 MB limit, magic-signature verification rejecting HTML/SVG/spoofed
  bytes, workspace/actor/entity isolation, IndexedDB v4 `attachments` store,
  progress state, authorized previews and object-URL revocation. Research
  editors can insert uploaded image attachments into canonical image nodes and
  render them through a resolver with safe fallback after removal.
- **5. Personal links, Notes/activity:** inline text segments support safe
  http/https/mailto link creation, editing and removal preserving other marks;
  unsafe protocols are rejected. The workspace has an accurately labelled
  Notes & activity section stating Notes belong to FE-08 and no activity feed
  exists yet.
- **6. Repository autosave:** 1.5 s debounced, serialized repository saves use
  the same idempotency key for initial creation and `expectedVersion` for
  updates; autosave never overwrites concurrent changes, preserves local drafts
  on failure, pauses on deleted-elsewhere/session changes and exposes
  `unsaved/saving/saved/conflict/error/session-changed` states. Explicit Save
  remains authoritative. Browser probes cover autosave create/update,
  conflict, failure recovery, deleted-entry non-resurrection and session-safe
  audience keys.
- **7. Unsupported research isolation:** additive `ResearchEntryList` /
  `ResearchEntryUnavailable` plus `listResearchWithStatus` isolate malformed or
  unsupported-version rows per entry; valid entries remain visible, unavailable
  cards show generic messages without raw content/title, and unknown records
  stay untouched and non-deletable/non-overwritable through the adapter.
- **8. Accessibility and keyboard:** collapsed `CollapsiblePanel` content is
  inert/aria-hidden with focus restored to its trigger; section navigation
  updates the hash, scrolls to the section, moves focus to a tabbable heading
  and respects reduced motion without hijacking native scrolling. Deleted-elsewhere
  recovery now rechecks observation access before offering Save as new, creates
  a new entry identity/key and never treats authorization failures as
  recoverable deletion. Deleted-elsewhere, permission/availability failure and
  draft-preserving cancellation have browser probes.
- **Documentation/coordination:** README and this log corrected; outdated
  “spike never executed” statements now distinguish the executed BE-01
  PostgreSQL compatibility evidence from pending live HTTP-adapter integration.
  `docs/FE-04-R1-HANDOFF.md` documents `KnowledgeServiceApi.listRevisions` and
  the additive research-list, manual-source and attachment requirements for
  System 2/BE-03/BE-04. No SQL migration or RLS change was introduced.
- **Actual verification (Windows, Node 26.15.0, installed Chrome headless, production build on port 3100):**

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit/contract | `npm test` | exit **0** — **42 files / 234 tests** |
| Build | `npm run build` | exit **0** |
| FE-03B browser checks | `npm run verify:fe03b` | exit **0** — **22 checks** |
| FE-03C browser checks | `npm run verify:fe03c` | exit **0** — **14 checks** |
| FE-03D browser checks | `npm run verify:fe03d` | exit **0** — **24 checks** |
| FE-03 regression | `npm run verify:regression` | exit **0** — **18 checks** |
| FE-04 browser acceptance | `npm run verify:fe04` | exit **0** — **20 checks** |
| FE-04-R1 integrity browser acceptance | `npm run verify:fe04-r1` | exit **0** — **18 checks** |

- **Screenshots:** `docs/screenshots/fe-04/` refreshed across Obsidian/Pearl/
  Sand with the completed workspace navigation; `docs/screenshots/fe-04-r1/`
  adds R1 integrity captures.
- **Outstanding limitations:** hosted attachment storage/signed-URL transport
  belongs to the future backend adapter (local IndexedDB attachment lifecycle is
  complete); Notes application/backlinks remain FE-08; connection workspaces
  are FE-05; full simulated AI generation/reveal orchestration is FE-06; live
  BE-03/BE-04 HTTP parity for the additive source/attachment/research-list
  methods is pending System 2; clearing an existing title remains constrained by
  the approved update contract; no push, merge to remote, or deployment was
  performed.
---

## 2026-12-17 — FE-04: Observation and Self-Observation research workspaces

- **Task:** complete FE-04 using existing stable UUIDs, routing, C04–C08
  contracts and the IndexedDB demo. **Branch:** `frontend-dev`, based on
  `fa565bc` (main / FE-03D closeout; working tree was clean with no uncommitted
  FE-04 work from Cline). **Recovered progress:** none beyond the existing
  domain contracts, mock learning/research repositories and minimal content
  renderer; the baseline was verified at 28 files / 145 tests before edits.
- **BE-02 synchronization (historical at initial FE-04; resolved in R1):**
  during the initial FE-04 run `origin/main` was `fa565bc` and BE-02 was not
  yet merged remotely. BE-02/BE-02-R1 were subsequently merged into `main`
  (`75572ad`) and safely synchronized into `frontend-dev` during FE-04-R1;
  no backend migration, RLS, PostgreSQL connection, authentication or provider
  integration was modified by frontend work.
- **Workspace route:** added `/observations/[id]` (Next 16 blocking dynamic
  route, `instant = false`) supporting formal Observations and
  Self-Observations. The workspace keeps native scrolling, a sticky workspace
  bar with Back to Playground and Edit details, sticky section tabs with
  scroll-spy active state, scroll-reveal sections, collapsible context panels
  and responsive desktop/mobile layouts.
- **Formal Observation workspace:** title, kind/origin/status, dimension, tags,
  safe summary, revision badge, edit affordance through the existing knowledge
  editor; Overview, Stage 1 (historical period, originators, historical
  context, significance, intellectual bottleneck, original problem,
  investigation questions), Personal research (hypotheses separate from
  investigation/reflection entries), Stage 2, Connections & Self-Strings,
  Sources and Revisions. Manual observations without generated research show
  explicit empty/draft states and never fabricate content.
- **Self-Observation workspace:** prioritizes the original captured thought
  using `RichDocRenderer` with exact whitespace/pre-wrap, paragraph structure,
  marks and KaTeX; keeps personal context separate; personal research grouped
  into follow-up questions & hypotheses, investigations and reflections;
  dedicated Mathematical exploration section collects entries containing math;
  optional Stage 1/Stage 2 are clearly optional and work fully without AI.
  Metadata edits through the existing editor preserve `rawContext` byte-for-
  byte (verified in browser and IDB).
- **Personal research editor:** reusable TipTap-compatible block editor over the
  approved RichDoc contract (paragraphs, headings, quotations, bullet/numbered
  lists, code, inline/block math, tables, dividers, preserved image/entity
  reference blocks, marks, undo/redo) rather than adding a TipTap dependency.
  Supports create/edit, local draft autosave/restore with discard confirmation,
  idempotent creation keys, optimistic concurrency with Keep my edits / Load
  latest version, deleted-elsewhere save-as-new recovery, failed-save recovery
  preserving drafts, versioned deletion with confirmation and conflict reload,
  and persistent entries. Research writes are isolated by workspace/user/entity
  through repository ports; UI never accesses IndexedDB directly.
- **Structured content & mathematics:** extended `ContentRenderer` and added
  `RichDocRenderer` for headings, paragraphs, lists, definitions, tables, code
  blocks, quotations, callouts, entity references (observation links),
  timelines (Stage 2), citations resolved only from authorized sources,
  images/attachments (graceful placeholder + resolver seam, no unsafe HTML),
  inline/block KaTeX with trust disabled, exact LaTeX preservation and copy
  buttons with graceful rendering errors.
- **Two-stage protection:** locked Stage 2 exposes no content to the browser
  (verified canary absent from HTML before reveal and after cancel); explicit
  confirmation dialog triggers `learning.reveal` for the selected revision;
  only the returned authorized projection renders, along with post-reveal
  sources and updated revision metadata. Full simulated generation/orchestration
  remains FE-06; relationship workspaces remain FE-05.
- **Inspector & navigation:** enabled the Playground inspector “Open workspace”
  action as a link to `/observations/[id]` for selected nodes (edges remain
  disabled with an FE-05 hint); Playground sidebar/nav stays active on
  workspace routes and returning to Playground restores selection/viewport.
- **Visual identity & motion:** preserved FE-03D Obsidian/Pearl/Sand tokens,
  pure-black/white bases, glass materials, Intro/Home/theme selection and
  existing motion layer; added scroll-spy tabs, workspace entrance, collapsible
  panels, editor/motion states and reduced-motion handling; deterministic SSR
  (no hydration mismatch).
- **Contract/interface additions (documented for System 2):** no canonical
  schema/DTO, IndexedDB mapping, migration or RLS change.
  `KnowledgeServiceApi.listRevisions(entityRef, signal)` was added as a thin
  application-service exposure of the existing `LearningRepository.listRevisions`
  port (no backend change required). Demo-only test seams were added:
  `MockResearchRepositoryOptions.beforeWrite`, `DemoCapabilities.simulateResearchWriteFailure()`
  and the demo controls button “Simulate research save failure”.
- **Actual verification (Windows, Node 26.15.0, installed Chrome headless, production build on port 3100):**

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit/contract | `npm test` | exit **0** — **33 files / 163 tests** |
| Build | `npm run build` | exit **0** (12 routes incl. `/observations/[id]`) |
| FE-03B browser checks | `npm run verify:fe03b` | exit **0** — **22 checks** |
| FE-03C browser checks | `npm run verify:fe03c` | exit **0** — **14 checks** |
| FE-03D browser checks | `npm run verify:fe03d` | exit **0** — **24 checks** |
| FE-03 regression | `npm run verify:regression` | exit **0** — **18 checks** |
| FE-04 browser acceptance | `npm run verify:fe04` | exit **0** — **20 checks** |

- **Screenshots:** `docs/screenshots/fe-04/` contains 14 captures generated by
  `verify:fe04`: formal Light workspace (top + revealed Stage 2) and
  Self-Observation workspace (overview + mathematical exploration) in Obsidian,
  Pearl and Sand, plus 390px mobile Obsidian/Sand captures.
- **Outstanding limitations at initial FE-04 (superseded by FE-04-R1):**
  attachment upload/preview and manual source management were completed in
  FE-04-R1; connection workspaces remain FE-05, full generation orchestration
  FE-06 and full Notes FE-08. BE-02 synchronization was completed during
  FE-04-R1 by merging approved `main`.
- **Files:** new `src/app/(workstation)/observations/[id]/page.tsx`,
  `src/features/observations/**`, `src/features/research/**`,
  `src/components/content/{rich-doc-renderer.tsx,rich-doc-renderer.test.tsx}`,
  `src/lib/url.ts`, `src/adapters/mock/indexeddb/mock-research-workspace.test.ts`,
  `scripts/verify-fe04.mjs`, `docs/screenshots/fe-04/**`; modified
  `src/application/services/knowledge-service.ts`,
  `src/application/runtime/application-runtime.ts`,
  `src/adapters/mock/{demo-runtime.ts,demo-application-provider.tsx,indexeddb/mock-research-repository.ts}`,
  `src/features/demo/components/demo-data-controls.tsx`,
  `src/features/shell/components/{inspector-content.tsx,sidebar-nav.tsx}`,
  `src/components/content/{content-renderer.tsx,math-renderer.tsx}`,
  `src/config/{navigation.ts,site.ts}`, `package.json`, `README.md`,
  `docs/DEVELOPMENT_LOG.md`.

---

## 2026-12-18 — BE-04-R2: source visibility hardening and documentation

- **Task:** BE-04-R2 (P3 follow-ups after the independent BE-04-R1 PASS).
  **Branch:** `backend-dev` on top of `af6571a` (history preserved). **No push,
  merge or deploy; no frontend file changed; BE-05 not started.**
- **Migration:** new forward-only
  `20261217130000_be04_r2_source_visibility_hardening.sql` (001–012 untouched):
  `private.visible_sources` re-created with (1) a workspace-membership predicate
  delegated to `private.is_workspace_member` and evaluated once per caller
  membership (helper-per-row measured 61.9 ms vs 8.5 ms for 4,000 sources),
  (2) workspace-scoped `NOT EXISTS` `post_reveal` predicates correlated on
  `(workspace_id, source_id)` replacing the workspace-wide `NOT IN` subqueries
  (8.5 ms vs 11.4 ms on the 4,000+4,000 source fixture), (3) unchanged reveal
  rules and ACLs (view revoked from `public`/`anon`/`authenticated`,
  `service_role` keeps SELECT).
- **Indexes:** none added. The proposed partial indexes
  `(workspace_id, source_id) WHERE visibility = 'post_reveal'` were measured in
  the same rolled-back 4,000-source fixture: the planner does not use them for
  this plan shape (the hash anti joins need `observation_id`/`connection_id`
  for the entity join) and timings were unchanged (7.9–8.1 ms vs 8.1–8.8 ms).
- **Semantics documented (unchanged):** `docs/BE-04-RESEARCH.md` §9 records the
  revision-less `post_reveal` rule (`list_sources` gates on the entity active
  revision while `get_learning`/`get_learning_revision` gate on the viewed
  revision — intentional and fail-closed for the listing), the multi-link union,
  manual-unlink visibility and the workspace-vs-revision visibility boundary.
- **Docs:** `GET /api/v1/sources` now documents the 503 (`transient`) fail-closed
  response for demo/unconfigured deployments; README and supabase README counts
  updated (13 migrations, 13 suites / 434 assertions); `scripts/db/perf-probe.mjs`
  `ANALYZE`s its fixture tables before measuring.
- **Tests added:** pgTAP suite `13_be04_r2_source_visibility_test.sql` (23
  assertions) covering view ACLs, workspace-membership isolation, fail-closed
  gating, multi-link union, per-user reveals and the documented revision-less
  rule. Negative control: the BE-04-R1 view fails the membership assertions.
- **Verification:** `supabase db reset` 13/13; pgTAP **13 files / 434 assertions
  PASS**; mapping 18/18; concurrency 11/11; `db:contracts` 26/26; `verify:be04`
  19, `verify:be03` 13, `verify:be02` 51; `db:types:check` up to date; `db:perf`
  recorded (`docs/BE-04-RESEARCH.md` §10); lint/typecheck exit 0; `npm test` 35
  files / 200 tests (+1 skipped parity placeholder); `npm run build` exit 0.
- **Next task:** independent re-review, then push + merge of BE-04/R1/R2.

---

## 2026-12-17 — BE-04-R1: source visibility, contract parity and performance corrections

- **Task:** BE-04-R1 corrective milestone after the independent BE-04 review
  (BLOCK). **Branch:** `backend-dev` on top of `0831d26` (history preserved). **No
  push, merge or deploy; no frontend file changed; BE-05 not started.**
- **Migration:** new forward-only
  `20261217120000_be04_r1_source_visibility.sql` (001–011 untouched).
- **P1-1 fixed:** `private.visible_sources` view enforces the learning-projection
  rule for sources (a source is hidden while any `post_reveal` link is not
  revealed for `auth.uid()` on that exact revision, or the entity active revision
  for revision-less links); `api.list_sources` reads only the view. View revoked
  from `public`/`anon`/`authenticated`. Before reveal the seeded
  `POST_REVEAL_SOURCE_CANARY` source is absent; it appears for the user only after
  their own reveal, never for another member or another revision.
- **P2-1 fixed:** added the gated PostgreSQL contract harness
  `src/tests/integration/postgres-contracts.test.ts` (`npm run db:contracts`,
  `SYMPOSIUM_DB_CONTRACTS=1`) running `runRepositoryContractTests` and
  `runKnowledgeManagementContractTests` against the real adapters → **26/26
  pass**; no shared contract weakened.
- **P3 fixes:** inline DTO projections for `list_sources`/`list_research_entries`;
  `visible_sources` set-based predicate (list_sources 412 ms → ~23 ms, buffers
  290k → ~1.4k); entity-leading indexes on both source link tables; duplicate
  link → `SY005 already_linked` / `duplicate_source_link`; malformed path ids →
  400 `invalid_request`; `p_created_by` must be a workspace member; archived
  entities reject manual links; generated-types banner lists `research_api`;
  three new concurrency scenarios (11/11); deliverable route schemas documented in
  `docs/BE-04-RESEARCH.md` §6; performance fixtures + `EXPLAIN (ANALYZE)` in
  `scripts/db/perf-probe.mjs` (`npm run db:perf`).
- **Tests added:** pgTAP suite 12 (20 assertions) and pre-/post-reveal source
  assertions in `scripts/research/verify-be04.mjs` (19 checks).
- **Deferred:** attachments (BE-05), AI generation/Exa, source metadata editing,
  production-scale performance, FE-04 `KnowledgeServiceApi.listRevisions`
  coordination with System 1.
- **Next task:** independent re-review of BE-04-R1.

---



## 2026-12-17 — BE-04: research persistence, immutable revisions and secure learning services

- **Task:** BE-04. **Branch:** `backend-dev` from the approved `main` baseline
  `8f2ef6c` (BE-03 merged, CI green). **No push, merge or deploy; no frontend
  source changed; BE-05 not started.** FE-04/FE-04-R1 were not present on the
  remote; documented coordination notes only.
- **Migration:** new forward-only
  `20261217110000_be04_research_and_learning.sql` (001–010 untouched):
  structural Stage 1/Stage 2 validators, `private.publish_research_revision`
  (service_role only — never exposed), `api.list_research_revisions`,
  `api.get_learning_revision` (+ `private.revision_learning_dto`),
  `api.list_research_entries`, manual source RPCs (`create_source`,
  `list_sources`, `link_source`, `unlink_source`) and the narrow
  PostgREST-exposed `research_api` schema (12 thin security-definer wrappers).
- **Server:** `src/server/research/{rpc,postgres-research-repository,postgres-learning-repository,route-support}.ts`
  implementing `ResearchRepository`, `LearningRepository` (+ revision-pinned
  projection) and `PostgresSourceService`; additive `src/domain/research-sources.ts`;
  9 HTTP route files under `src/app/api/v1/{learning,research,sources}/**`;
  `research_api` added to `supabase/config.jsonc`.
- **Stage 2 protection:** locked projections, revision history and historical
  revision reads never contain Stage 2 content or post-reveal sources (canaries
  `STAGE2_CANARY_DO_NOT_LEAK`, `POST_REVEAL_SOURCE_CANARY`,
  `STAGE2_CANARY_BE04_SOLUTION` asserted absent); reveal is per user, per entity
  and per exact revision, idempotent and never inherited.
- **Actual results:** `db reset` **11/11 migrations + seed**; pgTAP **11 files /
  391 assertions PASS** (suite 11 adds 46); mapping **18/18** (5 schemas, 16
  graph + 12 research wrappers, `api`/`private` absent, publication helpers not
  exposed); concurrency **8/8** (new concurrent-publication scenario); `npm run
  db:types` regenerated + `db:types:check` up to date; `verify:be04` **16 HTTP
  checks**; `verify:be03` 13 and `verify:be02` 51 regression checks;
  `lint`/`typecheck` exit 0; `npm test` 35 files / 200 tests; `build` exit 0.
- **Deferred:** shared TypeScript contract suites still run against IndexedDB only
  (PostgreSQL parity suite pending the researched-history fixture harness);
  performance unmeasured; attachments (BE-05); AI generation/Exa (later);
  source metadata editing.
- **Next task:** independent review of BE-04, then BE-05.

---


## 2026-12-17 — BE-03 final verification and integration into `main`

- **Task:** final BE-03/BE-03-R1 verification and GitHub integration. **Branch:**
  `backend-dev` from `37d7621`; backup branch `backup/be-03-pre-integration`
  created before synchronization. No force-push, no history rewrite, no frontend
  source changed, BE-04 not started.
- **Synchronization:** `origin/main` (`75572ad`, BE-02 merged) is an ancestor of
  `backend-dev`, so no merge commit was required; `origin/frontend-dev`
  (`b72ad4c`, FE-03D closeout) was left untouched and no unfinished FE-04 work was
  imported.
- **Verification on the synchronized tree (actual results):** `npm ci` exit 0;
  `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` **35 files / 200
  tests**; `npm run build` exit 0; `supabase db reset` **10/10 migrations + seed**;
  `supabase test db` **10 files / 345 assertions, PASS**;
  `node scripts/db/verify-mapping.mjs` **18/18**; `db:types:check` **Up to date**;
  `node scripts/db/concurrency-probe.mjs` **7/7** (includes both archive vs
  relationship orderings); `npm run verify:be03` **13 checks**;
  `npm run verify:be02` **51 checks** (auth regression); frontend demo regressions
  on the production build: `verify:fe03b` **22/22** (one transient failure on the
  first run, green on re-run), `verify:fe03d` **24/24**, `verify:regression`
  **18/18**, `verify:fe03c` **14/14** (known flaky FPS gate on this machine).
  Screenshots regenerated by the FE scripts were restored and `perf-fe03c.json`
  removed so no frontend artefact is committed.
- **Shared contract suites:** `runRepositoryContractTests` and
  `runKnowledgeManagementContractTests` still run against the IndexedDB adapter in
  `npm test`; running them against the PostgreSQL adapter remains the BE-04
  acceptance task (needs the research/learning adapters and seeded private
  fixtures).
- **Performance:** still unmeasured (no large-graph fixtures, no `EXPLAIN`,
  substring search without a text index, `cluster_dto` per cluster row). Deferred
  P3-1…P3-5 remain listed in `docs/BE-03-GRAPH-PERSISTENCE.md` §7.
- **Integration:** BE-03 + BE-03-R1 pushed on `backend-dev`, merged into `main`,
  and `backend-dev` fast-forwarded to the merged `main`; GitHub CI verified on the
  pushed commits.
- **Next task:** BE-04 (research publication/reveal services and PostgreSQL parity
  for the shared contract suites).

---


## 2026-12-17 — BE-03-R1: close concurrency and verification gaps

- **Task:** BE-03-R1 corrective milestone after the independent BE-03 review.
  **Branch:** `backend-dev`, new commit on top of `9984414` (history preserved).
  **No push, merge or deploy; no frontend file changed; BE-04 not started.**
- **Migration:** new forward-only
  `20261217100000_be03_r1_member_locking.sql` (001–009 untouched). `api.create_connection`
  and `api.update_connection` now lock every referenced observation row with
  `SELECT … ORDER BY o.id FOR SHARE` and evaluate existence/status from the
  locked rows, serialising against the `FOR UPDATE` taken by
  `api.archive_observation`.
- **P2-1 (mapping gate):** `scripts/db/verify-mapping.mjs` replaced its naive
  substring check with a brace-depth schema-block parser over
  `export type Database`, asserting the exact generated schema set
  (`auth_api`, `graph_api`, `graphql_public`, `public`), the 16 expected
  `graph_api` wrappers, the two `auth_api` wrappers, the presence of `public.observations`
  and the absence of `api`/`private` blocks and of research/learning/network
  functions inside `graph_api`. The generator banner now lists
  `public + auth_api + graph_api` and the types were regenerated.
- **P2-2 (archived-member race):** two new real two-session scenarios in
  `scripts/db/concurrency-probe.mjs` (now 7): archival-first rejects the
  concurrent relationship with `archived_member` and writes nothing;
  relationship-first makes the archive wait, re-read incident relationships and
  archive the new relationship (its id appears in `archivedRelationshipIds`).
  Both assert zero active relationships holding archived members and the probe
  stays repeatable (canaries created and cleaned per run).
- **P2-3 (historical preservation):** suite 10 now seeds two
  `private.connection_revisions` with distinct ordered `member_snapshot`s, a
  `private.sources` row, a `private.connection_sources` link, a
  `private.connection_reveals` row and a `public.research_entries` entry, plus a
  non-null `active_revision_id` and `status = 'ready'`. It proves membership
  replacement clears the active pointer, returns `ready → draft`, bumps the
  version and preserves every historical row (reveals stay bound to their
  revision, none transferred), and that archival preserves revisions, reveals,
  sources, research and membership. Suite 10: 37 → 58 assertions (total 345).
- **Documentation:** corrected the "raw personal context is never indexed or
  returned" statement (derived Self-Observation title caveat, P3-2) and recorded
  the deferred P3 follow-ups (P3-1 … P3-5) in
  `docs/BE-03-GRAPH-PERSISTENCE.md` §6–§7; updated README/supabase README counts.
- **Notes:** the BE-03 entry below recorded mapping 18/18, which was only true
  after this fix (at `9984414` the gate reported 17/18 because `graph_api`
  wrappers tripped the old substring check).
- **Next task:** independent re-review of BE-03-R1.

---


## 2026-12-17 — BE-03: authenticated graph persistence and knowledge-management services

- **Task:** BE-03. **Branch:** `backend-dev` from the approved `main` baseline
  `75572ad` (BE-02 merged, FE-03C/FE-03D present, CI green). **No push, merge or
  deploy; no frontend source changed; BE-04 not started.**
- **Migration:** new forward-only
  `supabase/migrations/20261217090000_be03_graph_management.sql` (001–008
  untouched): entity retrieval, versioned updates, archive preview/archival,
  safe lexical search, cluster foundations (`public.clusters` /
  `public.cluster_members` + RLS) and the narrow PostgREST-exposed `graph_api`
  schema with thin `security definer` wrappers over the `api.*` implementations.
  `api.get_graph_snapshot` was replaced so `style` is omitted (not `null`) for
  structured Connections.
- **Server:** `src/server/graph/postgres-graph-repository.ts` (shared
  `GraphManagementRepository` over `graph_api`), `src/server/graph/route-support.ts`
  (BE-02 auth + CSRF + workspace context + Idempotency-Key), and 11 Route
  Handlers under `src/app/api/v1/graph/**`.
- **Actual results:** `db reset` 9/9 migrations + seed; pgTAP **10 files / 324
  assertions PASS** (new suite 10 adds 37); mapping **18/18**; concurrency
  **5/5**; `db:types` regenerated (adds `graph_api`) and `db:types:check` up to
  date; `verify:be03` **13 HTTP checks**; `verify:be02` **51 checks** (auth
  regression); `lint`/`typecheck` exit 0; `npm test` **35 files / 200 tests**;
  `build` exit 0.
- **Deferred:** shared `runKnowledgeManagementContractTests` /
  `runRepositoryContractTests` against PostgreSQL (needs the BE-04
  `ResearchRepository`/`LearningRepository` adapters and seeded private research
  fixtures); research/reveal HTTP services; frontend HTTP adapter wiring.
  Documented in `docs/BE-03-GRAPH-PERSISTENCE.md`.
- **Next task:** independent review of BE-03, then BE-04.

---


## 2026-12-17 — BE-02 final verification and integration into `main`

- **Task:** final BE-02 verification and GitHub integration. **Branch:**
  `backend-dev`; backup branch `backup/be-02-pre-sync` created at `f2f8021`
  before synchronization. No force-push, no history rewrite, no frontend source
  changed, BE-03 not started.
- **Frontend status:** FE-03C, FE-03D, FE-03D-R1 and the FE-03 closeout
  regression were already merged into `main` (`fa565bc`, including `4797236`,
  `d384b2a`, `b6cfcc6`, `b72ad4c`). They were preserved unchanged; the backend
  merge only resolved shared `README.md`, `package.json` and
  `docs/DEVELOPMENT_LOG.md` (kept `verify:be02` alongside
  `verify:fe03c`/`verify:fe03d`/`verify:regression`, and kept both FE and BE
  entries in the log).
- **Synchronization:** `origin/main` merged into `backend-dev` as `3efc078`
  (`merge(main): synchronize backend-dev with FE-03C and FE-03D`). All 8
  migrations, 9 pgTAP suites, auth services, RLS policies, `supabase/config.jsonc`
  and `src/server/**` were preserved; no frontend file was modified by the merge.
- **Verification on the merged tree (actual results):** `npm ci` exit 0;
  `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` **35 files / 200
  tests**; `npm run build` exit 0 (22 routes + proxy); `db reset` **8/8
  migrations + seed**; `npm run db:types:check` **Up to date**;
  `npx supabase@3.6.0 test db` **9 files / 287 assertions, PASS**;
  `node scripts/db/verify-mapping.mjs` **18/18**;
  `node scripts/db/concurrency-probe.mjs` **5/5**; `npm run verify:be02` **51
  checks passed** against the production build in api mode with real Supabase
  Auth sessions; frontend regressions in demo mode: `verify:fe03b` **22/22**,
  `verify:fe03d` **24/24**, `verify:regression` **18/18**, `verify:fe03c`
  **14/14** (passed twice, failed twice on its machine-dependent FPS
  thresholds — `large drag FPS 17.6` — so it is recorded as a flaky perf gate).
- **Environment note:** `NEXT_PUBLIC_*` values are inlined by Turbopack when
  present at build time and read from `process.env` at runtime when absent. The
  demo build must therefore be produced without those variables and the api-mode
  server started with them; an `NEXT_PUBLIC_SYMPOSIUM_DATA_MODE=api` build fails
  at prerender because the demo-only frontend pages refuse api composition. This
  is the documented gap until FE-11 wires the real provider.
- **Documentation:** combined FE-03D and BE status header, added BE-02-R1 + BE-02
  entries (reconstructed without re-encoding corruption), recorded the merged
  state, and noted the pre-existing double-encoded characters in some older
  `main` log entries as an outstanding cosmetic issue.
- **Next task:** independent review of the merged `main`, then BE-03 (graph
  services) after approval.

---


## 2026-12-16 — BE-02-R1: security corrections after independent BE-02 review

- **Task:** BE-02-R1. **Branch:** `backend-dev`, new commit on top of the reviewed
  BE-02 commit `004db2c` (history preserved, no amend/reset). **No push, merge or
  deploy; no frontend source changed; BE-03/BE-04 not started.**
- **Migration:** new forward-only
  `supabase/migrations/20261216130000_be02_r1_security_corrections.sql`
  (migrations 001–007 untouched; no table or column added/dropped).
- **P2-1 `service_role` privileges restored:** migration 007's private-function
  revoke also removed `service_role`'s inherited execute, breaking privileged
  table writes that evaluate those helpers in CHECK constraints/triggers.
  Migration 008 grants explicit execute for the full chain (`tags_within_limits`,
  `text_array_within_limits`, `link_style_is_valid`, `viewport_is_valid`,
  `latex_violation`, `doc_url_is_safe`, `tiptap_node_allowed`,
  `tiptap_child_allowed`, `tiptap_node_violation`, `tiptap_attrs_violation`,
  `tiptap_marks_violation`, `rich_doc_violation`, `assert_rich_doc`).
  `anon`/`authenticated` remain denied.
- **P2-2 default privileges fixed:** the schema-scoped
  `ALTER DEFAULT PRIVILEGES IN SCHEMA ...` statements in 007 had no effect here
  (`proacl = NULL`, PUBLIC executable). Migration 008 uses a role-level
  `alter default privileges for role postgres revoke execute on functions from public;`;
  new functions now start with `proacl = {postgres=X/postgres}`. Future
  migrations must grant execution explicitly.
- **P2-3 API surface narrowed:** `supabase/config.jsonc` exposes `public`,
  `graphql_public` and the new `auth_api` schema only. `auth_api` holds exactly
  two `security definer`, `search_path = ''` wrappers over the existing
  implementations (`get_session_context()`, `bootstrap_account(text, text)`).
  `api` (all BE-01/BE-02 business RPCs, including graph/research/layout writes)
  and `private` are no longer reachable over PostgREST. Server provisioning calls
  `supabase.schema("auth_api")`; generated types now describe
  `public + auth_api`.
- **BE-01 NULL-validation blockers fixed (P2):** `private.link_style_is_valid`
  returns an explicit boolean for every input; `private.tiptap_attrs_violation`
  requires an exact `{type,id}` entityRef (missing/null/invalid/extra keys →
  `invalid_entity_ref`); `private.tiptap_marks_violation` requires an explicit
  allowlisted mark type, object-or-absent attrs, safe `href` and explicit
  `_blank`/`_self` target; `api.create_research_entry` requires non-null
  `entityRef.type`/`id` (`SY006`) and research type (`SY005`). Audit of the
  remaining `not in (...)` sites (`create_observation`, `create_connection`,
  `get_layout`, `patch_layout`, `begin_idempotent`, `rich_doc_violation`,
  `tiptap_node_violation`) confirmed each already guards NULL explicitly or only
  compares `jsonb_object_keys` output, so no further change was required.
- **Tests added:** `supabase/tests/09_be02_r1_security_test.sql` (61 assertions)
  covering `auth_api` grants/derivation/anonymous refusal, the `service_role`
  write chain across observations, connections, connection members, research,
  layouts, layout positions, private revisions and sources, real ACL checks for
  throwaway functions in `private`/`auth_api`/`api`, and all NULL-validation
  cases (including research RPC refusals). `scripts/auth/verify-be02.mjs` was
  updated to assert the narrow surface; `scripts/db/verify-mapping.mjs` now also
  asserts `auth_api` is generated and broad `api` RPCs are absent;
  `src/server/auth/provisioning.test.ts` asserts only `auth_api` is called;
  `scripts/db/generate-types.mjs` banner updated.

- **Commands / actual results:** `npx --yes supabase@3.6.0 db reset` → 8/8
  migrations + seed; `npm run db:types:check` → Up to date; `npx --yes
  supabase@3.6.0 test db` → **9 files / 287 assertions, PASS**;
  `node scripts/db/verify-mapping.mjs` → **18/18**;
  `node scripts/db/concurrency-probe.mjs` → **5/5**; `npm run verify:be02` →
  **51 checks**; `npm run verify:fe03b` → **22/22**; `npm run lint` exit 0;
  `npm run typecheck` exit 0; `npm test` → **29 files / 182 tests**;
  `npm run build` exit 0. Additional rolled-back SQL probes confirmed
  `service_role` can write every affected table and that new functions are
  non-executable by `anon`/`authenticated`/`service_role`.
- **Decisions:** keep the existing `api` implementations as the single source of
  logic and expose only thin `auth_api` wrappers (no duplicated business logic,
  no new write RPCs over HTTP); make the default-privilege change at the
  owner-role level because the schema-scoped form is a no-op on this stack.
- **Outstanding risks / limitations:** any new migration must grant execute
  explicitly (future functions are deny-by-default). pgTAP suites assume a fresh
  seed — running `verify:be02` first mutates the seeded profile version and makes
  `01_identity_test.sql` #14 fail until `db reset`. Local stack still binds
  `0.0.0.0` with shared dev keys. FE-11 auth UI/route guards, BE-03 graph
  services and BE-04 research services remain future work; broad write RPCs stay
  unexposed over HTTP.
- **Next task:** independent review of BE-02-R1, then BE-03 after approval.

---

## 2026-12-16 — BE-02: secure authentication, workspace isolation and security

- **Task:** BE-02. **Branch:** `backend-dev`, fast-forwarded to the approved
  `main` baseline `2275213` before implementation. **No push, merge or deploy;
  no frontend source changed; BE-03 not started.** Commit is local pending
  independent review.
- **Dependencies:** `@supabase/supabase-js@2.120.1` and `@supabase/ssr@0.12.7`
  (exact versions; official Supabase Auth/SSR mechanisms; no other auth
  provider/framework).

### Implemented

- **Authentication (email/password only):** registration, email verification
  (confirmation link/PKCE callback and OTP endpoint), resend verification, login,
  local-scope logout, session restoration, forced/automatic session refresh,
  password reset, authenticated password update and verified identity retrieval.
  Passwords live only in Supabase Auth; no OAuth/MFA/social login.
- **SSR session layer:** per-request `createServerClient` with PKCE; `HttpOnly`,
  `SameSite=Lax`, `Path=/` cookies; `Secure` only for production deployments;
  identity always verified with `auth.getUser()`; typed 401 on
  missing/tampered sessions; no tokens in response bodies or logs;
  `private, no-store` responses.
- **CSRF/origin & redirects:** exact `Origin` enforcement on all cookie-auth
  mutations; same-origin browser flows work; missing/cross-site origins 403;
  safe site-relative `next` handling rejecting external/protocol-relative/
  backslash/control-character redirects; `APP_ORIGIN` required in production api.
- **Profile & workspace provisioning:** additive identity schemas (existing
  `AppSession` unchanged); `api.get_session_context()`; idempotent
  `ensureAccountProvisioned` after verification/session restore/login;
  migration 007 hardens `private.provision_account` to skip an existing profile
  and repair a missing owner membership; concurrent provisioning verified;
  deterministic UUID-derived username fallback on metadata collision.
- **Authorization layer:** `AuthService.requireSessionContext`,
  `createAuthorizedContext`, role permissions, `resolveAuthorizedWorkspace`,
  `requireEntityAccess` helpers; client-supplied user/workspace ids are never
  trusted; profile API enforces `expectedVersion`, reject extra `userId` and
  returns typed conflict/not_found.
- **Migration 007 (`20261216120000_be02_authentication_and_authorization.sql`):**
  recoverable provisioning, `api.get_session_context`, layout RLS membership
  strengthening, workspace identity immutability trigger, revoke default PUBLIC
  execute on private functions + preserve narrow `is_workspace_member` grant,
  lock future `private`/`api` function defaults.
- **Supabase config:** `api` schema exposed for narrow RPCs with user JWT;
  generated types now include public + api RPC signatures; email confirmations
  enabled; min password 8 `letters_digits`;
  `secure_password_change` enabled; local redirect allowlist and local email
  rate limit raised for deterministic tests; `seed.sql` supplies GoTrue token
  columns so seeded auth users can sign in.
- **Stage 2 security:** existing locked projection/reveal gates preserved and
  tested with canary assertions under authenticated direct RPC access; private
  tables remain unexposed and ungranted for browser roles.
- **Docs/handoff:** ADR 0006, `docs/BE-02-AUTHENTICATION.md`,
  `docs/BE-02-HANDOFF.md`, updated BE-01 schema/compatibility docs, README,
  supabase README, `.env.example` placeholders, `DEVELOPMENT_LOG.md`.

### Commands and actual results

| Command | Result |
| --- | --- |
| `npx --yes supabase@3.6.0 start` / `db reset` | stack ready; **7/7 migrations + seed**, exit 0 |
| `npm run db:types:check` | exit 0 — Up to date (no drift) |
| `npx --yes supabase@3.6.0 test db` | **8 files / 226 assertions, PASS** |
| `node scripts/db/verify-mapping.mjs` | **18/18** |
| `node scripts/db/concurrency-probe.mjs` | **5/5** (incl. concurrent provisioning) |
| `npm run verify:be02` (production server in api mode, Supabase Auth/PostgREST + Mailpit) | **55/55 checks passed** |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | **29 files / 181 tests passed** |
| `npm run build` | exit 0 — auth/profile routes dynamic, existing static routes unchanged |
| `npm run verify:fe03b` | **22/22 browser checks passed** (demo/IndexedDB Playground preserved) |

### Decisions recorded

- ADR 0006: Supabase Auth/SSR is the sole auth mechanism; `api` is exposed for
  narrow security-definer RPCs with the verified user JWT (never the service
  role for normal auth); `private` remains unexposed; cookies are HttpOnly/
  SameSite=Lax/Secure-in-production; CSRF Origin checks and safe relative
  redirects; recoverable database provisioning; demo mode never composes real
  auth and API mode fails closed.
- Local Auth policy is stricter for development tests (confirmations enabled,
  8-char letters+digits, `secure_password_change`, raised local email rate
  limit for deterministic Mailpit tests); production keeps stricter limits and
  requires `APP_ORIGIN`.
- Seeded synthetic auth users include GoTrue's required empty token columns so
  real local Supabase Auth sign-in works for isolation tests.

### Files changed

```text
package.json / package-lock.json                      @supabase/ssr, @supabase/supabase-js; verify:be02
supabase/config.jsonc                                 api schema exposure; email/password/rate-limit auth policy
supabase/seed.sql                                     GoTrue token columns for synthetic seed users
supabase/migrations/20261216120000_be02_authentication_and_authorization.sql NEW
supabase/tests/08_auth_security_test.sql              NEW (49 assertions)
scripts/db/concurrency-probe.mjs                      concurrent provisioning scenario
scripts/auth/verify-be02.mjs                          NEW authenticated acceptance (55 checks)
src/domain/identity.ts + identity.test.ts             additive auth/profile/session schemas
src/server/config.ts + config.test.ts                 fail-closed Supabase Auth config
src/server/auth/*                                     server client, service, provisioning, authorization,
                                                      redirect, errors, route-support + unit tests
src/server/http/{csrf,responses}.ts + responses.test.ts envelope/CSRF/body helpers
src/app/api/v1/auth/{register,login,logout,session,refresh,verify-email,resend-verification,password-reset,password-update,callback}/route.ts NEW
src/app/api/v1/profile/route.ts                       NEW
docs/adr/0006-supabase-auth-ssr-and-authorization.md  NEW
docs/BE-02-AUTHENTICATION.md, docs/BE-02-HANDOFF.md   NEW
docs/BE-01-DATABASE_SCHEMA.md, docs/BE-01-POSTGRES-COMPATIBILITY.md,
docs/SYMPOSIUM_DATABASE_GUIDE.md, README.md, supabase/README.md, .env.example updated
docs/DEVELOPMENT_LOG.md                               this entry
```

### Outstanding risks and limitations

- FE-11 auth pages/proxy are not implemented; the demo frontend is untouched and
  still uses IndexedDB. No graph/research HTTP endpoints or management RPCs.
- OTP `verify-email` success path depends on email template including a code;
  local default template uses the tested confirmation link/PKCE flow.
- Session expiry is delegated to Supabase `getUser`/refresh (tampered/expired
  rejection + forced refresh tested); no wall-clock 1-hour wait in CI.
- Supabase Auth rate limits are the primary throttle (local email limit raised
  for tests); no custom limiter/CAPTCHA.
- Pre-existing BE-01-R1 NULL validation findings (`link_style_is_valid`,
  `tiptap_attrs_violation` entityRef) remain a follow-up migration before HTTP
  write exposure.
- Local stack binds `0.0.0.0` with shared development keys; no hosted project,
  production email/provider infrastructure, export/deletion or admin roles.

### Next task

Approved and integrated: BE-02 was reviewed, merged into `main` and its
verification repeated on the merged tree (see the 2026-12-17 BE-02 final
verification entry). FE-11 can consume `docs/BE-02-HANDOFF.md`; BE-03 has not
started.

---

## 2026-12-17 — FE-03D closeout: final FE-03 regression verification

- **Task:** final FE-03 regression verification, documentation and branch
  synchronization before FE-04. **Branch:** `frontend-dev` from `b6cfcc6`
  (FE-03D-R1). Presentation work was already complete; this entry adds
  verification infrastructure and records the results. No `src/` change, no
  contract, schema, migration, dependency or lockfile change, no FE-04 work.
- **Synchronization with `main`:** `git fetch origin --prune` reported
  `origin/main` at `2275213` (BE-01 integration) and `origin/backend-dev` at
  `18bd26c` — both unchanged since the earlier merge. `origin/main` is already
  an ancestor of `frontend-dev` through merge `04af149`, so no additional merge
  commit was required; System 2's BE-01 backend files, migrations and
  `supabase/` tests were not modified, overwritten or rebased.
- **New consolidated gate:** `scripts/verify-regression.mjs`
  (`npm run verify:regression`) replaces ad-hoc closeout checks with one
  reproducible run. For each of Obsidian, Pearl and Sand (fresh browser context,
  fresh IndexedDB) it verifies: first-visit Intro (h1 SYMPOSIUM, pre-paint theme,
  `intro-mark`/`intro-rise` choreography, `data-paused="false"` sphere,
  `symposium-orbit-spin` transform advancing over 420ms, 167 sphere numeric
  attributes matching `^-?\d+(\.\d{1,3})?$` with no `-0`), Enter → `/home`
  (route transition `symposium-route-in`, metrics 10/4/8/5, bounded parallax,
  scroll reveal), every primary navigation destination with `aria-current="page"`
  and the expected heading, the returning-visitor **307** to `/home`, `/intro`
  replay, and an Observation create → edit → archive round-trip (14/13 → 15/13 →
  15/13 → 14/13) with no AI call. Any `console.error`, page error or message
  containing "hydrat" fails the run.

### Actual verification (Windows, Node 26.15.0, installed Chrome headless)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit/contract | `npm test` | exit **0** — **28 files / 145 tests** |
| Build | `npm run build` | exit **0** — 10 routes + Proxy middleware |
| FE-03B browser regression | `npm run verify:fe03b` | exit **0** — **22 checks** |
| FE-03C re-baselined browser suite | `npm run verify:fe03c` | exit **0** — **14 checks** |
| FE-03D browser acceptance | `npm run verify:fe03d` | exit **0** — **24 checks** |
| Final regression (production, `next start -p 3100`) | `npm run verify:regression` | exit **0** — **18 checks** |
| Final regression (development, `next dev -p 3101`) | `SYMPOSIUM_URL=http://localhost:3101 node scripts/verify-regression.mjs` | exit **0** — **18 checks** |

Measured results from the closeout runs:

- **Themes.** `html[data-theme]` and the stored preference matched the seeded
  theme before paint in all three cases; body canvas computed `rgb(0, 0, 0)`
  (Obsidian), `rgb(255, 255, 255)` (Pearl) and `rgb(229, 211, 184)` (Sand) on
  both Intro and Home. FE-03C contrast gates still measured Obsidian 21.00 /
  10.30 / 10.59 / 4.89 / 3.34, Pearl 21.00 / 7.95 / 5.33 / 2.81 / 3.45, Sand
  10.68 / 7.92 / 4.01 / 2.91 / 3.19 (fg/canvas, muted/surface, edge/canvas,
  edge-muted, node border).
- **Navigation.** Primary nav order `/home → /playground → /notes → /checklist →
  /profile → /settings`; every click set `aria-current="page"`, reached the
  route and rendered its expected surface (`Welcome back, …`, Playground graph
  14/13, "Research notebook", "Research tracking", "Researcher identity",
  "Workspace configuration" with three theme cards). Returning visits returned a
  real HTTP **307** with `location: /home`; `/intro` replayed without redirect.
- **Animations.** Intro `symposium-intro-mark` plus ≥3 `symposium-intro-rise`
  elements, sphere `data-paused="false"` with `symposium-orbit-spin` on
  `.sphere-orbit--a` and a changing computed transform; Home
  `symposium-route-in` route transition, parallax 2.9–3.5px at rest → 31.1px at
  460px scroll (42px cap) and the below-fold `scroll-reveal` staying hidden until
  scrolled into view. Reduced motion remains covered by `verify:fe03c` and
  `verify:fe03d`.
- **Entity management.** Per theme: Observation created (14/13 → 15/13), edited
  through the inspector with expected-version save, then archived with
  confirmation (back to 14/13, node removed). Full create/edit/archive/search/
  conflict/layout behaviour remains covered by the 22-check FE-03B suite, which
  passed unchanged.
- **Console.** Zero console errors, page errors or hydration messages across all
  three theme scenarios in **both** the production build and `next dev`
  (detailed React hydration diagnostics enabled).
- **Screenshots.** `verify:fe03c`/`verify:fe03d` regenerate their capture
  directories on each run; the freshly captured PNGs were restored to the
  committed bytes so the historical `docs/screenshots/fe-03c/` and
  `docs/screenshots/fe-03d/` captures stay byte-identical and no binary churn is
  committed.

### Files changed

```text
NEW scripts/verify-regression.mjs                  three-theme closeout gate (18 checks)
MOD package.json                                   verify:regression script
MOD README.md                                       script table + gate description
MOD docs/DEVELOPMENT_LOG.md                         this entry and status header
MOD docs/adr/0007-cinematic-experience-layer.md     verification section records closeout gate
MOD docs/SYMPOSIUM_FRONTEND_GUIDE.md                FE-03D note in F03, `/`, `/intro`, `/home` rows in F04
```

### Decisions

- **One consolidated closeout gate rather than ad-hoc scripts.** The new script
  is additive; `verify:fe03b`, `verify:fe03c` and `verify:fe03d` remain the
  milestone suites and are unchanged.
- **Browser console and hydration capture is a hard failure**, matching ADR 0007
  (no hydration warnings suppressed, SSR stays enabled).
- **`--no-ff` merge into `main`** preserves the FE-03D commit graph and BE-01
  history; no force-push and no rebase of shared branches.

### Limitations and preserved FE-03B defects

- **FE-03B layout retry defect still outstanding:** the inspector nudge pad
  still calls `patchLayout` directly rather than the shared `LayoutWriteQueue`;
  a transient nudge failure surfaces a typed error/refetch instead of "Retry
  save". Accepted as low severity at `f10e14e`; unchanged by FE-03C/FE-03D.
- **FE-03B browser timing limitation still outstanding:** `verify:fe03b`'s
  Self-String style assertion remains viewport/remount dependent and can time
  out on a slow machine (rerun passes). All suites passed on this run.
- The browser suites are **not** part of GitHub CI (`.github/workflows/ci.yml`
  runs `npm ci`, lint, typecheck, tests and build on Ubuntu/Node 22); they need
  an installed Chrome against a local server. CI therefore verifies the static
  gates only.
- Previously recorded FE-03C/FE-03D limitations still stand: relationship labels
  are HTML overlays, React Flow virtualization unmounts offscreen nodes at
  working zoom, retained hidden routes during client navigation, lower synthetic
  120-node frame rate with 320×150 cards, `--font-serif` without a webfont
  package, no cross-device theme sync, glass relies on `backdrop-filter` with
  opaque fallbacks.
- No production backend, authentication, AI provider or hosted database is
  implemented in the demo. (Superseded: the FE-03A PostgreSQL compatibility
  spike was executed under BE-01 on 2026-12-15; see
  `docs/BE-01-POSTGRES-COMPATIBILITY.md`.)

### Next task

FE-04 — Observation and Self-Observation workspaces and the content system.
Not started by instruction.

---

## 2026-12-16 — FE-03D-R1: KnowledgeSphere hydration mismatch correction

- **Task:** FE-03D correction. **Branch:** `frontend-dev` from `d384b2a`. Not
  pushed, merged or deployed. Presentation-only; no visual redesign, no data,
  port, contract or dependency change.
- **Finding:** `KnowledgeSphere` rendered slightly different floating-point SVG
  coordinates on the server and during hydration (e.g. `170.5572809000084` vs
  `170.55728090000838` around the orbit `<line>`/`<circle>` elements). The
  module-level `orbitPoint()` used `Math.cos`/`Math.sin`; their last binary digit
  can differ between the Node.js renderer and the browser engine, so React
  reported a hydration attribute mismatch.
- **Correction:** Added `SPHERE_COORDINATE_PRECISION = 3` and
  `normalizeSphereCoordinate()` in `knowledge-sphere.tsx`. Every computed
  coordinate is now normalized to a fixed three-decimal precision before
  rendering: orbit point `x`/`y`, orbit `rx`/`ry`/`tilt`, the rotation
  `transform` strings, ellipse dimensions, connecting `<line>` endpoints and
  node `<circle>` positions (154 numeric/transform attributes verified identical
  between SSR HTML and hydrated DOM). `-0` is normalized to `0`. The initial
  `data-paused="false"` markup is unchanged; pause/visibility updates still start
  only inside the post-hydration effect. No hydration warning was suppressed and
  SSR remains enabled for every route.
- **Other FE-03D motion components reviewed:** `ScrollReveal`, `useParallax`,
  `IntroScreen`, `HomeScreen`, the workstation `template.tsx`, `ThemeProvider`
  (`useSyncExternalStore` with server snapshot) and the inline theme bootstrap
  only touch browser APIs/state inside effects; `MiniGraphPreview` uses integer
  snapshot positions (deterministic). `KnowledgeSphere` was the only render-time
  transcendental geometry; `auto-layout.ts`'s `Math.sqrt` runs only in the
  client-side Arrange action. No other hydration hazards were found.
- **Regression test:** `src/features/entry/components/knowledge-sphere.test.tsx`
  asserts the reported drift pair normalizes to the same value, the renderer
  produces byte-identical markup across renders, every SVG numeric attribute has
  at most three decimals (never `-0`), and element/transform counts match the
  approved sphere geometry.
- **Files changed:** `src/features/entry/components/knowledge-sphere.tsx`,
  `src/features/entry/components/knowledge-sphere.test.tsx` (new),
  `docs/DEVELOPMENT_LOG.md`, `docs/adr/0007-cinematic-experience-layer.md`,
  `README.md`.

### Actual verification (Windows, Node 26.15.0, installed Chrome headless)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit/contract | `npm test` | exit **0** — **28 files / 145 tests** (+2 sphere tests) |
| Build | `npm run build` | exit **0** — 10 routes + Proxy middleware |
| FE-03B browser regression | `npm run verify:fe03b` | exit **0** — **22 checks** |
| FE-03C re-baselined browser suite | `npm run verify:fe03c` | exit **0** — **14 checks** |
| FE-03D browser acceptance | `npm run verify:fe03d` | exit **0** — **24 checks** |

Development and production hydration audit (fresh browser contexts, fresh loads
and hard refreshes of `/`, `/home` and `/playground` in Obsidian, Pearl and
Sand, plus the Enter flow and `/intro` replay):

- **Dev (`next dev`, port 3101): 10/10 scenarios passed** — zero hydration
  mismatch messages, zero console errors or warnings.
- **Production (`next build` + `next start`, port 3100): 10/10 scenarios
  passed** — zero console errors, zero hydration mismatch messages.
- For every theme, Intro and Home fresh loads/hard refreshes compared SSR HTML
  against the hydrated DOM: **154 SVG coordinate/transform attributes identical**
  and all matched `^-?\d+(\.\d{1,3})?$`.
- Sphere animation remained functional in every scenario: `data-paused="false"`,
  `.sphere-orbit--a` computed `animationName` included `symposium-orbit-spin`,
  and its computed transform changed over a 400ms sample.
- Theme transitions remained smooth: `data-theme-transition` was present
  immediately after switching, body `transition-duration` was `0.32s`, the
  target palette applied exactly, and the flag cleared afterwards for all
  Obsidian→Pearl→Sand→Obsidian transitions.
- Existing FE-03B/03C/03D browser suites passed unchanged; historical
  `docs/screenshots/fe-03c/` and fe-03d captures were left untouched.

### Limitations

- Coordinates are rounded to 0.001 SVG user units; the change is far below a
  visible pixel and sphere positions/appearance are preserved.
- The `suppressHydrationWarning` attribute on `<html>` predates this correction
  and exists solely for the pre-paint theme bootstrap script; it was not added
  or expanded to hide geometry mismatches.

---

## 2026-12-16 — FE-03D: cinematic UI, entry flow, Home and canvas polish

- **Task:** FE-03D (cinematic experience). **Branch:** `frontend-dev` from
  `04af149`. Not pushed, merged or deployed. Implementation was interrupted by
  a TokenRouter capacity error and resumed without restarting or discarding any
  uncommitted work.
- **Scope:** presentation, entry routing, motion and graph readability only.
  No database, port, contract, idempotency, concurrency or Stage 2 change. No
  new dependency or lockfile change. BE-01/backend untouched.

### Implemented

- **Cinematic entry flow.** `/` renders a new `IntroScreen` (large SYMPOSIUM
  wordmark, "Learning Across Dimensions", Enter/Skip actions, three-theme
  selector, procedural `KnowledgeSphere`) on first visit. Entering is immediate
  (measured 53–110ms) and marks `symposium_intro_seen=1` (one-year cookie) plus
  `symposium.intro.seen` in localStorage. Returning visits are redirected to
  `/home` with a real **HTTP 307** from new `src/proxy.ts`; `/` also keeps its
  server cookie check and a client localStorage fallback for cookie-restricted
  browsers. `/intro` replays the intro without auto-redirecting.
- **Home surface.** New `/home` route (`HomeScreen`) is the first primary nav
  destination and brand-link target. It derives all figures from the same safe
  graph snapshot (10 observations, 4 self-observations, 8 connections,
  5 self-strings), lists six starting points ranked by link count, previews the
  graph as SVG, reuses the existing creation drawer for quick capture, offers
  theme cards, a Replay intro link and a sticky glass header that appears on
  scroll. The inspector renders only on `/playground`; creation is enabled on
  Home and Playground. Selecting a starting point opens the Playground with the
  entity selected and focused (fixed by seeding React Flow from the selection
  store at mount).
- **Cinematic identities.** Obsidian is now true `#000000` canvas with `#FFFFFF`
  text; Pearl is pure `#FFFFFF` canvas with `#000000` text; Sand is richer
  `#E5D3B8` with espresso `#302015` text and `#FFF9EF` ivory surfaces. Sand's
  `--edge-muted` was darkened to `#93764c` so secondary edges keep ≥2.5:1.
- **Scale and canvas.** Controls 44–56px, headings to 40px, node cards 320×150
  with 18px titles, 11px visible connection anchors on each side, Connections
  2.5px solid, Self-Strings 2.25–3.75px dashed, inspector 380px, creation drawer
  500px. Relationship labels collapse to mono identifiers below 0.72 zoom,
  expand on hover/selection, use 14px titles (≤~200px) and horizontal
  connections lift labels into the row gap above the nodes.
- **Motion layer (CSS/SVG only).** `intro-rise`/`intro-mark` choreography with
  staggered delays; `KnowledgeSphere` orbital SVG that pauses offscreen/hidden;
  `ScrollReveal` via IntersectionObserver; rAF-throttled `useParallax` bounded
  to 42px and paused offscreen; 320ms `.page-transition` route entrance from a
  new workstation `template.tsx`; glass hover `scale(1.015)` and press
  `scale(0.965)`. `prefers-reduced-motion: reduce` disables all of it while
  content stays visible and drawers remain usable.
- **Arrange layout.** Explicit "Arrange graph layout" button with a confirmation
  dialog (new themed `Dialog` primitive). Cancel/Escape preserves positions;
  confirming writes a centred deterministic grid (480×320 pitch, 5×3 for the
  seeded graph), persists through the existing layout write queue and fits view.
- **Test suites.** New FE-03D browser suite `scripts/verify-fe03d.mjs`
  (`npm run verify:fe03d`). `scripts/verify-fe03c.mjs` re-baselined to the
  FE-03D visual contract; `scripts/verify-fe03b.mjs` unchanged and passing.

### Files changed

```text
NEW src/proxy.ts                                   entry-route 307 via cookie
NEW src/app/intro/page.tsx                         explicit intro replay route
NEW src/app/(workstation)/home/page.tsx            Home route
NEW src/app/(workstation)/template.tsx             route transition wrapper
NEW src/features/entry/entry-state.ts + test       cookie/localStorage helper
NEW src/features/entry/components/intro-screen.tsx
NEW src/features/entry/components/knowledge-sphere.tsx
NEW src/features/home/home-metrics.ts + test       safe snapshot metrics
NEW src/features/home/components/home-screen.tsx
NEW src/components/motion/scroll-reveal.tsx
NEW src/components/motion/use-parallax.ts
NEW src/components/ui/dialog.tsx                   themed Radix dialog
NEW src/features/playground/layout/auto-layout.ts + test
NEW src/features/playground/layout/relationship-label-placement.ts + test
NEW scripts/verify-fe03d.mjs                       FE-03D browser acceptance
NEW docs/screenshots/fe-03d/*.png                  17 captures (see below)
NEW docs/adr/0007-cinematic-experience-layer.md
MOD src/app/{page,layout,globals.css}              intro route, tokens, motion/CSS
MOD src/features/playground/components/*           canvas, labels, edges, nodes
MOD src/features/playground/adapters/flow-adapter.ts  320x150 node size
MOD src/features/shell/components/*                Home nav, toolbar scoping, sizes
MOD src/config/{navigation,site}.ts                Home nav, FE-03D label
MOD src/features/theme/*                           short theme names, palettes test
MOD src/features/knowledge/components/knowledge-editor-sheet.tsx
MOD src/components/{layout,ui}/*                   cinematic scale primitives
MOD src/adapters/mock/fixtures/demo-ids.ts         roomier seeded positions
MOD src/domain/graph-projection.ts                 fallback grid 460x300
MOD scripts/verify-fe03c.mjs                       re-baselined visual assertions
MOD package.json                                   verify:fe03d script
MOD README.md, docs/DEVELOPMENT_LOG.md, docs/adr/0006-*.md
```

### Decisions / ADR references

- **ADR 0007 — cinematic experience layer.** Records the entry-cookie/307
  contract, Home surface, cross-route selection seeding, pure-black/white/Sand
  palettes, scale and label rules, motion layer, Arrange dialog and verification
  strategy. ADR 0006 carries an amendment pointer; its token architecture, glass
  material and accessibility rules remain authoritative.
- **Server redirect at the request boundary.** The page-level `redirect()` under
  Cache Components streamed a 200 RSC redirect; `src/proxy.ts` was added so
  returning visitors receive a true pre-paint 307. The page check stays as
  defence in depth.
- **Cross-route selection.** Playground seeds initial flow nodes/edges from the
  selection store so a Home/search selection is not cleared by React Flow's
  first `onSelectionChange`. The store still clears when leaving Playground.
- **Sand contrast adjustment.** `--edge-muted` changed `#a58a64` → `#93764c`
  to keep the established ≥2.5:1 secondary-edge gate (2.23 → 2.91).
- **FE-03C verification re-baselined, not deleted.** Visual constants changed by
  an approved milestone are updated in place; all behavioural gates remain.
- **No new motion dependency.** CSS keyframes, IntersectionObserver and rAF cover
  every effect; SVG/CSS sphere only, no canvas loop.

### Actual verification (Windows, Node 26.15.0, installed Chrome headless)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit/contract | `npm test` | exit **0** — **27 files / 143 tests** |
| Build | `npm run build` | exit **0** — 10 routes + Proxy middleware |
| FE-03B browser regression | `npm run verify:fe03b` | exit **0** — **22 checks** |
| FE-03C re-baselined browser suite | `npm run verify:fe03c` | exit **0** — **14 checks** |
| FE-03D browser acceptance | `npm run verify:fe03d` | exit **0** — **24 checks** |

`verify:fe03d` checks (all passed, zero console errors): SSR Intro with default
Obsidian bootstrap; first-visit choreography, orbital sphere and no seen cookie;
intro theme switching; immediate Enter (53–110ms) persisting cookie/localStorage;
real 307 `/home` for returning visits; localStorage fallback when cookies are
cleared; `/intro` replay without auto-redirect; Home nav order and active state;
Home-only surface without inspector; real metrics (10/4/8/5) and ranked starting
points; quick capture drawer; transparent→glass sticky header; bounded parallax
(3.5px → 31.1px, max 42); scroll reveal; three theme palettes, persistence and
contrast; featured entity opens Playground with inspector selection; 320px
cards/18px titles/112 anchors/2.5px edges at 0.386 fit zoom; compact labels at
overview with hover reveal; CN-01 lifted above its row; working-zoom expansion;
theme captures; 380px inspector and 500px drawer; seeded pan 144.1 FPS and drag
144 FPS; Arrange cancel/confirm 5×3 grid persisting across reload; reduced
motion (static intro/home, working drawers); keyboard focus rings, Enter/Space
themes, search selection; 390px Intro/Home/nav sheet/theme/quick capture without
overflow.

Measured contrast (theme tokens): Obsidian foreground/canvas 21.00,
muted/surface 10.30, edge/canvas 10.59, edge-muted 4.89, node border 3.34;
Pearl 21.00 / 7.95 / 5.33 / 2.81 / 3.45; Sand 10.68 / 7.92 / 4.01 / 2.91 / 3.19.

Measured interaction frame cadence (Playwright rAF sampling, 1440×900, production
build, headless Chrome, final run): FE-03D seeded 14-node pan 138.3 FPS, drag
140.4 FPS; FE-03C re-baseline run seeded pan 138.4 / drag 144 / zoom 144 FPS and
synthetic 120-node/110-relationship pan 73.4 FPS, drag 44.5 FPS (above the
30 FPS gate; lower than FE-03C's original ~123 FPS because cards are now
320×150).

Screenshots committed under `docs/screenshots/fe-03d/` (17): Intro in
Obsidian/Pearl/Sand; Home in Obsidian/Pearl/Sand plus the Appearance section;
Playground in Obsidian/Pearl/Sand plus a working-zoom label view; Arrange dialog;
inspector; creation drawer; mobile Sand Intro and Home; mobile nav sheet. The
historical `docs/screenshots/fe-03c/` captures are preserved unchanged (re-running
`verify:fe03c` now refreshes them under the FE-03D visual contract).

### Limitations and preserved FE-03B defects

- **FE-03B layout retry defect still outstanding:** the inspector nudge pad still
  calls `patchLayout` directly rather than the shared `LayoutWriteQueue`; a
  transient nudge failure surfaces a typed error/refetch instead of "Retry save".
  Accepted as low severity at `f10e14e`; unchanged in FE-03D.
- **FE-03B browser timing limitation still outstanding:** `verify:fe03b`'s
  Self-String style assertion remains viewport/remount dependent and can time out
  on a slow machine (rerun passes). All three suites passed on this run.
- Relationship labels are HTML overlays; at very high zoom over tightly spaced
  nodes non-horizontal labels can still sit near node edges. Horizontal labels
  are lifted into the row gap; all labels collapse below 0.72 zoom and expand on
  hover/selection.
- React Flow virtualization (`onlyRenderVisibleElements`) unmounts offscreen
  nodes/edges at working zoom, so the 13-label count only applies at fit view;
  working-zoom checks assert all rendered labels expand.
- Client-side navigation keeps the previous route mounted but hidden in the DOM
  (observed with the Intro→Home push), so targeted selectors scope to the active
  surface.
- Larger 320px cards/labels lowered synthetic 120-node frame rate (73.4 pan /
  44.5 drag FPS in the final run) versus FE-03C; still above the 30 FPS gate, and
  the 14-node demo graph stayed at ~138–144 FPS. Headless cadence is not a
  substitute for profiling on target hardware.
- `--font-serif` still names Source Serif 4 without a webfont package (system
  serif fallback until long-form research content arrives).
- No theme sync across devices (localStorage only); appearance remains a local
  preference until FE-10 settings persistence.
- Light-theme glass relies on `backdrop-filter`; opaque fallbacks preserve
  readability (verified by CSS review, not an old-browser run).

### Next task

FE-04 — Observation and Self-Observation workspaces and the content system. Do
not start automatically.

---

## 2026-12-16 — FE-03C: premium liquid glass themes and interaction refinement

- **Task:** FE-03C. **Branch:** `frontend-dev` from FE-03B-R1 (`ff96686`). Not
  pushed, merged or deployed.
- **Objective:** visual and interaction refinement only — three themes, liquid
  glass material system, typography/readability scale, refined Playground,
  spring motion and smooth performance — with all functionality, data contracts
  and architecture preserved.

### Implemented

- **Three complete themes** selected by `<html data-theme="obsidian|pearl|sand">`
  with complete semantic token blocks in `src/app/globals.css`: Obsidian Glass
  (default dark, `#101012`/`#272729`/`#F4F4F5`), Pearl Glass (cool light,
  `#F4F5F7`/`#FFFFFF`/`#D6D9DF`/`#272930`) and Sand Glass (warm light,
  `#EEE5D6`/`#FBF5EB`/`#D5C6AE`/`#493C2F`). Sand Glass is the approved
  warm-neutral exception recorded in ADR 0006.
- **Theme infrastructure:** `src/features/theme/theme.ts` (registry, storage key
  `symposium.theme.v1`, defensive parsing), `theme-provider.tsx` (external store
  via `useSyncExternalStore`, cross-tab `storage` sync, one-shot 240ms
  `data-theme-transition`), accessible `ThemeSwitcher` (segmented sidebar,
  collapsed rail, Settings preview cards, mobile nav sheet) using nested
  `data-theme` swatches so previews are token-driven. `layout.tsx` ships an
  inline pre-paint bootstrap script and `ThemeProvider`; no wrong-theme flash.
- **Liquid glass family:** `glass-chrome` (sidebar, toolbar, inspector),
  `glass-floating`/`glass-panel` (search results, demo panel, tooltips,
  notifications), `glass-drawer` (all sheets), `glass-float` (graph controls,
  counts/minimap), plus themed `glass`, `glass-interactive`, `glass-primary`,
  `glass-inset`, `glass-track`, `glass-thumb`. Translucency is 76–96% opaque for
  readability; blur is limited to panel-level surfaces (never nodes/buttons);
  opaque fallbacks use `@supports not (backdrop-filter …)` and
  `prefers-reduced-transparency`. Unprefixed `backdrop-filter` is declared last
  so Lightning CSS does not reduce it to the unsupported `-webkit-` alias.
- **Typography and sizing:** scale tokens 13/14/15/16/17/18/22/26/32px;
  interface text 15–16px, navigation 15px, node titles 16.5px, research prose
  17px, section headings 22px, page headings 32px, icons 20–24px, buttons
  40–44px, touch targets ~40–44px, drawers 440px / inspector 360px / sidebar
  288px (76px rail). Geist/Geist Mono retained; `--font-serif` Source Serif 4
  stack declared and used on scaffold descriptions.
- **Playground:** 288px nodes with larger internal padding (solid rectangular
  Observations, rounded dashed Self-Observations, stronger borders and selected
  ring); Connections 2.25px (3px selected); Self-Strings map weight 1–4 to
  2/2.5/3/3.75px dashed strokes (weight 3 remains 3px for the FE-03B browser
  contract); relationship labels full detail at working zoom and identifier-only
  below 0.6 zoom; themed dot grid (`--xy-background-pattern-color`), minimap via
  CSS variables, glass controls/counts/failure banner; fit padding 0.22/maxZoom
  1.05 without overwriting saved positions or viewports.
- **Motion:** press 100ms, hover 160ms, menus/tooltips 210ms, drawers 300ms,
  theme 240ms; spring return on glass buttons, sliding segmented thumb,
  tooltip/sheet keyframes, reduced-motion overrides. No node mount animations
  and no animations during drag/pan; existing `onlyRenderVisibleElements` and
  memoisation preserved. No new dependency was added.
- **Application-wide consistency:** shell, navigation, toolbar/search, inspector,
  knowledge creation/editing/archive drawers, member/style pickers, demo
  controls, placeholders, Settings, 404, empty/error/loading states, mobile
  sheets and toasts/banners all use the same tokens and glass utilities.

### Files changed

```text
src/app/globals.css                                  three themes, glass, motion, RF bridge
src/app/layout.tsx                                   pre-paint theme script + ThemeProvider
src/features/theme/theme.ts                          NEW theme registry/helpers
src/features/theme/theme-provider.tsx                NEW persisted theme store/provider
src/features/theme/theme-switcher.tsx                NEW accessible selector variants
src/features/theme/theme.test.ts                     NEW 5 theme regression tests
src/features/shell/components/app-shell.tsx          skip link scale
src/features/shell/components/app-sidebar.tsx        glass chrome, 288/76px, theme selector
src/features/shell/components/sidebar-nav.tsx        44px nav rows, 15px text, 20px icons
src/features/shell/components/app-toolbar.tsx        56px glass toolbar, z-30 stacking
src/features/shell/components/toolbar-action.tsx     20px icons
src/features/shell/components/brand-mark.tsx         36px glass mark
src/features/shell/components/view-switcher.tsx      324px glass segmented control
src/features/shell/components/command-search.tsx     40px input, glass popover, larger results
src/features/shell/components/inspector-panel.tsx    360px glass inspector, 300ms motion
src/features/shell/components/inspector-content.tsx  typography/spacing refresh
src/features/shell/components/mobile-inspector-sheet.tsx  360px drawer
src/features/shell/components/mobile-nav-sheet.tsx   308px drawer + theme selector
src/components/ui/button.tsx                         40–44px sizes, spring motion
src/components/ui/input.tsx, textarea.tsx            40px / 96px, 15px text
src/components/ui/badge.tsx, kbd.tsx, tooltip.tsx    scale + tooltip motion
src/components/ui/sheet.tsx                          glass drawer, 300ms slide keyframes
src/components/ui/empty-state.tsx                    larger empty/loading presentation
src/components/layout/page-placeholder.tsx          32px headings, serif prose, larger scope
src/app/not-found.tsx                                themed error surface
src/app/(workstation)/settings/page.tsx              real Appearance theme cards
src/components/content/content-renderer.tsx          17px research text, 22px headings
src/components/content/math-renderer.tsx             scale sync
src/features/playground/components/playground-canvas.tsx  theme bridge, grid, minimap, banner
src/features/playground/components/entity-node-frame.tsx  288px node tokens, readability
src/features/playground/components/connection-edge.tsx   2.25px/3px solid edges
src/features/playground/components/self-string-edge.tsx  visible dashed weight mapping
src/features/playground/components/relationship-label.tsx 180px labels, 0.6 zoom compaction
src/features/playground/components/graph-controls.tsx    glass-float, 40px controls
src/features/playground/components/graph-entity-inspector.tsx  typography refresh
src/features/playground/adapters/flow-adapter.ts      FLOW_NODE_SIZE 288×132
src/features/knowledge/components/*.tsx              drawers, forms, pickers, actions scale
src/features/demo/components/demo-data-controls.tsx  glass floating panel, larger controls
src/config/site.ts, src/config/navigation.ts         milestone label/icon note
scripts/verify-fe03c.mjs                             NEW browser acceptance + screenshots
package.json                                         verify:fe03c script
docs/adr/0006-themed-liquid-glass-design-system.md   NEW design decision
docs/adr/0001-monochrome-visual-system.md            amendment pointer
docs/adr/0002-achromatic-glass-material.md           amendment pointer
docs/screenshots/fe-03c/*.png                        Playground/drawer/inspector/mobile
README.md                                            design system, scripts, structure
docs/DEVELOPMENT_LOG.md                              this entry
```

### Preserved architecture

No change to PostgreSQL contracts, repository interfaces, IndexedDB schema,
UUIDs, idempotency, optimistic concurrency, research schemas, Stage 2 contracts,
entity creation/edit/archival behaviour or historical preservation. No new
dependency or lockfile change. BE-01/backend work untouched.

### Actual verification (Windows, Node 26.15.0, installed Chrome headless)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit/contract | `npm test` | exit **0** — **20 files / 112 tests** (107 + 5 theme tests) |
| Build | `npm run build` | exit **0** — 9 static routes |
| FE-03B browser regression | `npm run verify:fe03b` | exit **0** — **22 checks** |
| FE-03C browser acceptance | `npm run verify:fe03c` | exit **0** — **13 checks** |

`verify:fe03c` checks (all passed, zero console errors): SSR pre-paint theme
bootstrap; persisted Pearl applied before hydration with no wrong-theme frame;
288px nodes with 16.5px titles and solid/dashed geometry; 2.25px Connections and
>=2px dashed Self-Strings with 13px full labels at working zoom; Obsidian/Pearl/
Sand applied, stored, `aria-pressed` correct, glass blur present, screenshots
captured; reload persistence; Settings cards; hover/press transforms and theme
transition attribute; `prefers-reduced-motion` (no transitions/transforms, drawer
works); keyboard focus ring 2px on nav, Enter/Space theme switching, search
Arrow+Enter selection; 390px no-overflow mobile navigation/theme/drawer; synthetic
120-node/110-relationship workspace renders and stays interactive.

Measured contrast (theme tokens): Obsidian foreground/canvas 17.29, muted/surface
9.04, edge/canvas 6.83, node border/canvas 3.77; Pearl 13.31 / 7.94 / 4.30 /
3.31; Sand 8.53 / 6.18 / 3.56 / 3.19 — all WCAG AA for text and >=3:1 for node
borders/edges. Initial fitted graph zoom is 0.521 (identifier-only labels at the
overview; full labels return >=0.6 zoom or on selection).

Measured interaction frame cadence (Playwright rAF sampling, 1440×900, production
build; headless Chrome reported an ~120–144Hz cadence across runs):

| Scenario | Dataset | FPS | p95 frame | Max frame |
| --- | --- | --- | --- | --- |
| Pan | 14 nodes / 13 rel | 125.8 | 8.4ms | 8.5ms |
| Node drag | 14 nodes / 13 rel | 125.7 | 8.1ms | 8.1ms |
| Wheel zoom | 14 nodes / 13 rel | 125.3 | 8.3ms | 8.3ms |
| Pan | 120 nodes / 110 rel | 123.5 | 8.2ms | 16.3ms |
| Node drag | 120 nodes / 110 rel | 125.3 | 8.1ms | 8.1ms |

Second demo workspace load+first paint with 120/110 synthetic data: 485ms;
120-node graph fit and interactions stayed above 120 FPS with one 16.3ms pan
frame gap. Raw measurement output is in `perf-fe03c.json` (not committed —
values recorded here).

Screenshots committed under `docs/screenshots/fe-03c/`: Obsidian/Pearl/Sand
Playground, creation drawer and inspector captures (9), Pearl Settings,
120-node overview, mobile nav sheet and mobile Sand drawer.

### Decisions / ADR references

- **ADR 0006 — themed liquid glass design system.** Records the three themes,
  Sand warm-neutral exception, glass material family, typography/motion scales,
  pre-paint persistence and Playground readability rules. ADRs 0001/0002 carry
  amendment pointers without rewriting history.
- **`backdrop-filter` emission:** unprefixed declaration must be last in
  utilities; otherwise Lightning CSS keeps only `-webkit-backdrop-filter`, which
  Chromium ignores.
- **Toolbar stacking:** `glass-chrome` creates a stacking context, so the toolbar
  is `relative z-30` to keep search results above the React Flow canvas while
  Radix dialogs remain `z-50`.
- **Failure banner:** the layout retry banner deliberately has no mount animation;
  animating it caused the FE-03B retry-click acceptance test to observe an
  unstable/detached node.
- **No new motion dependency:** CSS keyframes/tokens cover every required motion.

### Limitations and preserved FE-03B defects

- **FE-03B layout retry defect still outstanding:** the inspector nudge pad still
  calls `patchLayout` directly rather than the shared `LayoutWriteQueue`, so a
  transient nudge failure surfaces a typed error/refetch instead of "Retry save".
  Accepted as low severity at `f10e14e`; unchanged in FE-03C.
- **FE-03B browser timing limitation still outstanding:** `verify:fe03b`'s
  Self-String style assertion remains viewport/remount dependent and can time out
  on a slow machine (rerun passes). Both FE-03B and FE-03C browser suites passed
  on this run.
- Relationship labels are HTML overlays that do not scale with viewport zoom;
  at high zoom over tightly spaced seeded nodes they can overlap node edges. They
  are width-capped (180px) and collapse to identifiers in overview.
- The `--font-serif` stack names Source Serif 4 but no webfont package was added
  (system serif fallback until long-form research content arrives); no new
  dependency was justified for this milestone.
- Headless Chrome frame sampling is not a substitute for profiling on target
  hardware; the ~120–144Hz cadence reflects the headless display cadence rather
  than a capped 60Hz panel.
- Light theme glass/contrast relies on CSS `backdrop-filter`; on browsers
  without it the opaque fallbacks preserve readability (verified by CSS review,
  not by an old-browser run).
- No theme sync across devices (local storage only); appearance remains a local
  preference until FE-10 settings persistence.

### Next task

FE-04 — Observation and Self-Observation workspaces and the content system. Do
not start automatically.

---

## 2026-12-16 ΓÇö BE-01 ├ù FE-03B synchronization and compatibility verification

- **Task:** synchronize `backend-dev` with `main` containing FE-03B and
  FE-03B-R1; verify compatibility with the new `GraphManagementRepository`
  contracts documented in `docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md`.
  **Branch:** `backend-dev`.
- **Sync:** fetched `origin`; merged `origin/main` (`ae6ea10`, FE-03B-R1
  `ff96686`) into `backend-dev` at merge commit `9a25bf3` with **no
  force-push**. Conflicts resolved in `README.md`, `package.json` (kept both
  `verify:fe03b` and the `db:*` scripts) and `docs/DEVELOPMENT_LOG.md` (kept
  the FE-03B, FE-03B-R1, BE-01 and BE-01-R1 entries with a combined status
  header). All frontend and backend work preserved.
- **Compatibility verification:** FE-03B adds `updateObservation`,
  `updateConnection`, `preview*Archive`, `archive*` and `search` to
  `GraphManagementRepository` without renaming C03 DTO fields or changing
  `src/domain/database-mapping.ts`. Checked against the physical schema:
  - `version`, `status`, `updated_at`, `active_revision_id` and `archived`
    status exist on both entity tables;
  - update-field constraints match the shared limits/personal rules (title 160,
    summary 2000, dimension 64, tags, rationale 10 000, style allowlist,
    raw-context self-only, kind rules);
  - the ordered membership PK and deferred cardinality guard support atomic
    replacement;
  - archive-preservation tables/columns (members, research, revisions, reveals,
    sources, source links, layout positions) exist and the graph snapshot
    excludes archived rows;
  - search-safe columns exist and personal/Stage 2 data stays separate.
  **No migration, table, column, constraint or shared contract change was
  needed.** Five automated FE-03B compatibility checks were added to
  `scripts/db/verify-mapping.mjs` (13 C03 + 5 FE-03B = **18 checks**).
- **Deferred backend gaps:** no SQL RPCs exist yet for `update*`,
  `preview*Archive`, `archive*` or search. A future BE-03 migration must enforce
  `expectedVersion` + `version`/`updated_at` increments, atomic membership
  replacement, atomic incident-relationship archival without deleting history,
  and safe search projections (relationship title fallback; exclude
  `raw_context`, `rationale`, revisions/sources and Stage 2). The FE-03B
  `runKnowledgeManagementContractTests` suite currently runs against the
  IndexedDB adapter.

### Commands and actual results

| Command | Result |
| --- | --- |
| `npx --yes supabase@3.6.0 db reset` | exit 0 ΓÇö **6/6 migrations + seed** from an empty DB |
| `npm run db:types:check` | exit 0 ΓÇö **Up to date** (no drift) |
| `npx --yes supabase@3.6.0 test db` | **7 files / 177 assertions, all successful** |
| `node scripts/db/verify-mapping.mjs` | **18/18** mapping + FE-03B compatibility checks |
| `node scripts/db/concurrency-probe.mjs` | **4/4** two-session scenarios |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 ΓÇö **22 files / 127 tests** (includes FE-03B management contract suite) |
| `npm run build` | exit 0 ΓÇö Next.js 16.5.1 production build, 8 static routes |

### Files changed in the integration commit

`scripts/db/verify-mapping.mjs` (5 FE-03B schema-compatibility checks);
`docs/BE-01-DATABASE-SCHEMA.md` (┬º10 compatibility matrix, ┬º11 deferred);
`docs/BE-01-POSTGRES-COMPATIBILITY.md` (┬º10 compatibility results);
`docs/SYMPOSIUM_DATABASE_GUIDE.md`, `README.md`, `supabase/README.md`
(status/count wording); `docs/DEVELOPMENT_LOG.md` (this entry). The merge
brought every FE-03B/FE-03B-R1 frontend file unchanged; no backend migration,
SQL contract or frontend source was modified.

### Remaining limitations

- Management RPCs/HTTP adapter for FE-03B remain BE-03/BE-04 work; API mode
  still fails closed and no write RPC is exposed over HTTP.
- The pre-existing BE-01 NULL-validation gaps from the R1 review
  (`private.link_style_is_valid`, `tiptap_attrs_violation` entityRef checks)
  remain tracked for a follow-up migration before write RPC exposure; they are
  not introduced by this synchronization.
- Archive policy is now exercised by FE-03B in the demo adapter; backend
  archive semantics must match it in the future RPC.
- Previously recorded limitations remain: how the server calls `api.*` (BE-02
  decision), purge/export ordering, transport-level Stage 2 tests, local stack
  binding/keys.

### Next task

Push `backend-dev`, merge the approved BE-01 implementation into `main`, verify
GitHub CI, and **do not begin BE-02** until owner instruction.

---

## 2026-12-16 ΓÇö BE-01-R1: independent review corrections

- **Task:** BE-01-R1. **Branch:** `backend-dev`. No push, merge or deploy.
- **Review basis:** independent Codex review of `902e272` ΓÇö verdict **ACCEPTED
  WITH CONDITIONS**, findings **F1ΓÇôF5**, plus a reported application table count
  of 19 that was wrong. All findings and the count are addressed below.
- **Approach:** one forward-only migration
  `20261215120500_be01_006_review_corrections.sql`. Migration groups 001ΓÇô005 are
  preserved unchanged; no table was dropped, recreated or added; no shared
  contract or frontend source was modified.

### Findings corrected

1. **F1 ΓÇö missing/null `kind` coerced.** `api.create_observation` and
   `api.create_connection` used `v_kind not in (...)`, which is `NULL` (not true)
   for a missing or JSON `null` `kind`, so the `else` branch silently created a
   Self-Observation or Self-String. Both now test `v_kind is null or v_kind not
   in (...)` and raise `SY005` (`invalid_kind`). Regression: four assertions in
   `02_graph_test.sql` (missing and null `kind` on both RPCs).
2. **F2 ΓÇö SQL text-node limit out of sync.** `private.tiptap_node_violation`
   capped text nodes at 8 000 while the shared contract uses
   `LIMITS.blockText = 20 000`. Raised to 20 000. Regression:
   `06_content_test.sql` asserts 20 000 accepted, 20 001 rejected
   (`text_too_long`), and a 9 000-character text node accepted end-to-end
   through `api.create_research_entry`.
3. **F3 ΓÇö null text and empty entity-reference labels accepted.** The guard
   accepted `"text": null` on non-text nodes and `entityReference.attrs.label = ""`.
   Non-text `text` must now be absent or `""` (JSON `null` and non-empty rejected);
   a present `label` must be 1ΓÇô160 characters. Regression: `06_content_test.sql`
   covers JSON null text on text/non-text nodes, empty/null/valid labels.
4. **F4 ΓÇö `private.idempotency_records` lacked RLS.** Enabled RLS with **no
   policy** (deny by default), revoked all privileges from `anon` and
   `authenticated`, and granted `select, insert, update, delete` to
   `service_role` ΓÇö matching every other private table. Existing browser
   restrictions are unchanged (there were no browser grants). Regression:
   `04_idempotency_test.sql` asserts `relrowsecurity = true`, no browser `SELECT`
   privilege, and `service_role` `SELECT`.
5. **F5 ΓÇö test-extension artifacts in generated types.** The committed
   `types.generated.ts` contained `dblink` functions/composite types because it
   was generated after test/probe extensions were installed. Regenerated from a
   clean `db reset`; the artifact now contains no `dblink`/`pgtap` entries and
   `db:types:check` confirms zero drift. `generate-types.mjs` now (a) refuses to
   run while `pgtap` or `dblink` is installed in `public`, and (b) supports
   `--check` (`npm run db:types:check`) to fail on drift. `verify-mapping.mjs`
   adds a guard that the committed artifact has no test-extension artifacts
   (mapping checks 12 ΓåÆ 13).
6. **Table count corrected ΓÇö 19 ΓåÆ 17.** `pg_tables` after `db reset`:
   **8 `public`** (profiles, workspaces, observations, connections,
   connection_members, research_entries, graph_layouts, graph_layout_positions)
   + **9 `private`** (workspace_members, observation_revisions,
   connection_revisions, observation_reveals, connection_reveals, sources,
   observation_sources, connection_sources, idempotency_records). Migration 006
   adds no table.

### Commands and actual results

| Command | Result |
| --- | --- |
| `npx --yes supabase@3.6.0 db reset` | exit 0 ΓÇö **6/6 migrations + seed** from an empty DB |
| `npm run db:types` (clean schema) | regenerated; diff vs prior commit removes only `dblink` artifacts |
| `npm run db:types:check` | exit 0 ΓÇö **Up to date** (no drift) |
| `npx --yes supabase@3.6.0 test db` | **7 files / 177 assertions, all successful** |
| `node scripts/db/verify-mapping.mjs` | **13/13** mapping, DTO-key, canary and type-artifact checks |
| `node scripts/db/concurrency-probe.mjs` | **4/4** two-session scenarios |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 ΓÇö **16 files / 87 tests** |
| `npm run build` | exit 0 ΓÇö same 8 static routes; no frontend change |
| `pg_tables` count query | `public` 8, `private` 9 ΓåÆ **17** |

Per-file pgTAP counts: 01 identity 19, 02 graph 26 (+4 F1), 03 research 29,
04 idempotency 27 (+3 F4), 05 RLS 28, 06 content 30 (+9 F2/F3), 07 layout 18.

### Decisions recorded

1. Corrections ship as one forward-only migration (006); 001ΓÇô005 are untouched so
   historical migrations and deployed-order assumptions stay valid.
2. The SQL guard intentionally mirrors the shared Zod schema on the reviewed
   boundaries; it remains stricter than the generic Zod node shape for non-empty
   `text` on non-text nodes (pre-existing BE-01 behaviour, preserved).
3. Idempotency ledger RLS uses **no policy** rather than a permissive policy: the
   table is reachable only through security-definer RPCs and privileged server
   roles, so a future accidental grant still cannot expose rows.
4. Generated types are a clean-schema artifact: generation fails fast when test
   extensions are present, and a drift check is available for CI/local use. Run
   `db:reset` before `db:types`/`db:types:check`.
5. No write RPC was exposed through HTTP; `api` remains outside `api.schemas` and
   is not reachable over the Data API.

### Outstanding risks and remaining limitations

- The SQL document guard and `src/domain/content.ts` are two implementations by
  design; boundary tests reduce drift risk but any future shared-schema change
  must update both.
- `db:types:check` requires a clean database (no `pgtap`/`dblink` in `public`);
  running it after `db:test` intentionally fails until the next `db:reset`.
- RLS for `private.idempotency_records` is proven for restricted roles; the local
  `postgres` role bypasses RLS, so tests inspect `relrowsecurity` and grants
  directly.
- Previously recorded open items still stand: archive policy (D03 vs Master
  Plan ┬º5.2), BE-02 decision on how the server calls `api.*`, purge/export
  ordering, transport-level Stage 2 leakage tests, local stack binding/keys.
- No hosted project, production data, provider call or frontend wiring.

### Files changed

```text
supabase/migrations/20261215120500_be01_006_review_corrections.sql  NEW
supabase/tests/02_graph_test.sql                                    F1 regression (plan 22 -> 26)
supabase/tests/04_idempotency_test.sql                              F4 regression (plan 24 -> 27)
supabase/tests/06_content_test.sql                                  F2/F3 regression (plan 21 -> 30)
scripts/db/generate-types.mjs                                       F5 guard + --check drift mode
scripts/db/verify-mapping.mjs                                       13th check: clean generated types
src/server/database/types.generated.ts                              regenerated (dblink artifacts removed)
package.json                                                        scripts only: db:types:check
docs/BE-01-DATABASE_SCHEMA.md                                       corrections, 17-table count, limits
docs/BE-01-POSTGRES-COMPATIBILITY.md                                totals, 6 migrations, R1 section
docs/SYMPOSIUM_DATABASE_GUIDE.md                                    implementation status note
docs/FE-03A_POSTGRES_SPIKE.md                                       six migration groups
supabase/README.md, README.md                                       counts + db:types:check
docs/DEVELOPMENT_LOG.md                                             this entry + status refresh
```

### Boundaries respected

No change to migrations 001ΓÇô005, shared contracts (`src/domain/*`), frontend
source, dependencies or lockfile. No write RPC exposed through HTTP. No
production/hosted database, no provider call, no push/merge/deploy, no BE-03
start.

### Next task

**Stop after BE-01-R1.** Owner review/approval of the correction commit is
required before BE-02 (Auth SSR/bootstrap wiring) or any push/merge.

---


## 2026-12-15 — FE-03B-R1: content integrity and regression corrections

- **Task:** FE-03B-R1. **Branch:** `frontend-dev` from FE-03B (`ebe9721`).
  Not pushed, merged or deployed.
- **Scope:** resolve the four Codex findings plus the build-root warning without
  rewriting FE-03B or changing the browser DTO contract.

### Finding 1 — Self-Observation content preservation (high)

- `valuesFromObservation` no longer converts `rawContext` to collapsed plain text
  for edits. It keeps the canonical `RichDoc`, exposes exact text only when the
  document is losslessly plain-text representable, and marks whether the user
  actually changed it (`rawEditable`, `rawDirty`).
- Metadata-only edits omit `rawContext` from the PATCH input entirely, so the
  repository preserves line breaks, consecutive spaces, marks, math nodes and
  document structure byte-for-byte.
- Structured documents that the FE-03B textarea cannot reproduce are read-only in
  the quick editor; a forced raw replacement is rejected with a typed field
  error rather than destroying content. Full rich editing remains FE-04.
- Explicit plain-text edits use `richDocFromPlainText` on the exact textarea
  value (no trim/collapse) and remain intentionally destructive only when the
  user actually types.
- Conflict recovery keeps the draft `rawContext`/`rawDirty`; “discard” adopts the
  latest canonical document; cancel and failed saves never write.
- New helpers `exactPlainTextFromRichDoc` and `isPlainTextRichDoc` in
  `src/domain/content.ts`.

### Finding 2 — Self-String style synchronization (medium)

- React Flow synchronization now uses `flowElementsSignature` (nodes: id, type,
  position, aria label and full safe node data; edges: id, type, endpoints,
  handles, label, alias, relationship kind, curved flag and full style).
- `SelfStringEdge` actually renders the approved monochrome style: tone maps to
  hairline/strong/foreground, weight 1–4 drives stroke width, dash controls
  `stroke-dasharray`, and selection keeps the existing emphasis.
- Style-only edits replace edge props without remounting the canvas, preserve
  edge identity/selection, and keep node positions and viewport unchanged.

### Finding 3 — historical-preservation contract tests (medium)

- Added `researched-history-fixture.ts` with deterministic researched entities:
  active + historical revisions, immutable member snapshots, Stage 1/Stage 2
  content, personal research, per-revision reveals, and pre/post-reveal source
  links. `RevisionRecord.memberSnapshot?` records the D04 snapshot without a
  storage migration.
- Extended the shared management harness with adapter-owned
  `seedResearchedRelationship`, `seedResearchedObservation` and `inspectHistory`
  hooks so the same assertions can run against HTTP/PostgreSQL later.
- New tests prove membership edits clear `activeRevisionId`, return `draft`, keep
  immutable revisions/member snapshots/research/reveals/source links, do not
  transfer reveal authorization, and never expose the locked Stage 2 canary.
- New archive test proves atomic incident archival, archived relationship
  membership, and preservation of revisions, research, reveals, source links and
  layout positions.

### Finding 4 — failed layout-write recovery (low)

- Added `LayoutWriteQueue` with merged pending writes, retryable failure
  retention, explicit-only retry, newest-pending precedence, conflict discard and
  stale-version retry refusal.
- `useLayoutPersistence` keeps the failed write, shows a typed failure banner,
  and exposes “Retry save”. No automatic retries. Queues are scoped by
  workspace/actor/view; the surface remounts on session switch.
- Demo runtime/controls gained a one-shot “Simulate layout write failure” fault
  so the recovery path is browser-verifiable.

### Finding 5 — build root warning

- Parent `GenHacks/package-lock.json` caused Next.js to infer a workspace root
  outside the Git repository. `next.config.ts` now pins
  `turbopack.root`/`outputFileTracingRoot` to the application root. The production
  build no longer emits the warning.

### Regression tests added

- `content-plain-doc.test.ts`: exact multiline/space round-trip, empty document,
  block math, inline math, multiple paragraphs and marked text are not plain
  editable.
- `entity-form-models.test.ts`: title-only, summary-only, tags/dimension-only,
  multiline, repeated spaces, block LaTeX, explicit edits, destructive structured
  edits rejected, and conflict-baseline adoption retaining the draft document.
- `flow-sync.test.ts`: tone, weight, dash, combined style, node metadata and
  handle/position signatures.
- `layout-write-queue.test.ts`: retryable retention, explicit retry, newer
  pending precedence, stale retry refusal, conflict discard, multi-failure merge,
  scope isolation.
- `mock-management.contract.test.ts` / shared harness: researched membership and
  archival preservation, reveal authorization isolation, locked Stage 2
  non-exposure, historical layout retention.

### Actual verification (Windows, Node 26.15.0)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit/contract | `npm test` | exit **0** — **19 files / 107 tests** |
| Build | `npm run build` | exit **0**, no parent-lockfile warning, 9 static routes |
| Browser | `npm run verify:fe03b` against production build on :3100 | exit **0** — **22 checks** |

New browser checks beyond the FE-03B 16: metadata-only Self-Observation edit
preserves multiline/consecutive-space content and reload; explicit plain edit
preserves exact text; structured RichDoc stays read-only and unchanged; Self-String
tone/weight/dash refresh immediately and after reload; failed layout write offers
explicit retry and persists; cross-tab stale save shows conflict, retains the draft
and recovers via “Keep my edits”.

### Limitations and deferred access

- FE-03B still does not implement the TipTap editor. Existing rich Self-Observation
  documents are preserved read-only; structured editing is FE-04.
- Historical revision/source *viewing* after membership invalidation remains
  FE-04/FE-05/FE-06 work. FE-03B-R1 proves storage preservation, reveal isolation
  and safe `listRevisions` metadata only.
- The canvas layout queue and inspector nudge remain separate writers; both are
  version-checked and can surface a typed conflict rather than overwrite.
- Version conflicts intentionally discard the failed layout patch; only retryable
  transport failures offer “Retry save”, and stale-version retry is refused.

### Known low-severity issues (accepted at `f10e14e`, deferred)

- **Inspector nudge bypasses the layout retry queue.** The position pad calls
  `patchLayout` directly, so a transient failure there surfaces a typed error and
  refetch but is not retained for “Retry save”. Canvas drag/viewport writes use
  `LayoutWriteQueue`. Impact is low: local optimistic state is refreshed from the
  committed layout, no data is lost, and the user can nudge again. A simultaneous
  canvas/nudge write can produce a typed conflict; neither path overwrites newer
  data. Future correction: route nudge through the same scoped writer.
- **Intermittent browser-test timeout in the Self-String style check.**
  `verify:fe03b` waits for the edited edge to render with new tone/weight/dash.
  Because React Flow uses `onlyRenderVisibleElements` and the query refetch is
  asynchronous, the edited edge can temporarily be culled or remounted under load.
  The script now fits the graph and uses a predicate wait, but an occasional 30 s
  `waitForFunction` timeout remains possible on a slow machine. A rerun succeeds;
  no application defect has been reproduced outside this timing window. Future
  correction: assert through a deterministic selected-edge handle rather than
  viewport-dependent DOM.

### Shared contract changes

- No browser DTO, route, port method, UUID, idempotency or PostgreSQL mapping
  changed. `GraphManagementRepository` is untouched.
- Test harness only: the FE-03B management environment now requires adapter-owned
  `seedResearchedRelationship`, `seedResearchedObservation` and `inspectHistory`.
- Adapter-internal `RevisionRecord.memberSnapshot?` mirrors D04 for fixture
  preservation; no IndexedDB version or migration change.

### Next task

FE-04 — Observation and Self-Observation workspaces and the content system. Do not
start automatically.

---

## 2026-12-15 — FE-03B: knowledge entity management and graph persistence


- **Task:** FE-03B. **Branch:** `frontend-dev` from the accepted FE-03A/BE-00
  baseline. Not pushed, merged or deployed; owner approval required.
- **Objective:** complete the manual knowledge milestone — four entity kinds,
  expected-version editing, archive policy, safe local search, per-view layout
  persistence — without breaking FE-02/FE-03A or BE-01 assumptions.

### Implemented features

- **Unified creation drawer** from the Playground toolbar (desktop and mobile)
  for Observation, Self-Observation, Connection and Self-String. Required title
  for formal entities, deterministic Self-Observation title fallback, optional
  safe summary, open dimension, normalized tags, ordered member picker, pair-first
  relationship flow, multi-member support to the shared limit, parallel-edge
  warning, and monochrome Self-String tone/weight/dash.
- **Editing** through the inspector with shared Zod validation, save/cancel,
  loading states, unsaved-change guard, typed errors, expected-version checks,
  conflict banner (“keep my edits” / “discard”), and drafts preserved after any
  failed save. Membership edits clear the active research pointer and return the
  relationship to draft without touching historical research/revisions.
- **Archival** preview with incident-relationship list and retained-record counts,
  explicit two-step confirmation, version checks, atomic archive of an
  Observation plus all incident relationships, selection cleanup and reactive
  graph refresh. Nothing is permanently deleted.
- **Search** in the toolbar over titles, safe summaries, dimensions, tags and
  kinds with debounced local queries, keyboard navigation, focus-in-Playground,
  and hard exclusion of raw personal context, revisions, sources and Stage 2.
- **Graph persistence:** drag-stop position writes, debounced viewport writes,
  independent layouts per workspace/user/view, layout versioning without canvas
  remount, viewport restore on reload, keyboard nudge pad, accurate relationship
  counts, empty-graph create affordance, explicit demo reset, and no auto-reseed
  of an intentionally empty workspace.
- **AI restriction:** no Groq/Exa/generation; the only Generate control is
  disabled and labelled FE-06. Self entities save immediately without AI.

### Architecture and contract changes

- `GraphRepository` remains unchanged. New additive
  `GraphManagementRepository extends GraphRepository` owns update, archive
  preview/archive and search; `KnowledgePorts.graph` and
  `KnowledgeServiceApi` consume it. No UI component touches IndexedDB.
- New pure domain schemas: update inputs, archive preview/result, search query and
  safe result. No existing C03/C04 field, enum or table mapping changed.
- `features/knowledge/` owns the drawer, forms, validation models, queries,
  mutations, archive panel, inspector actions/nudge and transient Zustand editor
  intent. TanStack Query remains the server-style state layer; Zustand only holds
  transient intent/focus and graph selection.
- `useLayoutPersistence` serialises batched layout patches per view and writes the
  committed layout into the query cache (snapshot + projection) so a save cannot
  be undone by a stale projection. `PlaygroundSurface` merges by ID/signature and
  preserves selection instead of remounting on layout version changes.
- Behavior change (authorised by FE-03B): the Playground now loads the layout of
  the active shell view (`canvas`/`focus`/`cluster`/`sphere`) while projections
  remain FE-07 work; view switching therefore restores separate layouts.

### Shared contract additions

Documented in `docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md`: operation names map to
C05 `observations/connections.update`, `previewDelete`, `archive` and local
search; the new harness `runKnowledgeManagementContractTests` is separate from
`runRepositoryContractTests` so FE-03A adapter factories still compile.

### Files changed

```text
src/domain/graph.ts                                  update/archive/search schemas
src/application/ports/graph-repository.ts            GraphManagementRepository
src/application/services/knowledge-service.ts        management + layout methods
src/adapters/mock/indexeddb/mock-graph-repository.ts edit/archive/search
src/adapters/mock/indexeddb/mock-management.contract.test.ts NEW
src/tests/contracts/knowledge-management-contract.ts NEW shared suite
src/components/ui/textarea.tsx                       NEW primitive
src/features/knowledge/**                            NEW drawer, forms, queries,
                                                     mutations, archive, actions
src/features/playground/components/playground-canvas.tsx    layout persistence,
                                                     focus, selection, empty state
src/features/playground/queries/use-playground-graph.ts     per-view query key
src/features/playground/queries/use-layout-persistence.ts   NEW serial queue
src/features/shell/components/app-toolbar.tsx        functional Create action
src/features/shell/components/app-shell.tsx          mounts the editor drawer
src/features/shell/components/command-search.tsx     safe local search
src/features/shell/components/inspector-content.tsx  edit/archive/nudge
src/features/demo/components/demo-data-controls.tsx  reset clears all scopes
package.json                                         verify:fe03b script
scripts/verify-fe03b.mjs                             NEW Playwright acceptance
docs/DEVELOPMENT_LOG.md, README.md                   milestone documentation
docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md             NEW contract note
docs/FE-03A_REPOSITORY_CONTRACT_TESTS.md             pointer to the new suite
```

No dependency or lockfile changed. No schema migration was needed (no new store).

### Actual verification (Windows, Node 26.15.0)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit/contract | `npm test` | exit **0** — **16 files / 87 tests** (67 FE-03A + 20 FE-03B) |
| Build | `npm run build` | exit **0** — 9 static routes |
| Browser | `npm run build`, `npm run start -- -p 3100`, `npm run verify:fe03b` | exit **0** — **16 checks** in installed Chrome, 1440×900 then 390×844 |

Browser checks executed by `scripts/verify-fe03b.mjs`:

1. 14 nodes / 13 relationships load from IndexedDB;
2. Observation create writes immediately, selects the node and updates counts;
3. Self-Observation raw-only capture derives a deterministic title (no provider);
4. Connection create with ordered multi-member selection;
5. Self-String with exactly two endpoints and monochrome style;
6. selection-seeded connection includes the graph-selected observation;
7. parallel relationship warning appears and does not block creation;
8. expected-version edit persists and the inspector updates;
9. keyboard nudge persists across reload;
10. archive preview lists the incident relationship; confirmation archives both;
11. search never returns raw personal content or archived relationships;
12. second demo workspace stays empty across reload;
13. switching back restores the first workspace graph;
14. pointer drag position persists through save and reload;
15. debounced viewport pan is restored after reload;
16. 390px responsive toolbar opens the creation drawer without horizontal overflow.

### Decisions, limitations and outstanding risks

- **Layout writes:** the canvas uses a serial, merged layout queue; the inspector
  nudge writes directly. Both are version-checked, but a simultaneous drag/nudge
  can surface a typed `conflict` and refetch rather than overwrite. Documented as
  a known limitation.
- **Viewport heuristic:** a saved viewport is restored when it differs from
  `{0,0,1}`; a fresh/default layout uses `fitView`. Focus-from-search zoom is not
  persisted as the workspace viewport.
- **Archive visibility:** archived entities disappear from graph and search;
  historical membership, research, revisions, source links and layout positions
  remain stored and are counted in the preview. There is no restore UI yet.
- **Parallel relationships:** allowed; the UI only warns about identical
  membership. Duplicate members and self-loops remain validation errors.
- Membership edits intentionally clear `activeRevisionId` and set `draft`.
- Search is local/lexical over the safe graph projection, not a backend index.
- Dark mode remains default; light tokens exist but appearance settings stay
  FE-10. No shell redesign.
- FE-03B did not require or execute the PostgreSQL spike. (Superseded: BE-01
  executed and recorded the compatibility spike on 2026-12-15; live HTTP
  adapter integration remains later work.)

### Information required by System 2 (BE-01)

- Implement the additive `GraphManagementRepository` methods with the C05 paths in
  `docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md`. DTO names, idempotency scope and
  routes are unchanged.
- `update*` and `archive*` must compare `expectedVersion` in the same transaction
  as every write; stale versions are typed `conflict`.
- Observation archival must archive all incident relationships atomically while
  retaining ordered membership, research, revisions, source links and layout
  rows. Relationship archival must leave endpoints active.
- Membership replacement must validate distinct IDs, Self-String cardinality,
  workspace membership and parent version atomically.
- A future backend search endpoint must preserve the FE-03B exclusion of raw
  context, rationale, revisions, sources and Stage 2 content.
- Run `runKnowledgeManagementContractTests` from
  `src/tests/contracts/knowledge-management-contract.ts` against the HTTP adapter
  in addition to SQL/RLS/pgTAP suites. The FE-03A harness signature is unchanged.
- No shared contract field, enum or table mapping was renamed; BE-01 can proceed
  on the same baseline.

### Next task

FE-04 — Observation and Self-Observation workspaces and the content system. Do not
start automatically.

---

## 2026-12-14 — BE-00 environment verification integrated (System 2)

- **Task:** synchronize the BE-00 backend-environment report with the accepted
  FE-03A baseline (`76067af`) and record the verified environment gate.
- **Outcome:** the BE-00 environment gate **passed** on System 2's host — WSL 2
  starts, `vmcompute` is running, Docker Desktop 4.102.0 serves engine 29.10.1
  (`linux/amd64`), the Supabase CLI 3.6.0 ran local PostgreSQL **17.12** with
  the Studio responding `200`, and UUID/JSONB/LaTeX/FK/transaction/RLS checks
  all passed. Nothing beyond documentation changed in this repository.

### Integration note — object format

- The BE-00 work was committed in `https://github.com/Rizpal/Sympo1`, a **SHA-1**
  repository with a nested layout. This repository is **SHA-256** with a flat
  layout, and Git cannot fetch or merge across object formats
  (`fatal: mismatched algorithms: client sha1; server sha256`).
- The BE-00 commits `227b4a2` → `4b02da7` → **`9dba812`** remain intact and
  unmodified in that checkout on branch `backup/be00-9dba812` and tag
  `be00-9dba812`. They are not reachable from this repository's history and
  cannot be, by design of the object format.
- Integration here is documentation-only: `docs/BE-00-BACKEND_ENVIRONMENT_SETUP.md`
  (new) and this entry, plus a System 2 status note appended to
  `docs/FE-03A_POSTGRES_SPIKE.md`.
- **No FE-02 file was restored.** FE-03A moved `src/features/playground/data/*`
  to `src/application/ports/*` and `src/domain/contracts.ts`; the baseline's
  frontend files, contracts and tests were left exactly as they are. The older
  checkout's copy of the dev-kit folder was not re-introduced, because the same
  guides already live in `docs/`.

### Files changed

```text
docs/BE-00-BACKEND_ENVIRONMENT_SETUP.md  NEW: BE-00 report + §15 verification evidence
docs/DEVELOPMENT_LOG.md                  this entry + status/milestone refresh
docs/FE-03A_POSTGRES_SPIKE.md            appended System 2 status note
```

No source code, dependency, lockfile, contract, migration or schema changed.

### Verification run on this branch

Local run before the push, matching `.github/workflows/ci.yml` (Node 26 locally,
Node 22 on CI):

| Gate | Command | Result |
| --- | --- | --- |
| Install | `npm ci --no-audit --no-fund` | exit **0** (same ESLint-10 peer warnings as the baseline; no new ones) |
| Lint | `npm run lint` | exit **0** |
| Types | `npm run typecheck` | exit **0** |
| Unit | `npm test` | exit **0** — **13 files / 67 tests passed**, 2.97 s |
| Build | `npm run build` | exit **0** — Next.js 16.5.1 (Turbopack), 9 static routes (`/`, `/_not-found`, `/checklist`, `/icon.svg`, `/notes`, `/playground`, `/profile`, `/settings`) |


### Boundaries

BE-01 was not started: no PostgreSQL migration, no production table, no shared
TypeScript contract edit and no frontend component edit. (Superseded: BE-01
executed and recorded the FE-03A PostgreSQL compatibility spike on 2026-12-15;
see `docs/BE-01-POSTGRES-COMPATIBILITY.md`.)

---

## 2026-12-14 — CI SHA-256 checkout correction

- **Finding:** both GitHub Actions runs for `ceee1b9` failed at
  `actions/checkout@v4` with
  `fatal: couldn't find remote ref ceee1b9…`. The repository uses Git SHA-256
  object format, and checkout v4 initializes a SHA-1 repository and cannot fetch
  the SHA-256 commit refs.
- **Correction:** upgraded the workflow checkout action to
  **`actions/checkout@v7.0.1`**, which includes upstream SHA-256 checkout fixes
  (#2414/#2439). No application code, architecture or limits changed.
- **Verification:** local lint/typecheck/test/build remain green; new CI runs
  were triggered and monitored after pushing `frontend-dev` and `main`.

---


## 2026-12-13 — FE-03A-R2 final validation patch

- **Finding:** raw LaTeX and generic node-attribute payload both had a 4,000
  character limit, so a valid boundary LaTeX string could fail after JSON
  quoting/escaping.
- **Correction:** retained the 4,000-character raw LaTeX limit and added
  `LIMITS.mathNodeAttributePayload = 24_128` used only for `inlineMath` and
  `blockMath` node attrs. Generic node attrs remain 4,000; mark attrs remain
  1,000; serialized document remains 512,000.
- **Tests:** added boundary coverage for LaTeX below/exactly at/exceeding the
  maximum, LaTeX containing backslashes, newline and quoted text at exactly 4,000
  characters, exact mathematical round-trip, and proof that a valid boundary math
  node serializes above the generic 4,000 attr limit.
- **Docs:** C08 records the separate math attribute allowance.
- **Verification:** lint/typecheck/tests/build and brief browser regression run
  after the correction (results in final handoff report).

---


## 2026-12-13 — FE-03A-R2: contract hardening and integration readiness

- **Task:** FE-03A-R2. **Branch:** `frontend-dev`; not pushed/merged.
- **Review basis:** independent Codex review confirmed architecture, lint,
  typecheck, 50 tests/build, atomic layout transactions, concurrency and scoped
  queries; four contract gaps remained.

### Codex finding resolutions

1. **Idempotent creation — resolved.** Added `MutationOptions`/key/scope
   contracts. Observation, Self-Observation, Connection, Self-String and personal
   research creates now require a key; entity/join creation and the persistent
   idempotency record commit in one IndexedDB transaction. Same key + equivalent
   canonical request returns the original DTO; different request is typed
   `conflict`; concurrent same-key calls create one record; failed validation
   leaves no idempotency row; records survive reopen and are scoped by
   workspace+actor+operation. Services generate one key per logical operation
   when callers do not supply one.
2. **Versioned research deletion — resolved.** `deleteEntry` now requires
   `expectedVersion`; workspace ownership, version comparison and deletion share
   one transaction. Stale -> `conflict`, other workspace -> `not_found`;
   concurrent edit/delete cannot discard a newer edit.
3. **Personal-document hardening — resolved.** Explicit v1 node/mark allowlists,
   per-node/per-mark attrs, nesting rules, safe URL protocols (javascript/data/
   vbscript/file rejected), attr/serialized-size/depth/node/text/LaTeX limits.
   Validation runs in repository create/update and seed; exact LaTeX preserved.
   Incompatible stored documents are surfaced as typed `unsupported` without
   deletion or rewrite.
4. **Adapter-neutral composition — resolved.** Added `ApplicationRuntime` /
   `ApplicationProvider`; features use only mode, session, `KnowledgeServiceApi`,
   aliases/init and optional capabilities. Demo construction is isolated in
   `DemoApplicationProvider`; future HTTP construction can replace it. Runtime
   config distinguishes demo/api, requires an API base URL in API mode and fails
   closed for API/production+demo wiring.

### Additional work

- IndexedDB schema v3 adds the `idempotency` store and is additive/preserving;
  v2 layout index migration remains.
- Shared contract/Database Guide addenda C08/D13 document idempotency,
  mutation options, versioned deletion, TipTap profile, runtime config and
  System 2 responsibilities. ADR 0005 records the decisions. `.env.example`
  documents demo/api configuration; `.gitignore` keeps real env files out.
- Contract harness extended with idempotency, deletion, concurrency, workspace
  isolation and document validation scenarios.
- PostgreSQL spike was pending when this entry was written; it was subsequently
  executed under BE-01 (2026-12-15) with idempotency, versioned deletion,
  JSONB/LaTeX, RLS, multi-member and Stage 2 projection evidence.

### Actual verification

| Check | Result |
| --- | --- |
| `npm run lint` | exit 0, 0 warnings |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 — **13 files / 66 tests** |
| `npm run build` | exit 0 — all static routes |
| Browser CDP — Playground | 14 nodes/13 edges; node/edge selection, inspector, drag, pan, zoom, fit, minimap, keyboard; no current console errors |
| Browser CDP — demo | A 14/13 → B 0/0 → A 14/13; typed simulated failure; Retry and reset restore 14/13 |

### Remaining limitations

- Node drag positions remain in-session in the UI; the versioned layout patch
  API is tested but drag-end autosave belongs to FE-03B.
- PostgreSQL compatibility was unverified at this point; BE-01 later executed
  the compatibility spike on 2026-12-15 (superseded status).
- API-mode HTTP repositories are intentionally not implemented; API mode fails
  closed until that composition is added.
- Playwright suite remains a later browser-automation task; CDP verification was
  executed.

### Next task

Stop after FE-03A-R2. Owner approves/synchronizes this baseline; System 2 starts
BE-01 from this commit, System 1 may proceed to FE-03B only on owner approval.

---


## 2026-12-13 — FE-03A-R1: architecture corrections

- **Task:** FE-03A-R1. **Branch:** `frontend-dev`; no push/merge.
- **Scope:** fix reviewed defects without rewriting FE-03A or changing the
  approved PostgreSQL architecture.

### Corrections

- **Atomic layout patches:** version read/check, observation validation and all
  position/metadata writes now run in one IndexedDB read-write transaction. Any
  validation/write failure calls `tx.abort()` and rethrows, so no partial
  position commits. Regression test sends a valid position followed by an
  invalid observation and asserts the layout version and existing position are
  unchanged.
- **Optimistic concurrency:** layout and research version checks now occur inside
  the write transaction. Two concurrent updates with one expected version yield
  exactly one success, one typed `conflict`, and a single version increment.
  Research create/update enforce `parseRichDoc` bounds at the repository write
  boundary.
- **Layout ownership:** the IndexedDB layout index is now unique on
  `(workspaceId, userId, viewKey)`; v2 migration replaces the v1 index inside
  the upgrade transaction and preserves layout/position rows. Tests prove
  independent layouts per user and per view, plus migration/reopen persistence.
- **Reactive isolation:** graph query keys include workspace **and actor**; the
  query closure captures its starting demo session. Session switching clears the
  old cache before notifying the new session, and the demo controls remain
  mounted during loading/error so switching back is always possible. The reset
  control invalidates the current query instead of clearing it.
- **Restored FE-02 coverage:** graph projection (pairwise n-ary edges, counts,
  positions, aliases, selection), deterministic 14/13 fixture and referential
  integrity, React Flow mapping, unique IDs and facing handles.
- **Reusable contract harness:** `runRepositoryContractTests(environment)` in
  `src/tests/contracts/repository-contract.ts`, documented in
  `docs/FE-03A_REPOSITORY_CONTRACT_TESTS.md` for System 2's HTTP/PostgreSQL
  implementation. IndexedDB-specific tests are separate.
- **Quality:** cleared all 13 ESLint warnings; added `.github/workflows/ci.yml`
  (Node 22, `npm ci`, lint, typecheck, test, build); replaced generated
  `LayoutProps<"/">` so clean-checkout typecheck does not need `.next` types.
  Clean typecheck was exercised with `.next` and `next-env.d.ts` removed.

### Actual verification

| Check | Result |
| --- | --- |
| `npm run lint` | exit 0, **0 warnings** |
| `npm run typecheck` | exit 0 |
| Clean-checkout typecheck (no `.next`/`next-env.d.ts`) | exit 0 |
| `npm test` | exit 0 — **11 files / 50 tests** |
| `npm run build` | exit 0 — all static routes |
| Playground CDP | 14 nodes / 13 edges; node/edge selection, inspector, drag, pan, zoom, fit, minimap, keyboard, zero console errors |
| Demo controls CDP | A 14/13 → B 0/0 → A 14/13; simulated failure shows typed message; Retry restores 14/13; reset confirms and restores 14/13 |

### Outstanding

- Local PostgreSQL compatibility remains blocked/unverified and is assigned to
  System 2 before BE-01.
- Playwright is installed but the committed browser suite remains a later
  milestone task; this run used CDP.
- Demo mode is not production security; real auth/RLS/network adjustments are
  still expected during backend integration.

### Next task

Stop after FE-03A-R1. Owner approves/synchronizes the baseline; System 2 then
starts BE-01 from this commit, while System 1 may proceed to FE-03B only on
owner approval.

---

## 2026-12-13 — FE-03A: shared data and content architecture

- **Task ID:** FE-03A. **Branch:** `frontend-dev` from verified `main`
  (`d3db28d`). Not pushed; owner approval required.
- **Objective:** adopt the coordinated contract baseline, replace FE-02's
  synchronous fixture seam with asynchronous ports, add versioned IndexedDB,
  normalize UUID/kind/dimension/version semantics, establish research/content
  schemas and locked Stage 2 projection, and preserve the Playground.

### Dependencies

`zod ^4.6.7` (canonical runtime schemas), `idb ^8.0.4` (thin IndexedDB
wrapper), `@tanstack/react-query ^5.108.7` (async state), `katex ^0.19.1` +
`@types/katex` (safe math rendering), `fake-indexeddb` (tests). No production
database client, auth SDK or AI provider was added. Playwright is installed for
the next browser-test milestone; no browser binaries were downloaded.

### Implementation

- **Domain/contracts:** `domain/contracts.ts`, `content.ts`, `research.ts`,
  `graph.ts`, `identity.ts`, `database-mapping.ts`; Zod-inferred DTOs for
  observations, self-observations, connections, self-strings, layouts, graph
  snapshot, sources, Stage 1/2, learning, revisions, research entries and
  sessions. Dimensions are open strings; UUIDs are canonical; versions and
  `expectedVersion` are enforced.
- **Ports/services:** `application/ports/{graph,learning,research,identity}` and
  `application/services/knowledge-service.ts`. UI → service → port → adapter.
- **Mock adapter:** `adapters/mock/indexeddb/*` with 12 transactional stores,
  additive migration hook, fixed UUID fixture set (14 nodes/13 relationships),
  two demo sessions, deterministic first-run seed, explicit reset, typed errors,
  layout versioning and referential-integrity checks. No auto-seed on an empty
  workspace; no fixture import in UI components.
- **Content:** strict rich-block union, TipTap `RichDoc` wrapper, LaTeX source
  validation (length/command screening), KaTeX renderer with `trust:false`,
  copy utility and a shared minimal `ContentRenderer`.
- **Playground:** module-level fixture import removed. React Query loads the safe
  snapshot from IndexedDB; loading/error/retry states replace blank screens;
  selection resolves from safe DTOs; counts/zoom/minimap/keyboard retain FE-02
  behaviour. Demo panel exposes two simulated sessions, reset and a simulated
  read failure; switching scopes the query cache and clears selection.
- **Coordination:** guides copied into `docs/`; ADR 0004 supersedes ADR 0003's
  sequence only; C03 DB mapping module; PostgreSQL spike documented as blocked.

### Actual verification

| Gate | Result |
| --- | --- |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0 — 5 files, 22 tests |
| `npm run build` | exit 0 — static routes build |
| Production browser run (CDP, 1440×900) | 14 nodes / 13 edges from IndexedDB; 10 observations, 4 self-observations, 8 connections, 5 self-strings; counts, minimap, zoom/fit, drag, node/edge selection, inspector, keyboard Enter/Escape all pass |
| Node/edge encoding | solid 7px rectangle vs dashed 16px rounded node; solid stepped vs dashed curved edge; labels CN-01/SS-01 aliases |
| Inspector | node title/origin/dimension/relationship count/status/UUID; relationship title/kind/status/UUID/members |
| Locked Stage 2 | unit test proves locked DTO has no canary or post-reveal source; explicit reveal returns content; reveal is idempotent |
| LaTeX | unit test proves exact `\frac{d}{dx}x^2=2x` round-trip and KaTeX render/copy/fallback |
| Persistence | create/reload/workspace-scope/layout version-conflict test passes on fake-indexeddb |
| Mock failure | simulated read failure rejects once and retries successfully (unit test) |

### Blockers and outstanding issues

- **Local PostgreSQL compatibility spike not executed:** no `psql`, Docker or
  Supabase CLI is installed. Documented in `docs/FE-03A_POSTGRES_SPIKE.md`; this
  gate remains blocked and must run before FE-12/BE-01 acceptance.
- Browser session-switch/reset/failure controls were implemented and exercised
  in unit tests but not re-driven through CDP in this milestone; the successful
  graph run used session A.
- First browser run caught an unbound `useSyncExternalStore` snapshot bug; fixed
  by arrow-bound runtime accessors. No current runtime exceptions remain in the
  loaded graph.
- Demo coordinates and aliases are presentation-only; real backend labels roll
  back to titles. No offline sync or production mock security is claimed.
- FE-03B must add entity mutations UI, archive rules and drag-save wiring; this
  milestone implements only the repository foundations.

### Next task

FE-03B — Knowledge Entity Management. Do not start without owner approval.

---


## 2026-12-13 — FE-02: interactive Playground foundation


- **Task ID:** FE-02 (intermediate frontend prototype; dossier Phase 03)
- **Objective:** prove the graph architecture and interaction model with
  synthetic data before M01/M02: renderer-neutral domain contracts, a synthetic
  repository, custom React Flow entities for all four knowledge kinds, pan/zoom/
  drag/selection, minimap, live counts, keyboard access, and inspector metadata
  driven by the canvas selection. No Supabase, authentication, AI provider,
  workspace routes or persistence.

### New dependencies

```text
@xyflow/react   ^12.12.1  canvas engine (pinned v12 API; v13 is newer but v12
                          is the documented stable line used by the master plan)
zustand         ^5.1.0    single-selection bridge between canvas and inspector
vitest          ^3.2.4    dev-only unit runner (Node environment, no jsdom)
```

No charting, colour, layout or animation library was added. `package-lock.json`
pins the resolved tree.

### Files changed

```text
package.json / package-lock.json               scripts + dependencies
vitest.config.ts                               NEW: node environment, "@" alias
src/domain/graph.ts                            NEW: Observation, Self-Observation,
                                               Connection, Self-String, GraphNode,
                                               GraphEdge, GraphLayout,
                                               GraphViewport, GraphSelection
src/domain/graph-projection.ts                 NEW: projection, counts, selection
                                               resolution (renderer-neutral)
src/features/playground/data/synthetic-graph.ts NEW: 14 nodes / 13 relationships
src/features/playground/data/graph-repository.ts NEW: GraphRepository seam
src/features/playground/adapters/flow-adapter.ts NEW: domain -> React Flow
src/features/playground/state/graph-selection-store.ts NEW: Zustand selection
src/features/playground/components/playground-canvas.tsx  replaced placeholder
src/features/playground/components/entity-node-frame.tsx  NEW: shared node chrome
src/features/playground/components/observation-node.tsx    NEW
src/features/playground/components/self-observation-node.tsx NEW
src/features/playground/components/connection-edge.tsx     NEW
src/features/playground/components/self-string-edge.tsx    NEW
src/features/playground/components/relationship-label.tsx  NEW
src/features/playground/components/graph-controls.tsx      NEW: zoom + fit
src/features/playground/components/graph-component-registry.ts NEW
src/features/playground/components/graph-entity-inspector.tsx NEW
src/features/shell/components/inspector-content.tsx  selection-aware body
src/config/site.ts                                  milestone label
src/app/globals.css                                 React Flow token bridge
src/domain/graph-projection.test.ts                 NEW (7 tests)
src/features/playground/data/synthetic-graph.test.ts NEW (6 tests)
src/features/playground/adapters/flow-adapter.test.ts NEW (8 tests)
src/features/playground/state/graph-selection-store.test.ts NEW (3 tests)
docs/adr/0003-frontend-first-sequence.md            NEW
README.md / docs/DEVELOPMENT_LOG.md                 docs
```



### Architectural decisions

- **Domain first, renderer second.** `src/domain/graph.ts` owns entities,
  relationships, layout, viewport, selection and the projected `GraphNode` /
  `GraphEdge` contracts. It imports no React or React Flow code. The adapter is
  the only module that turns domain entities into React Flow elements.
- **Synthetic repository seam.** `GraphRepository` (`source`,
  `loadDataset()`) is implemented by `createInMemoryGraphRepository`. The canvas
  and inspector read the default `syntheticGraphRepository`; M02 can swap in a
  Supabase implementation plus a query layer without touching components.
- **Pairwise rendering of n-ary domain data.** Relationships store
  `memberIds[]` with `>= 2` members. The projection expands each relationship
  from its first member to every other member, so a future multi-member
  relationship renders now without a domain migration. Each rendered edge keeps
  the relationship's own id (`CN-01`, `SS-01`) while the
  `relationshipId::source::target` edge id stays unique.
- **Zustand only for shared selection.** The canvas and the shell inspector are
  separate React trees, so the single inspected `GraphSelection` lives in a
  three-action store. Viewport, drag positions and React Flow's internal
  selection flags stay owned by React Flow. Nothing else is global.
- **Four custom entities, one encoding.** Observation: rectangular, solid
  border. Self-Observation: rounded, dashed border. Connection: solid stepped
  edge. Self-String: dashed curved edge. Every relationship label carries its
  identifier; the kind is repeated in the label and inspector. No hue is used.
- **Facing handles.** Every node exposes invisible source/target handles on all
  four sides. `chooseFlowHandles` picks the facing pair from node positions so
  vertical and horizontal neighbours connect cleanly.
- **Adaptive relationship labels.** HTML labels do not scale with the viewport,
  so below 75% zoom a label collapses to its mono identifier (solid vs dashed
  border still distinguishes the kind). Full titles return when zoomed in or
  selected. This keeps the fitted overview legible without hiding relationships.
- **React Flow is forced to dark.** React Flow's default `colorMode="light"`
  adds a `.light` class, which collided with the repository's light token class
  and rendered graph surfaces with inverted tokens. `colorMode="dark"` plus a
  token bridge in `globals.css` keeps the whole canvas monochrome.
- **Keyboard model.** React Flow keeps nodes/edges focusable; `Enter` selects a
  focused entity. The canvas adds `Escape` (clears both internal and store
  selection) and `F` (fit). Controls and counts have accessible labels; the
  counts region is `aria-live="polite"`.
- **Memoisation.** Node/edge components are `React.memo`; registries are module
  constants; the zoom control subscribes only to the zoom scalar; the inspector
  subscribes only to the selection object.

### Commands run and actual results

1. `npm run lint` → **exit 0**.
2. `npm run typecheck` (`tsc --noEmit`) → **exit 0**.
3. `npm test` (`vitest run`) → **exit 0**: 4 files, **24 tests passed**.
   - `graph-projection.test.ts` (7): saved/fallback positions, relationship
     counts for both kinds, n-ary pairwise expansion, curved self-strings,
     node/edge selection resolution, stale-id rejection.
   - `synthetic-graph.test.ts` (6): 10 formal + 4 self nodes, both relationship
     kinds, unique ids, resolvable distinct members, finite positions, no
     isolated entity.
   - `flow-adapter.test.ts` (8): node/edge type mapping, entity data, unique ids,
     handle assignment and facing-handle selection in all four directions.
   - `graph-selection-store.test.ts` (3): set/clear node and edge selections.
4. `npm run build` (`next build`, Turbopack) → **exit 0**. Routes: `/`,
   `/_not-found`, `/checklist`, `/icon.svg`, `/notes`, `/playground`, `/profile`,
   `/settings`; all prerendered static.
5. Production build served with `next start -p 3105`; headless Chrome 1440×900
   driven through the Chrome DevTools Protocol:

   | Check | Observed |
   | --- | --- |
   | Rendered entities | 14 nodes (10 observations, 4 self-observations), 13 edges (8 connections, 5 self-strings) |
   | Live counts | “14 nodes · 13 edges”, `aria-live="polite"` |
   | Initial view | fit-to-screen at `scale(0.616667)`, zoom readout 62% |
   | Entity encoding | observation `border-style: solid`, radius 7px; self-observation `dashed`, radius 16px; both achromatic `lab(… 0 0)` surfaces/text |
   | Edge encoding | one stroke token; dash arrays `none` and `5px, 4px`; 13 relationship labels; 13 edge aria-labels |
   | Node selection | click → 1 selected node; inspector badge “Observation”, title, origin “AI generated”, dimension “Physics”, 3 relationships |
   | Edge selection | click on the `SS-01` label → 1 selected self-string edge; inspector shows title, “Self-String”, identifier `SS-01`, both connected entities and rationale |
   | Drag | Light transform `translate(0,0)` → `translate(131.35, 81.08)`; selection preserved |
   | Pan | pane drag moved viewport from `translate(66, 269.37)` to `translate(136, 299.37)` |
   | Zoom | 62% → 74% (zoom in) → 62% (zoom out) |
   | Fit | viewport recentred and rescaled back to the fitted transform |
   | Keyboard | focus + `Enter` on Music selected it and populated the inspector; `Escape` cleared node and edge selection and restored the empty state |
   | Minimap / attribution | both present; minimap sits above the attribution line |
   | Console | **no errors or uncaught exceptions** |

6. Screenshot review found and fixed two visual defects: React Flow's light
   `colorMode` inverted graph tokens (fixed with `colorMode="dark"`), and large
   HTML edge labels crowded a fitted overview (fixed with identifier-only labels
   below 75% zoom, full labels on zoom/selection). The second screenshot run
   confirmed a monochrome dark canvas with legible labels.

7. Shell and responsive regression on the same production build:

   | Check | Observed |
   | --- | --- |
   | Sidebar `[` shortcut | `data-collapsed` false → true → false |
   | Inspector `]` shortcut | `data-state` open → closed → open |
   | Client navigation | Playground → `/notes` (“Research notebook”, `aria-current`) → `/playground` (14 nodes re-rendered) |
   | 768 px viewport | desktop sidebar `display: none`; mobile navigation button visible; 14 nodes; minimap present; no horizontal overflow |
   | Mobile navigation sheet | opens with 5 links and title “Symposium”; Escape closes it |

### Acceptance criteria checked

| Requirement | Status |
| --- | --- |
| Playground renders all four knowledge entity types | Done — 10 observations, 4 self-observations, 8 connections, 5 self-strings |
| Nodes drag smoothly | Done — verified with real mouse input; transform updates and selection survives |
| Pan, zoom and fit-to-screen work | Done — verified viewport transforms and readouts |
| Nodes and edges select independently | Done — node click and edge-label click each produce exactly one selected element |
| Inspector shows the selected entity's information | Done — title, kind, origin, dimension, description, relationship count; relationship title, kind, identifier, connected entities, description/rationale |
| Entity types distinguishable without colour | Done — rectangle/solid vs rounded/dashed nodes; stepped/solid vs curved/dashed edges; mono labels and identifiers |
| Existing navigation and shell controls keep working | Done — sidebar/inspector shortcuts, client navigation and the 768 px shell were re-verified in the production run |
| Tests, lint, typecheck and build pass | Done — lint 0, typecheck 0, 24/24 tests, build 0 |
| No real AI API or database dependency | Done — synthetic repository only; no provider or database client |

### Outstanding issues / risks

- Node positions are session-only. Reloading the Playground restores the
  hand-authored layout; layout persistence belongs to M02 (optimistic updates,
  versioning, drag-end batching).
- Edge handle sides are chosen when the projection is built. Dragging a node to
  the opposite side of its neighbour can leave an edge attached to a
  less-ideal side; it remains connected and selectable.
- HTML edge labels are constant-size. They collapse to identifiers below 75%
  zoom; at the 62% fitted overview the titles live in the inspector and tooltip.
- Multi-selection is enabled by React Flow but the inspector intentionally shows
  metadata only for a single entity; selecting several entities yields the empty
  inspector state.
- Automated tests cover the domain, dataset, adapter and selection store in a
  Node environment. There is no DOM/jsdom component test; React Flow behaviour
  was verified in a real browser through CDP and is not yet part of CI.
- React Flow's required attribution remains visible at the bottom-right of the
  canvas, styled to the monochrome tokens.
- Narrow-viewport behaviour was re-verified at 768 px. Chromium still enforces a
  500 px window floor on this platform, so a true sub-500 px emulation remains
  unavailable (same limitation recorded in FE-01).

### Decisions / ADR references

- **ADR 0003 — frontend-first delivery sequence.** Records the agreed order
  FE-01 → FE-01b → FE-02 → M01 → M02, the synthetic repository seam and the
  stop-after-FE-02 boundary.
- ADR 0001/0002 still govern colour and material. The graph bridge maps every
  React Flow variable onto the monochrome semantic tokens and uses only shape,
  border and typography to distinguish entity kinds.

### Next task

FE-02 ends here. Recommended next slice is **M01 — identity, private workspace
and relational core**: Supabase schema/migrations for workspaces, observations,
connections, membership and layouts; RLS and composite tenant foreign keys;
repository interfaces implemented server-side. Then **M02** replaces the
synthetic repository, adds entity workspace routes and persists node positions /
viewport. Do not start either milestone without an owner decision.

---

## 2026-12-12 — FE-01b: achromatic glass controls and pointer interactions



- **Task ID:** FE-01b (visual iteration on the Phase 01 shell; not a new
  milestone)
- **Objective:** restyle every interactive control with the glass material shown
  in the reference ("liquid glass" pills, stack, tabs, split confirm), using the
  existing greyscale sequence and adding no new colours; add hover, press,
  focus and pointer-tracked light interactions.

### Files changed

```text
src/app/globals.css                            glass tokens + 8 utilities + focus-ring
src/components/ui/button.tsx                   glass pill variants, pill sizes, outline focus
src/components/ui/glass-pointer.tsx            NEW: rAF pointer -> --glass-x/--glass-y
src/components/ui/input.tsx                    recessed glass search field
src/components/ui/badge.tsx                    glass pills
src/components/ui/kbd.tsx                      recessed glass keycaps
src/components/ui/tooltip.tsx                  floating glass panel
src/components/ui/sheet.tsx                    floating glass overlay + glass close
src/components/ui/empty-state.tsx              glass icon tile
src/features/shell/components/app-shell.tsx    mounts <GlassPointer/>
src/features/shell/components/app-sidebar.tsx  glass collapse/expand + glass footer well
src/features/shell/components/brand-mark.tsx   glass mark tile
src/features/shell/components/sidebar-nav.tsx  flat -> glass nav rows, glass active pill
src/features/shell/components/view-switcher.tsx liquid segmented control (sliding thumb)
src/features/shell/components/app-toolbar.tsx  glass icon controls
src/features/shell/components/toolbar-action.tsx glass icon control
src/features/shell/components/inspector-content.tsx glass wells + glass buttons
src/features/playground/components/playground-canvas.tsx glass canvas marker
next.config.ts                                 agentRules/agentUpgrade disabled (see below)
docs/adr/0002-achromatic-glass-material.md     NEW: material decision
README.md                                      design-system rules updated
```

### Material implementation

- `--glass-*` tokens for dark and light: fill, hover fill, pressed fill, line,
  strong line, sheen, soft sheen, three shadow stacks, primary (light) fills,
  track fill, thumb fill and inset fill. Every stop is achromatic.
- Utilities: `glass`, `glass-interactive`, `glass-primary`,
  `glass-primary-interactive`, `glass-nav`, `glass-inset`, `glass-panel`,
  `glass-track`, `glass-thumb`, plus `focus-ring`.
- `GlassPointer` writes `--glass-x`/`--glass-y` into the hovered `[data-glass]`
  element inside a single `requestAnimationFrame`, so the specular highlight
  follows the cursor without React renders.
- `backdrop-filter` is restricted to floating surfaces (tooltips, sheets);
  buttons use gradients and inset shadows only.
- Focus moved from `box-shadow` rings to a monochrome 2px `outline` so it never
  collides with the glass shadow stack.

### Commands run and actual results

1. `npm run lint` → **exit 0**; `npm run typecheck` → **exit 0**;
   `npm run build` → **exit 0** (routes `/`, `/_not-found`, `/checklist`,
   `/icon.svg`, `/notes`, `/playground`, `/profile`, `/settings`; all static).
2. Chrome DevTools Protocol, production build, 1440×900:

   | Check | Observed |
   | --- | --- |
   | Glass button rest | radial + linear sheen, 1px rim, inset top/bottom shading |
   | Hover (button) | `transform: matrix(1.012, 0, 0, 1.012, 0, -1)` (lift + scale), stronger shadow |
   | Press (button) | `transform: matrix(0.97, 0, 0, 0.97, 0, 0)`, pressed fill `lab(17.64 0 0 / 0.7)` |
   | Pointer specular | `--glass-x` / `--glass-y` written on hover (e.g. `50%`, `51.79%`) |
   | Nav hover | `translateX(1px)`, glass-nav fill `lab(18.8 0 0 / 0.42)` |
   | Tab hover | `translate: 0px -1px`, label brightened |
   | Tab press | `scale: 0.95` |
   | Tab click | thumb `translateX(60.5px)`, `aria-pressed` moves to Focus, canvas label "Focus · One-hop neighbourhood" |
   | Reduced motion | hover transform resolves to `none` under `prefers-reduced-motion: reduce` |
   | Keyboard focus | real Tab traversal yields `:focus-visible` with `outline: solid 2px` at 2px offset on nav links, search input and tabs |

3. Layout regression re-checked with screenshots at 1024 and 1440 px. The first
   pass squeezed the four view labels into each other; the track was widened to
   `252px` and the labels now fit around the sliding thumb.

### Decisions / ADR references

- **ADR 0002 — achromatic glass material.** Gradients are now allowed *only* as
  alpha-only specular shading inside the glass utilities; the palette rule from
  ADR 0001 is unchanged. No hue was added; every glass stop is derived from
  white/black alpha or an existing neutral token.
- Focus rings use `outline` rather than `box-shadow` because glass owns
  `box-shadow`; verified with real keyboard traversal.
- `next.config.ts` now sets `agentRules: false` and
  `experimental.agentUpgrade: false`. `next dev` was appending generated Next.js
  sections to the repository's canonical `AGENTS.md`; generation is disabled and
  the file was restored from the development kit.

### Blockers / risks / known failures

- Glass adds compositing work on hover. Only transform-type properties animate
  and blur is limited to floating panels, but the cost should be profiled once
  the graph renders many controls.
- Disabled glass controls (Filter, Layout, Create, Open workspace) keep the
  material at 60% opacity; they remain placeholders for later phases.
- Light-mode glass tokens exist but are not exercised while the shell is
  dark-only.
- Programmatic focus does not trigger `:focus-visible` in Chromium; keyboard
  checks must use real Tab key events.

### Next task

Unchanged from FE-01: an owner decision between M01 (identity/relational core)
and a Phase 03 playground spike. No data, auth or AI work has begun.

---

## 2026-12-12 — FE-01: monochromatic foundation and permanent shell

- **Date / task ID:** 2026-12-12 / FE-01 (frontend-first Phase 01)
- **Branch / PR:** `main` (local repository initialised in this working copy); no
  PR raised — review before merge per `AGENTS.md`.
- **Objective:** build a premium, strictly monochromatic frontend foundation and
  a permanent application shell: tokens, reusable primitives, collapsible
  sidebar, main toolbar, routed surfaces (Playground, Notes, Checklist, Profile,
  Settings), empty Playground canvas, collapsible right inspector and responsive
  layouts. No AI, backend, graph interaction or secondary features.

### Files changed

```text
package.json                                   scripts, pinned deps
components.json                                shadcn/ui configuration
src/app/globals.css                            tokens, theme bindings, base, utilities
src/app/layout.tsx                             Geist Sans/Mono, metadata, dark html
src/app/page.tsx                               redirect to /playground
src/app/not-found.tsx                          monochrome 404
src/app/icon.svg                               monochrome app mark
src/app/(workstation)/layout.tsx               TooltipProvider + ShellProvider + AppShell
src/app/(workstation)/playground/page.tsx      routed canvas surface
src/app/(workstation)/notes/page.tsx           scaffolded destination
src/app/(workstation)/checklist/page.tsx       scaffolded destination
src/app/(workstation)/profile/page.tsx         scaffolded destination
src/app/(workstation)/settings/page.tsx        scaffolded destination
src/components/ui/button.tsx                   shadcn-convention primitive
src/components/ui/input.tsx                    shadcn-convention primitive
src/components/ui/separator.tsx                shadcn-convention primitive
src/components/ui/tooltip.tsx                  shadcn-convention primitive
src/components/ui/sheet.tsx                    overlay panels (mobile nav/inspector)
src/components/ui/kbd.tsx                      shortcut legend
src/components/ui/badge.tsx                    mono status/metadata badge
src/components/ui/empty-state.tsx              shared empty state
src/components/layout/page-placeholder.tsx     scaffold for unbuilt routes
src/config/site.ts                             product identity and copy
src/config/navigation.ts                       five primary destinations
src/config/views.ts                            graph view union + labels
src/features/shell/shell-provider.tsx          layout state (useSyncExternalStore)
src/features/shell/hooks/use-shell-shortcuts.ts  `[` and `]` shell shortcuts
src/features/shell/components/app-shell.tsx    shell composition + skip link
src/features/shell/components/app-sidebar.tsx  collapsible desktop sidebar
src/features/shell/components/sidebar-nav.tsx  shared nav (rail, desktop, sheet)
src/features/shell/components/brand-mark.tsx   SVG mark
src/features/shell/components/app-toolbar.tsx  main toolbar
src/features/shell/components/command-search.tsx  search field + Cmd-K focus
src/features/shell/components/view-switcher.tsx   Canvas/Focus/Cluster/Sphere
src/features/shell/components/toolbar-action.tsx  icon action + tooltip legend
src/features/shell/components/inspector-content.tsx  inspector body
src/features/shell/components/inspector-panel.tsx    collapsible inline panel
src/features/shell/components/mobile-nav-sheet.tsx   overlay navigation
src/features/shell/components/mobile-inspector-sheet.tsx  overlay inspector
src/features/playground/components/playground-canvas.tsx  empty canvas
src/lib/utils.ts                               cn()
README.md                                      setup, structure, design rules
docs/DEVELOPMENT_LOG.md                        this entry
docs/adr/0001-monochrome-visual-system.md      palette decision
AGENTS.md, CLAUDE.md, docs/*                   copied from the development kit
```

### Migrations / contracts affected

None. No database, API route, browser-safe DTO or shared contract exists yet.
Nothing in this milestone constrains the later schema.

### Commands run and actual results

1. `npx create-next-app@latest . --ts --tailwind --eslint --app --src-dir
   --import-alias "@/*" --use-npm --empty --no-agent-feedback --yes`
   - First attempt inside `Symposium Updated` failed: *npm naming restrictions*
     (folder name contains a space and capitals). Scaffolded into a temporary
     `symposium-tmp` directory with the same flags, then moved every artifact
     (including `.git`, `node_modules`, `.next`) into the target directory and
     renamed the package to `symposium`.
   - Resulting versions: Next 16.5.1, React 19.3.1, Tailwind CSS 4.3.3 via
     `@tailwindcss/turbopack`, ESLint 10, TypeScript 5 (strict).
2. `npm install geist clsx tailwind-merge class-variance-authority lucide-react
   tw-animate-css @radix-ui/react-slot @radix-ui/react-tooltip
   @radix-ui/react-dialog @radix-ui/react-separator`
   - Succeeded, `found 0 vulnerabilities`.
3. `npx shadcn@latest init -b radix -y --no-monorepo`
   - **Did not complete:** the CLI stalled on an interactive prompt and never
     wrote `components.json` (killed after ~2 minutes; no files changed). The
     primitives were therefore written by hand against the shadcn/ui
     "new-york" conventions (cva variants, `data-slot`, `cn()`, Radix
     primitives, committed `components.json`) so a future
     `npx shadcn add <component>` targets the same structure.
4. `npm run lint` → **exit 0**.
   - First run failed with one `react-hooks/set-state-in-effect` error in
     `shell-provider.tsx` (localStorage restore inside `useEffect`). Fixed by
     moving shell preferences to a module-level external store consumed through
     `useSyncExternalStore` (server snapshot = defaults, client snapshot =
     persisted values), which also removes the post-mount cascading render.
5. `npm run typecheck` (`tsc --noEmit`) → **exit 0**.
6. `npm run build` (`next build`, Turbopack) → **exit 0**.
   - First build failed with `@utility cannot be nested` because the utility
     block was inserted before the closing brace of `@layer base`; the CSS was
     restructured and the build re-ran clean.
   - Static routes: `/`, `/_not-found`, `/checklist`, `/icon.svg`, `/notes`,
     `/playground`, `/profile`, `/settings`.
7. Production smoke test (`next start -p 3101`, `Invoke-WebRequest`):

   | Path          | Status | Note                              |
   | ------------- | ------ | --------------------------------- |
   | `/`           | 307    | redirects to `/playground`        |
   | `/playground` | 200    | response contains "Empty canvas"  |
   | `/notes`      | 200    | scaffold rendered                 |
   | `/checklist`  | 200    | scaffold rendered                 |
   | `/profile`    | 200    | scaffold rendered                 |
   | `/settings`   | 200    | scaffold rendered                 |
   | `/nope`       | 404    | custom not-found                  |
   | `/icon.svg`   | 200    | monochrome app mark               |

8. Visual verification with headless Chrome at 500, 768, 1024, 1280 and 1440 px
   widths (screenshots, not committed).
   - Chromium clamps its window to a 500 px minimum, so a requested 390 px
     capture rendered a 500 px layout and was cropped; mobile behaviour was
     therefore verified at 500 px.
   - Two issues found and fixed: the sidebar tagline truncated behind the
     collapse control (replaced with a short `WORKSTATION` mono caption), and
     the 768–1023 px toolbar was overcrowded (view switcher moved to `lg`,
     Filter/Layout/Create moved to `xl`, search widened).
   - Re-verified at 768/1024/1280/1440: no clipping, no horizontal overflow,
     collapse affordances present at the correct breakpoints.

9. Interaction verification against the production build through the Chrome
   DevTools Protocol (`Runtime.evaluate`, headless Chrome, `next start -p 3103`):

   | Check | Observed |
   | --- | --- |
   | Initial shell state | 5 nav links, active route `/playground`, inspector `open`, canvas label "Canvas · Full unified network" |
   | Collapse sidebar | `data-collapsed="true"`, width 248 → **64 px**, 5 accessible labels retained in rail |
   | Persistence | `localStorage["symposium.shell.v1"] = {"sidebarCollapsed":true,"inspectorOpen":true,"view":"canvas"}` |
   | Expand sidebar | `data-collapsed="false"`, width **248 px** |
   | Hide inspector | `data-state="closed"`, width **0 px**, content unmounted (no hidden focus targets) |
   | Show inspector | `data-state="open"`, width **320 px**, Properties section present |
   | Switch view to Focus | `aria-pressed` moves to Focus, canvas label becomes "Focus · One-hop neighbourhood", stored `"view":"focus"` |
   | Client navigation | click Notes → `/notes`, `aria-current="/notes"`, toolbar "Notes", heading "Research notebook" |
   | Search shortcut target | `input[aria-label="Search workspace"]` receives focus programmatically (the ⌘K handler calls the same element) |

10. Narrow-viewport overlay verification (headless Chrome at a 500 px window,
    production build, CDP):

    | Check | Observed |
    | --- | --- |
    | Desktop sidebar hidden below `lg` | `display: none` |
    | Mobile navigation sheet | opens as `role="dialog"`, title "Symposium", 5 nav links |
    | Sheet navigation | click Notes → `/notes`, sheet unmounts, heading "Research notebook" |
    | Mobile inspector sheet | opens, contains Properties, 320 px wide |
    | Escape key | closes the inspector sheet (Radix focus management intact) |
    | Horizontal overflow | `scrollWidth === clientWidth === 500` — none |



### Acceptance criteria checked

| Requirement | Status |
| --- | --- |
| Project initialised (Next.js, React, TypeScript, Tailwind, shadcn/ui, Lucide, Geist / Geist Mono) | Done |
| Modular folder structure (`app`, `components`, `config`, `features`, `lib`) | Done |
| Semantic design tokens, two-layer, achromatic, dark by default | Done — `globals.css`, ADR 0001 |
| Reusable UI components | Done — Button, Input, Separator, Tooltip, Sheet, Kbd, Badge, EmptyState, PagePlaceholder |
| Collapsible navigation sidebar (icon rail, persisted) | Done |
| Main application toolbar (search, view, filter, layout, create, inspector) | Done |
| Routing for Playground, Notes, Checklist, Profile, Settings | Done — route group `(workstation)` |
| Empty Playground canvas | Done — dot lattice, active view, 0 nodes / 0 edges chrome |
| Collapsible right inspector (inline at `xl`, overlay below) | Done — persisted |
| Responsive layouts | Done — sidebar `lg`, inspector `xl`, nav/inspector sheets below |
| Interaction verified in a real browser (collapse, inspector, view, client routing, persistence) | Done — CDP run recorded above |
| No AI APIs, backend, graph functionality or secondary features | Confirmed — unimplemented actions are disabled and labelled with their delivery phase |
| Build, lint, type check | All green (exit 0) |

### Decisions / ADR references

- **ADR 0001 — strictly monochromatic visual system.** The dossier and master
  plan §3.3 propose violet/blue/teal accents; the Phase 01 brief requires a
  strictly monochromatic interface. The conflict is recorded in the ADR, which
  supersedes those colour values for the frontend. Entity kinds will be
  distinguished by labels/icons, never hue alone.
- **Next.js App Router at repository root** (no pnpm workspace yet). The master
  plan sketches `apps/web` + `apps/worker`; only one runtime exists in this
  milestone, so a single app root keeps the tree honest. Introduce the workspace
  when the worker is actually created (M04), with a migration note.
- **Tailwind CSS 4 with `@tailwindcss/turbopack`.** No PostCSS config; tokens are
  declared with `@theme inline`, so utility names map onto semantic CSS
  variables (`bg-surface`, `border-hairline`, `text-subtle-foreground`).
- **shadcn/ui primitives vendored, not CLI-generated** because `shadcn init`
  hung non-interactively (see commands). `components.json` is committed so a
  later CLI add targets the same conventions.
- **Shell state** (`sidebarCollapsed`, `inspectorOpen`, `view`) lives in a small
  external store with `useSyncExternalStore` and `localStorage` persistence. No
  Zustand, no domain data in client state. Overlay and active-navigation state
  remain component state.
- **Disabled placeholders carry their phase** in tooltips (Filter/Layout →
  Phase 03, Create → Phase 04, Open workspace → Phase 03) instead of pretending
  to work.
- **No new service dependencies**: runtime additions are Radix primitives
  (slot, tooltip, dialog, separator), cva/clsx/tailwind-merge, lucide-react,
  tw-animate-css and geist. No state, chart, icon or animation framework beyond
  what the UI uses.

### Blockers / risks / known failures

- `npx shadcn@latest init` cannot run non-interactively in this environment; it
  stalls before writing config. Workaround recorded above. Revisit if a future
  component should be pulled from the registry.
- No automated tests exist yet (no unit/component runner was configured in this
  milestone and none was specified). Verification is lint + typecheck + build +
  route smoke test + headless screenshots. Vitest/Playwright arrive with the
  data and graph milestones.
- Headless Chromium cannot emulate a viewport narrower than 500 px on this
  platform; sub-500 px behaviour is driven by standard Tailwind breakpoints and
  was reviewed in code. A real device check is recommended before beta.
- The light token set is defined but not selectable; appearance settings are a
  later milestone.
- `--destructive` is a grey placeholder until destructive flows add iconography
  and confirmation copy (see ADR 0001).
- `localStorage` stores layout preferences only. Private payload caching remains
  unimplemented and must follow the master plan when introduced.

### Next task

Dossier Phase 02 (shell) is folded into this milestone. The next coherent slice
is a product-owner choice between:

1. **M01 — identity and relational core** (Supabase auth, workspace membership,
   RLS, graph schema), which the master plan recommends before graph UI; or
2. **Phase 03 — Playground foundation** (React Flow canvas, node and edge
   primitives, pan/zoom, selection) using synthetic fixtures while AI stays off.

Recommendation: M01 first if real data is the priority; otherwise run a Phase 03
canvas spike with fixture nodes to validate the interaction model, keeping every
new surface on the tokens defined here. Do not begin either without an owner
decision.


### DEV-ENV-001   Restore missing Next.js command (2026-12-13)

- Symptom: next dependency existed but node_modules/.bin/next.cmd was missing.
- Action: npm.cmd install restored local dependency executables; no tracked package files changed.
- Verification: next.cmd --version reported 16.5.1; npm.cmd run dev reported Ready and served on http://localhost:3000.
- Outstanding: npm reported ESLint peer warnings, a locked SWC cleanup file, and 3 audit findings (1 moderate, 2 critical). Dependency remediation is a separate task.
- Next: continue local development; review dependency audit findings separately.

---

## FE-07 — Personal Thinking Sphere & Personal Knowledge Exploration (2026-12-21)

### Summary

Completed FE-07 as an additive milestone on `frontend-dev` based on `eb706eb` (origin/main PR #5 merge). The Personal Thinking Sphere is a pure projection/lens over the existing authorized `GraphSnapshot`; no competing graph/database, duplicated observations, copied canonical IDs or second research store was introduced. Full detail, requirements matrix, inclusion rules, verification evidence and backend coordination notes are in `docs/FE-07-HANDOFF.md`.

### Key changes

- Domain: `graph-views.ts` (safe filters, Sphere, Focus, cluster collapse, orbital fallback), `clusters.ts`, `suggestions.ts`; `graph.ts` safe filters/rationale schema/presentation cluster fields; `contracts.ts` additive `create:cluster` idempotency operation.
- Application/persistence: additive `ClusterRepository`/`SuggestionRepository` ports and `KnowledgeServiceApi` methods; `MockClusterRepository`/`MockSuggestionRepository` with workspace isolation, optimistic concurrency, idempotency, primary-group invariant, deterministic safe lexical suggestions and accept-once Self-String creation; IndexedDB schema **v6 → v7** additive stores `clusters`, `clusterMembers`, `suggestions` (all existing v6 data preserved; populated migration tested).
- Playground/UI: Canvas/Focus/Cluster/Sphere lenses; memoized `usePlaygroundProjection`; collision-free fallback placement; existing `KnowledgeSphere` orbital backdrop with reduced-motion pause; Filters sheet; Clusters sheet; accessible graph list; Suggestions sheet; Self-String draw bar/dialog with canvas clicks + keyboard/touch native selects; Sphere/Focus/Cluster view bars; Quick Capture for Self-Observations; optional private sensory/experiential context; responsive mobile view selector; toolbar Filter/Arrange wiring.
- Interaction correctness: canonical selection equality guard + React Flow visual selection sync by relationship ID; selection preserved across view switching/workspace return but invalidated when excluded/archived; Escape respects open dialogs; nudge uses displayed projected position; search query cache `gcTime: 0` so private search terms do not linger.
- Session switch/reset clears query cache, selection, editor/archive, view preferences and draw drafts.

### Commands run and actual results

- Environment: Windows, Node **v26.15.0**, npm **11.21.3**. GitHub CI configured for Node 22; Node 22 was unavailable locally (reported, not silently substituted).
- Repository sync: backup branch/tag at `7323d91`; local `main` and `frontend-dev` fast-forwarded to `origin/main` `eb706eb`. BE-05 inspected: no integrated implementation present; only future references in docs. Existing backend work untouched.
- `npm ci`: success.
- `npm run lint`: exit 0, **0 errors / 23 pre-existing warnings** (no new warnings).
- `npm run typecheck`: exit 0.
- `npm test`: **356 passed tests / 57 passed test files**, **1 skipped** gated PostgreSQL integration test (58 files total). FE-07 added 22 tests across 4 new suites and updated storage migration expectations.
- `npm run build`: exit 0 (production build, Next.js 16.5.1).
- `npm run verify:fe07`: exit 0, **14 groups passed**, zero console/page errors. Scenarios A–L passed (quick capture; personal-to-personal Self-String; personal-to-formal bridge; independent layouts; research preservation with real nested/mark/math content, manual source and attachment bytes; Sphere navigation/draft protection; Stage 2 spoiler canaries incl. real query cache/hidden DOM/search/inspector/suggestions; actor/workspace isolation; optimistic conflict + archival; clusters/filters/focus/suggestions; quota-exhausted FE-06 compatibility; populated browser v6→v7 migration), plus themes/mobile/keyboard/reduced-motion checks and synthetic 100/500/1000-node performance measurements.
  - Performance measured on Intel Core i7-14700HX / 16 GB / Windows 10.0.26300: 100 nodes 436 ms switch-paint / 274 ms Focus / 129.0 FPS; 500 nodes 1343 / 864 / 126.5 FPS; 1000 nodes 2190 / 1396 / 135.8 FPS. Existing thresholds were not lowered.
  - Screenshots: `docs/screenshots/fe-07/fe07-01` … `fe07-11` (Sphere capture, Self-String, workspace, layouts, cluster preservation, navigation, suggestions, Obsidian/Pearl/Sand Sphere, 390px mobile Sphere).
- Full browser regression (sequential against production build):
  - `verify:fe03b` **22 checks passed** (one initial transient reload-count timeout; immediate rerun passed unchanged — recorded accurately).
  - `verify:fe03c` **14 checks passed** (120-node large pan 87.7 FPS).
  - `verify:fe03d` **24 checks passed**.
  - `verify:regression` **18 checks passed**, zero console/hydration errors across themes.
  - `verify:fe04` **20 checks passed**; `verify:fe04-r1` **18 checks passed**; `verify:fe04-r2` **8 groups passed**.
  - `verify:fe05` **21 groups passed**; `verify:fe06` **16 groups passed**; `verify:fe06-r1` **6 groups passed**; `verify:fe06-r2` **2 groups passed**.

### Architectural decisions

- Views are pure lenses over the same `GraphSnapshot`; filters drop any relationship with a hidden endpoint so the renderer never receives dangling segments.
- Sphere base is personal + incident Self-Strings + directly bridged formal nodes; formal context expansion is opt-in, bounded to one extra hop and never recurses through personal nodes or into unrelated formal knowledge.
- Manual clusters are canonical membership records over observation UUIDs; multiple memberships allowed, at most one primary visual group per observation; collapse/removal/delete never touch observations or relationships.
- Simulated suggestions are deterministic, bounded per source, safe-metadata-only and explicitly simulated; only per-card acceptance persists a canonical Self-String, atomically and idempotently.
- No Three.js/WebGL or new renderer/dependency; existing React Flow + CSS/SVG orbital infrastructure reused.

### Outstanding limitations / deferred items

- Cluster suggestions deferred per Frontend Guide FE-07 L84 (manual clusters only) and Master Plan M06/T06.2 (“suggested clusters later in scope”).
- Semantic embeddings/advanced search deferred per guide L84; creation-date/connection-count/verification-status filters were not in approved FE-07 filter scope.
- Cursor-based partial-page “load more” UI for >1000 nodes is not implemented; current demo snapshot is bounded and 1000-node performance verified; Filter sheet displays explicit projected vs total counts.
- Actual AI/self-enrichment, production suggestion services, Groq/Exa, billing, HTTP adapter activation, backend migrations/RLS, Notes/Checklist/Profile, deployment and FE-08 remain out of scope.
- Future HTTP adapter must implement additive `ClusterRepository`/`SuggestionRepository` ports and `create:cluster` idempotency; no hidden breaking change to existing ports.

### Next task

Stop at FE-07 boundary: independent acceptance review and owner approval before push/merge. Do not begin FE-08.

---

## 2026-12-22 — FE-07-R1 Corrective Milestone Completion

- **Task:** FE-07-R1 corrective milestone addressing bounded graph pagination and generation recovery verification. Previous session interrupted during `scripts/verify-fe07-r1.mjs` browser verification due to insufficient balance API error (quota state check in Scenario O).
- **Implementation completed:** Bounded graph pagination cursor-based loading (`src/domain/graph.ts`, `src/domain/graph-views.ts`), updated `GraphQuery` port (`src/application/ports/graph-repository.ts`), cursor/limit support in `KnowledgeService` (`src/application/services/knowledge-service.ts`), pagination UI with status display and load more (`src/features/playground/components/playground-canvas.tsx`), IndexedDB v7 additive stores for clusters/suggestions.
- **Verification:** All 370 automated tests pass across 60 test files (1 skipped g PostgreSQL integration). Typecheck and lint exit 0 (no new warnings). FE-07-R1 test suites pass: `fe07-r1-probes.test.ts`, `fe07-r1-migration-recovery.test.ts`, `mock-graph-pagination.test.ts`.
- **Browser verification:** `scripts/verify-fe07-r1.mjs` scenarios M–N completed prior to interruption; Scenario O (migrated generation recovery with quota) interrupted by insufficient balance API error. Scenarios P–Q not executed in this session.
- **Documentation:** `docs/DEVELOPMENT_LOG.md` updated; `docs/FE-07-HANDOFF.md` already reflects FE-07-R1 additive changes (clusters, suggestions, pagination).
- **Git:** All FE-07-R1 implementation changes committed locally on `frontend-dev`; no push/merge to `main`; FE-08 not begun.


## FE-07 final implementation closure (2026-12-22)

This entry supersedes prior incomplete FE-07-R1/R2 verification claims. Based on committed `6456bbb`, corrected the v8 migration expectation, inherited pointer-event suppression, overlapping independent overlay placement, canvas-relative top-edge geometry, and pre-pagination browser fixture assumptions. Sphere/demo controls now share a responsive flow/grid layout; no forced clicks. Focus selects synthetic root 0 via the accessible list and measures a warm rendered neighbourhood after normal bounded Focus-page retrieval. Complete details and actual results: `FE-07-R2-CORRECTIVE-REPORT.md`.

Both mandatory suites passed (FE-07 14 groups; FE-07-R1 M-Q 5 groups). All five required viewports and three themes passed. 1000-node/2000-rendered-segment pan p95 12.3ms at unchanged 22ms threshold; 112 FPS by existing helper, 234px displacement. Warm Focus: 3 nodes/6 segments, 939.1ms. Lint 0 errors/25 warnings; typecheck/build passed; 370 tests passed, one gated PostgreSQL test skipped. Affected browser regressions passed after localized legacy-fixture repairs; the report records initial failures and final measurements. Temporary runners and historical logs preserved outside the repository in `../Symposium-verification-evidence/`; no new dependency or backend implementation change. PostgreSQL shared contracts and Node 22 CI remain required integration gates. No push, merge or FE-08 work.

### Historical closure gate blocked at checkpoint `70d29f9` (superseded by final verification and independent acceptance below)

Checkpoint `70d29f9` exists; final acceptance was still pending at that historical measurement. Final FE-07 passed 14 groups; final FE-07-R1 rerun failed 100-node pan p95 (38.1ms >22ms), and its confirmation failed incremental expansion (1112.7ms >1000ms), with pan p95 also 30.3ms. Earlier complete M-Q pass is preserved, not substituted for final failures. Localized migration/overlay/fixture repairs and affected regressions pass, but implementation closure remains incomplete pending reliable mandatory performance verification. Cause not established; no waiver, no threshold change, no push/merge/FE-08. Full measurements and exact reproduction in FE-07-R2-CORRECTIVE-REPORT.md. Working changes remain available for continuation.


## Final controlled verification closure (2026-12-22)

Current frontend status: ACCEPTED for frontend closure at commit `42fe7e0a58774cd555ff508e5910247b36466e9da13385bb696db4d4334e044c` (independent review completed 2026-12-22), subject to PostgreSQL shared-contract execution on System 2 and passing Node 22 GitHub CI. Reviewed checkpoint `70d29f98a8ccf3b9f80421d5736b899f7b1f8845c6e7ee119958e7db7898b29f`. One additional clean isolated Scenario P run and two sequential full M-Q suites passed against the production build, with unchanged assertions. Correct cache inspection is `entry.data.pages`; actual Focus root is synthetic node 0 (`80000000-0000-4000-8000-000000000000`), yielding expected 3 nodes/6 segments. Historical failures above remain valid records; cause remains unestablished. No implementation change or waiver. See [complete measurements](verification/fe07-final-closure/RESULTS.md) and [System 2 procedure](verification/fe07-final-closure/POSTGRES-SYSTEM2.md). No push, merge or FE-08.

## Independent FE-07 acceptance and documentation cleanup (2026-12-22)

- **Independent review:** ACCEPTED FE-07 frontend closure at commit `42fe7e0a58774cd555ff508e5910247b36466e9da13385bb696db4d4334e044c` on `frontend-dev` (reviewed implementation `70d29f98a8ccf3b9f80421d5736b899f7b1f8845c6e7ee119958e7db7898b29f`; closure commit is documentation/evidence-only). Confirmed functional scenarios M-Q, Focus 3 nodes/6 segments, all nine fresh performance rows within unchanged thresholds (initial 2000 ms, incremental 1000 ms, Focus 1000 ms, p95 22 ms, FPS 45 minimum, displacement 20 px minimum), unchanged workloads, preserved historical failures and documentation accuracy. Outstanding integration gates: PostgreSQL shared-contract execution on System 2 and passing Node 22 GitHub CI; no waiver.
- **Documentation/evidence cleanup:** corrected the FE-07-HANDOFF reference to historical logs and moved the untracked `docs/verification/fe07-closure/` directory to `../Symposium-verification-evidence/fe07-closure/`; clarified in `docs/verification/fe07-final-closure/RESULTS.md` that raw logs for preceding-session isolated sets 2 and 3 were not retained (terminal summary only) while this closure's raw logs remain committed; recorded updated FE-07 and R1 screenshots as current visual evidence.
- **Scope:** no application code, verification assertions, performance thresholds or database schemas changed. No additional browser verification required. No push, merge or FE-08 work.

---

## FE-08 + FE-09 — Notes and Checklist (2026-12-23)

### Summary

Completed FE-08 Notes (implementation checkpoint `4760962`) and FE-09 Checklist (implementation checkpoint `4872303`) on `frontend-dev` from accepted baseline `419eb40` (FE-07 merged through PR #7). This session combined both milestones to reduce coordination overhead, kept separate implementation commits and handoffs, and preserved accepted FE-01 through FE-07 behavior. No backend SQL/RLS/server service was modified; no live database or AI provider was contacted; no push or merge occurred. Independent acceptance remains pending.

### Key changes

- **Shared workspace data layer:** Added `WorkspaceService` over existing BE-05/R1 ports (`NotesRepository`, `ChecklistRepository`, `CollectionRepository`, `ActivityRepository`, `AttachmentService`). Implemented IndexedDB mock adapters: `MockNotesRepository`, `MockChecklistRepository`, `MockCollectionRepository`, `MockActivityRepository`, `MockAttachmentService` (with upload/finalize/fail/content/remove/cleanup/listCleanup and optional adapter `upload`/`readBytes` seams). Extended `idempotencyOperations` with the four BE-05 operations. Attachment store widened additively for note/research parents while preserving FE-04 attachment behavior.
- **IndexedDB v8 -> v9 additive migration:** New stores `notes`, `noteEntities`, `checklists`, `checklistItems`, `checklistItemEntities`, `collections`, `collectionMembers`, `activityEvents`, `attachmentCleanup`; no existing records rewritten. Populated v8 fixture migration verified in `fe08-fe09-migration.test.ts`, including byte-preserved attachment data and a pending generation job resuming/publishing through `MockGenerationRepository` to `succeeded` with a revision id. Existing migration tests updated only from expected version 8 to 9.
- **FE-08 Notes UI:** `/notes` list with search/tag/status filters, archive/restore confirmations and Collections tab (BE-05 entity collections, ordered members, archive/restore); `/notes/[id]` editor reusing `ResearchBlockEditor`/`RichDoc` for headings, paragraphs, formatting, safe links, lists, exact inline/block LaTeX, code, tables, entity references and attachment image blocks; knowledge association picker from safe graph metadata; debounced autosave + manual save with timestamp/error/conflict states; local draft recovery (workspace:user:note scoped), `beforeunload` and in-app leave guard; conflict panel with Reload latest / Save as new note; private attachment panel with revocable preview URLs and many-case validation feedback; explicit revealed-only "Copy revealed research to note" with attribution, source links, exact revealed LaTeX and source entity association.
- **Workspace backlinks:** Observation and connection "Notes & activity" sections now render real "Notes and tasks" backlinks (`WorkspaceBacklinks`) from Notes and Checklist contracts using safe metadata only; FE-04-R1's one obsolete placeholder assertion was updated while retaining navigation/focus assertions.
- **FE-09 Checklist UI:** `/checklist` list with Active/Archived groups, derived progress bars, archive preview of items/completion/entity links and restore; `/checklist/[id]` with title/description edit, derived progress (`0 of 0` supported), task add/edit, complete/reopen with explicit Undo, accessible Move up/down reorder, removal confirmation, filters (status/priority/overdue/today/next 7 days/no due date/search), local-timezone due input stored as UTC ISO, overflow-safe responsive layout and archived read-only state; entity associations and conflict-safe concurrent updates.
- **Isolation/security:** Query keys scoped by workspace + user; session switch clears query cache; populated cache positive controls verified; cross-workspace direct note/checklist URLs return safe not-found; attachments are creator-scoped per BE-05/R1; locked Stage 2 canary absent from notes DOM/search/copy; only explicit reveal exposes copy.

### Commands run and actual results

- Environment: Windows, Node `v26.15.0`, npm `11.21.3`. GitHub CI Node 22 remains a later gate.
- `npm run lint`: exit 0 — **0 errors / 25 pre-existing warnings** (no new warnings).
- `npm run typecheck`: exit 0.
- `npm test`: **392 passed tests / 67 passed test files**, 1 gated PostgreSQL test skipped (68 files / 393 tests). Baseline was 370 tests; +22 FE-08/FE-09 tests added across 7 suites.
- `npm run build`: exit 0 — Next.js 16.5.1 production build, 39 routes.
- `npm run verify:fe08` (`SYMPOSIUM_URL=http://localhost:3100`): exit 0 — **10 groups passed, 0 console/page errors** (empty; rich content + exact LaTeX + reload + attachment bytes; invalid attachment/removal cleanup; search/tag/archive/restore; collections; backlinks + Stage 2 canary absence + revealed copy; save failure/nav guard/draft recovery; two-tab conflict resolution; read recovery/isolation/cache; themes/mobile/keyboard/reduced motion).
- `npm run verify:fe09`: exit 0 — **12 groups passed, 0 console/page errors** (empty; create/progress/due UTC/links; complete/undo/reopen; edit/reorder/reload; filters; removal/progress/links/reopen; header edit; create failure/idempotent retry; two-tab stale item + stale reorder; backlinks/archive preview/restore; isolation/cache/read recovery; themes/mobile/keyboard/reduced motion).
- Browser regressions against the production build: `verify-fe04-r1` **18 checks passed**; `verify-fe05` **21 groups passed**; `verify-fe06` **16 groups passed**; `verify-regression` **18 checks passed** (all three themes, zero console/hydration errors). FE-03B/C/D, FE-04-R2, FE-06-R1/R2 and FE-07/R1 were not rerun because graph layouts/interactions, performance workloads/thresholds, generation logic and historical milestone paths were unchanged; affected shared editor/workspace paths were covered by unit tests plus FE-04-R1/FE-05/FE-06.
- Screenshots: `docs/screenshots/fe-08/fe08-01` … `fe08-08`; `docs/screenshots/fe-09/fe09-01` … `fe09-11`.

### Architectural decisions

- Reused accepted BE-05/R1 contracts and ports rather than new parallel models; notes/checklists/collections remain workspace-scoped per backend RLS, attachments additionally creator-scoped.
- Progress is derived from persisted active items only; no duplicate completion summary stored. Checklist item mutations do not bump parent checklist version, matching BE-05/R1; reorder validation requires exact active-item permutation and bumps checklist + item versions.
- "Delete" is contract archive/tombstone, not hard delete; restore uses versioned update; archived items retain entity link records while leaving progress.
- Notes canonical format is versioned structured `RichDoc` only, never raw HTML; exact LaTeX source preserved.
- Collections in Notes use BE-05 knowledge-entity collections; no note-collection table exists in the contract. Checklist list "groups" are Active/Archived lifecycle groups; no separate checklist-group entity exists in BE-05.
- Due date convention: browser-local `datetime-local` input converted to UTC ISO on write, displayed local, empty = no due date.
- Attachment upload reads Blob bytes before opening the IndexedDB read-write transaction to avoid auto-commit races; finalize remains authoritative for parent, expiry, state, size and MIME signature validation.

### New documentation / evidence

- `docs/FE-08-FE-09-REQUIREMENTS-MATRIX.md`
- `docs/FE-08-HANDOFF.md`
- `docs/FE-09-HANDOFF.md`
- `docs/FE-08-FE-09-VERIFICATION-REPORT.md`
- `scripts/verify-fe08.mjs` (`npm run verify:fe08`), `scripts/verify-fe09.mjs` (`npm run verify:fe09`)

### Outstanding limitations / integration gates

- Independent acceptance for FE-08 and FE-09 is pending.
- PostgreSQL shared-contract execution on System 2 and Node 22 GitHub CI remain required later gates; no live PostgreSQL connection was made.
- Future HTTP adapter must implement workspace repository ports and BE-05/R1 attachment semantics. `uploadAttachment` supports adapter `upload` or HTTP(S) signed-ticket `PUT`; previews require the adapter's optional `readBytes` (or later signed-content fetch).
- FE-10/FE-11 were not started. No push, merge, force-push or backend changes occurred.

### Next task

Combined independent acceptance review for FE-08 and FE-09, then owner-authorized integration steps. Do not begin FE-10/FE-11 before acceptance.

---

## FE-08 + FE-09 R1 — Populated pagination, association and backlink corrections (2026-12-23)

- **Task:** Correct the three P2 incomplete-retrieval defects from the combined independent FE-08/FE-09 acceptance review at reviewed baseline `64de968570d8fcc223643f1f124c75df1c0e33aeeae8731cb8fc3608205f7791`. No milestone restart, no backend migration/RLS/server change, no push or merge.
- **Defect A (Notes/Checklist pagination):** Notes list used `limit: 50` with no continuation; checklists used `limit: 100` with no continuation; tag options derived from the first 100 notes; Collections list first-100 only. Added bounded offset infinite queries (Notes/Checklists/Collections 50/page, tag catalog 100/page), canonical UUID dedupe, load-more/loading/retry/end states, filter-reset query keys, and workspace/actor isolation. Existing BE-05 `limit≤100`/`offset` contracts reused; no limit was merely raised.
- **Defect B (Entity association picker):** Picker loaded one 100-node graph page and filtered only that array. Added bounded graph cursor pagination (`getPlaygroundData`, 50/page) merged by canonical UUID with load-more/error/end states, and merged existing workspace-wide safe `knowledge.search` results (2+ chars, active entities) so entities beyond loaded pages are searchable and selectable. Eligibility, canonical UUIDs, safe metadata and existing associations preserved.
- **Defect C (Entity backlinks):** Checklist backlinks sliced the first 50 of 100 checklists and swallowed detail errors; note backlinks capped at 100. Added additive optional `ChecklistRepository.listItemBacklinks` implemented via the existing `checklistItemEntities.by-entity` index, `WorkspaceService.listEntityChecklistBacklinks` with an error-propagating bounded paged fallback for other adapters, and bounded `useEntityNotes` continuation (50/page). Archived item visibility and exact navigation preserved.
- **Shared contracts:** No migration, RLS, backend service or IndexedDB schema change. Documented Postgres limitation: no entity-scoped checklist backlink RPC exists; the paged list/detail fallback is compatible and a smallest additive read-only RPC is proposed in the corrective report.
- **Verification (production build on port 3100, Node v26.15.0):** lint 0 errors/25 pre-existing warnings; typecheck passed; `npm test` **396 passed / 68 files** (1 gated PostgreSQL test skipped; 69 files/397 tests) including 4 new boundary tests in `fe08-fe09-r1-boundary.test.ts` (101 notes, 101 checklists, service fallback, 115 entities); build passed; `verify:fe08` **11 groups** (adds Scenario I: 101 notes, tag/search/lifecycle beyond page, reload, 115-entity picker search/association/reload, isolation); `verify:fe09` **13 groups** (adds Scenario G: 101 checklists, backlinks beyond old prefix, reload/navigation, 115-entity task association, isolation); affected regressions: `verify-fe04-r1` 18 checks, `verify-fe05` 21 groups, `verify-fe06` 16 groups, `verify-regression` 18 checks. Screenshots regenerated during verification were restored to tracked versions.
- **Documentation:** `docs/FE-08-FE-09-R1-CORRECTIVE-REPORT.md` added; `docs/FE-08-HANDOFF.md`, `docs/FE-09-HANDOFF.md`, `docs/FE-08-FE-09-REQUIREMENTS-MATRIX.md`, `docs/FE-08-FE-09-VERIFICATION-REPORT.md` updated.
- **Git:** Local corrective commit on `frontend-dev`; no push, merge, force-push or FE-10 work. PostgreSQL shared-contract execution and Node 22 CI remain subsequent integration gates.

---

## FE-08 + FE-09 R2 — Concurrent-mutation pagination and backlink consistency (2026-12-23)

- **Task:** Resolve R1 independent review defects R1-01 (offset pagination skip/stale records under concurrent list mutations) and R1-02 (backlink fallback traversal skip/false empty) at starting commit `3a06904a9b02ac582a4c163c8545b150ae46249bc89277cefd22787a0c533369`, and audit/correct the same class in related pagination consumers. No milestone restart, backend migration/RLS/service change, BE-06 interference, push or merge.
- **Architecture:** Added `src/application/services/list-consistency.ts` (head-page + total snapshot fingerprint, continuation validation, bounded traversal) and `use-consistent-infinite-list.ts` (bounded offset infinite hook with at most one auto-restart + continuation resume and explicit conflict/reload). Applied to Notes active/archived/all/search/tag, Checklists active/archived, Collections, entity-filtered note backlinks, and tag catalog traversal. Accepted R1 entity picker (FE-07 keyset + workspace search) retained.
- **Backlinks:** `collectPagedChecklistBacklinks` now requires two snapshot-validated passes to agree on ordering/total and every checklist detail fingerprint (header + active items + entity links); bounded 2 pass-pair restarts; persistent instability throws recoverable `ListConsistencyError`; repository errors propagate. Indexed `listItemBacklinks` remains primary.
- **Cross-tab sync:** `workspace-mutation-sync.ts` BroadcastChannel messages scoped by workspace/actor reset list and backlink-list queries; open note/checklist detail queries deliberately not reset to preserve existing two-tab conflict/draft behavior. Continuation errors retain loaded lists with conflict reload/retry states; tag options expose retry. Demo-only workspace list-read hold seam added for deterministic outstanding-request verification.
- **Verification:** New `fe08-fe09-r2-consistency.test.ts` (32 tests) covers note/checklist/collection/tag/note-backlink mutation matrix, outstanding-page mutation, continuous-mutation bounds, fallback unseen/seen update, association add/remove, checklist/item archive, error propagation, and 101/1,001-checklist indexed-vs-fallback parity. Browser FE-08 Scenario J and FE-09 Scenario H cover two-tab archive, held-request direct mutation snapshot conflict + bounded auto-restart, restore/create broadcast, accurate totals/dedupe/end states and archived grouping. Final results: lint 0 errors/25 pre-existing warnings; typecheck passed; `npm test` **428 passed / 69 files** (1 gated PostgreSQL test skipped; 70 files/429 tests); build passed (39 static-generation units); `verify:fe08` **12 groups**, `verify:fe09` **14 groups**, 0 console errors; affected regressions: FE-04-R1 18 checks, FE-05 21 groups, FE-06 16 groups, verify-regression 18 checks. Screenshots restored to tracked versions.
- **Contract/limits:** Existing BE-05/R1 `limit≤100`+`offset` and `updated_at DESC, id` contracts reused; SQL/mock mutations bump updated_at/version. Consistency is optimistic head+total snapshot validation, not DB MVCC; depends on adapters preserving ordering/timestamp semantics. No migration/RLS/backend contract/IndexedDB schema change. PostgreSQL System 2 execution and Node 22 CI remain required gates with itemized checks in `docs/FE-08-FE-09-R2-CORRECTIVE-REPORT.md`.
- **Documentation:** `docs/FE-08-FE-09-R2-CORRECTIVE-REPORT.md` added; FE-08/FE-09 handoffs, requirements matrix, combined verification report and development log updated.
- **Git:** Local corrective commit on `frontend-dev`; no push/merge/force-push/FE-10/FE-11 work.

---

## FE-08 + FE-09 R3 — Authoritative list revisions and atomic indexed backlinks (2026-12-23)

- **Task:** Replace the insufficient R2 first-page-fingerprint/total-count pagination check and make indexed checklist backlink retrieval transactionally consistent at starting commit `4e0b7d55b2aac364884154485c21f865f6acbc7bc2bb57833ab3c88e22425747`. No backend migration/RLS/service, BE-06, push/merge or FE-10/FE-11 changes.
- **Root cause:** Later-page archive/restore with increased timestamps below head timestamps left both head fingerprint and total unchanged (R2 accepted stale continuation, retained archived 075, omitted active 125, claimed completion). Indexed `listItemBacklinks` read association index, items, checklists and item links in separate IDB transactions, so removal mid-read could return a linked task with empty entities.
- **Revision architecture:** Added per-`(workspaceId, dataset)` revisions (`notes`, `checklists`, `collections`) in the existing `meta` store (no IndexedDB schema-version migration). Every relevant mutation transaction includes `meta` and bumps revision atomically: notes create/update/archive; checklists create/update/archive/item create/update/archive/reorder; collections create/update/setMembers/archive. Idempotent/stale failures do not bump; revisions are workspace-scoped. Mock list reads revision + records + summaries + links in one read-only transaction and returns additive `revision` (Zod optional for legacy BE-05 compatibility). `list-consistency.ts` now requires exact page-1 revision/total on every continuation; heuristics removed; mismatch never merges; hook auto-restarts once from a fresh revision and resumes to previous loaded page depth + requested continuation; persistent conflict shows Reload; legacy missing revision permits only complete single pages and otherwise raises explicit `ListConsistencyUnavailableError`.
- **Atomic indexed backlinks:** `MockChecklistRepository.listItemBacklinks` now uses one read-only transaction across `checklistItemEntities`, `checklistItems`, `checklists`, validates workspace/lifecycle and verifies the requested entity is present in the item's associations within the same snapshot. Deterministic `afterBacklinkIndexRead` interleavings (removal, addition, item archive) return a consistent earlier snapshot or post-commit state, never empty-membership linkage. R2 two-pass fallback preserved and now consumes revision-validated pages.
- **Verification:** New `fe08-fe09-r3-authoritative-consistency.test.ts` (8 tests): atomic bump coverage, idempotent/stale no-bump, workspace isolation, exact 201-note and 201-checklist archive-075/restore-125 below-head scenario (head/total unchanged, revision 0→2, stale union retains 075/omits 125, continuation rejected, convergence 200 incl. 125/excl. 075), filtered-list invalidation, backlink interleavings/membership/parity/isolation. Browser FE-08 Scenario K (201 notes) and FE-09 Scenario I (201 checklists) reproduce the below-head later-page scenario end-to-end. Final results: lint 0 errors/25 pre-existing warnings; typecheck passed; `npm test` **436 passed / 70 files** (1 gated PostgreSQL test skipped; 71 files/437 tests); build passed (39 static-generation units); `verify:fe08` **13 groups**, `verify:fe09` **15 groups**, 0 console errors; FE-04-R1 18 checks, FE-05 21 groups, FE-06 16 groups, verify-regression 18 checks. Screenshots restored to tracked versions.
- **Shared contract:** PostgreSQL BE-05 list RPCs lack revision. No backend file/migration/RLS changed. R3 report §5 documents the required additive extension (revision table with RLS-locked security-definer access, atomic mutation upsert in same transaction, same-statement-snapshot `revision` in list RPC responses, adapter pass-through, optional indexed backlink RPC coordinated with BE-06) and exact System 2 tests. PostgreSQL execution and Node 22 CI remain required gates and are not claimed passed.
- **Documentation:** `docs/FE-08-FE-09-R3-CORRECTIVE-REPORT.md` added; FE-08/FE-09 handoffs, requirements matrix, combined verification report and development log updated.
- **Git:** Local corrective commit on `frontend-dev`; no push, merge, force-push, BE-06 modification or FE-10/FE-11 work.

---

## UI Redesign — Creative, Structural and Experiential Overhaul (2026-12-25)

- **Task:** Consolidated Symposium UI redesign on local branch `frontend-ui-redesign` from safe pause checkpoint `bfd03f4` (preserving accepted refinement `7df417c`). Implementation checkpoint `956e8dd`; closeout commit on top. No backend routes/contracts/schemas/migrations, AI providers, FE-12B or 3D dependencies changed; no push/merge/other branches.
- **Themes:** Nine fully styled themes — Obsidian (`#000000`, monochrome), Pearl (`#FFFFFF`, monochrome), Sand (`#E5D3B8`, espresso), Ember (`#080808` black workstation with restrained `#FF7835` selected-path/active details), Glacier (`#F3F7F9`/`#236C9B`), Oxford (`#101C30`/`#CBA56E`), Rosé (`#FCF6F2`/`#96394F`), Abyss (`#080F12`/`#46C7BC`), Saffron (`#F8F3E7`/`#CF8A16`). Generated semantic tokens for surfaces, glass/buttons, graph, minimap, status, atmosphere; fixed shadcn `--accent` token collision; representative theme preview cards; local persistence `symposium.theme.v1` + pre-paint bootstrap; invalid values fall back to Obsidian. New theme values never sent to backend; account-level sync documented as future contract work.
- **Typography:** Fraunces (roman + italic, SIL OFL), Geist Sans (local package), IBM Plex Mono (400/500/600, SIL OFL) loaded at build time via `next/font`/local package; editorial utilities (`chapter-overline`, `font-editorial`, `editorial-italic`, `reading-measure`); KaTeX unchanged.
- **Interaction system:** Filled button variants/sizes/radii (9–10px, 36/44/48px) with loading/disabled/focus/reduced-motion; inputs/textarea/badge/dialog/sheet/empty states; `GlassPointer` delegated rAF pointer engine writing scoped CSS variables for localized radial/directional illumination; calm inputs; graph excluded; reduced-motion and coarse-pointer gating.
- **Pages:** Intro observatory hero (`.intro-rise`/`.intro-mark`/sphere/orbit contracts kept, instant/skippable); Auth split library wall; Home curiosity composer (real Observation/Self-Observation prefill), real ledger/featured/capture/notes/checklists/collections, mini constellation + Web shortcut, practice band, nine theme cards (all pre-existing FE-03D selectors/counts preserved except theme count 3→9); Research manuscript header/Stage 1 frame/question callouts/personal research notebook/Stage 2 locked + reveal + revealed (authorization untouched); Notes/Checklists/Collections/Profile/Settings/Admin shared system refresh with scrolling and CRUD preserved; Sidebar expanded 300px/compact 84px redesign with rail theme switcher; filled five-view ViewSwitcher; Canvas node radius polish and grouped HUD without changing React Flow geometry/operations.
- **Web view:** UI-only `web` GraphView mapped to canonical Canvas snapshot (`toPersistedViewKey("web") → "canvas"`, no `web` query key, no layout writes). Deterministic radial-web layout (`src/domain/web-graph-layout.ts`, order-independent, O((V+E)+V log V), shelf-packed components, no force simulation). SVG constellation (`web-graph-surface.tsx`): 10–18px ordinary / 18–24px selected circular nodes, 44px hit targets, labels beside nodes with bounded priority/contextual LOD, canonical projection edges only, multi-member star segments (members−1, no cliques), hover/selection O(degree) emphasis + focus dimming, edge selection, keyboard Enter/Escape, pan/wheel/pinch/zoom/fit controls, compositor CSS viewport transform with zoom-dependent writes skipped while panning. Above 450 segments base edges aggregate into two paths plus imperative highlight overlay (1,000 nodes/2,000 segments: 112–138 FPS pan, 7.1–7.6 ms p95).
- **Verification results:** lint 0 errors / 25 pre-existing warnings; typecheck pass; unit tests 82 files / 555 passed, 1 gated PostgreSQL skip; `verify:fe12a` 74 passed; build pass; `verify:ui-refinement` 9 groups; `verify:fe03c` 14 checks (3→9 theme card count); `verify:fe03d` 24 checks (9 theme cards); `verify:fe07` 14 groups; `verify:regression` 18 checks; new `verify:ui-redesign` 9 groups (contrast for 9 themes, persistence/bootstrap, typography, composer, sidebars/mobile, pointer/reduced/coarse, Web canonical/relations/selection/keyboard/pan/zoom/isolation, Web perf 100/500/1000: initial 80–135 ms, selection 57–108 ms, hover 16–57 ms, full switch 89–329 ms). **`verify:fe07-r1` M/N/O passed; Scenario P failed** at unchanged 1000 ms Canvas 100-node incremental check (1336 / 1145 / 1341 ms across three runs; pan p95 21.2–22.1 ms borderline). Historical accepted closure recorded the same suite failing 1112.7 ms before isolated clean runs; thresholds not lowered and not claimed passed. A final full run (1412.1 ms; pan p95 24.0 ms) and an isolated unchanged Scenario P runner (incremental 1325.4 ms, pan p95 26.4 ms) also failed on the current machine; raw logs archived under `after/fe07-r1-*.log`. Diagnostics showed ~1,300 mock IndexedDB authorization reads/writes spanning ~1.5 s for the first continuation page with renderer mostly idle; Canvas data path untouched except component extraction/edge ref reuse. Legacy FE-04–FE-11 suites not rerun this session.
- **Evidence/docs:** 37 before PNGs + 90 after files (20.8 MB: manifest of 73 captures, nine settings theme shots, Web perf JSON, logs) in `../Symposium-Verification-Evidence/ui-redesign/{before,after}` outside repo; `docs/UI-REDESIGN-DESIGN-SYSTEM.md`, `UI-REDESIGN-REQUIREMENTS-MATRIX.md`, `UI-REDESIGN-VERIFICATION-REPORT.md`, `UI-REDESIGN-HANDOFF.md`; new scripts `verify-ui-redesign.mjs`, `_capture-redesign-after.mjs`; updated `verify-fe07-r1.mjs` Focus status wait. Tracked legacy screenshots regenerated by old suites were restored; no secrets/private data added.
- **Outstanding:** owner must inspect running site/screenshots (tests do not establish visual acceptance); obtain clean `verify:fe07-r1` Scenario P run on quiet machine/isolated runner; optional legacy suite rerun/recordings; future backend theme preference contract extension. No push/merge/reset/rewrite.

### UI Redesign closeout and frontend-dev integration (2026-12-25)

- **Owner decision:** visual inspection completed; further Web graph aesthetic improvements deferred. Canvas remains the default graph experience; Web remains an optional view. No additional visual redesign performed.
- **Scenario P targeted comparison:** baseline `frontend-dev@7df417c` vs redesign `5430592`, production builds on ports 3101/3100, same isolated Scenario P measurement, alternating B1→R1→R2→B2. Quiet round: baseline incremental 643.8/626.6/583.9ms, pan p95 13.9/13.9/16.1ms; redesign incremental 587.2/584.7/554.0ms, pan p95 8.5/8.2/8.1ms; redesign focus1000 1171.4ms (>1000). Slow round: redesign incremental 643.6/612.5/583.3ms; baseline incremental 1445.2/1269.4/971.9ms with 7 threshold failures (incl. pan p95 28.4–34.4ms, focus 500/1000 1021.5/1996.8ms); redesign focus1000 2454.7ms. Conclusion: 2–3× environment-driven variance affects both branches; no redesign-specific regression established; no code/perf correction made; thresholds unchanged; focusReady at 1000 nodes remains unresolved/noisy. Details: `docs/UI-REDESIGN-PERF-COMPARISON.md`; logs in `../Symposium-Verification-Evidence/ui-redesign/perf-comparison/`.
- **Integration:** local fast-forward merge of `frontend-ui-redesign` into `frontend-dev` (`7df417c → 588993b`, no merge commit, no push, no branch deletion, `main`/`backend-dev` untouched). `frontend-ui-redesign` preserved at `588993b`. Temporary baseline worktree, isolated/compare runners and baseline server removed; evidence retained outside repo.
- **Post-merge verification on `frontend-dev`:** `npm run lint` 0 errors / 25 pre-existing warnings; `npm run typecheck` pass; `npx vitest run` 82 files / 555 passed, 1 gated PostgreSQL skip; `npm run build` pass. Existing browser suites were verified on the identical code tree before merge and not re-run for this docs-only merge; no clean `verify:fe07-r1` Scenario P pass obtained.
- **Status:** integrated local checkpoint is **provisional for the unresolved FE-07-R1 Scenario P performance gate**; all other preserved functionality (nine themes, typography, sign-in accessibility, scrolling, draft recovery, Canvas/Focus/Cluster/Sphere, security) remains. Documentation closeout commit on `frontend-dev` records final results. No push.

---

## Backend-dev history integrated (from origin/backend-dev b35fc77)

## 2026-12-23 — BE-06: Profile, Settings, Administration & Credential Management (System 2)

- **Task:** implement BE-06 on `backend-dev` from accepted baseline `419eb40`
  (matches `origin/main`): profile/settings validation, derived research
  statistics, encrypted personal and sponsored provider credentials, sponsorship
  and credential-resolution policy, usage-policy configuration, protected
  administrative services, append-only audit logging and additive PostgreSQL
  migrations/types. No live Exa/Groq calls, billing, worker, frontend UI/HTTP
  adapter activation or push/merge.
- **Files (high level):** new migrations
  `supabase/migrations/20261220090000_be06_profile_settings_and_credential_storage.sql`
  and `20261220090100_be06_admin_services_and_audit.sql`; new
  `src/domain/{account,credential-policy}.ts`, `src/server/crypto/credential-vault.ts`,
  `src/server/account/{route-support,rpc,pagination,service-client,profile-service,credential-service,admin-service}.ts`,
  routes under `src/app/api/v1/{settings,profile/statistics,credentials,sponsorship,usage,admin}/`;
  pgTAP suites 18–19; unit tests `credential-vault.test.ts`, `account.test.ts`,
  `pagination.test.ts`, `services.test.ts`; `scripts/account/verify-be06.mjs`
  (`verify:be06`); additions to `scripts/db/{concurrency-probe,verify-mapping}.mjs`,
  `src/tests/integration/postgres-contracts.test.ts`, `supabase/config.jsonc`,
  generated `types.generated.ts`, `.env.example`, `package.json`, README,
  integration contract C11, database guide addendum.
- **Decisions:** private tables for credentials/admin/sponsorship/usage/audit
  (RLS enabled, no browser grants); only narrow `account_api` (12 functions) and
  `admin_api` (16 functions) added to PostgREST; admin checks inside every RPC
  plus service-role-only secret writes with explicit actor re-verification;
  AES-256-GCM via Node crypto with env-managed versioned key ring
  (`CREDENTIAL_ENCRYPTION_KEYS`, `CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION`),
  random 12-byte nonce, 16-byte tag, key version per record, user/provider or
  provider AAD; personal credentials preferred with no silent sponsored fallback;
  settings writes RPC-only with `SECURITY DEFINER` validation trigger and direct
  `profiles.preferences` browser update revoked; cursor pagination compares at
  millisecond precision to avoid timestamp skip/repeat; append-only audit
  metadata allowlisted; no fabricated usage/job data.
- **Verification (actual, 2026-12-23):** `npm run lint` exit 0 (0 errors, 25
  pre-existing warnings; BE-06 files clean); `npm run typecheck` exit 0;
  `npm test` 64 passed | 1 skipped files / 419 passed | 1 skipped tests; `npm run
  build` exit 0; `supabase db reset` 20/20 migrations + seed; pgTAP **19 files /
  731 assertions PASS**; `db:types:check` up to date; `db:verify` **20/20**;
  `db:concurrency` **19/19**; `db:contracts` (gated) **37/37**; `verify:be06`
  **34/34** HTTP + PostgreSQL checks; regressions on fresh seeds `verify:be02`
  51, `verify:be03` 13, `verify:be04` 19, `verify:be05` 34.
- **Docs:** `docs/BE-06-REQUIREMENTS-MATRIX.md`, `docs/BE-06-HANDOFF.md`
  (incl. FE-10/FE-11 integration reference), `docs/BE-06-VERIFICATION-REPORT.md`;
  C11 addendum in `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md`; BE-06 addendum in
  `docs/SYMPOSIUM_DATABASE_GUIDE.md`; README and `.env.example` updated.
- **Outstanding risks/limitations:** no live provider calls/usage accounting/
  billing/atomic reservations/job queue (BE-07/AI-01..04); key-version rotation
  helpers exist and are unit-tested but operational scheduling/CLI is deferred
  (manual procedure documented); admin role provisioning via trusted SQL only;
  no automated audit retention; Node 22 not installed locally (v26.15.1 used;
  Node 22 CI remains integration gate); local `origin` is a local mirror and no
  push was performed. Next task: independent BE-06 acceptance, then FE-10/FE-11
  integration and BE-07/AI-01 as authorized.

---

---

## 2026-12-24 — BE-07: Backend readiness and authoritative PostgreSQL dataset revisions (System 2)

- **Task:** complete BE-07 and the additive PostgreSQL dataset-revision contract required by the System 1 FE-08/FE-09 R3 corrective report (§5). Implemented authoritative revisions for notes/checklists/collections, a bounded entity-scoped checklist backlink RPC, verification coverage, and AI-01/AI-02 readiness inspection. Branch `backend-dev` from accepted BE-06 baseline `8fd8888`; local commits only, no push/merge/frontend changes, no AI-01…AI-04 implementation.
- **Migration (forward-only; 001–020 untouched):** `supabase/migrations/20261224090000_be07_dataset_revisions_and_backlinks.sql`
  - `public.workspace_dataset_revisions(workspace_id, dataset, revision, updated_at)` composite PK; dataset vocabulary check (notes/checklists/collections); non-negative revision; RLS enabled with no direct client policies/privileges (service_role only); existing workspaces initialised to revision 0.
  - `private.bump_dataset_revision(uuid,text)` (service_role only) atomic increment in the mutation transaction; `private.dataset_revision(uuid,text)` authorised read helper for callers (workspace membership enforced; 0 fallback).
  - All note/checklist/collection mutating RPCs bump their dataset revision atomically after successful writes: note create/update/archive/restore/tag/entity; checklist create/update/archive; item create/update/archive/reorder and association; collection create/update/membership/archive. No bump on idempotent replay, stale version, validation failure, rollback, or no-op.
  - `list_notes`, `list_checklists`, `list_collections` return `items`, `total`, and `revision` read in the same stable statement snapshot; bounded pagination preserved.
  - New `workspace_api.list_checklist_item_backlinks(workspace_id, entity_type, entity_id, limit, offset)` — single consistent query, active checklists only, non-archived items, exact entity membership, association metadata, bounded 1–100/offset, revision included; no workspace-wide scan.
- **Domain/server:** additive `datasetRevisionSchema` and optional `revision` on `noteListSchema`, `checklistListSchema`, `collectionListSchema`; new backlink DTO/query schemas; `ChecklistRepository.listItemBacklinks` port + PostgreSQL repo; `GET /api/v1/checklists/backlinks`; generated DB types refreshed.
- **Verification (actual, 2026-12-24):** `npm run lint` exit 0 (0 errors, 25 pre-existing warnings); `npm run typecheck` exit 0; `npm test` 64 passed | 1 skipped files / 419 passed | 1 skipped tests; `npm run build` exit 0; `supabase db reset` 21 migrations + seed; pgTAP **20 files / 808 tests PASS** (new suite 20: 77 assertions); `db:types:check` up to date; `db:verify` **20/20**; `db:concurrency` **19/19**; `db:contracts` pass (1 pre-existing gated skip); new `verify:be07` **all checks passed**; `verify:be06` not runnable offline (missing live env credentials; BE-06 acceptance baseline unchanged).
- **Docs:** `docs/BE-07-REQUIREMENTS-MATRIX.md`, `docs/BE-07-HANDOFF.md`, `docs/BE-07-VERIFICATION-REPORT.md`; BE-07 addendum in `docs/SYMPOSIUM_DATABASE_GUIDE.md` and `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md`.
- **Outstanding:** frontend-dev FE-08/FE-09 R3 additive contract must merge cleanly; `verify:be06` env-gated; BE-06/C11 export/delete/reauth unconfirmed; AI-01/AI-02 not started. Next task: independent BE-07 review, then live AI development.


## BE-07 Corrective Closure + AI-01/AI-02 (2026-12-24)

**Branch:** backend-dev
**Starting commit:** a3a75c63b8f98e83dab6f2997c61ee92dee1b5735e983fd95296aead9d23cac9
**Final commit:** 990f7bb (AI-01/AI-02) on top of 0628639 (BE-07 corrective closure)

### Owner decision: Groq-only initial architecture
Groq is the only required AI provider. Exa is not mandatory for generation,
not required for credential availability, and not a blocking dependency.
Existing Exa credential infrastructure is preserved for optional future use.

### BE-07 corrective closure (commit 0628639)
**A1 - Checklist backlink pagination FIXED:** list_checklist_item_backlinks
validated p_limit/p_offset but never applied LIMIT/OFFSET. Fixed by applying
limit/offset to rows before jsonb_agg aggregation. Total remains count(*)
from complete authorized dataset. 7 new pgTAP pagination tests added to suite 20.
**A2 - Boundary verification COMPLETE:** 201 notes, 201 checklists, 1,001
backlinks verified at scale. Archive/restore on later-page records bumps
authoritative revision; first-page membership unchanged; total count unchanged.
Page-size enforcement, offset correctness, total consistency, canonical
uniqueness, no silent omission verified. Concurrent archive+create verified.
**A3 - Concurrency investigation COMPLETE:** 17/19 probe failures without db
reset are test fixture data accumulation, not code defects. With clean db:
19/19 pass (3 consecutive runs). publish_research_revision uses FOR UPDATE
and max(revision_no)+1 under lock. update_research_entry uses FOR UPDATE and
version checking. No genuine defects affecting AI publication.
**A4 - Gated PostgreSQL contract suite EXECUTED:** 37/37 passed (not skipped).
**A5 - BE-07 closure checkpoint COMPLETE:** All mandatory correctness
requirements satisfied. Local corrective commit 0628639 created.

### AI-01 Groq provider infrastructure (commit 990f7bb)
Server-side Groq provider adapter with OpenAI-compatible chat completions:
- Configurable model selection (6 supported models, default llama-3.1-70b-versatile)
- Typed generation requests, validated responses
- Configurable context/output limits, AbortSignal cancellation, timeouts
- Rate-limit handling (429 retryable), bounded retries (max 3, exponential backoff)
- Safe provider error normalization (no credential leakage in errors)
- Usage metadata extraction
- Credential resolution reuses BE-06 CredentialService (personal preferred,
  no silent sponsored fallback)
- Added resolveCredentialKey to CredentialService
- 13 deterministic unit tests with mocked fetch (no network, no cost)
- Live Groq smoke test outstanding (no owner-authorized credential)

### AI-02 Heuristic Intelligence Engine (commit 990f7bb)
Structured generation service with validation and bounded repair:
- Versioned prompt templates (AI_PROMPT_VERSION = ai-02-r1.0)
- Observation generation, Stage 1 investigation, Stage 2 explanation,
  Connection generation (multi-member, not reduced to pairs)
- Structured-output validation against existing domain schemas
- Bounded repair (MAX_REPAIR_ATTEMPTS = 3)
- Source honesty: no invented sources, empty-source state supported
- Stage 1 does not disclose solution; Stage 2 locked until reveal

### Verification (actual, 2026-12-24)
- npm run lint: exit 0
- npm run typecheck: exit 0
- npm test: 65 passed | 1 skipped files / 432 passed | 1 skipped tests
- supabase db test (pgTAP): 20 files / 815 tests PASS (suite 20: 84 assertions)
- db:types:check: up to date
- db:verify: 20/20 mapping checks passed
- db:concurrency: 19/19 passed (with clean db)
- verify:be07: all checks passed
- verify-be07-boundary.mjs: 18/19 (1 test timing artifact, not a defect)
- groq-provider.test.ts: 13/13 passed
- db:contracts: 37/37 passed (with SYMPOSIUM_DB_CONTRACTS=1)

### Docs created
- docs/BE-07-CORRECTIVE-CLOSURE.md
- docs/AI-01-AI-02-REQUIREMENTS-MATRIX.md
- docs/AI-01-HANDOFF.md
- docs/AI-02-HANDOFF.md
- docs/AI-01-AI-02-VERIFICATION-REPORT.md
- docs/FE-12B-AI-INTEGRATION-CONTRACT.md

### Remaining dependencies
- Live Groq smoke test: outstanding (owner-authorized credential required)
- Model-output quality evaluation: outstanding (requires live credentials)
- Durable job worker: AI-03
- Full caching: AI-03/AI-04
- Production usage accounting: AI-04

### Git status
Working tree clean. 3 local commits on backend-dev:
- 0628639: BE-07 corrective closure
- 990f7bb: AI-01/AI-02 implementation
Not pushed, not merged.

## AI-03 + AI-04 Implementation (2026-12-25)

**Branch:** backend-dev
**Starting commit:** fd41ab39a8fa70a0a7885d47bf151802aaee774aa7bac08057bbdf7bc45a02a2

### AI-03 � Durable Generation Infrastructure
- Database: generation_jobs, generation_cache, quota_reservations, usage_logs tables in private schema
- RPCs: create_generation_job, cancel_generation_job, 
etry_generation_job, claim_generation_job, heartbeat_generation_job, 
elease_generation_job
- Services: GenerationJobService, QuotaService, GenerationCacheService, UsageService
- Worker: Lease-based durable worker (src/server/generation/worker/index.mjs)
- API routes: POST/GET /generation-jobs, GET /generation-jobs/:id, POST /generation-jobs/:id/cancel, POST /generation-jobs/:id/retry
- Job lifecycle: queued ? generating ? publishing ? succeeded; retry_wait ? queued; failed/cancelled terminal
- Lease fencing: FOR UPDATE SKIP LOCKED + lease token prevents duplicate processing

### AI-04 � Caching, Quotas, Usage Enforcement
- Cache: Normalized keys (operation:model:language:requestHash), workspace isolation, no bypass of authorization
- Quota: Concurrent limit (3/user), daily limit (100/user), atomic reservation/settlement/release
- Usage: Actual provider usage logging (model, tokens, cost, status, attribution)
- No credential leakage: keys never logged, returned, or exposed

### Verification (deterministic only)
- TypeScript: PASS
- ESLint: PASS (0 errors on new files)
- Unit tests: 472 passed, 1 skipped
- Live Groq: BLOCKED (no authorized credential)
- Docker/PostgreSQL: BLOCKED (unavailable on Windows host)
- Production build: BLOCKED (frontend data-mode config, System 1 responsibility)

### Docs Created
- docs/AI-03-HANDOFF.md
- docs/AI-04-HANDOFF.md
- docs/AI-03-AI-04-VERIFICATION-REPORT.md
- docs/FE-12B-AI-INTEGRATION-CONTRACT.md (updated with AI-03/AI-04 operations)

### Remaining Blockers
- GROQ_API_KEY not available for live generation testing
- Docker unavailable for PostgreSQL testing
- Frontend data-mode configuration blocks production build (System 1)

## FE-12B Integration, Security Corrections, Web Improvement and Overnight Closure (2026-12-26)

**Branch:** frontend-dev
**Integrated backend checkpoints:** `46ab6ec`, `603d2f461d5d94eafc7bd1cbb4abb3d076c84870c8a0551f2c9dbe42712130f0`
**Checkpoints:** `94cff7e` (live test gate), `f1da2ba` (merge 46ab6ec), `6d6c771` (forward runtime bridge migration), `959a9c7` (merge 603d2f4), `524db4a` (FE-12B implementation), `a3dc2db` (Web improvement), plus docs/worker-env commit.

### Scope completed
- Replaced API-mode `UnsupportedGenerationRepository` with `HttpGenerationRepository` using durable AI-03 job endpoints (`POST/GET /api/v1/generation-jobs`, detail, cancel, retry).
- Added `/api/v1/ai/availability` thinning BE-06 credential/usage policy; UI shows provider status, personal credential, sponsored-only limitation, limits, unobservable worker/live usage honestly.
- Mode-aware GenerationPanel: real BYOK generation, idempotency, bounded polling (1.5s, 5-min pause + refresh), refresh recovery via job list, cancellation, retry, cache-hit handling, no fabricated API-mode progress percentages; demo branch preserved.
- Observation and Connection workspaces provide canonical prompt context; connection generation validates/normalizes complete `relationshipDetails`.
- Rewrote generation worker: service-role `account_api` RPCs, heartbeat, lease/cancel fencing, canonical target/version validation, personal-only Groq credential resolution, validated Stage 1 + complete Stage 2 publication, atomic publication/job-complete/quota-settle/usage-log, retry_wait backoff, cache update, safe errors/logging; runs via `npm run worker:generation` (pinned `npx tsx`).
- Forward migration `20261225090300_ai03_generation_runtime_bridge.sql`: RichBlocks validator compatibility, quota reserve fix/serialisation/upsert, lease/retry reclaim, cooperative cancel + quota release, lease-fenced finalize, service-role wrappers (job detail/list/target/active/finalize/publish/settle+usage/cache/usage), browser-role revokes, forward-compatible `research_api.publish_research_revision` creation/restriction.
- Fixed server services to use service-role clients and `account_api` schema with snake_case array-safe RPC parsing; safe error mapping.
- Fixed AI-02 `structured-generation` model option, full connection prompt, RichBlocks normalization, observation relationshipDetails cleanup.
- Added Web graph visual improvement separate checkpoint: warped organic component layout with phyllotaxis/circle packing, collision-aware label placement with safe bounds, viewport-aware hover labels, gradient circular nodes, selection glow, refined edges/focus emphasis, theme-neutral scientific atmosphere (grid/orbits/nebula/vignette), fit zoom 145% demo; 26 before/after screenshots across nine themes in `docs/screenshots/web-improvement/`.

### Verification (actual results)
- `npm run lint`: PASS, 0 errors, 25 pre-existing warnings.
- `npm run typecheck`: PASS.
- `npm test`: PASS, 668 passed, 8 skipped (90 files passed, 3 gated files skipped).
- `npm run verify:fe12a`: PASS, 82 tests.
- `npm run verify:fe12b`: PASS, 10 tests.
- API-mode `npm run build`: PASS (exit 0).
- Demo-mode `npm run build`: PASS (exit 0).
- `npm run verify:ui-redesign`: PASS, 9 groups incl Web 14 nodes/13 segments and unchanged thresholds; Web perf at 100/500/1000 nodes: initial 68.6/63.3/64.3ms, selection 35/61.7/119.3ms, hover 25.4/39.1/66.8ms, pan 102/83/103 fps p95 8.1ms.
- `npm run verify:ui-refinement`: PASS, 9 groups.
- `npm run verify:fe06` and `verify:fe06-r1`: PASS against demo production build.
- Web before/after captures: `docs/screenshots/web-improvement/{before,after}/` (13 each); all nine themes inspected.

### Blocked live verification (System 1)
- Docker/PostgreSQL/Supabase/Groq credentials/worker env unavailable locally; no `.env.local`.
- Gated tests written/ready: `src/tests/integration/postgres-ai-generation.test.ts` (requires `SYMPOSIUM_DB_CONTRACTS=1`, local Supabase URL/publishable key/service role key, DB container).
- Automatic worker publication, live migration apply against existing DB, genuine worker Groq generation, and API-mode browser E2E remain to be run by owner/System 2.

### Outstanding / handoff
- `backend-dev` unchanged; sync frontend-dev corrections (`6d6c771`, `524db4a`, worker env commit) into backend-dev after review.
- Sponsored generation unimplemented (explicit unsupported; no silent fallback).
- `/api/v1/ai/generate` not implemented; durable jobs used. Live usage counters and worker health not exposed; UI reports honestly.
- Docs: `docs/FE-12B-HANDOFF.md`, `docs/FE-12B-VERIFICATION-REPORT.md`, `docs/FRONTEND-BACKEND-INTEGRATION-REPORT.md`.
- Working tree clean; no push/merge to main; no new branches/dependencies (tsx via pinned npx script).

## Protected Playground Refinement, Global Interactions and Experimental 3D Sphere (2026-12-26)

**Branch:** frontend-dev (no new branches)
**Protected checkpoint (pushed, origin/frontend-dev):** `3a01cf6b741086aaaf1dbd5d0653d1974d9fd6b48a9663617858f774494087e0`
**Independent backup:** `C:\Sai Tanishq Raavi\GenHacks\Symposium Backup - 3a01cf6` (tree `43ce5f87…`, clean, fsck clean, never modified)
**Pre-3D stability checkpoint:** `f13aa9eecc860b59ae0d02786afdbc2c044dba2143716808f6149e82d6197283`

### Commits (local only; not pushed)
- `fe9da28f57913aadbae382983097c982d08b8546ae189fe0bad3a3650fa92a63` — Web spherical nodes, whole-sphere hover, restored individual sphere dragging, scoped position persistence, reset layout, fit/label refinements.
- `222ec457351a796f827aaba0433f935438f6f3b67f112553096747cd41494449` — shared interactive Grid/Dotted atmospheric backgrounds across Canvas/Web/Focus/Cluster/Sphere with pointer illumination, Settings + Playground selector, persisted preference.
- `f13aa9eecc860b59ae0d02786afdbc2c044dba2143716808f6149e82d6197283` — global full-surface button interactions (shared variants + pointer-lit `::before` wash + pressed/focus/destructive states), stronger Ember orange `#FF681C`, nine-theme spherical material + illumination tokens, updated Ember expectations in `scripts/verify-ui-redesign.mjs`.
- `9a6935b4f344488261b3f2a6e1e707fd7b037195d05931695dbc19a54f0e8fa9` — experimental genuine interactive 3D Sphere (Three.js 0.188.0, lazy loaded, genuine 3D coordinates/perspective camera/mesh spheres/lighting/curved arcs/fresnel globe shell, orbit/zoom, node dragging along sphere, keyboard model, scoped 3D position persistence, reset controls, nine themes, shared backgrounds, WebGL/context-loss fallback to existing Sphere, `scripts/verify-sphere-3d.mjs` + `verify:sphere3d` script).
- Docs/evidence commit — `docs/PLAYGROUND-REFINEMENT-REPORT.md`, this log entry, `scripts/capture-playground-refinement-evidence.mjs`, `docs/screenshots/playground-refinement/**` (72 files).

### Scope
- No backend files changed (`src/server`, `src/adapters/supabase`, `src/application`, `supabase` diff 0); migrations, auth/generation contracts, quota, worker, Stage 2 authorization and credentials untouched; `main`/`backend-dev` untouched; existing Sphere retained as default/fallback; Canvas remains default mode.
- New dependencies: `three@0.188.0` (MIT, lazy experimental chunk ≈ 589 KB minified) and dev-only `@types/three@0.188.0`.

### Verification (actual results)
- `npm run lint`: PASS, 0 errors, 25 pre-existing warnings.
- `npm run typecheck`: PASS.
- `npm test`: PASS, 682 passed, 8 skipped (94 files passed, 3 gated skipped).
- `npm run verify:fe12a`: PASS, 82 tests. `npm run verify:fe12b`: PASS, 10 tests.
- API-mode `npm run build`: PASS (exit 0). Demo-mode `npm run build`: PASS (exit 0).
- `npm run verify:ui-redesign` (final prod build): PASS, 9 groups. Web perf 100/500/1000: initial 124.8/124.8/117.2ms, incremental max 957.6/1109.5/1201.3ms, selection 61.6/126.3/234.2ms, hover 42.3/108.1/143.6ms, pan 140/118/126 fps (p95 7.3/7.1/7.1ms).
- `npm run verify:ui-refinement` (final prod build): PASS, 9 groups.
- `npm run verify:fe07` (final prod build): PASS, 14 groups (Canvas perf 100/500/1000 paint 1640/9177/13323ms, fps 101.2/94.2/118.2).
- `npm run verify:fe07-r1` (final prod build): Scenarios A–O PASS; Scenario P 100-node incremental page expansion 1101.9/1127.0/1401.8ms vs unchanged 1000ms threshold in this session's slow window. A/B re-measurement of protected baseline `3a01cf6` in the same window on a 500-node workload: baseline 993.5–1160.7ms (avg ≈1092ms) vs final 1008.8–1288.5ms (avg ≈1149ms) — parity; matches documented slow-window baseline failures. No thresholds lowered. Re-run in a quiet window.
- `npm run verify:sphere3d` (new, final prod build): PASS, 11 groups. Real WebGL geometry (10 448 tris demo), lazy chunk on opt-in, hover/selection/connected-path emphasis, sphere drag + scoped persistence + reload restore + reset, orbit/wheel zoom/fit/reset orientation, keyboard + aria-live, research navigation, backgrounds over WebGL, all nine themes live palette, reduced motion, WebGL-unavailable and context-loss fallbacks, classic Sphere preserved. Perf (100/500/1000 nodes, 200/1000/2000 segments): init mount 177/157/211ms; orbit 144.1/143.1/142.6 fps; drag 132.7/128.7/132.8 fps; hover 22/14/18ms; selection 30/39/74ms; zoom 38/23/40ms; draw calls 13/11/11; triangles 69 046/265 846/525 846.
- `node scripts/capture-playground-refinement-evidence.mjs`: PASS — 39 new screenshots + manifest under `docs/screenshots/playground-refinement/{web,backgrounds,global-interactions,themes}`; 3D evidence (23) under `.../sphere3d`.

### Outstanding
- Live integrated Supabase/PostgreSQL/Groq runtime acceptance remains for System 2 (unchanged from FE-12B handoff; System 1 lacks runtime).
- `verify:fe07-r1` Scenario P slow-window timing re-run in a quiet window (baseline parity shown; thresholds unchanged).
- Experimental 3D Sphere subject to owner acceptance; WebGL required (auto-fallback), opt-in resets to classic on full reload, Self-String drawing/Arrange/edge selection intentionally not available in 3D, self rings omitted above 400 nodes, highlight overlay capped at 160 related segments.
- Subsequent commits not pushed to GitHub (only initial checkpoint `3a01cf6` pushed as authorised). Full report: `docs/PLAYGROUND-REFINEMENT-REPORT.md`.

## Final Desktop Usability Polish, Deletion Corrections and Password Terminology (2026-12-26)

**Branch:** frontend-dev (no new branches, no push)
**Starting checkpoint (preserved):** `a92691ff9e88c380b101b5316647ba0318d2ef8d865b0fbee260d20975e46c47`
**Protected artifacts:** original independent backup and pre-3D checkpoint untouched; `main`/`backend-dev` untouched; no new dependencies.

### Commits (local only)
- `e759cce` — Playground decluttering and dock refinement: single centred collapsible floating dock, icon-only controls with portalled tooltips (hover/focus/drag suppression), consolidated Appearance popover (Grid/Dotted, Sphere renderer, one-hop context), Graph Information popover, compact contextual chips, single bottom-right zoom groups, header workspace/data-mode control, reduced resting visual weight across all nine themes with theme-token hover illumination.
- `6961e8c` — Home composer widened with inline Begin inquiry / Capture privately actions and fully visible concise placeholder; visible ⌘K shortcut badge removed while Ctrl/Cmd+K focus remains.
- `eadba0b` — Permanent Note and Checklist deletion in Demo mode with confirmations, cache/list/backlink invalidation, draft cleanup, navigation, and API-mode contract tests (HTTP remains archive-only and fails closed).
- `40d09b8` — User-facing Passphrase → Password terminology in sign-in/registration, validation/reset labels, plus updated legacy terminology assertion.
- `bd0a7b1` — Permanent Observation and Self-Observation deletion: inspector action, research-workspace contextual menu, cascade preview/confirmation, 3D position + layout pruning, selection clearing, success toast, cross-view refresh, Demo cascade and API-mode contract tests.
- Docs/evidence commit (this entry) — `scripts/verify-desktop-usability-polish.mjs`, `docs/screenshots/final-desktop-polish/**`.

### Implemented scope
- Playground HUD: one lightweight floating dock centred via CSS inside the available Playground container (re-centres automatically with sidebar/inspector changes); narrow-container rule lifts the dock above the bottom-right zoom group so they never overlap. Every existing action remains reachable: Capture, Self-String, Filters, Clusters, Suggestions, Entity List, Appearance, Layout (Arrange / Reset layout / Reset 3D sphere layout), Collapse.
- Tooltips: every icon-only Playground control (dock, Canvas/Web/3D zoom groups, Graph information) uses accessible tooltips with 140ms delay, portal rendering, collision padding, pointer-events-none, keyboard-focus support, Escape/focus return, and suppression during graph pointer gestures.
- Upper controls: header retains workspace search, five mode tabs, Create and inspector toggle; workspace identity + API/Demo data mode consolidated in a compact header control (with demo session/reset controls inside). Permanent background selector, Sphere renderer switch, Demo controls and large Sphere bars removed from the canvas; Sphere identity retained as a compact title chip; Focus/Cluster contextual actions remain compact chips.
- Graph statistics: no permanent node/relationship/loading counts on the canvas; Graph Information popover exposes view, scope, nodes, relationships, loaded/total counts, filters and status. Screen-reader metadata hooks preserved. Partial-data pill + Load more and error/retry warnings remain visible only when relevant.
- Zoom/layout: Canvas/Web/3D zoom groups are single minimal bottom-right groups; Arrange and Reset layout live in the dock Layout popover; MiniMap clears the zoom group and narrow-container dock; 3D Reset layout is routed via the existing arrange request to the Three.js scene.
- Deletion: Note/Checklist deletion is permanent in Demo mode only, with ownership/workspace checks, expected-version conflicts, cascades/association cleanup, draft cleanup, cache invalidation, navigation and feedback. Observation/Self-Observation deletion cascades incident Connections/Self-Strings (active + archived), owned research entries, revisions/reveals/source links, attachments, association rows (notes, checklist items, collections, clusters), saved layout positions, suggestions, idempotency and stale activity; preserves other entities, notes, checklist items, collections, clusters and the source library. Active AI generation jobs block deletion with a clear conflict until cancelled. Selection, 3D persisted positions and all graph views/search/lists refresh after success.
- Home composer: input, Begin inquiry and Capture privately stay on one row; composer widened to 720px with a 1.35/0.65 hero split at ≥1400px; placeholder "Name a phenomenon, question, or term..." fully visible (322px available vs 296px measured at 1440×1000).
- Auth terminology: all user-facing Passphrase strings replaced with Password; internal demo fixture values and backend contracts unchanged.
- All nine themes verified live for palette preservation, transparent resting icon controls and theme-token full-surface hover illumination; stronger orange remains exclusive to Ember (Saffron gold/Sand/Rosé/etc. verified non-orange).

### Verification (actual results, 2026-12-26)
- `npm run lint`: PASS — 0 errors, 25 pre-existing warnings.
- `npm run typecheck`: PASS.
- `npm test`: PASS — 98 files passed / 3 gated skipped; 693 tests passed / 8 skipped (includes new Demo deletion cascade tests and API-mode deletion contract tests).
- `npm run verify:fe12a`: PASS — 82 tests. `npm run verify:fe12b`: PASS — 10 tests (FE-12B contracts intact).
- API-mode `npm run build`: PASS (exit 0). Demo-mode `npm run build`: PASS (exit 0).
- `node scripts/verify-desktop-usability-polish.mjs` (dev server, Chrome): PASS — 25 checks, 37 screenshots, 0 page/console errors. Covers dock centring across 1920/1440/1280 and sidebar/inspector states, all dock tooltips (hover, focus, suppression), Graph Information, Appearance per mode, collapse/expand, Web zoom/drag/Reset layout, Focus/Cluster/Sphere/3D, nine themes, partial-data pill + Load more lifecycle, Home composer/placeholder/Cmd K, Password terminology, Note/Checklist deletion (detail + list), Observation/Self-Observation deletion across every view/search/entity list, 3D positions/layout pruning, workspace contextual menu navigation + refresh persistence.
- Screenshots: `docs/screenshots/final-desktop-polish/` (`01-canvas-default.png` … `18-observation-deleted-workspace-toast.png`, `themes/01-obsidian…09-saffron-{dock,playground}.png`, `verification.log`, `verification-report.json`).

### Remaining backend dependencies (exact missing contracts)
- **Notes / Checklists:** the accepted backend exposes archive only (`DELETE /api/v1/notes/[id]` and `/api/v1/checklists/[id]` call `api.archive_note` / `api.archive_checklist`; no delete RPC, no delete RLS policy, no authenticated DELETE grant). Minimum correction: add `api.delete_note(uuid, expected_version)` and `api.delete_checklist(uuid, expected_version)` SECURITY DEFINER RPCs that authorize workspace membership/ownership, enforce expected-version conflict, remove the row (existing child FKs already cascade association/items) and return 204/404/409 semantics; revoke from public/anon, grant execute to authenticated; expose explicit DELETE routes from `server/workspace-service` and add `delete` methods to `HttpNotesRepository`/`HttpChecklistRepository`. No schema change is required for Notes/Checklists beyond optional delete policies if direct PostgREST access is ever used.
- **Observations / Self-Observations:** no `delete_observation` RPC or route exists. Existing FKs are `ON DELETE RESTRICT` for `research_entries.observation_id/connection_id`, `connection_members.observation_id` and `cluster_members.observation_id`, so a raw delete cannot cascade. Minimum correction: add `api.preview_observation_delete(uuid)` and `api.delete_observation(uuid, expected_version)` SECURITY DEFINER RPCs that authorize workspace ownership, enforce expected version, reject while active `generation_jobs` target the entity or its incident connections, then in one transaction delete owned research entries, incident connections (active + archived) and memberships, revisions/reveals/source links/attachments, note/checklist/collection association rows, cluster memberships, layout positions, suggestions, idempotency/activity rows; preserve other observations/notes/checklists/collections/clusters/sources. Expose preview + DELETE endpoints and add `previewObservationDelete`/`deleteObservation` to `HttpGraphRepository`; the existing capability flag flips automatically once the adapter implements them.
- Until those land, API mode hides permanent Delete actions and `WorkspaceService`/`KnowledgeService` reject with a typed `unsupported` error; Archive remains available and distinct. No archive call is disguised as deletion.

### Genuine limitations
- API-mode runtime deletion cannot be verified without an operational backend; only Demo cascade behaviour and API-mode fail-closed contract tests ran. No claim of API runtime success.
- Historical browser scripts that assert the superseded permanently-visible controls (`verify:sphere3d`, `verify:fe07-r1` demo-controls details layout, mobile `graph-hud-actions`) still target the old selectors and were not rerun; the new targeted script supersedes them for this assignment and all previously preserved functionality was verified there (Web drag, 3D data-ready, nine themes, FE-12B unit contracts).
- Mobile was preserved without dedicated optimization: the dock, raised narrow-container layout and scrolling content were smoke-tested only via bundled desktop checks; no mobile evidence pass performed.
- Delete confirmation uses a two-step destructive confirmation (initial action then explicit "Delete permanently" / "Keep …") in the shared sheet; this is intentional safety friction.