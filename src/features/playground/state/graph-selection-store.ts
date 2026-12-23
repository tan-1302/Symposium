"use client";

import { create } from "zustand";

import type { GraphSelection } from "@/domain/graph";

interface GraphSelectionState {
  /**
   * The single inspected graph entity. React Flow owns transient selection
   * flags; this store mirrors the selection that the inspector consumes so the
   * canvas and the shell inspector never need to share component state.
   */
  selection: GraphSelection | null;
  setSelection: (selection: GraphSelection | null) => void;
  clearSelection: () => void;
}

function sameSelection(
  left: GraphSelection | null,
  right: GraphSelection | null,
): boolean {
  if (left === right) return true;
  if (!left || !right || left.type !== right.type) return false;
  if (left.type === "node" && right.type === "node") {
    return left.entityId === right.entityId && left.entityKind === right.entityKind;
  }
  if (left.type === "edge" && right.type === "edge") {
    return (
      left.relationshipId === right.relationshipId &&
      left.relationshipKind === right.relationshipKind
    );
  }
  return false;
}

export const useGraphSelectionStore = create<GraphSelectionState>()((set) => ({
  selection: null,
  // Equality guard: React Flow may emit selection-change callbacks with fresh
  // objects for the same canonical entity. Keeping the previous reference
  // prevents feedback loops with canvas selection synchronization.
  setSelection: (selection) =>
    set((state) =>
      sameSelection(state.selection, selection) ? state : { selection },
    ),
  clearSelection: () =>
    set((state) => (state.selection === null ? state : { selection: null })),
}));

/** Narrow subscription: only components that render selection re-render. */
export function useGraphSelection(): GraphSelection | null {
  return useGraphSelectionStore((state) => state.selection);
}
