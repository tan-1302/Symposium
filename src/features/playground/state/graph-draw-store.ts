"use client";

import { create } from "zustand";

export type DrawEndpointRole = "source" | "target";

interface GraphDrawState {
  active: boolean;
  sourceId: string | null;
  targetId: string | null;
  dialogOpen: boolean;
  error: string | null;
  startDrawing: (seedSourceId?: string | null) => void;
  chooseEndpoint: (nodeId: string) => void;
  setSource: (nodeId: string | null) => void;
  setTarget: (nodeId: string | null) => void;
  openDialog: () => void;
  denyDialog: () => void;
  cancelDrawing: () => void;
  reset: () => void;
}

const INITIAL = {
  active: false,
  sourceId: null,
  targetId: null,
  dialogOpen: false,
  error: null,
} as const;

export const useGraphDrawStore = create<GraphDrawState>()((set, get) => ({
  ...INITIAL,

  startDrawing: (seedSourceId = null) =>
    set({
      ...INITIAL,
      active: true,
      sourceId: seedSourceId ?? null,
    }),

  chooseEndpoint: (nodeId) => {
    const state = get();
    if (!state.active) return;
    if (!state.sourceId) {
      set({ sourceId: nodeId, targetId: null, error: null });
      return;
    }
    if (state.sourceId === nodeId) {
      set({
        error: "A Self-String needs two distinct endpoints. Choose a different target node.",
      });
      return;
    }
    set({
      targetId: nodeId,
      error: null,
      dialogOpen: true,
    });
  },

  setSource: (nodeId) =>
    set((state) => ({
      sourceId: nodeId,
      targetId: state.targetId === nodeId ? null : state.targetId,
      error: null,
    })),

  setTarget: (nodeId) =>
    set((state) => ({
      targetId: nodeId,
      error:
        nodeId && state.sourceId === nodeId
          ? "A Self-String needs two distinct endpoints."
          : null,
    })),

  openDialog: () => set({ dialogOpen: true, error: null }),

  denyDialog: () => set({ dialogOpen: false }),

  cancelDrawing: () => set({ ...INITIAL }),

  reset: () => set({ ...INITIAL }),
}));

/** Narrow node subscription: returns source/target/null for one node only. */
export function useNodeDrawRole(nodeId: string): DrawEndpointRole | null {
  return useGraphDrawStore((state) => {
    if (!state.active) return null;
    if (state.sourceId === nodeId) return "source";
    if (state.targetId === nodeId) return "target";
    return null;
  });
}
