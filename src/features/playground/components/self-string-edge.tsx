"use client";

import * as React from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useStoreApi,
  type EdgeProps,
} from "@xyflow/react";

import type { RelationshipFlowEdge } from "@/features/playground/adapters/flow-adapter";
import { RelationshipLabel } from "@/features/playground/components/relationship-label";

/**
 * Personal relationship: a curved, dashed edge with its own identifier and
 * personal rationale label. Visually distinct from analytical connections
 * without relying on colour.
 */
function SelfStringEdgeComponent({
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

  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: 0.32,
  });

  const selectEdge = React.useCallback(() => {
    store.getState().addSelectedEdges([id]);
  }, [id, store]);

  if (!data) return null;

  const linkStyle = data.edge.style ?? {
    tone: "normal" as const,
    weight: 1,
    dash: "dashed" as const,
  };
  const toneStroke =
    linkStyle.tone === "muted"
      ? "var(--color-hairline)"
      : linkStyle.tone === "strong"
        ? "var(--color-foreground)"
        : "var(--color-hairline-strong)";
  const baseWeight = Math.min(4, Math.max(1, linkStyle.weight));

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={28}
        style={{
          stroke: selected ? "var(--color-foreground)" : toneStroke,
          strokeWidth: selected ? Math.max(1.75, baseWeight) : baseWeight,
          strokeDasharray: linkStyle.dash === "dashed" ? "5 4" : undefined,
          transition:
            "stroke 150ms ease, stroke-width 150ms ease, stroke-dasharray 150ms ease",
        }}
      />
      <EdgeLabelRenderer>
        <RelationshipLabel
          relationshipId={data.edge.displayAlias ?? data.edge.label}
          relationshipKind="self-string"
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

export const SelfStringEdge = React.memo(SelfStringEdgeComponent);
