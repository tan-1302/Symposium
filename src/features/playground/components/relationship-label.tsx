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
   * HTML labels do not scale with the viewport. Below working zoom only the
   * relationship identifier is shown so a fitted overview stays legible; the
   * full title returns on zoom or selection.
   */
  const compact = !selected && zoom < 0.75;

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
        "nodrag nopan pointer-events-auto absolute rounded-md border text-left",
        "transition-[border-color,background-color,box-shadow] duration-150",
        compact ? "px-1.5 py-0.5" : "max-w-[150px] px-2 py-1",
        isSelfString ? "border-dashed" : "border-solid",
        selected
          ? "border-foreground/70 bg-surface-raised shadow-[0_8px_18px_-12px_oklch(0_0_0/90%)]"
          : "border-hairline bg-surface/95",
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
              "mt-0.5 block truncate text-[11px] leading-tight tracking-[-0.01em] text-foreground/90",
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
