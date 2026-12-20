/**
 * Pure projections and selectors over safe graph DTOs.
 *
 * No React, React Flow, storage or fixture imports. This module is the only
 * place that turns the safe snapshot into renderer-neutral nodes/edges and
 * resolves an inspector selection.
 */
import type { ClusterAssignment } from "@/domain/clusters";
import {
  getDimensionLabel,
  relationshipFallbackLabel,
  type GraphEdge,
  type GraphLinkDTO,
  type GraphNode,
  type GraphNodeDTO,
  type GraphPosition,
  type GraphProjection,
  type GraphSelection,
  type GraphSnapshot,
} from "@/domain/graph";

const FALLBACK_COLUMNS = 4;
const FALLBACK_COLUMN_WIDTH = 460;
const FALLBACK_ROW_HEIGHT = 300;

/** Deterministic grid position for nodes without a saved layout position. */
export function getFallbackPosition(index: number): GraphPosition {
  return {
    x: (index % FALLBACK_COLUMNS) * FALLBACK_COLUMN_WIDTH,
    y: Math.floor(index / FALLBACK_COLUMNS) * FALLBACK_ROW_HEIGHT,
  };
}

export interface GraphProjectionOptions {
  /** Presentation-only demo aliases (e.g. CN-01); never keys. */
  readonly relationshipAliases?: Readonly<Record<string, string>>;
  /**
   * Stable fallback index per node (e.g. from the unfiltered snapshot) so
   * filtering/view switching does not shuffle unsaved fallback positions.
   */
  readonly positionIndex?: ReadonlyMap<string, number>;
  /** Manual cluster assignments for primary label presentation. */
  readonly clusterAssignments?: ReadonlyMap<string, ClusterAssignment>;
  /** View-specific deterministic fallback positions (e.g. Sphere orbits). */
  readonly fallbackPositions?: ReadonlyMap<string, GraphPosition>;
}

/**
 * Pairwise projection of authorized relationships. A multi-member relationship
 * becomes one edge per additional member, all sharing the relationship ID.
 */
export function buildGraphProjection(
  snapshot: GraphSnapshot,
  options: GraphProjectionOptions = {},
): GraphProjection {
  const aliases = options.relationshipAliases ?? {};
  const clusterAssignments = options.clusterAssignments;

  const nodes: GraphNode[] = snapshot.nodes.map((node, index) => {
    const assignment = clusterAssignments?.get(node.id);
    const stableIndex = options.positionIndex?.get(node.id) ?? index;
    return {
      id: node.id,
      entityKind: node.kind,
      title: node.title,
      dimensionLabel: getDimensionLabel(node.dimension),
      origin: node.origin,
      summary: node.safeSummary,
      relationshipCount: node.linkCount,
      status: node.status,
      position:
        snapshot.layout.positions[node.id] ??
        options.fallbackPositions?.get(node.id) ??
        getFallbackPosition(stableIndex),
      ...(assignment
        ? {
            primaryClusterLabel: assignment.primaryClusterName,
            clusterCount: assignment.clusterIds.length,
          }
        : {}),
    };
  });

  const edges: GraphEdge[] = [];

  for (const relationship of snapshot.relationships) {
    const [anchorId, ...otherMemberIds] = relationship.memberIds;
    if (!anchorId) continue;

    const seen = new Set<string>([anchorId]);
    const alias = aliases[relationship.id] ?? null;
    const label =
      relationship.title ?? alias ?? relationshipFallbackLabel(relationship.kind);

    for (const targetId of otherMemberIds) {
      if (seen.has(targetId)) continue;
      seen.add(targetId);

      edges.push({
        id: `${relationship.id}::${anchorId}::${targetId}`,
        relationshipId: relationship.id,
        relationshipKind: relationship.kind,
        source: anchorId,
        target: targetId,
        label,
        displayAlias: alias,
        curved: relationship.kind === "self-string",
        style: relationship.style ?? null,
      });
    }
  }

  return { nodes, edges };
}

export function getGraphCounts(projection: GraphProjection): {
  nodeCount: number;
  edgeCount: number;
} {
  return {
    nodeCount: projection.nodes.length,
    edgeCount: projection.edges.length,
  };
}

/* ---------------------------------------------------------------------------
   Selection resolution (safe DTOs only)
   ------------------------------------------------------------------------- */

export interface NodeSelectionDetails {
  readonly type: "node";
  readonly node: GraphNodeDTO;
}

export interface EdgeSelectionDetails {
  readonly type: "edge";
  readonly link: GraphLinkDTO;
  readonly entities: readonly GraphNodeDTO[];
}

export type SelectionDetails = NodeSelectionDetails | EdgeSelectionDetails;

export function findGraphNode(
  snapshot: GraphSnapshot,
  id: string,
): GraphNodeDTO | undefined {
  return snapshot.nodes.find((node) => node.id === id);
}

export function findGraphRelationship(
  snapshot: GraphSnapshot,
  id: string,
): GraphLinkDTO | undefined {
  return snapshot.relationships.find((link) => link.id === id);
}

export function resolveSelection(
  snapshot: GraphSnapshot,
  selection: GraphSelection | null,
): SelectionDetails | null {
  if (selection === null) return null;

  if (selection.type === "node") {
    const node = findGraphNode(snapshot, selection.entityId);
    return node ? { type: "node", node } : null;
  }

  const link = findGraphRelationship(snapshot, selection.relationshipId);
  if (!link) return null;

  const entities = link.memberIds
    .map((memberId) => findGraphNode(snapshot, memberId))
    .filter((node): node is GraphNodeDTO => node !== undefined);

  return { type: "edge", link, entities };
}

export function relationshipsForNode(
  snapshot: GraphSnapshot,
  nodeId: string,
): readonly GraphLinkDTO[] {
  return snapshot.relationships.filter((link) =>
    link.memberIds.includes(nodeId),
  );
}
