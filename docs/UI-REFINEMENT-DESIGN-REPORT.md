# Symposium — UI Refinement Design Report

- **Branch:** `frontend-ui-polish` (from accepted `frontend-dev` checkpoint `6cf5e72224da91610b3c1720110a9b316c2788dbaab1c7fa1b16d02ad2e6748e`).
- **Scope:** presentation, visual design, usability and interaction refinement across all 19 mandatory areas; no FE-12B; no backend, AI-provider, database or contract changes.
- **Design identity:** *Symposium — Learning Across Dimensions*: intellectual luxury, academic elegance, cinematic minimalism, calm focus, editorial reading and a consistent three-theme visual language.

## 1. Investigation findings

### 1.1 Reported glitch — Profile page did not scroll

- **Actual root cause:** The workstation shell's `<main>` deliberately uses `overflow-hidden` so the Playground canvas can own a fixed viewport, and `.page-transition` is `height: 100%`. Home, Notes, Checklist, the research workspace and Playground each declared an inner scroll region; **Profile and Settings did not**. Their plain growing columns overflowed the clipping `<main>`.
- **Measured baseline (1440×900):** Profile content was **1,401 px** tall in a **900 px** viewport (≈ 501 px clipped) with **zero** scrollable ancestors (`profile-scroll` absent, `main` `overflow: hidden`, document not scrollable). Settings was **3,485 px** tall in the same viewport with no scroll region.
- **Structural correction:** Added shared `PageScroll` (`src/components/layout/page-scroll.tsx`) backed by `.page-scroll` (`height: 100%; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain`). Profile and Settings now use it; Home was migrated to the same component; Notes, Checklist and the research workspace carry `data-scroll-region` and explicit horizontal clipping; Playground retains its own pan/zoom viewport and `<main>` remains clipping. No page-specific height literals were introduced.

### 1.2 Reported glitch — Settings page did not scroll

- Same root cause and correction as Profile. All sections (Appearance, Account, Preferences, Credentials, Usage/Sponsorship) remain rendered and reachable by wheel, trackpad, keyboard focus and touch; modal surfaces inside the region are rendered in portals and now bound their own height/scroll.

### 1.3 Sign-in page not apparent — findings

The sign-in route was **not missing**: `/login`, `/register`, `/reset-password` and `/auth/callback` existed and were fully functional (preserved FE-10/FE-12A behaviour). It was effectively hidden by the combination of:

1. **Demo auto-session:** the mock runtime provisions a fake default session (`Avery`) whenever no stored auth record exists, so "Enter Symposium" lands directly on `/home` without an auth challenge.
2. **No landing entry point:** the intro/landing header exposed only theme selection and Skip/Enter; no Sign in or Create account link.
3. **Fresh `/login` context showed the signed-in panel** (because of auto-session) rather than the email/password form; the form appeared only after an explicit Sign out.
4. **No persistent account entry** in the workstation sidebar (Switch account lived only in Settings).

**Corrections (no bypass of real authentication, no removal of demo behaviour):**

- Intro/landing header, hero and footer now expose **Sign in**, **Create account** and the primary Enter Symposium action.
- Sidebar and mobile navigation footer surface an **Account** link to `/login`; signed-in users on `/login` see the account panel and can sign out or continue; sign-out still lands on `/login`.
- The auth surface was rebuilt as an editorial split-screen: serif wordmark and tagline, library statement, subtle KnowledgeSphere, right-hand form column on the canvas, one visible theme control per breakpoint, explicit **Demo mode / Server session** badge and demo notice.
- Password fields across login, registration and reset now share `AuthPasswordField` with an accessible visibility toggle (`aria-label`, `aria-pressed`, `aria-controls`, `type="button"`), while preserving uncontrolled refs/clearing behaviour and validation.

## 2. Design-system refinements

### 2.1 Theme tokens (`src/app/globals.css`)

- **Obsidian:** unchanged `#000000` canvas and white text; deepened layered surfaces (`#070707`/`#111111`/`#1c1c1c`), neutral hairlines (`#232323`/`#3a3a3a`), slightly lifted subtle text (`#999999`), lighter node shadow spread. No blue-grey drift.
- **Pearl:** unchanged `#FFFFFF` canvas; surfaces lightened from mid-grey (`#efefef`/`#f5f5f5`) to paper-like `#fafafa`/`#f4f4f1` so cards read as paper rather than grey blocks; stronger text (`#000000`/`#3f3f3f`/`#5d5d5d`); crisp hairlines.
- **Sand:** preserved `#E5D3B8` canvas; ivory/parchment surfaces (`#fffaf1`/`#fffdf8`), espresso typography (`#2e1e13`), restrained warm borders (`#c7b392`), slightly darker subtle text (`#6b533d`) for contrast.
- **New centralized tokens in all themes:** `--tint`, semantic `--success/--warning/--danger` + surface/border/hover variants, `--personal-marker`, and refreshed graph/node/edge/minimap tokens. `--color-focus` bridges the existing `--focus-ring` into Tailwind so the pre-existing `outline-[var(--color-focus)]` declarations resolve; the global `:focus-visible` rule now provides a fallback outline instead of removing it.
- Removed scattered hard-coded `bg-black/5` overlays in favour of `bg-tint`/semantic surfaces.

### 2.2 Typography

- **Editorial serif:** Source Serif 4 (SIL OFL) loaded via `next/font/google` with `display: swap`; Next self-hosts the woff2 files at build time. No runtime third-party request and no new package dependency.
- **UI sans / mono:** existing Geist Sans and Geist Mono retained for navigation, forms, tables, metadata and admin content.
- **Scale:** added previously-undefined `text-title-md` and `text-heading-xl` plus `text-reading` (17 px / 1.8). Existing arbitrary sizes were replaced on titled screens; section and reading headings use serif at 1.5–1.85 rem, page titles 2.2–2.25 rem, intro display `clamp(2.8rem, 7.8vw, 6.2rem)`.
- **Reading treatment:** `ContentRenderer`/`RichDocRenderer` paragraphs measure at 68ch with 1.8 line height; headings serif; blockquotes use hairline + tint panel; definitions/lists/code/math preserve exact LaTeX and horizontal overflow containment. `.label-mono` remains for metadata only; page eyebrows no longer carry milestone codes (`FE-10`, `FE-11`).

### 2.3 Shared components

- **Button:** added semantic `destructive`; `outline` differentiated from glass `secondary`; pressed/hover/focus states aligned.
- **Badge:** added `success`/`warning`/`danger` tones using semantic tokens.
- **Input/Textarea:** standardized to 44 px height / `rounded-xl` / 16 px text (avoids iOS zoom).
- **Dialog & Sheet:** `DialogContent` bounded to `calc(100dvh-2rem)` with internal `overflow-y-auto` and `overscroll-contain`; `FocusRestoreBoundary` restores focus to the invoking control for controlled dialogs/sheets opened without `DialogTrigger` (quick capture, delete account, reveal, research editor) after Escape or close.
- **Skeleton / LoadingPanel:** stable-dimension skeletons replacing plain text loading in Profile, Settings, Credentials, Usage, Notes, Checklists and Home lists; status announcements retained via `role="status"`/`sr-only`.
- **ToggleRow:** native checkbox (`id` preserved) restyled as a switch-like control with `role="switch"` and `aria-checked`.
- **`.page-scroll` / `.surface-card`:** shared scrolling and structured-surface utilities; surface shadow reduced.

### 2.4 Motion

- Existing `--ease-out-soft`, `symposium-route-in`, scroll reveal, dialog/sheet keyframes and reduced-motion overrides are preserved.
- Added only a short `motion-fade-enter` for revealed Stage 2 and subtle hover/press transitions; all new motion is disabled by the existing reduced-motion reset. No animation library was added.

## 3. Screen-by-screen summary

- **Sign-in / Register / Reset / Callback:** editorial split layout; single responsive theme control; 44 px fields; visibility toggle; semantic alerts; demo identities presented as a hairline list; verification state restyled.
- **Introduction:** serif display wordmark, editorial copy hierarchy, Sign in/Create account entry points, BookOpen research icon (removed AI sparkle), hairline pillar section, Escape to enter, mobile footer controls; all existing intro contract classes/timing/replay semantics retained.
- **Home:** typographic hero ("Welcome back, …" + "What are you curious about?"), Playground primary action, observation/self-observation creation, compact ledger summary (no dashboard card grid), ranked starting points, four capture actions, real MiniGraph preview, real recent Notes/Checklists/Collections with honest empty states, workspace shortcuts, compact theme section. All FE-03D contracts preserved (8+ `surface-card`, summary `.numeric`, 4 capture buttons, 6 ranked entries, sticky glass header + conditional Playground link, parallax, scroll reveal, `.glass-float` pill).
- **Knowledge graph:** shape glyphs for entity/relationship type (square vs dashed circle) in addition to text; refined label tokens; compact counts/status row; desktop HUD wraps within a width that reserves minimap space; mobile HUD is a single touch-scrollable strip and minimap is hidden below 768 px; removed mojibake; node DOM not increased (glyphs are CSS pseudo-elements); node geometry, handles, edge widths and zoom thresholds untouched.
- **Research workspace:** editorial serif title/summary, refined section typography, 40 px section chips, locked Stage 2 "sealed" panel explaining Frame → Investigate → Reveal with explicit privacy note, restrained revealed transition, refined reveal dialog (error/danger semantics, pending spinner), editor sheet serif heading, enlarged note/checklist title typography. All content schemas, draft/concurrency and reveal boundaries unchanged.
- **Notes / Checklists / Collections:** serif page headers, 44 px tabs/filters, skeleton loading, serif card titles, refined collection headings; no persistence or consistency contract changes.
- **Profile / Settings:** shared `PageScroll`, serif headers, monogram avatar, skeleton loading, refined sections, danger account action, switch toggles, 44 px selects and links, success/warning/error feedback surfaces.
- **Administration:** glass-chrome sticky header without `FE-11 · Mock` labels, brand serif wordmark, Demo/API badge, serif overview title, pill tab bar at 44 px, consistent section headings across tabs, tokenized tint/select styles. Operational wording, role checks, audit and credential boundaries untouched.

## 4. Responsive and accessibility decisions

- 44 px minimum for primary touch controls; 320 px–1920 px layout audit with no document overflow, no clipped interactive controls, and no horizontal scroll inside content scroll regions.
- Bottom padding (`pb-24`) on long pages keeps final actions clear of viewport edges; sticky headers stay inside the owning scroll container.
- Auth and intro scroll naturally as documents with `min-h-dvh`; the workstation remains a fixed-height shell with one explicit scroll owner per content page and an independent graph canvas.
- Modal surfaces never rely on `position: fixed` overflow clipping: they are bounded and scroll internally with focus restored on close.
- Reduced-motion, contrast and keyboard checks are executable in `npm run verify:ui-refinement`.

## 5. Changes outside presentation and dependencies

| Item | Detail |
|---|---|
| Test expectation only | `scripts/verify-fe07.mjs` and `scripts/verify-fe07-r1.mjs` updated their stale IndexedDB version expectation from 8 to 9 (accepted FE-08/09 additive migration). No other assertion or threshold was changed. |
| Script command | `package.json` adds `verify:ui-refinement`. |
| Accessibility helper | `use-restore-focus.tsx` + Dialog/Sheet wrapping restore focus after controlled modals close. |
| Draft recovery robustness | `research-editor-sheet.tsx` now clears a saved draft only when the stored draft still matches the saved title/blocks (plus per-mount ownership tracking). A post-save cleanup completing after another tab or interrupted-save simulation wrote a newer draft no longer deletes that recoverable draft. This fixed the intermittent FE-04-R2 failure (3/3 consecutive passes; FE-05/FE-06 unchanged and passing). |
| New dependencies | **None.** Source Serif 4 is build-time self-hosted via existing `next/font` infrastructure. |

## 6. Known limitations and FE-12B integration notes

- Verification is demo/IndexedDB and HTTP test-double based; no live PostgreSQL, Supabase, Groq or Exa provider was exercised.
- Mobile minimap is intentionally hidden below 768 px while desktop/tablet keeps it; all graph actions remain reachable through the scrollable HUD strip.
- `focusReadyMs` for the 1,000-node FE-07-R1 workload is close to its unchanged 1,000 ms gate on this machine (first run 1,009.2 ms, rerun 995.6 ms); this is a pre-existing marginal gate, not lowered here.
- FE-12B should preserve: the `AuthFrame`/`AuthPasswordField` contract when wiring real verification/reset states; the demo auto-session guard as API-mode only behaviour; `PageScroll` as the single scroll-owner contract; focus restoration in portaled surfaces; semantic theme token names; and the new `verify:ui-refinement` selectors.
