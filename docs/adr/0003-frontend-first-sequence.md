# ADR 0003 — Frontend-first delivery sequence before the data core

- **Status:** Accepted (owner directive for FE-02, 2026-12-13)
- **Date:** 2026-12-13
- **Scope:** delivery sequencing only. No data model, API or security decision.
- **Relates to:** ADR 0001 (monochrome visual system), ADR 0002 (glass
  material), `SYMPOSIUM_MASTER_PLAN.md` §0/§4.

## Context

`SYMPOSIUM_MASTER_PLAN.md` recommends M01 (identity and relational core) before
graph UI so the Playground can be built against real, authorised data. The
product owner instead directed a frontend-first sequence: establish and verify
the permanent shell and the interactive graph experience with synthetic data,
then integrate the backend. M00 (foundation) and FE-01/FE-01b (shell and
material) were completed under that direction.

FE-02 is an intermediate prototype milestone. It must prove the graph
interaction model, custom entity components and inspector integration without
introducing Supabase, authentication, AI providers or workspace routes.

## Decision

1. The delivery order is: **FE-01 → FE-01b → FE-02 → M01 (identity, workspace,
   relational core) → M02 (graph persistence, entity workspaces, uploads)**.
2. FE-02 ships a **synthetic graph repository** behind a narrow `GraphRepository`
   contract. UI components depend on the contract and renderer-neutral domain
   projections, never on the fixture module directly. A Supabase-backed
   repository will implement the same contract later.
3. Domain contracts live in `src/domain/` and stay independent of React Flow.
   React Flow appears only in the adapter (`features/playground/adapters`) and in
   custom node/edge components.
4. Shared interaction state is limited to the current graph selection, mirrored
   in a small Zustand store because the canvas and the shell inspector live in
   different React trees. Viewport, drag positions and internal selection stay
   owned by React Flow; no duplicate graph state is introduced.
5. FE-02 stops at the milestone boundary. It does not begin M01, does not call
   any provider, does not add a database client, and leaves entity workspace
   routes disabled.
6. Each frontend milestone must keep all repository gates green
   (`lint`, `typecheck`, `test`, `build`) and record a real browser interaction
   run in `docs/DEVELOPMENT_LOG.md`.

## Consequences

- The interaction model is validated early and cheaply; design defects are found
  before schema and RLS work constrains the UI.
- Synthetic data must be clearly separated from components and must not become a
  hidden source of truth. The repository interface is the seam for M01/M02.
- Because real persistence is absent, node positions and selections are
  session-only in FE-02. M02 must add optimistic layout persistence with
  versioning rather than assuming FE-02 state is durable.
- Owner decisions are still required before M01; this ADR does not claim that
  the master plan's security or data-integrity requirements have been met.
