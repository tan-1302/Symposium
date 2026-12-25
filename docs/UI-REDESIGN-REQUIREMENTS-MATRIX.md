# Symposium — UI Redesign Requirements Matrix

- **Date:** 2026-12-25
- **Branch:** `frontend-ui-redesign`
- **Status legend:** ✅ Implemented & evidenced · ◐ Implemented, partial verification / owner review pending · ⚠ Not fully verified (honest status; no waiver)
- **Evidence root (outside repository):** `../Symposium-Verification-Evidence/ui-redesign/{before,after}`

| Assignment area | Status | Evidence / notes |
|---|---|---|
| §1 Objective — distinctive intellectual workstation | ◐ | Implemented across shell, home, auth, Playground, research; owner visual inspection pending (see after gallery) |
| §2 Working environment — inspect branch/docs, continue prior work | ✅ | Branch `frontend-ui-redesign`; read pause checkpoint, refinement docs, dev log; preserved `bfd03f4` ancestor; commit `956e8dd` |
| §3 Creative direction (manuscript/observatory/editorial, avoid SaaS/neon) | ✅ | `UI-REDESIGN-DESIGN-SYSTEM.md`; screenshots for 9 themes; no new dependencies/3D |
| §4 Nine theme collection | ✅ | Obsidian, Pearl, Sand, Ember, Glacier, Oxford, Rosé, Abyss, Saffron in `theme.ts` + 9 CSS blocks; Ember restrained orange verified by computed styles |
| §5 Theme implementation requirements | ✅ | Tokens cover backgrounds/surfaces/nav/buttons/inputs/dialogs/tooltips/graph/selection/hover/focus/charts (existing tokenised)/loading/errors/pointer illumination; preview cards render in the target theme; persistence `symposium.theme.v1`; pre-paint bootstrap; no backend values sent |
| §6 Typography system | ✅ | Fraunces (normal+italic), Geist Sans, IBM Plex Mono; self-hosted via `next/font` / local package; loaded-font checks in `verify-ui-redesign` |
| §7 Symposium interface language | ✅ | Selective chapter overlines and copy (“What are you curious about?”, field instrument, “Hypothesis/Research”), functional labels unchanged (Sign in, Sign out, Delete, Cancel, Save) |
| §8 Introduction & authentication | ✅ | Intro redesigned with orbital composition; instant/skippable; auth split frame; sign-in accessibility, demo chooser, password visibility preserved; FE-03C/FE-03D/regression pass |
| §9 Home redesign | ✅ | Curiosity composer (real prefill), Observe/Connect/Research band, real summary metrics, 6 featured, 4 quick capture, mini constellation + Web shortcut, recent notes/checklists/collections, nine theme cards; no fabricated data; FE-03D 24 checks pass |
| §10 Application shell & sidebar | ✅ | Expanded 300px / compact 84px preserved; rail theme switcher; active indicator; mobile sheet; FE-03D + FE-07-R1 M/N/O + `verify-ui-redesign` pass |
| §11 Playground & Canvas | ✅ | Canvas geometry/operations preserved (FE-07 14 groups, FE-03C `Create knowledge` interaction, minimap, 500px drawer, 38px inspector, etc.); visual polish + HUD grouping |
| §11 Web view (circular constellation) | ✅ | `web-graph-layout.ts` unit tests; `verify-ui-redesign` checks 14 nodes/13 canonical segments, radii 5–9 / selected 9–12, hit 22, labels < nodes, real neighbours/edges on hover & selection, edge selection, keyboard Enter/Escape, pan/wheel/buttons/fit, deterministic positions, Canvas layout untouched, no `web` query key; seeded 100/500/1000 multi-member triples render `members-1` star segments |
| §11 Interaction experience (hover/select) | ✅ | Imperative O(degree) hover classes, focusing dimming, accent only on selected path (Ember computed orange on related edges/selected node, neutral elsewhere) |
| §11 Existing modes preserved (Focus/Cluster/Sphere) | ✅ | FE-07 14 groups pass; screenshots for Focus/Cluster/Sphere; `verify-fe07-r1` Scenarios M/N preserve pagination/Sphere bridges |
| §12 Research workspace — manuscript | ✅ | Stage 1 framed panel, chapter overlines, reading measure ~70ch serif body, metadata strip, question callouts, personal research notebook cards with preserved KaTeX; screenshots incl. personal research |
| §12 Stage 2 security & reveal | ✅ | Only fetched/presented after existing reveal flow; locked/revealed states restyled; FE-03D/FE-04 flows covered by regression/verify-fe03d; no CSS-hiding authorization; screenshots locked/dialog/revealed |
| §13 Notes | ✅ | Header/editor/cards restyled; notes CRUD, attachments, backlinks, draft recovery untouched; regression + unit tests pass; screenshots rose/abyss/obsidian |
| §14 Checklists | ✅ | Header, accent progress, cards, empty/loading states; real completion only; regression/unit tests pass; screenshots |
| §15 Collections | ◐ | Shared visual system + Notes Collections tab captured; collection CRUD/permissions untouched; no bespoke collection layout rewrite beyond header/cards/tab styling |
| §16 Profile | ✅ | Editorial header/atmosphere; real stats/activity/account; scrolling preserved (FE-03D + regression); screenshots top/bottom |
| §17 Settings | ✅ | Nine preview cards; device-local note; future contract note; preserved sections/scrolling; FE-03C updated from 3→9 card count and passing |
| §18 Admin | ◐ | Uses shared tokens/typography/surfaces; screenshot `admin-obsidian`; no fabricated metrics or new admin features; FE-03D admin coverage exists historically |
| §19 Filled button system | ✅ | Variants/sizes/radii/states implemented; hover/press transform verified by FE-03C; loading/disabled/focus/reduced-motion utilities; screenshots show filled CTAs |
| §20 Pointer-responsive surfaces | ✅ | Delegated engine + CSS variables; `verify-ui-redesign` checks vars change, pseudo opacity 0→1→0, radial gradient, calm inputs, coarse pointer display none, reduced motion none/0 |
| §21 Visual richness & atmosphere | ✅ | Grids, orbital geometries, radial glows, layer surfaces, accents, architectural separators via lightweight CSS/SVG; no new animation loops |
| §22 Sustained intellectual engagement | ◐ | Curiosity composer, resume/recent real data, Web discovery shortcut, keyboard F/Escape, existing command search; no streaks/dark patterns; no additional command palette work |
| §23 Loading / empty / error / completion states | ✅ | CanvasStatus, EmptyState, Home loading/error, Web empty/filter copy, honest status HUD; no fabricated AI progress |
| §24 Responsive & accessibility (320–1920) | ◐ | Verified 390×844 mobile captures across pages + 1440×900 desktop; no horizontal overflow in checked views; keyboard/Escape/Enter/focus visible; reduced motion/coarse pointer verified. Full exhaustive 320/768/1024/1280/1920 sweep not repeated this session (FE-07-R1 Q not reached) |
| §25 Preservation requirements | ◐ | Preserved: auth accessibility, PageScroll, sidebar modes, mobile nav, draft recovery, Canvas/Focus/Cluster/Sphere, data contracts, Stage 2 privacy, admin auth, graph geometry. All verified suites pass; FE-07-R1 Scenario P performance check failed in this session (see verification report) |
| §26 Backend/integration boundaries | ✅ | No backend endpoints/schemas/migrations/AI providers touched; no FE-12B; Groq/Exa config unchanged; theme persistence is local-only |
| §27 Performance requirements | ⚠ | Web measured at 100/500/1000: pan 112–138 FPS / 7.1–7.6ms p95; switches 89–329ms; selection 57–108ms; hover 16–57ms. Existing thresholds unchanged. Canvas FE-07-R1 full-suite Scenario P hit 100-node incremental 1145–1412ms vs unchanged 1000ms (historically flaky; accepted closure required isolated clean runs) and an isolated unchanged Scenario P attempt also failed (1325.4ms; pan p95 26.4ms) — see verification report; not claimed as pass |
| §28 Visual acceptance evidence | ◐ | Before: 37 baseline PNGs; after: 90 files / 20.8 MB incl. 73-shot manifest + all-nine settings captures + Web perf JSON; all nine themes represented. No screen recordings captured (screenshots only) |
| §29 Mandatory verification | ◐ | Passed: lint (0 errors/25 pre-existing warnings), typecheck, unit tests 555/1 gated skip, build, verify:fe12a (74), verify:ui-refinement (9 groups), verify:fe03c (14), verify:fe03d (24), verify:fe07 (14 groups), verify:regression (18), verify:ui-redesign (9 groups). FE-07-R1: M/N/O pass, P fails on Canvas incremental timing. Legacy FE-04–FE-11 browser suites not rerun this session |
| §30 Documentation | ✅ | This matrix, design system, verification report, handoff; DEVELOPMENT_LOG entry |
| §31 Git & interruption discipline | ✅ | Only `frontend-ui-redesign`; local commits `bfd03f4` → `956e8dd` → docs/verification closeout; no push/merge/reset/rewrite; no branch changes; no secrets committed |
| §32 Final report | ✅ | Provided in final response: hashes, visual/structural changes, themes, typography, buttons, pointer engine, Web graph, evidence, accessibility, responsive, performance, tests, build, preservation, limitations, backend integration, working tree; independent acceptance/visual quality explicitly not claimed |
