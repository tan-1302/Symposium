# ADR 0005 — Idempotent mutations, versioned deletion and adapter-neutral runtime

- **Status:** Accepted (FE-03A-R2 owner brief)
- **Date:** 2026-12-13
- **Scope:** application contracts/composition; no production database change.
- **Relates to:** ADR 0004, integration contract C02/C03/C05/C08, database guide
  D08/D13.

## Context

The independent Codex review of FE-03A found that creation operations could be
replayed into duplicates, research deletion had no expected version, the TipTap
schema accepted arbitrary marks/attributes, and UI hooks depended directly on
`DemoRuntime`. These are contract-level gaps before freezing the System 2
baseline.

## Decision

1. **Idempotency is a required creation contract.** All creation ports accept
   `MutationOptions { idempotencyKey }`. Scope is authorised workspace + actor +
   operation + key. Entity creation and idempotency registration share one
   transaction; replay with the same canonical request returns the original
   resource, a different request is a typed conflict, and concurrent duplicate
   keys cannot create duplicates. Application services generate one key per
   logical operation and callers reuse it for retries.
2. **Versioned deletion is mandatory for versioned research resources.**
   `deleteEntry` requires `expectedVersion`; ownership, version check and delete
   share one transaction and use typed `not_found`/`conflict` errors.
3. **Personal documents use a strict v1 profile.** Node and mark types, attrs,
   nesting, URL protocols and size/depth limits are explicit in
   `src/domain/content.ts`. LaTeX remains exact source. Unsupported legacy rows
   are surfaced as `unsupported`, never silently deleted.
4. **Application features depend on an adapter-neutral `ApplicationRuntime`.**
   It exposes mode, session, `KnowledgeServiceApi`, relationship aliases,
   initialization and optional demo capabilities. Demo composition lives only in
   `src/adapters/mock/demo-application-provider.tsx`; future HTTP composition
   supplies the same runtime. No feature imports DemoRuntime or IndexedDB.
5. **Runtime configuration is fail-closed.** `demo` is the development default;
   `api` requires an explicit API base URL; a production deployment with demo
   wiring is rejected. A production-optimised `next build` remains compatible
   with the demo workflow, but it is not a production deployment configuration.
6. Shared contract changes are additive where possible; required mutation
   arguments and versioned deletion are documented as breaking caller changes in
   C08/D13.

## Consequences

- UI creation flows (FE-03B) must create/preserve one idempotency key per logical
  operation and pass it on retries.
- System 2 must implement the unique idempotency scope and transactional
  registration, versioned deletion and C08 document validation before BE-01.
- The PostgreSQL compatibility spike remains unverified and assigned to System 2;
  this ADR claims no SQL execution.
- Demo controls remain available only through optional capabilities and are
  absent in API mode.
