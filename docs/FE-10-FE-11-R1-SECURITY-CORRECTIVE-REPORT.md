# FE-10 + FE-11 R1 — Security and Authorization Corrective Report

- **Branch:** `frontend-dev`
- **Starting commit:** `914d0251777bdbbdf0a28b0d47deeece1f5917af6002141d495739ec8003ab14`
- **Final corrective commit:** the commit that introduces this report (`git log -1` on `frontend-dev`; descriptive message `fix(fe10-fe11): enforce export reveal authorization and active-account access`).
- **Scope:** Resolve both independently reproduced P1 defects — (A) locked Stage 2 source leakage through export and (B) disabled accounts retaining protected access — plus related stale-authorization paths within FE-10/FE-11.
- **Independent acceptance report read:** `C:\Sai Tanishq Raavi\GenHacks\Symposium-verification-evidence\fe10-fe11-independent\ACCEPTANCE-REPORT.md`.
- **Verdict:** **COMPLETE** for the R1 corrective assignment; independent acceptance is not claimed. FE-10 and FE-11 remain complete with the identified P1 defects resolved and verified.

## 1. Original P1 reproductions and root causes

### P1 Defect A — Locked Stage 2 source leakage through export

**Independent reproduction:** An account export exposed post-reveal source records (including title, URL, snippet and other metadata) associated with locked Stage 2 revision content. The sample source `POST_REVEAL_SOURCE_CANARY: hidden spectral appendix` / `https://example.org/synthetic/light-revealed` leaked even while the Light revision's Stage 2 text was locked and the revealed source was not returned by the learning endpoint.

**Root causes:**

1. `MockAccountRepository.getExportPreview` independently reconstructed a "locked/revealed" approximation instead of reusing the authoritative research projection used by `MockLearningRepository`.
2. It exported **every source record in the workspace** (`sources` filtered only by workspace), regardless of whether any authorized revision/entity link referenced it.
3. It exported source links after filtering only `post_reveal` links against actual reveal keys, and did not consistently apply the `includeRevealedStageTwoInExport` preference to source-link filtering. When that preference was false, revealed Stage 2 text was omitted but revealed post-reveal sources/links remained exported.
4. The export serialized raw source records (including internal `workspaceId`/`createdBy`) and trusted source metadata without structural validation; malformed visibility/source metadata was not explicitly failed closed.
5. Reveal validation only checked a deterministic key existence in the old export path rather than validating the full workspace/user/entity/revision record contract.

### P1 Defect B — Disabled accounts retain protected access

**Independent reproduction:** After disabling a regular account through the mock administrator, protected graph workspace reads/mutations continued to succeed. `auth.restore()` also kept returning an authenticated session for the disabled account because it relied on cached account status.

**Root causes:**

1. Authorization existed only at the route guard, UI buttons and `MockAccountRepository`/`MockAdminRepository` self-checks. Graph, learning, research, source, attachment, generation, cluster, suggestion, notes, checklist, collection, activity and workspace-attachment repositories captured `userId`/`workspaceId` in their constructor and never revalidated persisted account status.
2. `DemoRuntime` cached account records and `restoreAuthFromStorage`/`applyStoredAuth` did not reload authoritative persisted account status, so restoration trusted stale cached/session metadata.
3. No runtime session epoch invalidated previously captured service instances on sign-out, expiry, account switching, or disablement.
4. Mock repositories are long-lived objects; previously constructed instances (or direct repository calls) bypassed the route guard entirely.

## 2. Final export authorization architecture (Defect A)

### Centralized shared research projection

Created `src/adapters/mock/indexeddb/research-projection.ts` as the single source of truth for Stage 2 and source authorization:

- `ResearchAccessScope { workspaceId, userId, allowRevealedStageTwo? }`.
- `projectAuthorizedRevision(reader, scope, ref, revision)` resolves independent reveal state for `(workspace, user, entityType, entityId, revisionId)` and returns:
  - `stage1` (authorized pre-reveal content),
  - `stage2` as `not_generated | locked | revealed`, with `revealed` only when a valid reveal record exists for that exact entity/revision and `allowRevealedStageTwo !== false`,
  - only authorized `sources` / links for that revision.
- **Reveal validation** (`isValidRevealRecord` / `isRevisionRevealed`) requires the reveal record at the deterministic key to match workspace, user, entity type, entity ID, revision ID, `revealedAt` and `key`. Malformed/mismatched reveal records fail closed as not revealed.
- **Source visibility validation** (`normalizeAuthorizedSourceLink`):
  - validates workspace, entity identity, revision identity, source UUID, citation key and link key;
  - validates `visibility` strictly via `sourceVisibilitySchema` (`pre_reveal` / `post_reveal`); any unknown/malformed visibility fails closed (link excluded);
  - `pre_reveal` links are authorized;
  - `post_reveal` links require a non-null matching revision that is effectively revealed for this actor; unscoped `revisionId: null` post-reveal links cannot be authorized and are excluded;
  - source records are validated with a strict schema and must belong to the workspace; malformed source records fail closed and their links are excluded.
- **Reuse:** `MockLearningRepository` now delegates `getLearning`, `getRevisionLearning`, `listRevisions` reveal state and `reveal` checks to the shared projection helpers. Export uses the **same** `projectAuthorizedRevision` and `normalizeAuthorizedSourceLink` functions — no export-specific reveal approximation remains.

### Export serialization (`MockAccountRepository.getExportPreview`)

- Reads all export data in one readonly transaction (wrapped by centralized active-account authorization with post-read revalidation) and builds an in-memory snapshot reader over that consistent view. Unknown stores/indexes fail closed.
- Revisions: only workspace revisions whose entity exists in the workspace are projected; `stage2` is included only via the shared projection (`revealed` state), and `stage2Included` reflects effective reveal. `stage1` remains available for locked revisions.
- Sources/links: each source link is independently authorized through `normalizeAuthorizedSourceLink`; scoped links require the referenced revision to exist in the snapshot and match the entity, with effective reveal for `post_reveal`; unscoped manual links require `pre_reveal`; missing sources/entities/revisions and malformed metadata are skipped (fail closed). The exported `sources` array contains only validated, normalized sources referenced by at least one authorized link (internal `workspaceId`/`createdBy` stripped); `sourceLinks` contains only authorized links.
- Reveals metadata is exported only when the reveal is valid for this actor/workspace/entity/revision and the `includeRevealedStageTwoInExport` preference is enabled; otherwise `reveals` is empty.
- `includeRevealedStageTwoInExport: false` now consistently removes revealed Stage 2 text, post-reveal sources, post-reveal links and reveal metadata. Pre-reveal/manual authorized Stage 1 data remains exported.
- Export preview and downloaded JSON use the exact same generated `preview.data` payload (UI download serializes the preview envelope); no separate download authorization path exists.
- Reveal-state changes during export: the export reads one IndexedDB snapshot; IDB readwrite reveal transactions serialize around it, and the browser/unit tests verify snapshot isolation (locked output for the in-flight export, revealed output for a fresh export). Actor switching during export: runtime-bound account services are epoch/post-completion guarded; provider clears/remounts actor-scoped queries and the export dialog on actor change; account repo transactions verify persisted actor/workspace.
- Preserves existing server-side reveal semantics (per-actor independent reveal, historical revision isolation, Stage 1/pre-reveal visibility) for FE-12 alignment.

## 3. Final active-account authorization architecture (Defect B)

### Centralized transaction-bound authorization (`authorized-database.ts`)

Created `src/adapters/mock/indexeddb/authorized-database.ts` providing `openAuthorizedDemoDatabase(database, scope)` with a single authoritative check inside **every repository transaction**:

- Scope: `userId`, optional `workspaceId`, optional `requiredPlatformRole` (`admin` for `MockAdminRepository`).
- `verifyAccountInTransaction(metaStore, scope)` runs inside the same IndexedDB transaction as protected reads/writes:
  - reads the persisted account record `fe10:account:<userId>` from the `meta` store;
  - requires valid account schema, `status === "active"`, matching `workspaceId` (when provided), and required platform role (admin);
  - if the account record is missing, checks the FE-10 seed marker `fe10:seed:v1`: on account-enabled databases this fails closed; only legacy fixture databases created before the account/auth system (no marker) retain historical fixture compatibility; partial legacy databases without the `meta` store are treated as pre-account fixtures (existing v1-migration test preserved).
- Every protected repository transaction now has `"meta"` added to its scope. **Reads and writes therefore serialize against the admin disable transaction** (`setUserStatus` writes the same `meta` store in a readwrite transaction). A protected write cannot commit on stale active eligibility after a disable transaction has committed: either the protected write transaction is ordered before the disable transaction (its eligibility was valid before disable took effect) or it observes the disabled record and fails closed before any write request is forwarded.
- Wrapped store/index requests await the in-transaction authorization result before forwarding any operation; streams/cursors are only returned after authorization succeeds.
- Read-only transactions perform a fresh post-read authorization check at `tx.done`, so a read that committed just before disablement but would deliver a result after the disable commit fails closed instead of returning data or repopulating caches.
- Wrapped repositories (all via `open()`): graph, learning, research, source, attachments, generation, clusters, suggestions, notes, checklists, collections, activity, workspace attachments, account, admin. `MockAuthRepository` and seed/initialization intentionally remain raw (they exist to authenticate/initialize before an actor session exists). `MockAdminRepository` additionally requires `requiredPlatformRole: "admin"` in the wrapper and continues to check admin role inside its own transactions.

### Runtime/session integration (smallest centralized change)

- `DemoRuntime.refreshAuthorizationFromPersistence()` / `restoreAuthFromStorage()` reload the account cache from persisted IndexedDB before applying stored auth state; no stale cached account status is trusted.
- Disabled accounts transition to persisted auth state `expired` and have session storage cleared. Re-enabling an account does **not** auto-resume the invalidated session; explicit sign-in is required (verified in unit and browser tests).
- `DemoRuntime` uses a monotonic session epoch. Every service returned by `createAccountService`, `createAdminService`, `createKnowledgeService` and `createWorkspaceService` is bound to the current session/epoch; calls check session status before invocation and after promise completion, so:
  - sign-out, expiry, account switching and disablement make previously obtained runtime service instances fail closed;
  - in-flight operations that complete after session invalidation/switch reject instead of delivering stale results.
- `DemoRuntime` listens on the best-effort BroadcastChannel `symposium.account.status.v1`; `MockAdminRepository.setUserStatus` broadcasts account status changes after commit. Delivery is optional: repository transactions reject disabled accounts regardless of notification. Provider revalidates on window focus/visibility and route changes; `ProtectedArea` revalidates on pathname changes and redirects to `/login?expired=1` when the persisted account is disabled.
- `DemoApplicationProvider` clears actor-scoped query caches/stores and cancels queries on auth transitions (including authenticated→expired with the same account identity) without causing refresh loops; auth-state equality avoids redundant notifications/storage writes.
- Read/write concurrency semantics:
  - **Writes:** transaction-bound check with `meta` in a readwrite transaction — protected write and disable transaction are serialized; no write commits after disable commits, and rejected writes leave persisted records unchanged.
  - **Reads:** transaction-bound check at start plus fresh post-read check at completion — reads committed/delivered after disable fail closed; reads fully linearized before disable may return their pre-disable snapshot, but are not allowed to be delivered after a subsequent invalidation check.
  - **In-flight requests during account switching/sign-out/expiry:** runtime service epoch post-completion check rejects stale results; provider cancels/clears caches; old repository instances re-check persisted account status on every transaction.
- Demo reset robustness: `resetDemoData` serializes concurrent initialization against deletion (`resetInFlight`), `DemoDatabase` gates `open()` during deletion and settles in-flight transactions before `deleteDB`, and demo account deletion resets while the current route is mounted before sign-out navigation, preventing transient second connections during destructive reset.
- Related paths inspected:
  - **Account deletion/demo reset:** sign-out + reset; reset gated; old sessions invalidated; tests pass.
  - **Session expiration:** epoch invalidates services; persisted expired state; browser expiry test.
  - **Sign-out:** epoch invalidates services; cache cleared; old service rejected.
  - **Workspace/account switching:** epoch invalidates old services; cache cleared; cross-tab switch test; old actor data isolated.
  - **Administrator privilege changes:** role changes not supported (and explicitly rejected); admin repository additionally requires persisted admin role.
  - **Sponsorship revocation:** user-facing usage reads persisted grants; revocation test; no auth privilege granted by sponsorship.
  - **Credential availability:** active-account gate now protects credential metadata reads/writes; after disable all credential operations reject and persisted metadata unchanged.
  - **Generation authorization:** generation repo/writes/reads gated; pending publish after disablement cannot commit.

## 4. Protected operation coverage matrix

All operations below were verified with **valid inputs** and left persisted records unchanged when rejected after disablement (`fe10-fe11-r1-security.test.ts`):

| Family | Read operations verified blocked | Write/mutation operations verified blocked |
| --- | --- | --- |
| Graph | `getGraph`, `getObservation`, `getConnection`, `getLayout`, `search` | `createObservation` (formal + self), `createConnection` (connection + self-string), `updateObservation`, `updateConnection`, `patchLayout`, `previewObservationArchive`, `archiveObservation` |
| Learning / reveal | `getLearning`, `getRevisionLearning`, `listRevisions` | `reveal` (no reveal record added) |
| Research | `listEntries`, `listEntriesWithStatus`, `resolveCreateEntry` | `createEntry`, `updateEntry`, `deleteEntry` |
| Sources | `listManualSources` | `createManualSource`, `updateManualSource` (and unlink path covered by source service tests) |
| Attachments (entity) | `listAttachments`, `readAttachment` | `createUploadIntent`, `finalizeUpload`, `removeAttachment`, `failUpload` |
| Attachments (workspace) | `list`, `content` | `createUploadTicket`, `finalize`, `remove` |
| Generation | `getJob`, `listJobs`, `getQuota` | `createJob`, `cancelJob`, `retryJob`, publish/advance after disablement |
| Clusters | `listClusters` | `createCluster`, `updateCluster`, `deleteCluster` |
| Suggestions | `listSuggestions` | `generateSuggestions`, `acceptSuggestion`, `rejectSuggestion` |
| Notes | `list`, `get` | `create`, `update`, `archive` |
| Checklists | `list`, `get` | `create`, `update`, `archive`, `createItem`, `updateItem` |
| Collections | `list`, `get` | `create`, `update`, `setMembers`, `archive` |
| Activity | `list` | — (append is repository-internal to other protected writes) |
| Account | `getProfile`, `getStats`, `getSettings`, `listCredentials`, `getUsageSummary`, `getExportPreview` | `updateProfile`, `updateSettings`, `setCredential`, `removeCredential`, `testCredential` |
| Administration | `getOverview` and all admin methods (existing R1 tests) | `setUserStatus`, provider/policy/sponsorship mutations (admin role + active gate) |
| Runtime/session | old runtime knowledge/account/admin services after disable/sign-out/expiry/switch | in-flight runtime read and generation publish after disablement; in-flight runtime read during actor switch |

Additional positive controls: before disablement every family successfully performed the same read/write operations on the seeded workspace; after re-enablement legitimate access works again; admin/other active accounts remain functional; disabled account cannot sign in; switching to another active account works.

## 5. Deterministic concurrency and lifecycle verification

- **P1-A canaries:** unique synthetic canaries planted in locked Stage 2 text (original Light, historical revision, regenerated Fourier revision, connection revision), locked Stage 2 source titles/URLs/snippets/publishers/authors, malformed visibility metadata, malformed source records, unscoped post-reveal links, missing revision/entity/source links and malformed reveal records. Verified absent from export preview/JSON structure, learning responses, downloaded bytes and cross-workspace export; positive controls verified for Stage 1, pre-reveal sources, manual pre-reveal sources, revealed Stage 2 and revealed post-reveal sources, mixed source with pre-reveal authorization and locked link exclusion, independent other-actor reveals, historical/regenerated isolation, and privacy-preference-off behavior.
- **Reveal change during export:** deterministic barrier test pauses export after snapshot reads while a reveal transaction starts; the in-flight export exports the locked snapshot, while a fresh export includes the revealed content/source.
- **Actor switching:** unit runtime test holds an in-flight graph read, switches account, releases, and confirms rejection; UI test opens an export dialog as Avery, switches to Rowan in another tab, confirms dialog/data removed and caches contain no Avery keys.
- **Outstanding read during disablement:** graph `beforeReadWait` gate holds read; admin disables; release -> `forbidden`, no data returned.
- **Outstanding write during disablement:** generation job held before publish; admin disables; release -> publish attempt rejected `forbidden`; job record and revisions unchanged.
- **Session restoration/re-enable policy:** fake-browser localStorage unit test and real browser test verify disabled account restores to expired, cannot use old epoch services, remains expired after re-enable until explicit sign-in, and old pre-disable services remain invalid after re-authentication.
- **Browser lifecycle:** cross-tab disable with BroadcastChannel notification clears cache/DOM and rejects login; disable without notification fails closed on `auth.restore()`, SPA protected navigation, and full page reload; explicit re-enable + sign-in restores access; active account switch works.

## 6. Verification results

- **Automated:** `npm test` → **74 passed files / 1 skipped; 467 passed tests / 1 skipped** (baseline 461 + 6 new deterministic R1 security tests in `src/adapters/mock/indexeddb/fe10-fe11-r1-security.test.ts`; the existing gated PostgreSQL test remains skipped and is not reported as passed).
- **New security regression tests:** `fe10-fe11-r1-security.test.ts` (6 comprehensive tests covering P1-A export matrix/preferences/snapshot and P1-B all-family disablement, in-flight read/write, session restore/epoch, malformed/missing accounts, workspace isolation, legacy fixture compatibility).
- **Browser (production build):**
  - `verify:fe10` → **17 groups PASS** (added export source-leak canary checks, actual downloaded JSON bytes, revealed-Stage-2 preference consistency across preview/download, actor switch with open export).
  - `verify:fe11` → **17 groups PASS** (added disabled-account browser lifecycle with cross-tab notification and without notification/restore/SPA navigation/reload/explicit re-auth).
  - Preserved regressions: `verify:fe04` 20, `verify:fe05` 21, `verify:fe06` 16, `verify:fe08` 13, `verify:fe09` 15, `verify:fe03c` 14, `verify:regression` 18 — all PASS. (FE-04/05/06/08/09/fe03c/regression were run after central authorization wrapper integration; FE-10/11/08/09/regression/fe03c re-run on the final closure build.)
- **Lint/typecheck/build:** `npm run lint` exit 0 (0 errors, 25 pre-existing legacy-script warnings; no new warnings from R1 changes); `npm run typecheck` exit 0; `npm run build` exit 0.

## 7. Persistence and regression protection

- IndexedDB remains **v9**; no schema migration. `fe10:seed:v1` marker behavior preserved. Existing R3 dataset revision metadata, atomic Notes/Checklist pagination, atomic indexed backlinks, research revisions, reveal state, attachment bytes/metadata, pending generation jobs, quota reservations/settlement and actor/workspace isolation untouched and verified by existing suites.
- Knowledge-enabled legacy fixture DBs without `fe10:seed:v1` remain compatible for existing repository tests; account-enabled runtime DBs fail closed for missing/malformed/disabled/mismatched-workspace actors.
- Attachments, generation lifecycle, graph access, research/reveal, Notes, Checklist, authentication/account switching and general UI regressions all passed.

## 8. BE-06 alignment and production enforcement requirements

- No BE-06 handoff or C11 addendum is available locally: `origin/backend-dev` currently points at `45ef5dd` (BE-05 acceptance era) with no `BE-06`/C11 documents, and the verification evidence folder contains none. BE-06 conditional acceptance is noted, but no production support is assumed from the mock implementation.
- Updated `docs/FE-10-FE-11-BE06-INTEGRATION-ADDENDUM.md` documents the exact server-side operations/enforcement still required:
  - **Export authorization:** server must authorize every exported revision/source/link against authenticated actor, workspace, entity, revision, independent reveal state and visibility before serialization; preview and download must use the same server-authorized payload; unknown/malformed visibility fails closed; reveal/preference changes during export use a consistent server snapshot/transaction.
  - **Account disablement / session revocation:** server-authoritative account status check on every protected API operation/database policy; disable must revoke sessions/refresh tokens immediately; no cached JWT/role may continue to authorize graph/research/notes/checklist/collections/attachments/generation/export/account/admin operations; writes must be transactionally gated against concurrent disable; reads in flight must not return protected data after disable commits; re-enable requires explicit reauthentication policy; admin self/role protections server-side.
  - **Account deletion:** verified reauthentication, server cascade across all research/notes/checklist/collections/attachments/revisions/reveals/credentials/jobs/usage and audit trail; no client-only reset.
  - **Profile/settings/credentials/sponsorship:** server-validated write-only credential APIs with server-side encryption/KMS, masked metadata only, policy ceilings enforced server-side, sponsorship and admin role checks server-side, optimistic concurrency and audit in the same transaction.
  - Backend support status for these operations cannot be confirmed until the accepted BE-06 handoff/C11 addendum is supplied; mock disablement does **not** prove production backend behavior.

## 9. Remaining limitations / outstanding defects

- No unresolved P1 defects known from this self-review within FE-10/FE-11 frontend mock scope.
- Mock client-side storage remains the trust boundary until FE-12; a malicious user with direct browser DB access can modify local mock data (inherent to the local demo adapter). Real security requires server enforcement listed above.
- Account disablement re-enable policy: explicit sign-in required in browser; Node/fixture contexts without browser storage apply the legacy default-account compatibility path after re-enable (verified runtime policy in browser tests).
- Legacy fixture DBs without `fe10:seed:v1` intentionally keep pre-account repository compatibility for accepted unit tests; all runtime/account-enabled databases have the marker and fail closed.
- BE-06 handoff/C11 addendum unavailable; production backend support for account disablement/session revocation/export authorization/deletion must be confirmed on System 2.
- Gated PostgreSQL tests remain skipped; PostgreSQL execution remains a coordinated integration gate.

## 10. Final Git status

- Branch `frontend-dev`; local corrective commit created on top of `914d0251777bdbbdf0a28b0d47deeece1f5917af6002141d495739ec8003ab14`; working tree clean.
- No push, merge, force-push, `main`/`backend-dev` modification, backend migration change, live HTTP activation or FE-12 work.

## 11. Verdicts

- **FE-10:** **COMPLETE** — locked Stage 2 source leakage corrected via centralized authorized export projection; export preview/download and privacy-preference behavior verified; active-account protection applies across account/export/credential/settings operations; independent acceptance not claimed.
- **FE-11:** **COMPLETE** — disabled-account access and stale session restoration corrected via centralized transaction-bound active-account authorization + session epoch/epoch post-completion guards; admin disablement propagates and fails closed without notification; all protected families verified; independent acceptance not claimed.
- **Combined R1:** **COMPLETE — All identified P1 defects and mandatory corrective verification are resolved.**
