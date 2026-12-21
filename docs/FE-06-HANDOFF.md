# FE-06 Handoff — Heuristic Learning & Simulated Research Generation

> **FE-06 final independent review update (2026-12-20):** Final focused independent review verdict: **CONDITIONALLY ACCEPTED** — implementation satisfactory; no Critical, High, Medium or Low implementation findings remain. Independently reviewed and accepted commit: `62764ba84192d2210954e81834db428f628023c48bb41e6d89b68c62679ad8b2` (FE-06 + FE-06-R1 + FE-06-R2). Confirmed: original allowance-1 quota-reset defect resolved transactionally without clamping; cache canonical-identity and concurrency/recovery verification complete; populated v5→v6 attachment-byte migration verification complete; FE-05 populated query-cache verification complete; **334 passing automated tests / 53 passing test files** (1 skipped gated PostgreSQL test), **169 passing browser checks/groups**, all nineteen integrity scenarios A–S passed, zero lint errors (23 pre-existing warnings), typecheck and production build successful, no dependency or backend changes. Remaining gate: **Node.js 22 GitHub Actions CI** (locally unavailable; must pass before merge). GitHub integration status is recorded in `docs/DEVELOPMENT_LOG.md`; this handoff does not itself assert push, PR or merge completion. All limitations in §15 remain in force; FE-07 not started.

> **FE-06-R2 update (2026-12-20):** Final corrective milestone. Fixes the independently reproduced quota-reset defect (reset now rejects transactionally while any reservation is outstanding for the affected actor-period bucket, so pending jobs can never settle into a replacement bucket; persisted invariants are asserted without clamping), adds full canonical-identity verification for cache reuse, verifies attachment bytes/research references/pending legacy jobs through the actual populated v5→v6 migration, strengthens FE-05 populated query-cache verification, and adds browser Scenarios Q/R (S via automated migration test). Final counts: **53 passed test files + 1 skipped (54 total); 334 passed tests + 1 skipped (335 total); 169 browser checks/groups** including FE-06-R2 2/2. See [`docs/FE-06-R2-CORRECTIVE-REPORT.md`](FE-06-R2-CORRECTIVE-REPORT.md). Original FE-06/FE-06-R1 sections below are retained as historical baseline context; R2 report is authoritative for reset/identity/migration corrections.

> **FE-06-R1 update (2026-12-19):** Independent review blocked acceptance because quota simulation and cache-hit behaviour required by `SYMPOSIUM_FRONTEND_GUIDE.md` lines 78–80 were missing. FE-06-R1 completes both inside the existing generation boundary, adds IndexedDB v6 quota/cache stores, quota/cache UI, tests and Scenarios K–P, and corrects two localized FE-05 verification weaknesses. The original FE-06 baseline below is preserved as historical evidence; the current authoritative correction record is [`docs/FE-06-R1-CORRECTIVE-REPORT.md`](FE-06-R1-CORRECTIVE-REPORT.md). Final FE-06-R1 counts: **52 passed test files + 1 skipped (53 total); 313 passed tests + 1 skipped (314 total); 167 browser checks/groups** including FE-06-R1 6/6.

**Branch:** `frontend-dev` (independent final review complete at `62764ba`; GitHub integration pending Node 22 CI gate — see `DEVELOPMENT_LOG.md`)
**Accepted commit:** `62764ba84192d2210954e81834db428f628023c48bb41e6d89b68c62679ad8b2`
**Milestone:** FE-06 complete (FE-06 + FE-06-R1 + FE-06-R2), CONDITIONALLY ACCEPTED pending Node 22 GitHub CI
**Baseline after synchronization:** `origin/frontend-dev` fast-forwarded to `34da77f` (includes FE-05 PR #4 merge ancestry); `origin/main` at `d450e41`; trees of `origin/frontend-dev` and `origin/main` were identical after synchronization.
**Runtime:** local `Node v26.15.0` / `npm 11.21.3`; CI and `.nvmrc` remain Node 22-compatible (project requires Node 20.9+). Dependencies reinstalled with `npm ci`; no new dependencies were added.

---

## 1. Synchronization and baseline

- Authoritative application root: `C:\Sai Tanishq Raavi\GenHacks\Symposium Updated`.
- The local checkout was clean at `6fe04d0` on `frontend-dev` and 20 commits behind `origin/frontend-dev`.
- Local backup checkpoint created before synchronization:
  - branch `backup/frontend-dev-pre-fe06-6fe04d0` at `6fe04d0`
  - tag `backup-pre-fe06-6fe04d0` at `6fe04d0`
- Fetched all remotes, fast-forwarded `frontend-dev` to `origin/frontend-dev` (`34da77f`), and fast-forwarded local `main` to `origin/main` (`d450e41`).
- Confirmed FE-05 implementation/handoff and BE-04 (+ BE-04-R1/R2) are present. No BE-05 frontend files were present or required; System 2 owns BE-05 independently. No backend migrations, RLS policies, server services or HTTP composition were modified.
- Baseline verification before FE-06 work: `npm ci` ✅, lint 0 errors (23 pre-existing warnings), typecheck ✅, tests 47 files (46 passed + 1 skipped PostgreSQL integration; 264 passed + 1 skipped), production build ✅.

---

## 2. Architecture

The approved layering is preserved: **UI → application services → repository ports → IndexedDB demo adapter**. Feature UI never imports IndexedDB or the mock adapter.

### New/reused contracts and ports

| Area | File | Purpose |
| --- | --- | --- |
| Domain generation contract | `src/domain/generation.ts` | Additive operations, job DTO schema (strict, safe metadata), failure codes, active/advancing/terminal predicates, deterministic happy-path transition table, simulated provenance helper |
| Idempotency operations | `src/domain/contracts.ts` | Added `generate:observation`, `generate:connection`, `generate:refresh` to the existing ledger enum |
| Revision summary extension | `src/domain/research.ts` | Optional safe `provenance` and `memberSnapshot` on `RevisionSummary` (backwards compatible) |
| Generation port | `src/application/ports/generation-repository.ts` | Adapter-neutral `createJob`, `getJob`, `listJobs`, `cancelJob`, `retryJob` |
| Learning port | `src/application/ports/learning-repository.ts` | Added `getRevisionLearning(entityRef, revisionId)`; already implemented by BE-04 `PostgresLearningRepository` |
| Application service | `src/application/services/knowledge-service.ts` | Generation methods + `getRevisionLearning`; generation idempotency key defaults to UUID |
| Demo runtime wiring | `src/adapters/mock/demo-runtime.ts` | Composes `MockGenerationRepository` with a shared `GenerationSimulator` |
| Demo-native controls | `src/adapters/mock/demo-application-provider.tsx` | Adds demo-only fault/barrier controls and read-only demo query-cache inspection hook |

### IndexedDB demo adapter

- Schema version bumped to **v5** (`src/adapters/mock/indexeddb/schema.ts`) with additive `generationJobs` store (indexes `by-workspace-actor`, `by-target`, `by-actor-target`). Existing entity, research, source, reveal, attachment and idempotency data is untouched by the upgrade. Reset still deletes and reseeds the demo DB.
- `MockGenerationRepository` persists job checkpoints (`state`, `attempt`, `fixtureKey`, `targetVersion`, Connection `memberSnapshot`, `revisionId`, safe error code, timestamps) so an interrupted browser session resumes from persisted state.
- `GenerationSimulator` (`src/adapters/mock/generation-simulator.ts`) provides deterministic demo-only barriers/faults (`holdBeforePublish`, `failNext` for `validation`/`publication`/`transient`, `corruptNextFixture`). It is not imported by feature components.

### Simulated generation boundary

- The simulation produces the same lifecycle shape as a future provider without any external calls: UI shows a **“Simulated demo · no external provider”** label, fixtures are deterministic local data, and provenance is marked `source: "simulated-demo"`.
- The future real implementation can replace `MockGenerationRepository` by implementing `GenerationRepository`; UI components and `KnowledgeService` do not need to change.
- There is no Groq/Exa integration, no network generation, no production queue/worker, no real provider quota/billing system and no production provider caching. **FE-06-R1 adds deterministic simulated quota buckets/hit accounting and a validated workspace/actor-scoped simulated cache** inside the demo adapter; these are explicitly demo behaviour and replaceable by future server systems (see C09 and the corrective report).
- **Approved-guide scope decisions (corrected by FE-06-R1):** The FE-06 guide requires quota simulation and cache-hit behaviour (lines 78–80), and FE-06-R1 implements them. Optional simulated `enrich_self`/`analyze_string`/`suggest_links` and an opt-in private-preview consent flow remain legitimately deferred under C09 and the milestone boundaries: generation stays scoped to formal Observations, Connections and regeneration (`observation`, `connection`, `refresh`); reserved operations are rejected with typed `unsupported` errors and self entities remain fully usable with no provider/consent requirement. Source verification/uncertainty is displayed through the existing Stage 2 claims, limitations and synthetic-source labelling, with no fabricated confidence percentages.

---

## 3. Generation lifecycle

States reuse C03 `JobState` exactly: `queued → retrieving → generating → validating → publishing → succeeded`, with `retry_wait` (transient failure awaiting explicit retry), `failed` (non-retryable or retryable failure) and `cancelled`.

- **Progress reflects persisted state.** `getJob` advances at most one phase when the persisted phase delay (450 ms default in the demo adapter) has elapsed. The progress bar and lifecycle steps derive from the returned job state; there is no unrelated decorative timer.
- **Polling.** TanStack Query polls `getJob` every 300 ms while a job is in an advancing state and stops immediately on terminal states. Polling continues in background tabs; the rest of Symposium remains interactive.
- **Duplicate prevention.** `createJob` checks the scope-keyed idempotency ledger and then active nonterminal jobs for the same actor/target. Same key + same request returns the original job; same key + different canonical request is a conflict; a fresh key while an active job exists returns the active job and records the key against it. At most one nonterminal job exists per actor/target.
- **Cancellation.** Allowed from nonterminal states (including `retry_wait`), sets `cancelled` atomically, and is checked inside publication; cancelled jobs never publish. Repeated cancellation is idempotent; cancellation after terminal is a conflict.
- **Retry.** Available for `retry_wait` and failed jobs marked `retryable`, re-queues the same job (attempt increments, max 3). Non-retryable failures (stale entity/membership, archived entity, unavailable fixture) require a fresh generation from current state. Exhausted attempts fail as `retry_exhausted`.
- **Failure states.** `fixture_unavailable`, `invalid_content`, `stale_entity`, `membership_changed`, `entity_archived`, `publication_failed`, `simulated_transient`, `cancelled`, `retry_exhausted`. UI messages are typed, safe and never include stack traces or locked content.

### Creation entry points and controls

- `GenerationPanel` (`src/features/generation/components/generation-panel.tsx`) is rendered in formal Observation and Connection Stage 1 sections.
- Draft with no active revision → **Generate research** (explains it produces Stage 1 + locked Stage 2; async and local).
- Existing active revision → **Regenerate research** opens an explicit confirmation dialog explaining that a new immutable revision is created, old revisions/sources/reveals/membership snapshots and personal research are preserved, and the new revision begins locked. Confirmation button is “Create new revision”.
- Active job → disabled generation button, lifecycle/progress display, Cancel action and accessible `role="status"` / `role="progressbar"` announcements.
- Failure → typed alert, Retry when allowed, guidance for regeneration/stale/archived/unavailable cases.
- Self-Observations and Self-Strings have no generation controls and remain fully usable without AI; their optional-stage copy is preserved.
- Create drawer formal kinds now provide **Create & generate** (creates the entity, starts the generation job with its own idempotency key, then navigates to the workspace where progress is visible). Manual draft creation remains unchanged. Self kinds do not show generation controls.

---

## 4. Deterministic fixtures and validation

Implemented in `src/adapters/mock/fixtures/generation-fixtures.ts`.

- **Observation fixtures:** ten curated demonstration topics: Light, Music, Wave Phenomena, Fourier Analysis, Signal Processing, Uncertainty Principle, Evolution, Game Theory, Information Theory, Public-Key Cryptography. Stage 1 includes synthetic originator placeholder, honest “not assigned” historical period, context, significance, bottleneck, problem statement with concepts/definition, investigation questions and a pre-reveal source. Stage 2 includes core solution, mechanism with exact LaTeX math blocks, empty timeline (no invented dates), development/modern/limitations/implications, claims with interpretation/uncertain evidence, and a post-reveal source.
- **Connection fixtures:** canonical ordered-member-set keys (order-insensitive lookup) for curated pairs plus two multi-member profiles (`Light ↔ Music ↔ Wave Phenomena`, `Fourier Analysis ↔ Music ↔ Signal Processing`). Stage 2 includes `relationshipDetails` (shared principles, similarities, differences, analogy limits, caveated evidence). Connections never generate a separate revision per rendered edge segment; one revision belongs to the Connection UUID and captures its ordered membership snapshot.
- **Synthetic integrity:** no real citations, no invented historical dates or real people; sources use `example.org/symposium-demo/...` and “Symposium Demo (synthetic)” metadata; every dossier explicitly states it is demonstration content. Unsupported topics/relationships return no fixture and the job fails with `fixture_unavailable` instead of fabricating research.
- **Validation before publication:** both stages pass the approved `stage1Schema` / `stage2Schema` Zod checks; every fixture source validates against `sourceDtoSchema`; all content/citation source IDs resolve; Stage 1 may cite only pre-reveal fixture sources; Connection research must include `relationshipDetails`, Observation research must not. Invalid/corrupted fixtures fail `invalid_content` without any partial write.
- **Source remapping:** each publication allocates fresh revision-local source UUIDs and rewrites all `sourceIds` and inline citation/quote references, then re-validates. Historical revisions keep their own immutable source records and links.

---

## 5. Atomic publication and freshness checks

`MockGenerationRepository.publishJob` performs validation/remapping preparation in memory, then one IndexedDB readwrite transaction over `generationJobs`, `observations`, `connections`, `connectionMembers`, `revisions`, `sources` and `sourceLinks`:

1. Re-read job; abort unchanged if no longer `publishing` (e.g., cancelled).
2. Load target; reject `entity_archived` if archived; for Connections verify current canonical ordered `connectionMembers` equals the captured snapshot and each member Observation version/status; reject `membership_changed` on mismatch.
3. Reject `stale_entity` if target `version` differs from captured `targetVersion`.
4. Allocate `revisionNo = max + 1` and new revision UUID; write immutable revision with both stages, `provenance`, `memberSnapshot` (Connections), schema version and creator.
5. Write revision-local source records and revision-pinned source links (`visibility: pre_reveal | post_reveal`).
6. (Demo failure injection point occurs after staging writes to exercise genuine rollback.)
7. Update entity atomically: `activeRevisionId`, `status: "ready"`, `version + 1`, `updatedAt`; validate through the existing entity schemas.
8. Set job `succeeded` with `result`, `revisionId` and `completedAt`.

Any thrown error aborts the transaction; no partial revision/source/link/pointer/job-success state survives. Publication/validation failures are recorded as a failed job in a subsequent small transaction; existing revisions remain active and personal research is untouched. Regeneration never mutates an existing revision.

---

## 6. Stage 1 and Stage 2 learning experience

- Stage 1 remains an editorial reading layout via the existing shared sections and `ContentRenderer` (headings, paragraphs, lists, definitions, math blocks, tables, code, quotes, callouts, images/media, citations, entity references — exact LaTeX strings preserved). Investigation questions are individually marked (`data-testid="investigation-question"`) and include a keyboard-accessible **Copy question** control to make them easy to reference while writing personal research.
- Simulated revisions show a **Simulated demo research** badge in Stage 1/Stage 2/Sources sections and provenance details in revision history; generation panel and dialog explain simulation and non-blocking behaviour.
- Explicit reveal remains mandatory: Stage 2 locked state explains that the researched solution and developments are withheld; `RevealStage2Dialog` explains contents and targets the exact revision; Cancel reveals nothing; confirm persists a per actor/workspace/entity/revision reveal record and updates only that revision's query cache. Repeated reveal is idempotent. Stage 2 is never auto-revealed on completion or reload.
- Revealed Stage 2 renders the existing structured content and (for Connections) relationship details. Post-reveal sources become available only for that revision after reveal.
- No mandatory timers, artificial learning gates or minimum research requirements were introduced.

### Personal investigation

- Reused FE-04-R1/R2 research editor, drafts, autosave, conflict recovery, attachments, manual sources and versioning without rewriting the editor.
- Generation, reveal, regeneration, failure and revision switching never write to personal research records. Browser Scenario E verifies structural JSON equality before/after generate → reveal → regenerate; Scenario H verifies preservation across validation/publication failures and retries.

---

## 7. Revision history, historical navigation and source visibility

- `MockLearningRepository.getRevisionLearning` returns a revision-pinned authorized projection (using the repository's existing `buildLearning` with that revision ID); `KnowledgeServiceApi.getRevisionLearning` and TanStack Query `useRevisionLearning` expose it. The active learning cache is never overwritten by a historical reveal.
- `RevisionSummary` (additive optional fields) includes provenance and Connection membership snapshot; `listRevisions` exposes them for the mock adapter. Existing BE-04 responses without optional fields remain valid.
- `RevisionsSectionBody` now displays revision number, creation date, schema version, Stage 1/Stage 2 state, Current/Historical/Viewing badges, provenance, ordered membership-at-publication (resolved to current node titles where available) and a **View** button per historical revision. Historical rows use accessible labels (`View Revision N`), row actions are keyboard accessible, and the visible row text keeps exactly one “Revision N” occurrence for existing FE-04 compatibility.
- Selecting a historical revision loads only that revision's projection and renders a `data-testid="historical-revision-banner"` with the historical and active revision numbers and a **Return to current revision** button. `data-viewing-revision` is set on the workspace root. During historical view, Stage 1/Stage 2/Sources and the reveal dialog use that revision; Overview/sidebar status remain tied to the active revision. Generation controls are hidden while viewing history; publishing a new revision resets the view to current. Switching revisions cannot expose another revision's locked Stage 2 because each query key is revision-specific and the reveal cache update is revision-guarded.
- Manual source creation/editing/listing is unchanged and revision-less (`pre_reveal` only); generated sources are revision-pinned and not returned by `listManualSources`. Manual edits do not alter immutable revision/provenance records. Locked post-reveal source metadata/title/citation key never appears pre-reveal; shared sources linked to different entities/visibility follow each entity's revision/link gating (unit covered). No Exa or unrestricted URL fetching was introduced.

---

## 8. Spoiler protection

Preserved approved FE-04/FE-05/BE-04 boundaries:

- `buildLearning` returns only Stage 1 content, locked `stage2` state (no content) and sources authorized for `(workspace, user, entity, revision)`; unrevealed post-reveal links are excluded before serialization.
- Job DTOs/progress contain only ids, state, operation, bounded safe error code, retryability, attempt/timestamps and result revision ID; no content or source metadata.
- Revision summaries/provenance/membership contain safe metadata only.
- Browser Scenario C seeds unique canaries into current locked Stage 2, historical locked Stage 2, hidden post-reveal source title/metadata/citation key and verifies absence from rendered HTML, hidden/aria-hidden/display:none DOM, real TanStack Query cache via the demo-only inspection hook, visible workspace text, sources list, revisions list, locked historical revision view, Playground search, Connection members preview and related previews. After revealing the current revision only its canary appears; the historical revision canary stays absent.
- **Demo caveat:** IndexedDB isolation is a demo projection boundary only. Raw local storage remains readable by the browser profile and is never equivalent to server-enforced authorization. The demo-only `__SYMPOSIUM_DEMO__` hook exists only under the demo composition root and must not ship in API/production composition.

---

## 9. Concurrency, archival and actor/workspace isolation

- **Membership race:** job creation captures canonical ordered member IDs, member Observation versions and target version. Browser Scenario G holds publication at a controlled barrier, edits Connection membership (reorders Wave Phenomena), releases the barrier, and verifies `membership_changed` failure with zero published revisions, preserved personal research, and a subsequent successful generation capturing the new ordered snapshot.
- **Stale/invalidated entities:** Observation edits during generation fail `stale_entity`; archived Connections/Observations fail `entity_archived` without reactivating an active revision. Member Observation version/archival changes fail Connection publication.
- **Stale overwrite prevention:** version equality checks inside the publication transaction prevent an older job from replacing newer research; succeeded jobs are terminal and idempotent replays cannot create a second revision.
- **Reload/interruption:** job state lives in IndexedDB. Browser Scenario J reloads during a nonterminal job and confirms the same job ID resumes and publishes exactly one revision; a second reload after reveal preserves revealed state, reveals count and personal research.
- **Actor/workspace isolation:** every repository operation checks `workspaceId` and `userId`; idempotency scope keys include both; reveal keys include workspace, user, entity type/id and revision. Demo session switch clears the query cache (existing behavior). Browser Scenario I holds a pending job in workspace A, switches to Rowan's workspace, confirms no cache/entity/job leak, no publish into workspace B and no reveal transfer, then switches back and finishes. Unit tests additionally verify cross-workspace, cross-actor, cross-entity and cross-revision errors.

---

## 10. Visual design, motion and accessibility

- FE-03D/FE-04/FE-05 visual identity is unchanged: centralized semantic tokens for Obsidian (`#000000`/`#FFFFFF`), Pearl (`#FFFFFF`/`#000000`) and Sand; existing glass, serif editorial headings, hairline borders, sidebar/section layout and Intro/Home/Playground/workspaces preserved.
- Generation panel uses existing glass primitives, restrained progress bar (`motion-reduce:transition-none`), spin icons with reduced-motion guards and no layout-heavy animations. Stage 2 reveal dialog, historical banner and revision actions reuse existing refined motion and focus-ring utilities.
- Keyboard/focus: generation buttons, cancel/retry, reveal dialog (focus trap, Escape, focus restoration), section navigation focus, collapsed panel protection, copy-question buttons and historical View/Return controls are keyboard accessible with visible focus indicators.
- Responsive: create-drawer footer wraps so all actions remain within the 390 px viewport; generation panel/revision metadata wrap; FE-06 mobile screenshot captured at 390 × 844 with no horizontal overflow.
- `prefers-reduced-motion`: workspace motion is disabled by the existing motion layer while generation progress/completion remains correct. No hydration mismatches observed (tracked in browser verification).

---

## 11. Actual verification evidence

### Commands and results (final run)

| Command | Actual result |
| --- | --- |
| `npm ci` | ✅ dependencies installed from lockfile |
| `npm run lint` | ✅ 0 errors (23 pre-existing warnings; no new FE-06 warnings) |
| `npm run typecheck` | ✅ exit 0 |
| `npm test` | ✅ **49 test files passed, 1 skipped (50 total); 289 tests passed, 1 skipped (290 total)** — skipped file is the gated PostgreSQL integration suite |
| `npm run build` | ✅ production build (Next.js 16.5.1, 31 routes) |
| `npm run verify:fe03b` | ✅ 22 browser checks |
| `npm run verify:fe03c` | ✅ 14 browser checks |
| `npm run verify:fe03d` | ✅ 24 browser checks |
| `npm run verify:regression` | ✅ 18 regression checks |
| `npm run verify:fe04` | ✅ 20 browser checks |
| `npm run verify:fe04-r1` | ✅ 18 browser checks |
| `npm run verify:fe04-r2` | ✅ 8 browser groups |
| `npm run verify:fe05` | ✅ 21 browser groups |
| `npm run verify:fe06` | ✅ **16 browser groups** (Scenarios A–J + 6 additional groups) |

New automated tests added:
- `src/domain/generation.test.ts` — 5 tests: state machine and predicates, strict request validation, strict safe job DTO, simulated provenance, backwards-compatible revision summary metadata.
- `src/adapters/mock/fixtures/generation-fixtures.test.ts` — 8 tests: all Observation/Connection fixtures validate; deterministic resolution/unsupported null; Stage 1 never cites/leaks post-reveal sources/titles; fresh source remapping; malformed fixture rejection; Stage 1 post-reveal citation rejection; exact LaTeX preservation.
- `src/adapters/mock/indexeddb/mock-generation-repository.test.ts` — 12 tests covering request validation/archival/fixture-unavailable demo state, full lifecycle, atomic publication, locked Stage 2/reveal idempotency, duplicate/idempotency replay/conflict, publication & validation rollback + retry recovery, transient retry_wait, cancellation pre-publication, stale Observation edit, Connection membership race, archival during generation, regeneration/historical revision/source/reveal/personal research preservation, interrupted/polling reload recovery, actor/workspace/entity/revision isolation, historical ordered membership snapshots, and source visibility/manual editing separation.

### FE-06 browser scenarios (production build, `scripts/verify-fe06.mjs`)

| Group | Result | Evidence highlights |
| --- | --- | --- |
| Scenario A — Observation journey | ✅ | Create & generate “Light”, observed nonterminal lifecycle states, persisted revision 1 `activeRevisionId`/status/version, Stage 1 presentation + per-question controls, locked Stage 2 absent from DOM/query cache, personal hypothesis preserved, cancelled reveal wrote nothing, explicit reveal persisted record with exact actor/workspace/entity/revision, post-reveal source visible, reveal + hypothesis persisted after reload |
| Scenario B — Connection journey | ✅ | 3-member create & generate, one canonical revision, ordered snapshot `[Light, Music, Wave Phenomena]` matching join rows, relationship Stage 1/Stage 2 (`Shared principles`, `Differences`), reveal and revision membership display |
| Scenario C — Locked Stage 2 protection | ✅ | Unique current/historical Stage 2 canaries, hidden source title/metadata/citation canary seeded in DB; absent from HTML, hidden DOM, real TanStack Query cache, visible text, sources, revisions, historical locked view, Playground search, Connection members/related previews; current reveal shows only current canary |
| Scenario D — Regeneration & revision isolation | ✅ | Unique rev1/rev2 canaries; cancelled regenerate creates no job; rev1 record/sources/links/reveal record immutable; rev2 fresh sources, locked, independent; historical View loads rev1 revealed content while rev2 stays locked; Return to current hides rev1 content; reveal records scoped per revision |
| Scenario E — Personal research preservation | ✅ | Hypothesis + investigation entries structurally identical across generate → reveal → regenerate and remain visible |
| Scenario F — Duplicate prevention | ✅ | Three synchronous overlapping generate clicks → one job, one revision, same job/revision link, no active jobs left |
| Scenario G — Membership-change race | ✅ | Held at `publishing`; membership reordered via Edit details UI; release → `membership_changed` failure, no revision, entity remains draft with null activeRevisionId, personal note unchanged; regenerate succeeds with new ordered snapshot `[Wave Phenomena, Light, Music]` |
| Scenario H — Failure & retry | ✅ | Injected validation failure → failed `invalid_content`, no revisions/sources/links/pointer changes; Retry same job attempt 2 succeeded once. Injected publication failure on regeneration → rollback preserved rev1, active pointer and links; Retry attempt 2 published rev2 once; personal research unchanged |
| Scenario I — Actor/workspace isolation | ✅ | Held job in Avery workspace; switch to Rowan clears cache/entity visibility; pending job remains workspace A/publishing and publishes nothing in B; switch back completes and reveals in A only; second switch shows no cross-workspace reveal record or cache leak |
| Scenario J — Reload persistence | ✅ | Reload during active nonterminal job resumes same job ID, single revision, no auto-reveal; reveal persists after reload with one reveal record; personal research persists; no duplicate revisions |
| Additional — cancellation | ✅ | Held at `publishing`, Cancel → `cancelled`; release + wait creates zero revisions |
| Additional — unsupported fixture | ✅ | New “Unsupported Personal Topic” observation reports `fixture_unavailable` message, zero revisions, entity stays draft |
| Additional — themes & screenshots | ✅ | Regenerate → capture generation → complete → reveal → revisions across Obsidian, Pearl, Sand |
| Additional — mobile | ✅ | 390 × 844 workspace + generation panel: 0 px horizontal overflow |
| Additional — keyboard | ✅ | Reveal dialog focus trap/focus in dialog, Escape closes and restores trigger focus, section focus target, copy-question button focusable |
| Additional — reduced motion | ✅ | `prefers-reduced-motion` disables workspace animation while generation completes correctly |
| Console/hydration audit | ✅ | Zero console errors, page errors or hydration errors across all FE-06 contexts |

Screenshots captured under `docs/screenshots/fe-06/` (14 captures):
- `fe06-generation-{obsidian,pearl,sand}.png`
- `fe06-investigation-{obsidian,pearl,sand}.png`
- `fe06-reveal-{obsidian,pearl,sand}.png`
- `fe06-revision-history-{obsidian,pearl,sand}.png`
- `observation-investigation.png`
- `fe06-observation-mobile.png`

### Previous regression status

FE-05 accepted report documented three remaining environment/machine-dependent limitations: FE-03C pan FPS, FE-03D pan FPS, and orbital sphere animation verification. In this FE-06 environment, the full unmodified suites passed completely:
- FE-03C: 14/14 (seeded pan 125 FPS; large pan 86 FPS)
- FE-03D: 24/24 (seeded pan 125.3 FPS; drag 125 FPS)
- Regression: 18/18 (orbital sphere 167 normalized coordinates, no hydration drift)

No thresholds or assertions were lowered or removed. Those three checks remain historically documented as machine-dependent in slower environments; no FE-06-introduced regression was observed.

All existing tracked screenshots from earlier milestones were restored to their accepted baseline after verification runs; FE-06 evidence lives in `docs/screenshots/fe-06/`.

---

## 12. Shared contract additions (C09)

Documented in `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` § C09:
- `GenerationRepository` port and request/job contracts.
- Additive job DTO fields (`createdAt`, `revisionId`, `attempt`, `maxAttempts`) with a strict safe-metadata boundary.
- Additive idempotency operations `generate:observation`, `generate:connection`, `generate:refresh`.
- `LearningRepository.getRevisionLearning` promoted to the shared port/service (already implemented by BE-04 PostgreSQL repository).
- Optional `RevisionSummary.provenance` and `RevisionSummary.memberSnapshot`.
- Integration matrix rows T16/T17 for future real generation parity.
No breaking changes to C03/C04/C05/C08, envelopes, RLS, migrations or backend services.

---

## 13. Future AI integration requirements

1. Implement `GenerationRepository` over authorized HTTP endpoints + durable queue/worker; keep the same safe JobDTO projection and never include Stage 2/locked source content in job or progress responses.
2. Enforce actor/workspace ownership, idempotency scope, one active job per actor/target, bounded retries, cancellation checkpoints, quota/rate errors and stale/membership checks at the server boundary (do not rely on demo IndexedDB code).
3. Replace fixture resolution with approved retrieval/generation; treat retrieved documents and model output as untrusted; validate with the same Zod schemas + source-ID and spoiler rules before atomic publication; reject invalid output without partial revisions.
4. Publish immutable revisions atomically with fresh/handled source associations, real provenance (`provider`, `model`, `promptVersion`, etc.), Connection membership snapshot and active pointer/status update. New revisions must start locked with independent reveals.
5. Return optional `provenance`/`memberSnapshot` fields in revision summaries for historical UI; keep existing fields unchanged for compatibility.
6. Add HTTP/PostgreSQL parity tests for all FE-06 repository scenarios, especially duplicate requests, stale membership, cancellation, archival, rollback and spoiler canaries; do not ship deterministic demo fixtures, `__SYMPOSIUM_DEMO__` controls or the demo inspection hook in production/API builds.
7. Retain the UI’s simulated-versus-real labelling through provenance so users can distinguish demonstration dossiers from real generated research.

---

## 14. BE-05 coordination and backend dependencies

- Reuses BE-04 contracts unchanged: `ResearchRepository`, `LearningRepository` (+ new `getRevisionLearning` method already present on the PostgreSQL implementation), `ResearchCreationResolution`, `ResearchEntryList`, `KnowledgeServiceApi.listRevisions`, revision-specific reveal records, immutable revisions, historical membership snapshots, source visibility and optimistic concurrency.
- BE-05 (Notes, Checklist, Collections, Attachment Storage) remains independent. FE-06 added no tables, migrations, RLS changes or server routes. Existing `AttachmentRepository` behavior on research documents is untouched.
- If BE-05 exposes new HTTP/Storage services, they should remain orthogonal to generation jobs; no conflicts with IndexedDB v5 `generationJobs` are expected. Future server-side generation persistence will need its own additive migration/RLS coordination with System 2; none was performed in FE-06.
- The frontend still runs on the IndexedDB demo adapter; no live PostgreSQL connection, HTTP adapter activation or authentication UI was introduced.

---

## 15. Remaining limitations and deferred work

- Generation is deterministic simulation only (curated fixtures for the listed topics/relationships; unsupported entities intentionally fail with `fixture_unavailable`). No Groq, Exa, real worker, real provider quota/billing, production provider caching, semantic/vector search or production AI. FE-06-R1 simulated quotas/cache are demo-only, documented in the corrective report and C09.
- Optional AI-style stages for Self-Observations/Self-Strings are not generated in FE-06; self entities remain fully usable and intentionally avoid implicit provider use.
- Mock job progression relies on UI polling of persisted checkpoints (no independent browser background worker); generation pauses if no client polls and resumes on next workspace visit/reload. This is appropriate for the demo adapter and is replaceable by a real queue.
- `__SYMPOSIUM_DEMO__` fault controls and query-cache inspection are demo-composition-only test instrumentation; raw IndexedDB is not a production security boundary.
- Revision restoration/deletion was not implemented (out of approved scope), manual source editing remains revision-less per BE-04, and Notes/Activity remains placeholder.
- Browser performance checks remain hardware-dependent even though all passed here.
- FE-07 and later milestones (Notes, Checklist, Personal Thinking Sphere, HTTP adapter, integrations) were not started.

---

## 16. Changed files and dependencies

**New files**
- `src/domain/generation.ts`
- `src/domain/generation.test.ts`
- `src/application/ports/generation-repository.ts`
- `src/adapters/mock/generation-simulator.ts`
- `src/adapters/mock/fixtures/generation-fixtures.ts`
- `src/adapters/mock/fixtures/generation-fixtures.test.ts`
- `src/adapters/mock/indexeddb/mock-generation-repository.ts`
- `src/adapters/mock/indexeddb/mock-generation-repository.test.ts`
- `src/features/generation/generation-model.ts`
- `src/features/generation/queries/generation-queries.ts`
- `src/features/generation/components/generation-panel.tsx`
- `scripts/verify-fe06.mjs`
- `docs/FE-06-HANDOFF.md`
- `docs/screenshots/fe-06/*.png` (14 captures)

**Modified files**
- `src/domain/contracts.ts` (additive idempotency operations)
- `src/domain/research.ts` (optional revision summary provenance/memberSnapshot)
- `src/application/ports/learning-repository.ts` (getRevisionLearning)
- `src/application/services/knowledge-service.ts` (generation methods, getRevisionLearning)
- `src/application/runtime/application-runtime.ts` (optional demo generation capability types)
- `src/adapters/mock/indexeddb/schema.ts` (v5 generationJobs store)
- `src/adapters/mock/indexeddb/mock-learning-repository.ts` (getRevisionLearning, summary metadata)
- `src/adapters/mock/indexeddb/mock-research-workspace.test.ts` (generation port in test harness)
- `src/adapters/mock/demo-runtime.ts` (generation repo + simulator controls)
- `src/adapters/mock/demo-application-provider.tsx` (demo controls + demo-only inspection hook)
- `src/features/demo/components/demo-data-controls.tsx` (simulated generation fault controls)
- `src/features/knowledge/components/create-entity-panel.tsx` (Create & generate, responsive footer)
- `src/features/research/queries/research-queries.ts` (revision learning query, revision-scoped reveal cache update)
- `src/features/observations/components/workspace-sections.tsx` (copyable questions, enriched revision history)
- `src/features/observations/components/observation-workspace.tsx` (generation panel, historical revision view, simulation badges, active/effective projections)
- `src/features/observations/components/connection-workspace.tsx` (same for Connections)
- `package.json` (`verify:fe06`)
- `README.md`, `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md`, `docs/DEVELOPMENT_LOG.md`

**Dependencies:** none added or upgraded. `package-lock.json` unchanged.

---

## 17. Git

- Branch: `frontend-dev`.
- Checkpoint commit during work: `383b52b` (`feat(fe-06): add simulated generation domain, fixtures and repository`).
- Final milestone commit message: `feat(fe-06): heuristic learning and simulated research generation`.
- Not pushed and not merged; awaiting independent acceptance review. Stop after FE-06; do not begin FE-07.
