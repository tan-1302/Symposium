import type { GraphDataset } from "@/domain/graph";

import { syntheticGraphDataset } from "@/features/playground/data/synthetic-graph";

/**
 * Read contract for Playground graph data.
 *
 * FE-02 ships a synchronous in-memory implementation because the dataset is a
 * static fixture. The Supabase-backed repository will implement the same
 * contract against a query layer (async loading, loading/error states and
 * pagination are M02 concerns). Components depend on this interface, never on
 * the fixture module directly.
 */
export interface GraphRepository {
  /** Stable identifier surfaced in developer tooling and tests. */
  readonly source: string;
  loadDataset(): GraphDataset;
}

export function createInMemoryGraphRepository(
  dataset: GraphDataset,
  source = "in-memory",
): GraphRepository {
  return {
    source,
    loadDataset: () => dataset,
  };
}

export const syntheticGraphRepository = createInMemoryGraphRepository(
  syntheticGraphDataset,
  "synthetic",
);
