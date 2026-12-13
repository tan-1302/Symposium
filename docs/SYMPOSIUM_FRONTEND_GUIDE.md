# Symposium — Complete Frontend Development Guide

**Learning Across Dimensions | v1.0 | 13 December 2026 | Proposed implementation specification**

Read alongside `SYMPOSIUM_INTEGRATION_CONTRACT.md` (C01–C07) and `SYMPOSIUM_DATABASE_GUIDE.md` (D01–D12). The contract is authoritative for DTOs, methods, field names, JSON formats and errors. The database guide is authoritative for physical storage. This guide is authoritative for UI flows and frontend delivery. No live backend during frontend phase; a small local SQL compatibility spike is a prerequisite for final frontend acceptance. Do not replace the existing working application.

## F01 — Current state and target

Source baseline: GitHub ZIP commit d3db28d, source and docs inspected. M00, FE-01, FE-01b and FE-02 complete by owner report and existing code. Existing root Next.js App Router, React, TypeScript strict, Tailwind 4, shadcn-style vendored primitives, Geist, Lucide, React Flow, Zustand selection store, Vitest. Graph code has 4 distinct kinds, pairwise expansion of n-ary links, custom components, inspector, keyboard support, synthetic graph (14 nodes/13 links). Other four routes are placeholders. `GraphRepository.loadDataset()` synchronous/read-only. `playground-canvas.tsx` derives module-level dataset/projection from the fixture repository; refactor to reactive adapter-backed queries in FE-03A. Graph dimension currently restricted to five literals; expand to nullable string. Existing ID strings are fixtures, not DB UUIDs. Positions session-only, view switch label-only. No Supabase or real AI. Preserve completed behavior; replace only data seam and add functionality.

Target: full functional demo of private learning loop, all five destinations, independent entity workspaces, auth/admin demo, simulated AI with locked/revealed research, source display, math and rich-text editing, durable local demo data. No real private data or provider credentials in demo. Every production-required behavior has an explicit contract and test; simulation does not establish real security. No UI-only dead buttons unless labelled unsupported/deferred.

## F02 — Engineering architecture and conventions

- Keep existing `src/app/(workstation)` route group; add workspace routes inside it, auth outside it, admin separate. Use server layouts for routing shell as appropriate and client components for editor/graph; no private content serialized via server components before authorization.
- Expand domain contracts from `src/domain/graph.ts` per C03. Use Zod canonical schemas, inferred TS types. Keep `GraphNode`/`GraphEdge` renderer projection distinct from DTOs. Keep existing `src/features/playground/adapters/flow-adapter.ts` with mapping updates. No React Flow types in domain or storage. Use fixed UUID fixtures and maps.
- Suggested folders: `src/domain/{graph,content,research,identity,contracts}/`, `src/application/{ports,services}/`, `src/adapters/{mock,http}/`, `src/features/{playground,observations,connections,research,notes,checklist,profile,settings,auth,admin}/`, `src/components/content/`. Prefer small modules; do not create empty architecture directories solely to match a diagram.
- TanStack Query for async persisted resources, loading, mutations, error, invalidation; Zustand only for selection/shared transient interaction; local state for forms, drafts and React Flow drag. Single composition root injects ports. Mock auth and demo workspace scoped by synthetic IDs. Query keys include session/workspace; clear cache and drafts on logout or account switch. No automatic local data upload to production.
- IndexedDB via thin justified wrapper (e.g. idb); transactional stores match relational families, schema version and migration on open; index workspace and relationships. Fixture init only on first demo setup; reset explicit, confirmed; no re-seeding on empty graph. Use clone-on-read or immutable state. Simulate network latency/failures deterministically. Validate UUIDs, JSON, same-workspace refs, cardinality, version and archive rules. Test memory fake vs IndexedDB adapter where useful; IndexedDB not a production auth boundary.
- Shared HTTP client in future maps C05 envelopes to typed results/errors. Abort reads on navigation; mutations idempotent, stale conflict surfaced; never auto-retry non-idempotent create. Use API mode fail-closed and no synthetic fallback when backend unavailable.
- Pin compatible versions and lockfile; review actual installed API docs. Keep `npm ci`, lint, typecheck, test, build reproducible. Add Playwright for browser checks and CI. Fix clean checkout type generation if needed, define Node supported version after checking installed packages. Do not add another styling framework, graph renderer, chart engine or UI kit without justification.

## F03 — Visual language and UX standards

Use existing CSS tokens in `src/app/globals.css`, no hard-coded hue. ADR 0001 overrides original colored dossier; ADR 0002 allows achromatic specular gradients only for glass controls. Dark default, expose existing light tokens in FE-10 after graph/editor checks. Formal Observation rectangular solid border; Self-Observation rounded dashed border; Connection solid stepped line; Self-String dashed curved line; label/icon/text explain every kind. Keep graph density readable, zoom labels compact, inspector safe preview. Display aliases not DB identifiers. Use Geist, Geist Mono for labels/math source/code; optional long-form serif only after owner review. Glass on controls and floating surfaces, not every card, respect reduced motion. Use restrained motion and visible focus. Error and warning conveyed with icon and plain language, never hue alone.

Desktop: left sidebar, top toolbar, central workspace, collapsible right inspector. Preserve existing responsive shell and shortcuts. On mobile prioritize quick capture, search, list/detail, touch hit targets, drawers and accessible controls. Avoid horizontal page overflow; tables/math blocks may scroll within component. Keyboard shortcuts must not trigger when typing; dialogs focus trap and restore focus; meaningful accessible names; screen reader announcements only for useful state changes. Graph has accessible list alternative, not canvas-only interaction. Test 360/390/768/1024/1440 px, zoom 200%, reduced motion, keyboard, dark/light when supported. No reliance on hover for critical actions.

## F04 — Routes and interaction specification

| Route | Required functionality | Contract/data groups | Milestone |
|---|---|---|---|
| `/playground` | canvas, search, create, edit, inspector, fit, filters, view switch | graph, observations, connections, layouts | FE-03B/07 |
| `/observations/[id]` | overview, learning stages, personal research, sources, linked edges/notes/tasks, activity | observation detail, research, sources, learning | FE-04 |
| `/connections/[id]` | own workspace, ordered members, analytical or personal content, independent learning | connection detail, research, learning | FE-05 |
| `/notes`, `/notes/[id]` | list/search, rich editor, refs, attachments, autosave | notes, attachments, sources | FE-08 |
| `/checklist` | list/group, tasks, filters, due dates, priority, status, order | checklists, tasks | FE-09 |
| `/profile` | identity, counts, activity, collections | profile, activity, collections | FE-10 |
| `/settings` | theme, account, generation prefs, usage, credentials, privacy | settings, credentials, usage, account | FE-10 |
| `/login`, `/register`, `/reset-password`, callback | mock auth screens, form validation, session transitions | auth port | FE-11 |
| `/admin` | separate role-protected demo area, grants, metrics, safe logs | admin ports | FE-11 |

Route convention proposal: use lowercase stable routes above, UUID path parameters, URL stores view/focus IDs and non-sensitive filter values only; do not store raw private search strings in URLs. Back from workspace restores selection, view and viewport; unknown/archived ID returns safe not-found/archive state, no data leak. Auth callback production handled later. On each screen implement loading skeleton, empty with useful action, success, retryable error, not-found/permission, pending save, conflict, disabled state with reason. No blank screen on failed async read.

## F05 — Frontend milestones and implementation guide

### FE-03A — Shared data and content architecture (next)

Goal: keep FE-02 functional, replace synchronous fixture import with application ports; establish shared contract C01–C07 as approved source. Write new ADR 0004 (or next unused number) superseding ADR 0003 sequence only. Reconcile old kind names via C03 mapping; expand dimensions; UUID migration of fixtures and all references. Build IndexedDB transactional adapter, async read/write ports for graph, identity, layouts, learning, research (only foundation implementations needed; later ports implemented with feature milestones). Keep existing shell and projection. Introduce runtime schema and fixture for AI rich blocks and TipTap doc wrapper; prove simple math render, copy and validation; full editor in FE-04/08. Add fixture versioning, two synthetic sessions, local-only demo reset and test harness. Install compatible dependencies incrementally. Add typed 409/422/error/loading, no fake UI success. Plan SQL in database guide, start small local Supabase/Postgres spike (schema/JSONB/tenant/reveal round-trip only, no application connectivity or hosted service). If blocked, document and schedule before FE-12. Do not implement all pages yet.

Acceptance: existing graph/inspector passes regressions; same 14/13 initial seed with UUIDs and safe DTOs; reactive async loader; mocked failure recoverable; no direct fixture access from UI; schema tests for all kinds and JSON; locked projection excludes content; local storage migration and no auto seed on empty; test contract mapping; CI clean install. Relevant C02–C04, C06 T01/T05/T07/T09/T10; DB D02–D05 and D10.

### FE-03B — Knowledge entity creation and management

Add toolbar create drawer with Observation, Self-Observation, Connection, Self-String; use graph selection to seed member picker. Manual Observation requires title, optional safe summary/dimension/tags, draft. Self-Observation quick capture title or raw thought, optional tags/context/dimension, deterministic title fallback, immediate save with no AI; self content prominent in preview only if user-authored safe summary, avoid exposing raw content by default. Formal Generate button points to simulated job feature when FE-06 ready, clearly disabled before. Link creation: select/drag two distinct nodes, confirm relationship type, formal draft title/summary or optional personal title, rationale/style. Member picker supports pair creation, duplicate member rejected; multiple meaningful parallel edges allowed, warn near duplicate. Create and edit inspector forms share schema; graph updates after successful mutation, version conflict reload/retain draft. Search safe title/summary/tags/dimension with local results and focus selection. Archive preview counts and confirmation; archive all incident links transactionally, preserving membership and historical research; do not permanently delete in this milestone. Local layouts save on drag end, viewport debounce, version and per-view persistence. Explicit reset demo data; empty graph stays empty. Make selection clear on deletion, no dangling links, keyboard drag alternative. Keep label/canvas behavior and adapter boundaries.

Acceptance: all four kinds CRUD/archival, save/reload, duplicate/self-loop rejection, relationship counts, position restore, stale update conflict, no provider calls; 2nd demo workspace cannot see first via adapter (not security); C06 T01–T04/T08/T09. DB D03/D06. No real database.

### FE-04 — Observation and Self-Observation workspaces + content system

Enable Open Workspace in inspector; add `/observations/[id]`. Formal header with title/kind/origin/status/dimension/tags, safe summary and edit affordance. Sections: Overview, Stage 1, Personal Research, Stage 2, Connections & Self-Strings, Sources, Notes & Activity. Use consistent tabs/section navigation with anchor focus and responsive layout. Stage1 semantic sections per C04; no required historical facts invented in fixtures. Explicit reveal confirmation tied to selected revision; unlocked stage renders only returned `content`, no toggled CSS hiding full object. Stage1-only manual draft has not-generated state; authoring optional and clearly distinguishes manual from generated. Stage2 new revision locked, no impact on previous. Self workspace prioritizes raw thought/context, personal research and optional attachments; research stages optional, no mandatory dimension or AI. Edit hypothesis, investigation, raw thoughts separately with autosave conflict handling; manual sources link/unlink and preview. Display attachment loading/invalid MIME/size/progress/failure via local adapter. Notes/activity backlinks initially use real local contracts as implemented, labelled until later milestone.

Content rendering: shared `ContentRenderer`, `MathRenderer`, code, table, inline citations, timeline, definitions, list, link/entity reference and attachment renderer. C04 strict block schema; KaTeX safe options, overflow/accessibility, copy LaTeX; no raw HTML, no code execution. TipTap editor basic headings, lists, marks, undo/redo, math insert/edit preview, tables, links, code, attachments, keyboard and toolbar. Store RichDoc wrapper; no save of rendered HTML. Attachments use IDs with resolved URL; object URL revoke. Use synthetic licensed/own sample content and deliberately malformed test case.

Acceptance: navigate stable UUID URL and back; manual stage content, locked/revealed demo, reload, independent raw context/hypotheses, LaTeX inline/block exact string round-trip, source visibility, keyboard editor, failure/conflict. C06 T05/T07/T09/T11; DB D04/D05/D07.

### FE-05 — Connection and Self-String workspaces

Add `/connections/[id]`, same shell/layout/editor/content primitives. Overview, connected observations list (ordered, navigable), Shared Principle placeholder until reveal, Stage 1, Personal Research, Stage 2, Similarities/Differences, Evidence, Sources, Further Connections, notes/tasks. Formal relationship independent of endpoint reveal. Self-String rationale/style editable, optional research only; never overwrite rationale. Member management transactionally validates workspace, min distinct count; if approved, allow n-ary editor after pair flow; preserve pairwise projection sharing relationship ID. Selection on any segment opens same page, counts reflect relationship not segments. Do not persist synthetic hub nodes. If changing membership of investigated Connection, archive existing active pointer/reset current content or require regeneration; preserve historic revision membership snapshot and reveal history as defined DB D04; stale job rejected. Source references/notes shared editor primitives, no duplicate formats. Personal bridge opt-in UI only; actual jobs FE-06.

Acceptance: 2- and 3-member fixture, single identity; self-string exactly 2; separate stage reveal; membership changes preserve historical content and do not expose stale analysis as current; independent edits; no overwrites. C06 T03/T05/T06/T08; DB D03–D05.

### FE-06 — Full heuristic learning experience & simulated AI engine

Implement fake deterministic provider/job orchestration behind jobs port, no internet, no real provider/key. Create formal Observation by topic and structured Connection by selected members; generate, status panel, queued/retrieving/generating/validating/publishing/succeeded, failure/retry_wait/cancelled. Show cancel/retry, safe errors, quota simulation, duplicate key behavior, progress after reload; job results link to entity. Save both stages atomically in local transaction, revision metadata, sources and cache; no partial publication. Cache workspace scoped and keyed per C05 and DB D08. Regenerate explicit action, revision selector, old revealed version preserved and current new locked. Stage1 is problem/context, avoid solution prose and revealing titles/links; Stage2 provides solution/evolution, evidence/uncertainty, claims, source links. User research independent. Personal opt-in preview selection and consent, no default transfer; simulated enrich/analyze and suggest_links. Show AI source verification and limitations; no fabricated confidence percentage. Mock provider controls developer-only and labelled simulated. No actual AI tokens charged.

Acceptance: create/cancel/retry/failed/cache-hit, duplicate request, locked canary omitted by adapter, revision history, no AI call on manual/self CRUD, opt-in required. C06 T05/T06/T12; DB D04/D08/D09.

### FE-07 — Graph intelligence, search, views, clusters, suggestions

Implement existing `canvas`, `focus`, `cluster`, `sphere` view options with common safe graph data. Canvas full authorized bounded slice; focus one-hop default and explicit expand; sphere self nodes + incident Self-Strings + directly linked formal nodes, opt-in formal expansion (do not clone nodes); cluster manual group create/rename/member/collapse with multiple memberships and one primary visual group, monochrome style. Separate saved layouts and viewport per view; no overwriting hidden nodes. Filters dimension/kind/origin/tags/status; list/search alternative; command palette navigates safe graph results, keyboard and no private URL text. Fit, selection, inspector state preserved. Search excludes unrevealed content and sources. Graph suggestion list with evidence and pending/accepted/rejected, user decides; reject no mutation, accept idempotent. Fake lexical candidates; no auto-generating all pairs. Advanced semantic search/embeddings deferred. Use memoized projections, bounded graph fetch, lazy workspaces, avoid unnecessary node rerender, debounce search, batch layout writes. Test 100/500/1000 synthetic nodes (and meaningful relationships) on recorded hardware; set thresholds after baseline, not promise unsupported performance. For partial pages show explicit count/expand; no dangling rendered edges.

Acceptance: correct subset, stable identity, independent position persistence, cluster collapse, search canary, suggestion accept/reject once, keyboard/accessible list; C06 T04/T05/T13/T15; DB D06/D08.

### FE-08 — Notes and rich-text research editor

Replace Notes placeholder: list, search, filters/tags, create/open/edit/archive or delete with confirmation; detailed editor uses existing RichDoc contract; title, autosave, updated timestamp, draft/saving/saved/conflict/errors. Retain draft on 409/network error; show compare/reload/save as new note (no silent overwrite); navigation guard for unsaved drafts. Link multiple observations/connections, backlinks shown in workspace; link picker safe metadata only. Copy revealed research to note with attribution; inline/block equations editable and exact persisted; tables, code, file uploads, source link; validate content and size. Keyboard navigation, no auto-provider calls. Notes independent of revision regeneration. Local test upload via attachment port; private storage later. Search derived safe plain text from authorized user documents; no locked stage text.

Acceptance: round-trip formatting/LaTeX, multiple backlinks, stale conflict, attachment failure/remove, reload, search, no hidden content. C06 T07/T08/T09/T11; DB D05/D07.

### FE-09 — Checklist and research management

Replace Checklist placeholder with groups, create/edit/delete, checklist title/description; item title/description, status todo/in_progress/done, priority low/normal/high, nullable due date/time, completion timestamp server-like, order. Toggle and undo within explicit state; reorder transaction, expected versions; accessible buttons as alternative to drag. Filter status, priority, due date; linked observations/connections and workspace backlinks; no duplicated tasks. Time display local timezone, UTC timestamp stored; date-only UX must explicitly normalize convention before implementation. Delete list preview items and links; confirmation and no dangling references. Empty states, overdue labels not color-only. C06 T08/T09; DB D07.

### FE-10 — Profile, collections, preferences, privacy

Profile username/bio/avatar reference, counts by four kinds from scoped queries, activity safe metadata, collections CRUD and typed membership; no fabricated counts. Settings appearance (dark/light, test React Flow token bridge instead of forced dark), accessibility/preferences, locale/language, default generation provider/mode, notifications preferences (delivery deferred), usage views, credentials metadata and masked dummy values. Demo credentials UI must never collect real API keys; use test values/mock buttons. Production input only after backend. Privacy/export preview excludes locked content, own safe data; export mock JSON with version and refs, no keys; account deletion demo reset with confirmation, production reauth later. Do not claim local storage encryption/private security. Clear caches on session switch. C06 T10/T14/T15; DB D02/D07/D09/D11.

### FE-11 — Authentication and Admin demo interfaces

Mock sign-in/signup/reset/expired session, validation, error states, navigation guards; explicit demo banner, fake identities only, no real passwords. Session adapter returns safe actor/workspace/role context; admin is separate route and not in main nav unless eligible. Admin demo: sponsor grants/allowlist, quotas, usage/job health, failed jobs, audit safe metadata, config references. No access to private research or raw prompts; no raw key fields in demo. Non-admin blocked by mock route guard (not production security). Show account verification/reauth/loading states planned for Supabase, no pretend real email. C06 T10/T12/T14; DB D02/D09/D11.

### FE-12 — Full frontend QA and handover

No new features. Run cross-route Playwright flows, contract tests, clean install/typecheck/build, lint, unit, responsive/keyboard/contrast/reduced motion, large synthetic graph measurements. Check all buttons/empty/error/failure states, editor conflicts, local migration, view restore, no fixture direct imports or mock credentials. Local PostgreSQL compatibility proof required: apply minimal representative migrations in disposable local database, test exact kind mapping, UUID/composite FK, connection transaction, JSONB/LaTeX round-trip and locked DTO boundary. Not a live backend connection. Record results; if can't run, mark compatibility gate blocked, do not promise easy integration as fact. Verify HTTP adapter contract design against local service or test double; no real provider calls. Update ADR, docs, feature acceptance matrix and release mock build clearly marked. Freeze v1 contracts for backend phase; no unchecked TODO labelled complete. All C06 tests in mock environment; security gate later.

## F06 — Frontend-to-database traceability

| Screen / interaction | Port group (C05) | Physical data (database guide) | Key acceptance |
|---|---|---|---|
| Graph quick capture | observations.create | observations | UUID, manual/self kind, no AI |
| Relationship drag | connections.create | connections + connection_members | atomic, independent ID |
| Canvas position | layouts.patch | graph_layouts + graph_layout_positions | versioned batched patch |
| Observation/Connection workspace | observations.get/connections.get | safe entity + private revisions | locked union, source redaction |
| Hypothesis editor | research | research_entries | independent version |
| Reveal | learning.reveal | per-kind reveals | per user/revision |
| Math copy/edit | content schema + notes/research/learning | JSONB | source string equality |
| Source list | sources | sources + typed joins | authorized refs only |
| AI request | jobs | jobs/cache/queue/usage/revisions | fake now, durable later |
| Focus/sphere/cluster | graph/clusters/layouts | same graph + cluster joins | no duplicates |
| Suggestion acceptance | suggestions | suggestions + connections | accept once |
| Notes | notes | notes + note links | conflict/backlinks |
| Checklist | tasks/checklists | checklist items + links | order/status/version |
| Profile/collections | profile/collections/activity | profiles/collections/activity | safe counts |
| Settings/auth/admin | auth/settings/credentials/admin | Auth + private config/roles | metadata only; real security later |

## F07 — Milestone workflow, quality and owner review

One AI model owns the entire milestone (DeepSeek is the preferred continuation based on current project history). Do not switch during normal execution; if blocked, stop and report. Read `AGENTS.md`, all three new docs, original product dossier, relevant master plan sections and ADRs, latest log. Inspect code before edits; plan, implement small increments, review diff, test, fix, document, commit. Do not silently change database architecture or contract, introduce paid services, run destructive operations, deploy, or push without explicit owner approval. Do not implement next milestone automatically. Sensitive code later requires independent review at milestone boundary.

Minimum gates: clean `npm ci` (when validating clean checkout), `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, Playwright/browser acceptance (add script once implemented); record actual commands/exit codes and environment, screenshots where useful. DB test commands only when local migration spike exists. CI on PR: no real keys/providers; fixture-only. Do not claim build/test passed if not run. User review one end-of-milestone demonstration, not every implementation step. Commit scope descriptive, clean working tree, log changed files, decisions, failures, next milestone; confirm remote commit only after requested push. Keep `.env*` secrets, node_modules, .next, local demo databases out of Git. `.env.example` placeholders only.

## F08 — Copy-paste assignment for FE-03A

> Take complete ownership of FE-03A, Shared Data and Content Architecture. Read AGENTS.md, the Product Dossier, Master Plan, ADRs and all three coordinated guides. Preserve FE-02 and the accepted monochromatic glass design. Adopt the shared integration contract as proposed, record owner-approved decisions in the next ADR, and update the roadmap without erasing history. Replace the synchronous fixture dependency with async domain ports and a versioned IndexedDB demo repository. Normalize UUIDs, kind mappings, nullable dimensions, version semantics, safe graph DTOs and content schemas; prove KaTeX/JSON round-trip and locked Stage2 projection. Add shared contract tests, reactive loading/error states and demo workspace scoping. Prepare a minimal local PostgreSQL compatibility spike if available; no hosted database, no real authentication or AI provider, no production deployment. Do not begin FE-03B or unrelated features. Run actual verification and document blockers. Update DEVELOPMENT_LOG.md and README, commit, report and stop. Ask owner only for material architecture or destructive changes, not routine implementation.

## F09 — Scope after frontend

BE-01–BE-07 then AI-01–AI-04 and production hardening as DB guide D10. Frontend adapts one service group at a time via HTTP adapter; never switch all screens blindly. No zero-rework guarantee: real network/auth/storage constraints, RLS, conflict handling and performance may require UI adjustments. No production launch of mock app. Advanced 3D, collaboration, billing, automatic graph explosion, advanced embeddings/plots and mobile native apps deferred unless approved. This guide covers original dossier and Master Plan beta feature surface, not speculative post-beta expansions.
