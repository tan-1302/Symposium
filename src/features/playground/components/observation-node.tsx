"use client";

import * as React from "react";
import type { NodeProps } from "@xyflow/react";

import { getDimensionLabel, getObservationKindLabel } from "@/domain/graph";

import type { KnowledgeFlowNode } from "@/features/playground/adapters/flow-adapter";
import { EntityNodeFrame } from "@/features/playground/components/entity-node-frame";

/**
 * Formal knowledge entity: rectangular card, solid border, title, dimension and
 * entity metadata. Memoised because React Flow re-renders node components on
 * every viewport or selection change.
 */
function ObservationNodeComponent({
  data,
  selected,
}: NodeProps<KnowledgeFlowNode>) {
  const { entity, relationshipCount } = data;

  return (
    <EntityNodeFrame
      variant="observation"
      kindLabel={getObservationKindLabel(entity.kind)}
      entityOrigin={entity.origin}
      title={entity.title}
      dimensionLabel={getDimensionLabel(entity.dimension)}
      relationshipCount={relationshipCount}
      selected={selected}
    />
  );
}

export const ObservationNode = React.memo(ObservationNodeComponent);
