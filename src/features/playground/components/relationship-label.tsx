"use client";

import * as React from "react";
import { useStore } from "@xyflow/react";

import { cn } from "@/lib/utils";

interface RelationshipLabelProps {
  relationshipId: string;
  relationshipKind: "connection" | "self-string";
  title: string;
  selected: boolean;
  labelX: number;
  labelY: number;
  /** Flow-space vertical nudge that keeps labels off node text. */
  offsetY?: number;
  onSelect: () => void;
}

/**
 * HTML label rendered above the edge path. It is intentionally clickable so
 * the relationship can be selected by its label, while the edge itself stays
 * keyboard-focusable through React Flow's built-in edge navigation.
 *
 * Zoom-aware: at overview zoom the label collapses to its mono identifier;
 * ordinary working zoom, hover or selection reveals the full title. Collision
 * avoidance is handled by the caller via `offsetY`.
 */
export function RelationshipLabel({
  relationshipId,
  relationshipKind,
  title,
  selected,
  labelX,
  labelY,
  offsetY = 0,
  onSelect,
}: RelationshipLabelProps) {
  const isSelfString = relationshipKind === "self-string";
  const zoom = useStore((state) => state.transform[2]);
  const [hovered, setHovered] = React.useState(false);
  const compact = !selected && !hovered && zoom < 0.72;

  return (
    <button
      type="button"
      tabIndex={-1}
      title={`${relationshipId}: ${title}`}
      data-relationship-label=""
      data-compact={compact ? "true" : "false"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
      onPointerDown={(event) => event.stopPropagation()}
      className={cn(
        "nodrag nopan pointer-events-auto absolute rounded-xl border text-left",
        "transition-[border-color,background-color,box-shadow,opacity] duration-150 ease-[var(--ease-out-soft)]",
        compact ? "px-2.5 py-1" : "max-w-[200px] rounded-2xl px-3 py-2",
        isSelfString ? "border-dashed" : "border-solid",
        selected
          ? "[border-color:var(--label-border-selected)] [background-color:var(--label-surface-selected)] [box-shadow:var(--label-shadow)]"
          : "[border-color:var(--label-border)] [background-color:var(--label-surface)] [box-shadow:var(--label-shadow)]",
      )}
      style={{
        transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY + offsetY}px)`,
        zIndex: selected ? 3 : hovered ? 2 : 1,
      }}
    >
      {compact ? (
        <span className="label-mono text-[10.5px] text-muted-foreground">
          {relationshipId}
        </span>
      ) : (
        <>
          <span
            className={cn(
              "label-mono flex items-center gap-1.5 text-[10px] text-subtle-foreground",
              "before:block before:size-1.5 before:shrink-0 before:border before:border-current before:content-['']",
              isSelfString
                ? "before:rounded-full before:border-dashed"
                : "before:rounded-[1px] before:border-[1.5px]",
            )}
          >
            <span>{relationshipId}</span>
            <span aria-hidden="true">·</span>
            <span>{isSelfString ? "Self-string" : "Connection"}</span>
          </span>
          <span
            className={cn(
              "mt-1 block truncate text-[14px] leading-snug font-medium tracking-[-0.01em] text-foreground",
              isSelfString && "italic",
            )}
          >
            {title}
          </span>
        </>
      )}
    </button>
  );
}
