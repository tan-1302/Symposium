import type { GraphSnapshot } from "@/domain/graph";

export interface HomeFeaturedEntity {
  readonly id: string;
  readonly title: string;
  readonly kind: "observation" | "self-observation";
  readonly dimension: string | null;
  readonly linkCount: number;
}

export interface HomeMetrics {
  readonly observations: number;
  readonly selfObservations: number;
  readonly connections: number;
  readonly selfStrings: number;
  readonly totalNodes: number;
  readonly totalRelationships: number;
  readonly featured: readonly HomeFeaturedEntity[];
}

/**
 * Derives Home dashboard figures from the same safe graph snapshot the
 * Playground uses. No fabricated activity, timestamps or statistics: only
 * counts and titles already present in the workspace projection.
 */
export function buildHomeMetrics(
  snapshot: GraphSnapshot,
  featuredLimit = 6,
): HomeMetrics {
  let observations = 0;
  let selfObservations = 0;
  for (const node of snapshot.nodes) {
    if (node.kind === "self-observation") selfObservations += 1;
    else observations += 1;
  }

  let connections = 0;
  let selfStrings = 0;
  for (const relationship of snapshot.relationships) {
    if (relationship.kind === "self-string") selfStrings += 1;
    else connections += 1;
  }

  const featured = [...snapshot.nodes]
    .sort((left, right) => {
      if (right.linkCount !== left.linkCount) {
        return right.linkCount - left.linkCount;
      }
      return left.title.localeCompare(right.title);
    })
    .slice(0, Math.max(0, featuredLimit))
    .map((node) => ({
      id: node.id,
      title: node.title,
      kind: node.kind,
      dimension: node.dimension,
      linkCount: node.linkCount,
    }));

  return {
    observations,
    selfObservations,
    connections,
    selfStrings,
    totalNodes: snapshot.nodes.length,
    totalRelationships: snapshot.relationships.length,
    featured,
  };
}
