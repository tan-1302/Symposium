/**
 * Pure projections and selectors over a `GraphDataset`.
 *
 * Everything here is renderer-neutral: no React, no React Flow, no I/O. The
 * Playground adapter consumes `GraphProjection`; the inspector consumes
 * `resolveSelection`. Both are covered by unit tests.
 */
import {
  getDimensionLabel,
  type GraphDataset,
  type GraphEdge,
  type GraphNode,
  type GraphPosition,
  type GraphProjection,
  type GraphRelationship,
  type GraphSelection,
  type KnowledgeEntity,
} from "@/domain/graph";

const FALLBACK_COLUMNS = 4;
const FALLBACK_COLUMN_WIDTH = 300;
const FALLBACK_ROW_HEIGHT = 160;

/** Deterministic grid position for synthetic nodes without saved layout. */
export function getFallbackPosition(index: number): GraphPosition {
  return {
    x: (index % FALLBACK_COLUMNS) * FALLBACK_COLUMN_WIDTH,
    y: Math.floor(index / FALLBACK_COLUMNS) * FALLBACK_ROW_HEIGHT,
  };
}

export function listKnowledgeEntities(
  dataset: GraphDataset,
): readonly KnowledgeEntity[] {
  return [...dataset.observations, ...dataset.selfObservations];
}

export function listRelationships(
  dataset: GraphDataset,
): readonly GraphRelationship[] {
  return [...dataset.connections, ...dataset.selfStrings];
}

export function findKnowledgeEntity(
  dataset: GraphDataset,
  entityId: string,
): KnowledgeEntity | undefined {
  return listKnowledgeEntities(dataset).find((entity) => entity.id === entityId);
}

export function findRelationship(
  dataset: GraphDataset,
  relationshipId: string,
): GraphRelationship | undefined {
  return listRelationships(dataset).find(
    (relationship) => relationship.id === relationshipId,
  );
}

export function relationshipsForEntity(
  dataset: GraphDataset,
  entityId: string,
): readonly GraphRelationship[] {
  return listRelationships(dataset).filter((relationship) =>
    relationship.memberIds.includes(entityId),
  );
}

export function entitiesForRelationship(
  dataset: GraphDataset,
  relationship: GraphRelationship,
): readonly KnowledgeEntity[] {
  return relationship.memberIds
    .map((memberId) => findKnowledgeEntity(dataset, memberId))
    .filter((entity): entity is KnowledgeEntity => entity !== undefined);
}

/**
 * Builds the renderer-neutral projection.
 *
 * - Nodes keep their domain id and take positions from the saved layout with a
 *   deterministic fallback.
 * - Each relationship becomes pairwise edges from its first member to every
 *   other member. Multi-member support survives at the domain level while the
 *   first Playground renders pairs.
 */
export function buildGraphProjection(dataset: GraphDataset): GraphProjection {
  const entities = listKnowledgeEntities(dataset);
  const relationships = listRelationships(dataset);

  const nodes: GraphNode[] = entities.map((entity, index) => ({
    id: entity.id,
    entityId: entity.id,
    entityKind: entity.kind,
    title: entity.title,
    dimension: entity.dimension,
    dimensionLabel: getDimensionLabel(entity.dimension),
    origin: entity.origin,
    summary: entity.description,
    relationshipCount: relationships.filter((relationship) =>
      relationship.memberIds.includes(entity.id),
    ).length,
    position: dataset.layout.positions[entity.id] ?? getFallbackPosition(index),
  }));

  const edges: GraphEdge[] = [];

  for (const relationship of relationships) {
    const [anchorId, ...otherMemberIds] = relationship.memberIds;
    if (!anchorId) continue;

    const seen = new Set<string>([anchorId]);

    for (const targetId of otherMemberIds) {
      if (seen.has(targetId)) continue;
      seen.add(targetId);

      edges.push({
        id: `${relationship.id}::${anchorId}::${targetId}`,
        relationshipId: relationship.id,
        relationshipKind: relationship.kind,
        source: anchorId,
        target: targetId,
        label: relationship.title,
        curved: relationship.kind === "self-string",
      });
    }
  }

  return { nodes, edges };
}

export interface GraphCounts {
  readonly nodeCount: number;
  readonly edgeCount: number;
}

export function getGraphCounts(projection: GraphProjection): GraphCounts {
  return {
    nodeCount: projection.nodes.length,
    edgeCount: projection.edges.length,
  };
}

/* ---------------------------------------------------------------------------
   Selection resolution for the inspector
   ------------------------------------------------------------------------- */

export interface NodeSelectionDetails {
  readonly type: "node";
  readonly entity: KnowledgeEntity;
  readonly relationships: readonly GraphRelationship[];
  readonly relationshipCount: number;
}

export interface EdgeSelectionDetails {
  readonly type: "edge";
  readonly relationship: GraphRelationship;
  readonly entities: readonly KnowledgeEntity[];
}

export type SelectionDetails = NodeSelectionDetails | EdgeSelectionDetails;

export function resolveSelection(
  dataset: GraphDataset,
  selection: GraphSelection | null,
): SelectionDetails | null {
  if (selection === null) return null;

  if (selection.type === "node") {
    const entity = findKnowledgeEntity(dataset, selection.entityId);
    if (!entity) return null;

    const relationships = relationshipsForEntity(dataset, entity.id);

    return {
      type: "node",
      entity,
      relationships,
      relationshipCount: relationships.length,
    };
  }

  const relationship = findRelationship(dataset, selection.relationshipId);
  if (!relationship) return null;

  return {
    type: "edge",
    relationship,
    entities: entitiesForRelationship(dataset, relationship),
  };
}
