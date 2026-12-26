# Technology and architecture

[Documentation home](README.md)

## Technology stack

| Layer | Technology | Role |
| --- | --- | --- |
| Application | Next.js 16.5.1, React 19, TypeScript | Pages, server routes and typed application logic |
| User interface | Tailwind CSS, Radix UI, shadcn-style components, Lucide | Design system and accessible interaction primitives |
| Graph visualization | React Flow (`@xyflow/react`), Three.js | Knowledge graph and experimental 3D Sphere |
| State and queries | Zustand, TanStack Query | Interaction state and repository-backed data fetching |
| Content and validation | KaTeX, Zod | Mathematical rendering and validated data contracts |
| Demo persistence | IndexedDB (`idb`) | Browser-local data |
| Live backend | Supabase, PostgreSQL, Next.js API routes | Authentication, relational storage and authorized operations |
| AI integration | Groq, with `openai/gpt-oss-120b` used in provider verification | Structured research generation |
| Background execution | Node.js worker via `tsx` | Durable generation jobs and publication |
| Verification | Vitest, Playwright, pgTAP, GitHub Actions | Automated tests, browser checks and database verification |

## Architecture

The application separates feature code from its data-access implementations through application services, repository interfaces and domain contracts. The selected runtime determines which adapter is used.

```mermaid
flowchart TD
    UI[Next.js and React interface] --> S[Application services and contracts]
    S --> R{Runtime mode}
    R -->|Demo| D[Mock repositories]
    D --> I[IndexedDB]
    R -->|API| H[HTTP repositories]
    H --> A[Next.js API routes]
    A --> DB[(Supabase and PostgreSQL)]
    A --> J[Durable generation jobs]
    J --> W[Generation worker]
    W --> G[Groq]
    G --> W
    W --> DB
    DB --> A
```

Demo mode intentionally uses simulated services. API mode does not silently fall back to demo data if its backend fails.

## Generation pipeline

The implemented live architecture uses asynchronous generation jobs rather than a single long-running browser request.

1. An authorized request creates a durable job associated with the target entity.
2. A background worker claims the job and validates the target, credential and quota.
3. Groq generates a structured response.
4. The response is validated and prepared for research publication.
5. The intended atomic publication path stores the research revision, completes the job and settles usage.
6. The application retrieves the authorized research projection, initially withholding Stage 2 until reveal.

The pipeline includes job state, retry and cancellation mechanisms, leases and publication safeguards. These are implemented design features; the full live pipeline has not passed end-to-end acceptance at the documented checkpoint. The worker has been observed claiming jobs but not completing them.

## Security model

The API architecture uses Supabase authentication, server-side authorization, database policies and scoped repository operations. Personal provider credentials are intended to be encrypted at rest with versioned AES-256-GCM keys. Privileged keys remain server-side. Stage 2 is designed to remain protected by authorization and data projection, not simply visual concealment.

The demo's simulated credentials and accounts do not provide those production security guarantees.

## Repository structure

| Directory | Responsibility |
| --- | --- |
| `src/app/` | Pages, layouts and API routes |
| `src/features/` | Product workflows and user interface |
| `src/domain/` | Domain models and validation contracts |
| `src/application/` | Repository ports and services |
| `src/adapters/` | Mock and HTTP implementations |
| `src/server/` | Server-side data, authorization and generation logic |
| `supabase/` | Database configuration, migrations, seed and tests |
| `scripts/` | Verification and database utilities |

The architecture supports independent development of features while sharing the same product contracts across Demo and API modes.
