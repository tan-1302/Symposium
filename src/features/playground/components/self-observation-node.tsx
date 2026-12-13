"use client";

import * as React from "react";
import type { NodeProps } from "@xyflow/react";

import { getDimensionLabel, getObservationKindLabel } from "@/domain/graph";

import type { KnowledgeFlowNode } from "@/features/playground/adapters/flow-adapter";
import { EntityNodeFrame } from "@/features/playground/components/entity-node-frame";

/**
 * Personal knowledge entity: rounded card with a dashed border and a "Self"
 * origin marker. The personal sphere is never distinguished by hue.
 */
function SelfObservationNodeComponent({
  data,
  selected,
}: NodeProps<KnowledgeFlowNode>) {
  const { entity, relationshipCount } = data;

  return (
    <EntityNodeFrame
      variant="self-observation"
      kindLabel={getObservationKindLabel(entity.kind)}
      entityOrigin={entity.origin}
      title={entity.title}
      dimensionLabel={getDimensionLabel(entity.dimension)}
      relationshipCount={relationshipCount}
      selected={selected}
    />
  );
}

export const SelfObservationNode = React.memo(SelfObservationNodeComponent);
