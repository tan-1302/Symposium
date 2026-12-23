"use client";

import * as React from "react";
import type { NodeProps } from "@xyflow/react";

import { getObservationKindLabel } from "@/domain/graph";

import type { KnowledgeFlowNode } from "@/features/playground/adapters/flow-adapter";
import { EntityNodeFrame } from "@/features/playground/components/entity-node-frame";
import { useNodeDrawRole } from "@/features/playground/state/graph-draw-store";

/**
 * Personal knowledge entity: rounded card with a dashed border and a "Self"
 * origin marker. The personal sphere is never distinguished by hue.
 */
function SelfObservationNodeComponent({
  data,
  selected,
}: NodeProps<KnowledgeFlowNode>) {
  const { node } = data;
  const drawState = useNodeDrawRole(node.id);

  return (
    <EntityNodeFrame
      entityId={node.id}
      variant="self-observation"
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

export const SelfObservationNode = React.memo(SelfObservationNodeComponent);
