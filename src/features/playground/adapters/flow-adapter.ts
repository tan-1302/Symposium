import type { Edge, Node } from "@xyflow/react";

import type {
  GraphEdge,
  GraphNode,
  GraphPosition,
  GraphProjection,
  GraphSnapshot,
  ObservationKind,
  RelationshipKind,
} from "@/domain/graph";

export interface KnowledgeNodeData extends Record<string, unknown> {
  readonly node: GraphNode;
}

export type KnowledgeFlowNode = Node<KnowledgeNodeData, ObservationKind>;

export interface RelationshipEdgeData extends Record<string, unknown> {
  readonly edge: GraphEdge;
}

export type RelationshipFlowEdge = Edge<
  RelationshipEdgeData,
  RelationshipKind
>;

export const FLOW_NODE_SIZE = { width: 320, height: 150 } as const;

export type FlowHandleSide = "left" | "right" | "top" | "bottom";

export interface FlowHandles {
  readonly sourceHandle: `source-${FlowHandleSide}`;
  readonly targetHandle: `target-${FlowHandleSide}`;
}

export function chooseFlowHandles(
  source: GraphPosition,
  target: GraphPosition,
): FlowHandles {
  const dx =
    target.x + FLOW_NODE_SIZE.width / 2 - (source.x + FLOW_NODE_SIZE.width / 2);
  const dy =
    target.y + FLOW_NODE_SIZE.height / 2 - (source.y + FLOW_NODE_SIZE.height / 2);

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourceHandle: "source-right", targetHandle: "target-left" }
      : { sourceHandle: "source-left", targetHandle: "target-right" };
  }

  return dy >= 0
    ? { sourceHandle: "source-bottom", targetHandle: "target-top" }
    : { sourceHandle: "source-top", targetHandle: "target-bottom" };
}

export function toFlowElements(
  snapshot: GraphSnapshot,
  projection: GraphProjection,
): { nodes: KnowledgeFlowNode[]; edges: RelationshipFlowEdge[] } {
  const positions = new Map(
    projection.nodes.map((node) => [node.id, node.position]),
  );

  const nodes: KnowledgeFlowNode[] = projection.nodes.map((node) => ({
    id: node.id,
    type: node.entityKind,
    position: node.position,
    data: { node },
    ariaLabel: `${
      node.entityKind === "observation" ? "Observation" : "Self-observation"
    }: ${node.title}`,
    draggable: true,
    selectable: true,
    focusable: true,
  }));

  const edges: RelationshipFlowEdge[] = [];

  for (const edge of projection.edges) {
    const source = positions.get(edge.source);
    const target = positions.get(edge.target);
    if (!source || !target) continue;

    const handles = chooseFlowHandles(source, target);
    edges.push({
      id: edge.id,
      type: edge.relationshipKind,
      source: edge.source,
      target: edge.target,
      sourceHandle: handles.sourceHandle,
      targetHandle: handles.targetHandle,
      data: { edge },
      ariaLabel: `${
        edge.relationshipKind === "connection" ? "Connection" : "Self-string"
      }: ${edge.label}`,
      selectable: true,
      focusable: true,
    });
  }

  return { nodes, edges };
}
