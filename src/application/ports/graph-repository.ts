/**
 * Application ports. UI and services depend on these interfaces, never on
 * IndexedDB or HTTP. The mock adapter and the future API adapter must satisfy
 * the same behavioural contract suite.
 */
import type { UUID } from "@/domain/contracts";
import type {
  Connection,
  CreateConnectionInput,
  CreateObservationInput,
  GraphLayout,
  GraphSnapshot,
  GraphViewKey,
  LayoutPatchInput,
  Observation,
} from "@/domain/graph";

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
    signal?: AbortSignal,
  ): Promise<Observation>;
  createConnection(
    input: CreateConnectionInput,
    signal?: AbortSignal,
  ): Promise<Connection>;
}
