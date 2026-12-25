"use client";

import * as React from "react";
import { Handle, Position } from "@xyflow/react";

import { cn } from "@/lib/utils";

const ORIGIN_SHORT_LABEL = {
  manual: "Manual",
  ai_generated: "AI",
  self_observation: "Self",
} as const;

const SIDES = [
  { key: "left", position: Position.Left },
  { key: "top", position: Position.Top },
  { key: "right", position: Position.Right },
  { key: "bottom", position: Position.Bottom },
] as const;

const HANDLE_STYLE: React.CSSProperties = {
  pointerEvents: "none",
};

/**
 * Invisible anchors for all four sides. The adapter picks the facing source
 * and target handle per edge; nodes never expose visible connection dots in
 * this milestone because connection drawing arrives with M02.
 */
function NodeHandles() {
  return (
    <>
      {SIDES.map((side) => (
        <React.Fragment key={side.key}>
          <Handle
            id={`source-${side.key}`}
            type="source"
            position={side.position}
            isConnectable={false}
            className="graph-node-handle"
            style={HANDLE_STYLE}
          />
          <Handle
            id={`target-${side.key}`}
            type="target"
            position={side.position}
            isConnectable={false}
            className="graph-node-handle"
            style={HANDLE_STYLE}
          />
        </React.Fragment>
      ))}
    </>
  );
}

interface EntityNodeFrameProps {
  entityId: string;
  /** Mono label naming the entity family. */
  kindLabel: string;
  entityOrigin: "manual" | "ai_generated" | "self_observation";
  title: string;
  dimensionLabel: string | null;
  relationshipCount: number;
  selected: boolean;
  variant: "observation" | "self-observation";
  drawState?: "source" | "target" | null;
  primaryClusterLabel?: string | null;
  clusterCount?: number;
  /** Extra content rendered between the title and the metadata footer. */
  children?: React.ReactNode;
}

/**
 * Shared chrome for both knowledge node kinds. Geometry and border style carry
 * the distinction: observations are rectangular with a solid border, self
 * observations are rounded with a dashed border. No colour is used.
 */
export function EntityNodeFrame({
  entityId,
  kindLabel,
  entityOrigin,
  title,
  dimensionLabel,
  relationshipCount,
  selected,
  variant,
  drawState = null,
  primaryClusterLabel = null,
  clusterCount = 0,
  children,
}: EntityNodeFrameProps) {
  const isSelf = variant === "self-observation";

  return (
    <div
      data-slot="graph-entity-node"
      data-entity-id={entityId}
      data-entity-kind={variant}
      data-selected={selected}
      data-draw-state={drawState ?? "none"}
      className={cn(
        "group relative w-[320px] border-2 px-5 py-4 text-foreground select-none",
        "[background-color:var(--node-surface)] [box-shadow:var(--node-shadow)]",
        "transition-[border-color,background-color,box-shadow] duration-150 ease-[var(--ease-out-soft)]",
        isSelf
          ? "rounded-[26px] border-dashed [border-color:var(--node-border)]"
          : "rounded-[10px] border-solid [border-color:var(--node-border)]",
        !selected && "hover:[border-color:var(--node-border-hover)]",
        selected &&
          "[border-color:var(--node-border-selected)] [background-color:var(--node-surface-selected)] [box-shadow:var(--node-shadow-selected)] outline-2 outline-offset-4 [outline-color:var(--node-ring)]",
        drawState &&
          "outline-2 outline-offset-4 [outline-color:var(--node-border-selected)]",
        drawState === "source" && "outline-dashed",
        drawState === "target" && "outline-dotted",
      )}
    >
      <NodeHandles />

      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "label-mono flex min-w-0 items-center gap-2 truncate text-subtle-foreground",
            "before:block before:size-2 before:shrink-0 before:border before:border-current before:content-['']",
            isSelf
              ? "before:rounded-full before:border-dashed"
              : "before:rounded-[2px] before:border-2",
          )}
        >
          {kindLabel}
        </span>
        <span className="label-mono shrink-0 text-subtle-foreground">
          {drawState
            ? drawState === "source"
              ? "Source"
              : "Target"
            : ORIGIN_SHORT_LABEL[entityOrigin]}
        </span>
      </div>

      <p className="mt-2.5 text-[18px] leading-[1.3] font-semibold tracking-[-0.02em] text-foreground">
        {title}
      </p>

      {children}

      {primaryClusterLabel || clusterCount > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span
            data-slot="cluster-badge"
            className="label-mono rounded-full border border-hairline px-2 py-0.5 text-[10px] text-muted-foreground"
          >
            {primaryClusterLabel ?? "Unclustered"}
          </span>
          {clusterCount > 1 ? (
            <span className="label-mono text-[10px] text-subtle-foreground">
              +{clusterCount - 1} more
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-hairline pt-2.5">
        <span className="label-mono truncate text-muted-foreground">
          {dimensionLabel ?? "Unclassified"}
        </span>
        <span className="numeric shrink-0 text-caption text-subtle-foreground">
          {relationshipCount} {relationshipCount === 1 ? "link" : "links"}
        </span>
      </div>
    </div>
  );
}
