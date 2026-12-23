"use client";

import * as React from "react";
import type { NodeProps } from "@xyflow/react";

import { getObservationKindLabel } from "@/domain/graph";

import type { KnowledgeFlowNode } from "@/features/playground/adapters/flow-adapter";
import { EntityNodeFrame } from "@/features/playground/components/entity-node-frame";
import { useNodeDrawRole } from "@/features/playground/state/graph-draw-store";

/**
 * Formal knowledge entity: rectangular card, solid border, title, dimension and
 * entity metadata. Memoised because React Flow re-renders node components on
 * every viewport or selection change.
 */
function ObservationNodeComponent({
  data,
  selected,
}: NodeProps<KnowledgeFlowNode>) {
  const { node } = data;
  const drawState = useNodeDrawRole(node.id);

  return (
    <EntityNodeFrame
      entityId={node.id}
      variant="observation"
      kindLabel={getObservationKindLabel(node.entityKind)}
      entityOrigin={node.origin}
      title={node.title}
      dimensionLabel={node.dimensionLabel}
      relationshipCount={node.relationshipCount}
      selected={Boolean(selected)}
      drawState={drawState}
      primaryClusterLabel={node.primaryClusterLabel ?? null}
      clusterCount={node.clusterCount ?? 0}
    />
  );
}

export const ObservationNode = React.memo(ObservationNodeComponent);
