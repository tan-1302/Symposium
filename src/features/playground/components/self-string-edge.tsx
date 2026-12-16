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
import { relationshipLabelOffsetY } from "@/features/playground/layout/relationship-label-placement";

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
  // Tone stays token-driven; "strong" keeps --color-foreground so the FE-03B
  // browser contract (tone/weight/dash) remains intact.
  const toneStroke =
    linkStyle.tone === "muted"
      ? "var(--edge-muted)"
      : linkStyle.tone === "strong"
        ? "var(--color-foreground)"
        : "var(--edge-stroke)";
  const weight = Math.min(4, Math.max(1, Math.round(linkStyle.weight)));
  // User-selected weight 1–4 maps to clearly visible 2–3.75 px strokes at
  // normal zoom while preserving relative emphasis (weight 3 remains 3 px).
  const visualWidths = [2.25, 2.75, 3, 3.75] as const;
  const baseWeight = visualWidths[weight - 1];
  const offsetY = relationshipLabelOffsetY(sourcePosition, targetPosition);

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={36}
        style={{
          stroke: selected ? "var(--edge-selected)" : toneStroke,
          strokeWidth: selected ? Math.max(3.5, baseWeight) : baseWeight,
          strokeLinecap: "round",
          strokeDasharray: linkStyle.dash === "dashed" ? "8 6" : undefined,
          transition:
            "stroke 160ms ease, stroke-width 160ms ease, stroke-dasharray 160ms ease",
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
          offsetY={offsetY}
          onSelect={selectEdge}
        />
      </EdgeLabelRenderer>
    </>
  );
}

export const SelfStringEdge = React.memo(SelfStringEdgeComponent);
