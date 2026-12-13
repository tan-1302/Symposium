import type { Edge, Node } from "@xyflow/react";

import type {
  GraphDataset,
  GraphPosition,
  GraphProjection,
  GraphRelationship,
  KnowledgeEntity,
  ObservationKind,
  RelationshipKind,
} from "@/domain/graph";
import { findKnowledgeEntity, findRelationship } from "@/domain/graph-projection";

/** Data every custom knowledge node receives. */
export interface KnowledgeNodeData extends Record<string, unknown> {
  readonly entity: KnowledgeEntity;
  readonly relationshipCount: number;
}

export type KnowledgeFlowNode = Node<KnowledgeNodeData, ObservationKind>;

/** Data every custom relationship edge receives. */
export interface RelationshipEdgeData extends Record<string, unknown> {
  readonly relationship: GraphRelationship;
}

export type RelationshipFlowEdge = Edge<
  RelationshipEdgeData,
  RelationshipKind
>;

/**
 * Approximate rendered node box, used only to pick facing handles. Node
 * components own the real dimensions; keep this in sync if the card grows.
 */
export const FLOW_NODE_SIZE = { width: 240, height: 112 } as const;

export type FlowHandleSide = "left" | "right" | "top" | "bottom";

export interface FlowHandles {
  readonly sourceHandle: `source-${FlowHandleSide}`;
  readonly targetHandle: `target-${FlowHandleSide}`;
}

/**
 * Chooses the pair of facing handles for an edge so horizontal and vertical
 * neighbours both connect from the nearest side instead of looping around.
 */
export function chooseFlowHandles(
  source: GraphPosition,
  target: GraphPosition,
): FlowHandles {
  const sourceCenter = {
    x: source.x + FLOW_NODE_SIZE.width / 2,
    y: source.y + FLOW_NODE_SIZE.height / 2,
  };
  const targetCenter = {
    x: target.x + FLOW_NODE_SIZE.width / 2,
    y: target.y + FLOW_NODE_SIZE.height / 2,
  };
  const dx = targetCenter.x - sourceCenter.x;
  const dy = targetCenter.y - sourceCenter.y;

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourceHandle: "source-right", targetHandle: "target-left" }
      : { sourceHandle: "source-left", targetHandle: "target-right" };
  }

  return dy >= 0
    ? { sourceHandle: "source-bottom", targetHandle: "target-top" }
    : { sourceHandle: "source-top", targetHandle: "target-bottom" };
}

/**
 * Adapter boundary: domain projection -> React Flow elements.
 *
 * React Flow types appear only in this module's type imports and in the
 * custom node/edge components. Domain contracts stay renderer-neutral.
 */
export interface FlowElements {
  readonly nodes: readonly KnowledgeFlowNode[];
  readonly edges: readonly RelationshipFlowEdge[];
}

export function toFlowElements(
  dataset: GraphDataset,
  projection: GraphProjection,
): FlowElements {
  const positions = new Map(
    projection.nodes.map((node) => [node.entityId, node.position]),
  );

  const nodes: KnowledgeFlowNode[] = [];

  for (const node of projection.nodes) {
    const entity = findKnowledgeEntity(dataset, node.entityId);
    if (!entity) continue;

    nodes.push({
      id: node.id,
      type: node.entityKind,
      position: node.position,
      data: { entity, relationshipCount: node.relationshipCount },
      ariaLabel: `${entity.kind === "observation" ? "Observation" : "Self-observation"}: ${entity.title}`,
      draggable: true,
      selectable: true,
      focusable: true,
    });
  }

  const edges: RelationshipFlowEdge[] = [];

  for (const edge of projection.edges) {
    const sourcePosition = positions.get(edge.source);
    const targetPosition = positions.get(edge.target);
    const relationship = findRelationship(dataset, edge.relationshipId);

    if (!sourcePosition || !targetPosition || !relationship) continue;

    const handles = chooseFlowHandles(sourcePosition, targetPosition);

    edges.push({
      id: edge.id,
      type: edge.relationshipKind,
      source: edge.source,
      target: edge.target,
      sourceHandle: handles.sourceHandle,
      targetHandle: handles.targetHandle,
      data: { relationship },
      ariaLabel: `${
        edge.relationshipKind === "connection" ? "Connection" : "Self-string"
      }: ${edge.label}`,
      selectable: true,
      focusable: true,
    });
  }

  return { nodes, edges };
}
