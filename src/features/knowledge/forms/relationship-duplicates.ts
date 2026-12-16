import type { GraphLinkDTO } from "@/domain/graph";

/**
 * Finds an existing relationship with the same unordered membership. Parallel
 * relationships are allowed, so this drives a warning rather than a rejection.
 */
export function findParallelRelationship(
  relationships: readonly GraphLinkDTO[],
  memberIds: readonly string[],
  excludeRelationshipId?: string,
): GraphLinkDTO | undefined {
  if (memberIds.length < 2) return undefined;
  const target = [...new Set(memberIds)].sort().join("|");

  return relationships.find((relationship) => {
    if (relationship.id === excludeRelationshipId) return false;
    if (relationship.memberIds.length !== memberIds.length) return false;
    return [...new Set(relationship.memberIds)].sort().join("|") === target;
  });
}
