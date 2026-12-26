"use client";

import { create } from "zustand";

interface KnowledgeStatusState {
  message: string | null;
  notify: (message: string) => void;
  clear: () => void;
}

let dismissTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Transient cross-route feedback for destructive knowledge operations. The
 * toast survives the workspace → Playground navigation after deletion so the
 * user always receives explicit success confirmation.
 */
export const useKnowledgeStatusStore = create<KnowledgeStatusState>((set) => ({
  message: null,
  notify: (message) => {
    if (dismissTimer) clearTimeout(dismissTimer);
    set({ message });
    dismissTimer = setTimeout(() => {
      dismissTimer = null;
      set({ message: null });
    }, 6500);
  },
  clear: () => {
    if (dismissTimer) clearTimeout(dismissTimer);
    dismissTimer = null;
    set({ message: null });
  },
}));
