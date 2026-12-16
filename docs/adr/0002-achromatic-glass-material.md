> **Amendment (FE-03C, 2026-12-16):** the achromatic specular model below is
> preserved, but glass is now a themed material family (`glass-chrome`,
> `glass-drawer`, `glass-floating`, `glass-float`, plus controls/wells). Panel
> fills and blur are limited to panel-level surfaces with opaque fallbacks. See
> ADR 0006.

# ADR 0002 — Achromatic glass material for interactive controls

- **Status:** Accepted (owner directive: glass-style buttons and interactions,
  same colour sequence, no new colours)
- **Date:** 2026-12-12
- **Scope:** presentation of interactive controls only. No data, API or security
  decision.
- **Relates to:** ADR 0001 (strictly monochromatic visual system).

## Context

ADR 0001 removed coloured accents and forbade gradients as decoration. The
product owner then asked for a "liquid glass" control treatment: glossy pill
buttons, a liquid segmented control and tactile hover/press behaviour, while
keeping the existing black/white/greyscale sequence and adding no new colours.

Glass is, by definition, a lighting effect. It can only be built from
translucent fills and highlight/shadow transitions, which means achromatic
gradients are now required for the material — not as decoration but as the
simulation of a lit surface.

## Decision

1. Glass is implemented as a **material token layer** in `globals.css`
   (`--glass-*`) rather than as ad-hoc colours. Every stop is either
   `oklch(L 0 0 / alpha)` (achromatic) or a reference to an existing semantic
   token. No hue is introduced anywhere.
2. Gradients are permitted **only** as specular shading layers inside the glass
   utilities: a top sheen, a cursor-tracked radial highlight and an inner
   bottom shade. Decorative colour gradients remain prohibited.
3. `backdrop-filter` is limited to floating surfaces (`glass-panel`: tooltips and
   overlay sheets). Buttons and rows use layered gradients and inset shadows
   only, so hover on a dense toolbar does not stack blur passes.
4. Pointer tracking is handled by a single `GlassPointer` component that writes
   `--glass-x` / `--glass-y` on the hovered `[data-glass]` element inside a
   requestAnimationFrame. No React state is involved, so pointer movement never
   re-renders the shell.
5. Interaction contract:
   - hover: lift `translateY(-1px)`, `scale(1.012)`, brighter fill, stronger rim
     and shadow (190ms, `cubic-bezier(.22,1,.36,1)`);
   - press: squash to `scale(0.97)` with a compressed shadow (90ms);
   - navigation rows use a flat-to-glass hover rather than permanent pills;
   - the segmented control uses a measured sliding thumb plus per-tab lift.
6. Keyboard focus uses a monochrome `outline` (`focus-ring` utility, 2px, 2px
   offset) instead of a box-shadow ring, because glass already owns
   `box-shadow`. Under `prefers-reduced-motion`, hover/press transforms are
   disabled while colour and border feedback remain.

## Consequences

- The interface reads as one material: controls look lit from above, float on
  hover and compress when pressed, without any hue.
- Disabled glass controls remain visible at 60% opacity so the shell can show
  planned actions without implying they work.
- Glass is decorative for assistive technology: `aria-pressed`, `aria-current`,
  labels and iconography still carry all state. Nothing relies on the sheen.
- The light token set must keep the `--glass-*` overrides in sync; light mode is
  still not exposed in the UI.
- If glass is ever removed or restyled, only the `--glass-*` tokens and the six
  glass utilities need to change; components reference semantic utility names.
