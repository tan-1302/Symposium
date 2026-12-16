"use client";

import * as React from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  useStoreApi,
  type EdgeProps,
} from "@xyflow/react";

import type { RelationshipFlowEdge } from "@/features/playground/adapters/flow-adapter";
import { RelationshipLabel } from "@/features/playground/components/relationship-label";

/**
 * Analytical relationship: a solid, stepped edge with an independent
 * relationship identifier in its label.
 */
function ConnectionEdgeComponent({
  id,
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
  data,
  selected,
}: EdgeProps<RelationshipFlowEdge>) {
  const store = useStoreApi();

  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 16,
  });

  const selectEdge = React.useCallback(() => {
    store.getState().addSelectedEdges([id]);
  }, [id, store]);

  if (!data) return null;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={32}
        style={{
          stroke: selected ? "var(--edge-selected)" : "var(--edge-stroke)",
          strokeWidth: selected ? 3 : 2.25,
          strokeLinecap: "round",
          transition: "stroke 160ms ease, stroke-width 160ms ease",
        }}
      />
      <EdgeLabelRenderer>
        <RelationshipLabel
          relationshipId={data.edge.displayAlias ?? data.edge.label}
          relationshipKind="connection"
          title={data.edge.label}
          selected={Boolean(selected)}
          labelX={labelX}
          labelY={labelY}
          onSelect={selectEdge}
        />
      </EdgeLabelRenderer>
    </>
  );
}

export const ConnectionEdge = React.memo(ConnectionEdgeComponent);
