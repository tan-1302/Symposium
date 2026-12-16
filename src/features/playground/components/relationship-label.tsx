"use client";

import { useStore } from "@xyflow/react";

import { cn } from "@/lib/utils";

interface RelationshipLabelProps {
  relationshipId: string;
  relationshipKind: "connection" | "self-string";
  title: string;
  selected: boolean;
  labelX: number;
  labelY: number;
  onSelect: () => void;
}

/**
 * HTML label rendered above the edge path. It is intentionally clickable so
 * the relationship can be selected by its label, while the edge itself stays
 * keyboard-focusable through React Flow's built-in edge navigation.
 */
export function RelationshipLabel({
  relationshipId,
  relationshipKind,
  title,
  selected,
  labelX,
  labelY,
  onSelect,
}: RelationshipLabelProps) {
  const isSelfString = relationshipKind === "self-string";
  const zoom = useStore((state) => state.transform[2]);
  /**
   * HTML labels do not scale with the viewport. Only distant overview zoom
   * collapses the label to its identifier; ordinary working zoom keeps the
   * full title readable.
   */
  const compact = !selected && zoom < 0.6;

  return (
    <button
      type="button"
      tabIndex={-1}
      title={`${relationshipId}: ${title}`}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
      onPointerDown={(event) => event.stopPropagation()}
      className={cn(
        "nodrag nopan pointer-events-auto absolute rounded-xl border text-left",
        "transition-[border-color,background-color,box-shadow] duration-150 ease-[var(--ease-out-soft)]",
        compact ? "px-2 py-1" : "max-w-[180px] px-2.5 py-1.5",
        isSelfString ? "border-dashed" : "border-solid",
        selected
          ? "[border-color:var(--label-border-selected)] [background-color:var(--label-surface-selected)] [box-shadow:var(--label-shadow)]"
          : "[border-color:var(--label-border)] [background-color:var(--label-surface)] [box-shadow:var(--label-shadow)]",
      )}
      style={{
        transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
        zIndex: selected ? 2 : 1,
      }}
    >
      {compact ? (
        <span className="label-mono text-subtle-foreground">
          {relationshipId}
        </span>
      ) : (
        <>
          <span className="label-mono flex items-center gap-1.5 text-subtle-foreground">
            <span>{relationshipId}</span>
            <span aria-hidden="true">·</span>
            <span>{isSelfString ? "Self-string" : "Connection"}</span>
          </span>
          <span
            className={cn(
              "mt-1 block truncate text-[13px] leading-snug tracking-[-0.01em] text-foreground/90",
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
