# ADR 0004 — Full frontend-first sequence and shared contract baseline

- **Status:** Accepted (owner directive, FE-03A brief; guide set v1.0)
- **Date:** 2026-12-13
- **Supersedes:** ADR 0003 **sequence only**. ADR 0003's technical boundary
  decisions remain valid where compatible.
- **Relates to:** `SYMPOSIUM_FRONTEND_GUIDE.md` (F01–F09),
  `SYMPOSIUM_DATABASE_GUIDE.md` (D01–D12),
  `SYMPOSIUM_INTEGRATION_CONTRACT.md` (C01–C07).

## Context

The owner approved a full-frontend-first sequence: build every frontend
milestone against a versioned IndexedDB demo before beginning BE-01. The
backend is developed independently on `backend-dev` from the shared contract
baseline. PostgreSQL via Supabase remains the single production database;
IndexedDB is development-only and has no production security role.

Two-system coordination requires one authoritative browser contract. The
integration contract is that authority for DTOs, enums, fields, methods and
JSON formats; the database guide owns physical storage; the frontend guide owns
interaction flows.

## Decision

1. Sequence: **FE-01 → FE-01b → FE-02 → FE-03A → FE-03B → FE-04 → FE-05 →
   FE-06 → FE-07 → FE-08 → FE-09 → FE-10 → FE-11 → FE-12 → BE-01…**
2. Adopt the contract defaults C01: one private workspace per account, 2D graph,
   Self-Strings connect two distinct nodes, structured Connections support
   ordered n-ary members with pairwise initial rendering, revision-specific
   reveal, no hosted backend or real providers during the frontend phase.
3. Architecture: UI → feature hooks/TanStack Query → application ports →
   selected adapter (IndexedDB now, HTTP later). Domain contracts are
   renderer-neutral and validated by Zod. React Flow is never canonical storage.
4. UUIDs are canonical IDs; display aliases (CN-01, SS-01) are presentation only.
   UI kind names map explicitly to database vocabulary (`observation`→`standard`,
   `self-observation`→`self_observation`, `connection`→`structured`,
   `self-string`→`self_string`).
5. AI research content and personal TipTap documents are distinct versioned
   schemas. LaTeX source is canonical; rendered KaTeX HTML is never stored.
   Locked Stage 2 projections contain no content field and no post-reveal
   sources.
6. Browser modules never import `src/server` or database clients. Mock mode is
   labelled as demo. No mock credential, token or production secret is stored.
7. Shared contract changes require coordinated review and a migration/fixture
   conversion; no model may change them silently.

## Two-system coordination (FE-03A-R1 clarification)

1. **System 1** owns the frontend: it completes FE-03A, resolves the R1
   corrections and continues FE-03B onward. It works on `frontend-dev` and does
   not modify backend-owned migrations or credentials.
2. **System 2** owns the backend: it completes BE-00 and begins **BE-01 only
   after the shared FE-03A baseline is approved and synchronized**. No parallel
   schema implementation starts from an unapproved contract.
3. After that synchronization, frontend and backend may develop in parallel
   against the frozen C03/C04/C05 contracts and the shared contract test
   harness.
4. Real production connectivity (hosted Supabase, real auth, Exa/Groq) remains
   deferred until the appropriate integration milestone; mock mode is never a
   production fallback.
5. The local PostgreSQL compatibility spike remains an **unverified gate
   assigned to System 2**; FE-03A did not execute it and does not claim SQL
   compatibility.


- FE-03A establishes the baseline System 2 must use for BE-01. It does not
  implement production persistence, authentication, RLS or providers.
- A local PostgreSQL compatibility spike is required before FE-12. It is
  currently blocked because this machine has no Docker/PostgreSQL/Supabase CLI;
  this is recorded as a compatibility gate, not as passed.
- Existing FE-02 Playground behaviour is preserved but now loads asynchronously
  through ports and IndexedDB. Session switching and demo reset are explicit
  development controls, not production auth.
- Some future UI adjustments are expected when real network, auth and RLS
  behaviour replace the mock; zero-rework is not guaranteed.
