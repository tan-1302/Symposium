> **Amendment (FE-03C, 2026-12-16):** the palette rule below remains the
> baseline for the default Obsidian Glass theme. FE-03C introduced Pearl Glass
> (cool-neutral light) and Sand Glass (an owner-approved warm-neutral light
> theme) as complete selectable themes. Hues are still never used to distinguish
> entity kinds or state. See ADR 0006.

# ADR 0001 — Strictly monochromatic visual system

- **Status:** Accepted (owner directive, Frontend Phase 01 brief)
- **Date:** 2026-12-12
- **Supersedes:** the colour values proposed in `SYMPOSIUM_MASTER_PLAN.md` §3.3
  (`#09090F` … violet `#8B5CF6`, blue `#3B82F6`, teal `#14B8A6`) and the
  "subtle purple and blue accents" line in the product dossier (§02).
- **Scope:** frontend presentation only. No data, API or security decision.

## Context

The dossier and the master plan describe a dark scientific workstation with
restrained violet/blue accents for formal knowledge and teal for personal
content. The Frontend Phase 01 brief instead requires a strictly monochromatic
black/white/greyscale interface with no coloured accents, gradients or glow.
`AGENTS.md` requires conflicts between docs and instructions to be reported
rather than silently invented around.

## Decision

1. Every colour token in `src/app/globals.css` is achromatic: OKLCH chroma is
   `0` for the whole neutral ramp and for every semantic token.
2. Hues are **not** used to distinguish entity kinds. Distinction must be
   carried by labels, icons, borders, weight and surface separation, which is
   also required for colour-blind users.
3. Semantic names (`--canvas`, `--surface`, `--surface-raised`, `--hairline`,
   `--foreground`, `--muted-foreground`, `--subtle-foreground`, `--focus-ring`)
   are the only tokens components may reference, so a future re-introduction of
   accents is a token change rather than a component rewrite.
4. A light token set is defined alongside the dark default for future appearance
   settings. The shell renders dark for this milestone.

## Consequences

- Formal vs. personal entities will need explicit non-colour affordances
  (e.g. a "Formal" / "Self" mono badge plus a distinct glyph) when the graph
  ships. This is a design requirement for Phase 03, not an implementation here.
- Contrast is easier to guarantee: body text uses `--muted-foreground`
  (≈7:1 on `--surface`), metadata uses `--subtle-foreground` (≈4.8:1), and
  keyboard focus uses a monochrome ring plus offset.
- `--destructive` is currently a mid-grey placeholder. Destructive flows were
  not built in this milestone; before they are, they must add iconography and
  confirmation copy so that removal is never signalled by colour alone.
- The master plan §3.3 colour list should be reconciled at the next planning
  review; until then this ADR is the authoritative frontend palette.
