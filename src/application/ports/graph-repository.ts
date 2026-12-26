/**
 * Application ports. UI and services depend on these interfaces, never on
 * IndexedDB or HTTP. The mock adapter and the future API adapter must satisfy
 * the same behavioural contract suite.
 */
import type {
  MutationOptions,
  UUID,
  VersionedDeleteOptions,
} from "@/domain/contracts";
import type {
  ArchivePreview,
  ArchiveResult,
  Connection,
  CreateConnectionInput,
  CreateObservationInput,
  GraphLayout,
  GraphSnapshot,
  GraphViewKey,
  KnowledgeSearchQuery,
  KnowledgeSearchResult,
  LayoutPatchInput,
  Observation,
  ObservationDeletePreview,
  ObservationDeleteResult,
  UpdateConnectionInput,
  UpdateObservationInput,
} from "@/domain/graph";

/**
 * Bounded graph query. `cursor` is an opaque adapter-issued keyset cursor
 * scoped to the authorized workspace, actor and view; invalid or foreign
 * cursors are rejected with a typed validation error. `limit` defaults to
 * `GRAPH_PAGE_DEFAULT_LIMIT` and is capped at `GRAPH_PAGE_MAX_LIMIT`.
 */
export interface GraphQuery {
  readonly viewKey?: GraphViewKey;
  readonly focusId?: UUID | null;
  readonly cursor?: string | null;
  readonly limit?: number;
}

export interface GraphRepository {
  getGraph(query?: GraphQuery, signal?: AbortSignal): Promise<GraphSnapshot>;
  getObservation(id: UUID, signal?: AbortSignal): Promise<Observation>;
  getConnection(id: UUID, signal?: AbortSignal): Promise<Connection>;
  getLayout(
    viewKey: GraphViewKey,
    signal?: AbortSignal,
  ): Promise<GraphLayout>;
  patchLayout(
    viewKey: GraphViewKey,
    input: LayoutPatchInput,
    signal?: AbortSignal,
  ): Promise<GraphLayout>;
  createObservation(
    input: CreateObservationInput,
    options: MutationOptions,
  ): Promise<Observation>;
  createConnection(
    input: CreateConnectionInput,
    options: MutationOptions,
  ): Promise<Connection>;
}

/**
 * FE-03B management operations (C05 `update`, `previewDelete`, `archive` and
 * local search). This interface is additive: `GraphRepository` stays the
 * FE-03A contract so an existing adapter keeps compiling, while the demo
 * adapter and the future HTTP adapter implement management as well.
 *
 * - `update*` requires the loaded `expectedVersion`; a stale version is a
 *   typed `conflict` and never overwrites newer data.
 * - `preview*Archive` returns the current version plus affected counts.
 * - `archive*` checks the version, archives the entity and (for an
 *   Observation) every incident relationship in one transaction. Knowledge,
 *   ordered membership, research and revisions are preserved, never deleted.
 * - `search` is local/lexical over safe fields only (title, safe summary,
 *   dimension, tags, kind). Raw context and Stage 2 content are excluded.
 */
export interface GraphManagementRepository extends GraphRepository {
  updateObservation(
    id: UUID,
    input: UpdateObservationInput,
    signal?: AbortSignal,
  ): Promise<Observation>;
  updateConnection(
    id: UUID,
    input: UpdateConnectionInput,
    signal?: AbortSignal,
  ): Promise<Connection>;
  previewObservationArchive(
    id: UUID,
    signal?: AbortSignal,
  ): Promise<ArchivePreview>;
  previewConnectionArchive(
    id: UUID,
    signal?: AbortSignal,
  ): Promise<ArchivePreview>;
  archiveObservation(
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ArchiveResult>;
  archiveConnection(
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ArchiveResult>;
  /**
   * Optional permanent observation deletion (demo adapter only). The accepted
   * HTTP backend exposes archive only and omits these methods; callers fail
   * closed instead of disguising archive as permanent deletion.
   */
  previewObservationDelete?(
    id: UUID,
    signal?: AbortSignal,
  ): Promise<ObservationDeletePreview>;
  deleteObservation?(
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ObservationDeleteResult>;
  search(
    query: KnowledgeSearchQuery,
    signal?: AbortSignal,
  ): Promise<KnowledgeSearchResult[]>;
}

