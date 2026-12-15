import type {
  KnowledgeFlowNode,
  RelationshipFlowEdge,
} from "@/features/playground/adapters/flow-adapter";

/**
 * Renderer-relevant signatures for incremental React Flow synchronization.
 * Every prop that affects the rendered node/edge must be included; omitting a
 * style field makes a committed edit persist in storage but not on the canvas.
 */
export function nodeRenderSignature(node: KnowledgeFlowNode): string {
  return JSON.stringify({
    id: node.id,
    type: node.type,
    position: node.position,
    ariaLabel: node.ariaLabel,
    node: node.data.node,
  });
}

export function edgeRenderSignature(edge: RelationshipFlowEdge): string {
  const data = edge.data?.edge;
  return JSON.stringify({
    id: edge.id,
    type: edge.type,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle,
    targetHandle: edge.targetHandle,
    ariaLabel: edge.ariaLabel,
    edge: data
      ? {
          id: data.id,
          relationshipId: data.relationshipId,
          relationshipKind: data.relationshipKind,
          label: data.label,
          displayAlias: data.displayAlias,
          curved: data.curved,
          style: data.style,
        }
      : null,
  });
}

export function flowElementsSignature(
  nodes: readonly KnowledgeFlowNode[],
  edges: readonly RelationshipFlowEdge[],
): string {
  return `${nodes.map(nodeRenderSignature).join("|")}#${edges
    .map(edgeRenderSignature)
    .join("|")}`;
}
