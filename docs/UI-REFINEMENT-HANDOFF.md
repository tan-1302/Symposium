# Symposium — UI Refinement Handoff

## 1. Branch and commit

- **Branch:** `frontend-ui-polish` (local only; **not pushed or merged**).
- **Starting checkpoint:** accepted `frontend-dev` commit `6cf5e72224da91610b3c1720110a9b316c2788dbaab1c7fa1b16d02ad2e6748e`.
- **Implementation commit:** `be8c14f61fa53b5f2a245cf7581b60f8577ea716a308b9511cb4dd32376c785f` (code, tests, verification script, screenshots).
- **Draft-recovery race fix commit:** `17d5448fefc17a3c22971a1f0078623454ba4a991476f157af0dc2978270ca85` (`research-editor-sheet.tsx`; preserves newer local drafts on post-save cleanup; FE-04-R2 3/3 final-build passes).
- **Documentation commits:** `6741bb2` and the follow-up docs commit containing this handoff update.
- **Untouched:** `main`, `backend-dev`, `frontend-dev` (local and remote refs unchanged during this assignment).
- **Working tree:** clean after the documentation commit; no secrets, environment files, caches or temporary scripts committed.

## 2. What the owner should inspect

1. **Sign-in discoverability:** open `/intro` → click **Sign in** (also **Create account**). Confirm the split editorial auth page, demo-mode badge, password visibility toggle, sign-out returning to the form, and the sidebar/mobile **Account** link.
2. **Profile & Settings scrolling:** scroll to the bottom of both pages by wheel/trackpad/keyboard/touch and at browser zoom; confirm all sections and final actions are reachable while the sidebar remains fixed. Evidence: `docs/screenshots/ui-refinement/profile-bottom-*.png`, `settings-bottom-*.png`, `mobile-profile-bottom.png`, `mobile-settings-bottom.png`.
3. **Three themes:** compare Obsidian / Pearl / Sand on landing, auth, home, graph, research, notes, profile, settings, admin. Verify contrast and that no hard-coded surfaces remain out of place.
4. **Home:** confirm the editorial starting point, real metrics/starting points/notes/checklists/collections, honest empty states, and quick capture.
5. **Knowledge graph:** confirm the HUD no longer collides with the minimap on desktop, the mobile toolbar scrolls horizontally and hides the minimap below 768 px, and shape glyphs distinguish observations/self-observations and connections/self-strings.
6. **Research workspace & Stage 2:** compare locked vs revealed panels; verify no content appears before explicit reveal; confirm reading typography and mathematical overflow handling.
7. **Admin:** sign in as `morgan.admin` (demo identity) and review overview/users/providers/monitoring at desktop and 390 px.

Screenshot index: `docs/screenshots/ui-refinement/` (58 PNGs), baseline: `../Symposium-Verification-Evidence/ui-refinement/before/`, extra verification artifacts/logs: `../Symposium-Verification-Evidence/ui-refinement/verification/`.

## 3. Commands to reproduce

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm run verify:fe12a

# Production server for browser suites
npm run start -- -p 3100
$env:SYMPOSIUM_URL = "http://localhost:3100"
npm run verify:ui-refinement
node scripts/verify-regression.mjs
node scripts/verify-fe03c.mjs
node scripts/verify-fe03d.mjs
node scripts/verify-fe07.mjs
node scripts/verify-fe07-r1.mjs
node scripts/verify-fe08.mjs
node scripts/verify-fe09.mjs
node scripts/verify-fe10.mjs
node scripts/verify-fe11.mjs
# plus FE-04/FE-04-R1/R2, FE-05, FE-06/R1/R2 as listed in the verification report
```

Full results, counts and graph measurements: `docs/UI-REFINEMENT-VERIFICATION-REPORT.md`. Design decisions, root causes and theme/typography details: `docs/UI-REFINEMENT-DESIGN-REPORT.md`. Area-by-area evidence: `docs/UI-REFINEMENT-REQUIREMENTS-MATRIX.md`.

## 4. Boundaries and known limitations

- All testing ran against the **IndexedDB demo runtime** and **HTTP test doubles**. There is no live BE-06/BE-07, Supabase, PostgreSQL, Groq or Exa integration in this environment; do not treat this UI refinement as production-ready authorization evidence.
- 1 gated PostgreSQL unit test remains skipped.
- FE-07-R1 1,000-node `focusReadyMs` is close to the unchanged 1,000 ms gate (995.6 ms final rerun; 1,009.2 ms first run). No threshold was lowered.
- Mobile hides the minimap below 768 px by design; Canvas minimap remains on tablet/desktop.
- Lint retains 25 pre-existing warnings in debug/verification scripts; 0 errors.
- `scripts/verify-fe07.mjs` and `scripts/verify-fe07-r1.mjs` now expect IndexedDB schema version 9 (accepted FE-08/09 migration). If FE-12B changes schema versioning, update those literals with the migration.
- FE-12B was not started. Suggested integration safeguards:
  - Keep `AuthFrame`/`AuthPasswordField` APIs when adding live email-verification and password-reset states; keep the demo auto-session path confined to demo mode.
  - Preserve `PageScroll` / `data-scroll-region` as the single vertical scroll-owner contract for content routes; keep `<main>` clipping for the graph.
  - Preserve `FocusRestoreBoundary` and dialog/sheet internal scrolling when adding new modals.
  - Keep semantic theme tokens (`--focus-ring`, `--tint`, `--success*`, `--warning*`, `--danger*`, graph tokens) rather than adding page-specific colours.
  - Extend `scripts/verify-ui-refinement.mjs` rather than weakening its assertions.

## 5. Acceptance checklist for owner review

- [ ] Visual inspection of all three themes across representative screenshots.
- [ ] Sign-in reachable from landing; demo vs real-auth distinction clear; sign-out lands on sign-in.
- [ ] Profile and Settings scroll fully at desktop, zoomed, and 320–390 px.
- [ ] Graph interactions/labels/HUD acceptable and performance acceptable.
- [ ] Research workspace and locked/revealed Stage 2 experience acceptable; privacy boundary understood.
- [ ] Home feels like a personal intellectual starting point with real data only.
- [ ] Notes/Checklists/Collections/Profile/Settings/Admin visual consistency acceptable.
- [ ] No FE-12B, backend, security-contract or dependency changes required before merge.
