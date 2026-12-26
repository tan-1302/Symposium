"use client";

import { create } from "zustand";

import type { EntityRef } from "@/domain/contracts";
import type { KnowledgeEntityKind } from "@/domain/graph";

export interface FocusRequest {
  readonly entityId: string;
  /** Monotonic token so repeated requests for one id still focus the canvas. */
  readonly token: number;
}

interface KnowledgeEditorState {
  /**
   * Unified creation/editing intent. The toolbar and the inspector only set
   * this transient intent; the mounted sheet owns form state.
   */
  intent:
    | {
        readonly mode: "create";
        readonly kind: KnowledgeEntityKind;
        readonly seedMemberIds: readonly string[];
        /** Optional pre-filled title from a curiosity / question entry point. */
        readonly seedTitle?: string;
      }
    | { readonly mode: "edit"; readonly entityRef: EntityRef }
    | null;
  archiveRef: EntityRef | null;
  deleteRef: EntityRef | null;
  focusRequest: FocusRequest | null;
  openCreate: (
    kind?: KnowledgeEntityKind,
    seedMemberIds?: readonly string[],
    seedTitle?: string,
  ) => void;
  setCreateKind: (kind: KnowledgeEntityKind) => void;
  openEdit: (entityRef: EntityRef) => void;
  openArchive: (entityRef: EntityRef) => void;
  openDelete: (entityRef: EntityRef) => void;
  close: () => void;
  closeArchive: () => void;
  closeDelete: () => void;
  requestFocus: (entityId: string) => void;
  clearFocusRequest: (token: number) => void;
}

let focusToken = 0;

export const useKnowledgeEditorStore = create<KnowledgeEditorState>()((set) => ({
  intent: null,
  archiveRef: null,
  deleteRef: null,
  focusRequest: null,
  openCreate: (kind = "observation", seedMemberIds = [], seedTitle) =>
    set({
      intent: {
        mode: "create",
        kind,
        seedMemberIds,
        ...(seedTitle && seedTitle.trim().length > 0
          ? { seedTitle: seedTitle.trim().slice(0, 180) }
          : {}),
      },
      archiveRef: null,
      deleteRef: null,
    }),
  setCreateKind: (kind) =>
    set((state) => {
      if (state.intent?.mode !== "create") return state;
      return { intent: { ...state.intent, kind } };
    }),
  openEdit: (entityRef) =>
    set({
      intent: { mode: "edit", entityRef },
      archiveRef: null,
      deleteRef: null,
    }),
  openArchive: (archiveRef) =>
    set({ archiveRef, deleteRef: null, intent: null }),
  openDelete: (deleteRef) =>
    set({ deleteRef, archiveRef: null, intent: null }),
  close: () => set({ intent: null }),
  closeArchive: () => set({ archiveRef: null }),
  closeDelete: () => set({ deleteRef: null }),
  requestFocus: (entityId) =>
    set({ focusRequest: { entityId, token: ++focusToken } }),
  clearFocusRequest: (token) =>
    set((state) =>
      state.focusRequest?.token === token ? { focusRequest: null } : state,
    ),
}));
