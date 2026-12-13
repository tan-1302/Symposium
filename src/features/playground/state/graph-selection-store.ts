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

export const useGraphSelectionStore = create<GraphSelectionState>()((set) => ({
  selection: null,
  setSelection: (selection) => set({ selection }),
  clearSelection: () => set({ selection: null }),
}));

/** Narrow subscription: only components that render selection re-render. */
export function useGraphSelection(): GraphSelection | null {
  return useGraphSelectionStore((state) => state.selection);
}
