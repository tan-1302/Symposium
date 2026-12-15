# FE-03B shared contract additions (2026-12-15)

FE-03B adds manual knowledge management on top of the FE-03A baseline. The C03
DTO field names, C04 content profile and C05 operation semantics are unchanged.
The additions are **additive** so the FE-03A repository contract keeps its
signature while System 2 implements BE-01.

## Ports

`src/application/ports/graph-repository.ts` keeps `GraphRepository` exactly as
FE-03A defined it and adds:

```ts
interface GraphManagementRepository extends GraphRepository {
  updateObservation(id, UpdateObservationInput, signal?): Promise<Observation>;
  updateConnection(id, UpdateConnectionInput, signal?): Promise<Connection>;
  previewObservationArchive(id, signal?): Promise<ArchivePreview>;
  previewConnectionArchive(id, signal?): Promise<ArchivePreview>;
  archiveObservation(id, VersionedDeleteOptions): Promise<ArchiveResult>;
  archiveConnection(id, VersionedDeleteOptions): Promise<ArchiveResult>;
  search(query: KnowledgeSearchQuery, signal?): Promise<KnowledgeSearchResult[]>;
}
```

`KnowledgePorts.graph` and `KnowledgeServiceApi` consume the management
interface. `MockGraphRepository` implements it. The future HTTP adapter must
implement it before FE-03B screens can run in API mode.

## C05 mapping

| Port | C05 operation | HTTP |
| --- | --- | --- |
| `updateObservation` | `observations.update` | `PATCH /observations/:id` |
| `updateConnection` | `connections.update` | `PATCH /connections/:id` |
| `previewObservationArchive` | `observations.previewDelete` | `GET /observations/:id/delete-preview` |
| `previewConnectionArchive` | `connections.previewDelete` | `GET /connections/:id/delete-preview` |
| `archiveObservation` | `observations.archive` | `DELETE /observations/:id` + `expectedVersion` |
| `archiveConnection` | `connections.archive` | `DELETE /connections/:id` + `expectedVersion` |
| `search` | local graph search (C05 read family) | local projection in demo; backend lexical endpoint later |

Search is deliberately local in FE-03B: titles, safe summaries, dimensions, tags
and kind only. Raw `rawContext`, relationship `rationale`, revisions, sources and
Stage 2 content are never indexed. A future HTTP implementation must preserve
those exclusions.

## Schemas (`src/domain/graph.ts`)

- `updateObservationInputSchema` — `expectedVersion` plus optional `title`,
  `safeSummary`, `dimension`, `tags`, `rawContext`; at least one editable field.
  Only a Self-Observation may patch `rawContext`.
- `updateConnectionInputSchema` — `expectedVersion` plus optional `title`
  (`null` valid only for a Self-String), `safeSummary`, `rationale`, `style`,
  `memberIds`; at least one editable field. Membership is replaced atomically.
- `archivePreviewSchema` — `{entityType, entityId, version,
  affectedRelationships[], counts{affectedRelationships,
  preservedResearchEntries, preservedRevisions, preservedSourceLinks,
  preservedLayoutPositions}}`.
- `archiveResultSchema` — `{entityType, entityId, version,
  archivedRelationshipIds[]}`.
- `knowledgeSearchQuerySchema` — trimmed text, 2–120 characters.
- `knowledgeSearchResultSchema` — `{type, id, kind, title, safeSummary,
  dimension, tags, matchedFields[]}`; `type` is the renderer family, `kind` one
  of the four UI kinds.

No existing field, enum, table mapping or HTTP path changed.

## Mutation semantics

- **Optimistic concurrency:** `update*` and `archive*` compare
  `expectedVersion` inside the same transaction as every write. A stale version
  is a typed `conflict`; the UI retains the draft and offers “keep my edits” or
  “discard”.
- **Atomic membership:** a relationship update validates distinct IDs, Self-String
  exactly two, member existence and replaces join rows plus the parent version in
  one transaction. A failed update leaves membership intact. Membership changes
  clear `activeRevisionId` and return the relationship to `draft`; historical
  research and revisions are untouched.
- **Archive:** archiving an Observation archives every non-archived incident
  relationship in the same transaction. Ordered membership rows, research,
  revisions, source links and layout positions are retained. Archiving a
  relationship leaves both endpoints active. Nothing is permanently deleted.
- **Idempotent creation:** unchanged; same key/request returns the original,
  different request is `conflict`, concurrent same-key calls create one resource.
- **Search:** archived entities excluded; deterministic ranking (title prefix,
  title substring, other field) bounded to 20 results.

## Test harness

`src/tests/contracts/knowledge-management-contract.ts` exports
`runKnowledgeManagementContractTests(environment)`. It is separate from
`runRepositoryContractTests` so the FE-03A harness keeps compiling for adapters
that only implement `GraphRepository`.

`src/adapters/mock/indexeddb/mock-management.contract.test.ts` runs it against
IndexedDB. System 2 should run the same suite against the HTTP/PostgreSQL
adapter once the management methods exist. The environment also supplies
adapter-owned history setup (`seedResearchedRelationship`,
`seedResearchedObservation`, `inspectHistory`) so preservation assertions are
reusable; these are test fixtures, not application ports. Covered behaviour:

- creation of all four kinds and reload persistence;
- observation edit, stale-version conflict with no overwrite, cross-workspace
  `not_found`;
- relationship content and ordered membership replacement, duplicate/self-loop
  and kind-specific rejection, unchanged membership after a failed update;
- invalid creation and invalid patch rejection;
- two- and three-member creation, atomic failure, ordered persistence;
- archive preview counts, stale archive conflict, transactional incident
  archival, preserved membership/research, already-archived behaviour;
- relationship archive leaving members intact;
- safe search over title/safe summary/dimension/tag/kind, exclusion of raw
  personal content, Stage 2 canary and archived entities, workspace isolation;
- layout positions/viewport persistence per view and reload;
- serialized concurrent edits on one expected version.

## C06 coverage in FE-03B

| C06 | FE-03B coverage |
| --- | --- |
| T01 | Self entity/string creation without a provider; reload; stable UUIDs |
| T02 | Manual formal draft create/edit; invalid fields rejected |
| T03 | Two/three-member connections, distinct IDs, ordered membership, atomic failure |
| T04 | Drag/nudge position save; independent canvas/sphere layouts; version conflict |
| T08 | Archive preview, stale conflict, transactional archive, preserved research/membership (notes/tasks do not exist yet) |
| T09 | Loading/error/retry states; failed save retains the form draft; no duplicate mutation |
| T10 (partial) | Demo session switch clears query/selection; second workspace stays empty |

T05–T07 and T11–T15 belong to later milestones (reveal, rich editor, uploads,
generation, credentials, performance).

## FE-03B-R1 corrections (2026-12-15)

No port, DTO, route or storage mapping changed.

- Self-Observation edits retain the canonical `richDoc` and omit `rawContext`
  from PATCH unless the losslessly plain-text document was explicitly changed.
  Structured documents are preserved read-only until FE-04.
- React Flow synchronization includes full edge style and node render fields, and
  the Self-String renderer applies the stored monochrome tone/weight/dash.
- The shared management harness now seeds and inspects researched history:
  revisions, member snapshots, reveals, research, Stage 1/2 and source links.
  Backend implementations must provide equivalent fixture setup to run the suite.
- Layout writes retain retryable failures for explicit retry; version conflicts
  discard the stale patch. No automatic retries.
- The application root is pinned in `next.config.ts` because a parent-directory
  lockfile exists outside this Git repository.


