# ADR 0006 — Themed liquid glass design system (Obsidian, Pearl, Sand)

> **Amendment (FE-03D, 2026-12-16):** the FE-03D brief evolved the concrete
> palette values (pure-black Obsidian, pure-white Pearl, richer Sand), node
> cards (320x150, 18px titles), edge strokes (2.5px connections, 2.25px+ self
> strings), label zoom threshold (0.72 with hover reveal), inspector (380px)
> and motion durations. The token architecture, glass material model,
> accessibility rules and pre-paint theme bootstrap described below remain
> authoritative. See ADR 0007.

- **Status:** Accepted (owner directive, FE-03C brief)
- **Date:** 2026-12-16
- **Scope:** frontend presentation, typography, motion and graph readability.
  No data, API, persistence or security contract changed.
- **Relates to:** ADR 0001 (strictly monochromatic visual system) and ADR 0002
  (achromatic glass material). Both remain the historical baseline; this ADR
  records the FE-03C evolution.

## Context

FE-01/02/03B shipped a single dark, strictly monochromatic interface with
achromatic glass controls. The FE-03C brief asks for a premium research
workstation with Apple-style liquid glass, Linear/Fig/Heptabase clarity, a
readable type scale, tactile motion and measurable performance — across **three**
application-wide themes, including an explicitly approved warm Sand theme.

## Decision

1. **Three semantic themes**, selected by `<html data-theme="...">`:
   - `obsidian` — Obsidian Glass, default dark (`#101012` canvas, `#272729`
     surface, `#F4F4F5` text).
   - `pearl` — Pearl Glass, cool-neutral light (`#F4F5F7` canvas, `#FFFFFF`
     surface, `#D6D9DF` borders, `#272930` text).
   - `sand` — Sand Glass, warm light (`#EEE5D6` canvas, `#FBF5EB` surface,
     `#D5C6AE` borders, `#493C2F` text). This is the approved warm-neutral
     exception to ADR 0001's strict grayscale rule.
2. **Tokens only.** Raw palette values live inside each theme block in
   `src/app/globals.css`; every component references semantic tokens (`--canvas`,
   `--surface`, `--hairline`, `--foreground`, `--glass-*`, `--node-*`,
   `--edge-*`, `--minimap-*`, …). Tailwind's `@theme inline` maps them to
   utilities. Themes swap by attribute; no component contains theme-specific
   colours. Entity kinds remain distinguished by shape, border style, labels and
   typography, never hue.
3. **Liquid glass material family.** Reusable utilities:
   `glass-chrome` (sidebar, toolbar, inspector), `glass-floating`/`glass-panel`
   (search, menus, tooltips, notifications), `glass-drawer` (sheets),
   `glass-float` (graph controls, counts, minimap) plus `glass` /
   `glass-interactive` / `glass-primary` controls, `glass-inset` wells and
   `glass-track` / `glass-thumb`. Panel fills are 76–96% opaque for readability
   over graph content. `backdrop-filter` is applied **only** to panel-level
   surfaces — never graph nodes or ordinary buttons. Opaque fallbacks are
   provided with `@supports not (backdrop-filter …)` and
   `prefers-reduced-transparency: reduce`. Declarations emit the unprefixed
   `backdrop-filter` last because the CSS minifier collapses duplicate
   prefixed/unprefixed properties.
4. **Typography and spacing scale.** `--text-caption` (13px) through
   `--text-display` (32px) cover interface text at 15–16px, graph node titles at
   16.5px, research prose at 17px, section headings at 22px and main headings at
   32px. Geist Sans/Mono remain the interface and technical faces; a
   `--font-serif` stack beginning with Source Serif 4 is declared for long-form
   research content. Interactive controls use 40–44px heights.
5. **Motion system.** Timing tokens (`--motion-press` 100ms, `--motion-hover`
   160ms, `--motion-menu` 210ms, `--motion-panel` 300ms, `--motion-theme` 240ms)
   and spring/out curves drive button lift/press, segmented thumbs, tooltips,
   drawers, popovers and notifications. Only `transform`/`opacity` animate; no
   node mount or drag animations exist, so panning and dragging never enqueue
   animations on graph nodes. `prefers-reduced-motion: reduce` disables
   transforms, transitions and keyframe animations while keeping drawers usable.
6. **Theme persistence without flashes.** The selected theme is stored in
   `localStorage["symposium.theme.v1"]`, applied by a synchronous inline script
   in `<head>` before first paint, then hydrated by `ThemeProvider`
   (`useSyncExternalStore`) with cross-tab `storage` syncing. A one-shot
   `data-theme-transition` attribute enables a 240ms colour transition for
   user-triggered switches only.
7. **Graph readability.** Observation nodes are 288px rectangular solid cards;
   Self-Observations are 288px rounded dashed cards. Connections render at
   2.25px solid; Self-String weight 1–4 maps to 2 / 2.5 / 3 / 3.75px dashed
   strokes (weight 3 stays exactly 3px so the FE-03B browser contract remains
   valid). Relationship labels keep full detail at working zoom and collapse to
   their mono identifier below 0.6 zoom (distant overview), keeping the fitted
   graph legible. Grid dots, minimap, selection and focus colours are theme
   tokens driven by CSS variables; React Flow receives the resolved colour mode.
8. **Performance.** Blur is confined to panels, nodes use plain translucent
   surfaces, React Flow keeps `onlyRenderVisibleElements`, existing memoisation
   is preserved, and no new animation dependency was added. Measured frame
   results are recorded in `docs/DEVELOPMENT_LOG.md`.

## Consequences

- ADR 0001's strict grayscale rule is now scoped to Obsidian and to the rule
  that hue never conveys entity kind/state; Sand is an owner-approved warm
  neutral palette. ADR 0002's glass model is extended into the themed material
  family above; its specular pointer tracking and focus-ring conventions remain.
- `glass-chrome` panels create stacking contexts, so the toolbar carries
  `relative z-30` to keep search results above the canvas while dialogs remain
  at `z-50`.
- Glass performance cost exists only on panel surfaces; graph interactions were
  measured at 123–144 FPS in headless Chrome on the seeded graph and on a
  synthetic 120-node / 110-relationship graph.
- No database, repository, IndexedDB, UUID, idempotency, concurrency, research
  schema or Stage 2 contract changed.
