# FE-03A repository contract test harness

`src/tests/contracts/repository-contract.ts` exports
`runRepositoryContractTests(environment)`. The same behavioural tests run
against any adapter that can provide the port implementations:

```ts
runRepositoryContractTests({
  name: "HTTP / PostgreSQL",
  fixture: {
    primary: { workspaceId, userId },
    secondary: { workspaceId, userId },
    sameWorkspaceUser: { workspaceId, userId },
    expectedNodes: 14,
    expectedRelationships: 13,
    lockedRef: { type: "observation", id },
    canary: "UNIQUE_STAGE2_CANARY",
  },
  graph: (session) => httpGraphRepository(session),
  learning: (session) => httpLearningRepository(session),
  research: (session) => httpResearchRepository(session),
});
```

Covered behaviour:

- Safe graph snapshot counts, unique IDs and referential integrity (including
  Self-String exactly two members).
- Self entity/string creation without a provider and typed membership errors.
- Workspace isolation.
- Layout independence per workspace + user + view.
- **Layout atomic rollback**: a valid position followed by an invalid
  observation leaves version and positions unchanged.
- **Concurrent layout updates** on one expected version: exactly one success,
  one typed `conflict`, version incremented once.
- **Idempotent creation**: replay same key/request returns original; conflicting
  request is `conflict`; concurrent same-key calls create one resource; scope
  isolation across workspace; personal research idempotency.
- **Versioned deletion**: current version succeeds; stale is `conflict`; other
  workspace is `not_found`; concurrent edit/delete serializes.
- Locked Stage 2 contains no canary; explicit reveal returns it.
- Personal RichDoc LaTeX round-trip, malformed/unsafe document rejection and
  **concurrent research updates**: one success, one conflict.

## Reuse by System 2

1. Seed the equivalent deterministic fixture in the backend test database
   (two workspaces/users, 14 observations, 13 relationships, one locked
   revision with a canary and one revealed revision).
2. Implement the three ports with the HTTP client. Pass a repository factory
   per `ContractSession`; the harness never imports IndexedDB.
3. Run `runRepositoryContractTests` from a server-side Vitest file against the
   local API/database.
4. Keep SQL/RLS/pgTAP, HTTP envelope and security-canary assertions in separate
   backend test suites; the shared harness proves operation semantics, not
   production security.

## FE-03B management suite

`src/tests/contracts/knowledge-management-contract.ts` adds a second, separate
harness: `runKnowledgeManagementContractTests`. It covers creation of all four
entity kinds, expected-version editing, duplicate/self-loop rejection, ordered
and atomic membership, archive preview/archival with preserved history, safe
local search, per-view layout persistence and workspace isolation. It also
requires adapter-owned researched-history setup and inspection helpers so
archive/membership preservation can be verified against PostgreSQL later. It is
kept separate so this FE-03A function signature and its adapter factories remain
valid. See `docs/FE-03B_SHARED_CONTRACT_ADDITIONS.md`.

IndexedDB-specific checks (migration v1→v2, reopen persistence, no auto-seed)
remain in `src/adapters/mock/indexeddb/indexeddb-storage.test.ts` and
`mock-repository.test.ts`.
