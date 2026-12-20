"use client";

import { create } from "zustand";

import { emptyGraphFilters, type GraphFilters } from "@/domain/graph";

const PREFS_PREFIX = "symposium.graph.prefs.v1:";

interface PersistedGraphPrefs {
  readonly focusDepth: number;
  readonly sphereExpandFormal: boolean;
  readonly collapsedClusterIds: string[];
}

const DEFAULT_PREFS: PersistedGraphPrefs = {
  focusDepth: 1,
  sphereExpandFormal: false,
  collapsedClusterIds: [],
};

function prefsKey(scopeKey: string): string {
  return `${PREFS_PREFIX}${scopeKey}`;
}

function readPrefs(scopeKey: string | null): PersistedGraphPrefs {
  if (!scopeKey || typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(prefsKey(scopeKey));
    if (!raw) return DEFAULT_PREFS;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return DEFAULT_PREFS;
    const record = parsed as Record<string, unknown>;
    const focusDepth =
      typeof record.focusDepth === "number" &&
      Number.isFinite(record.focusDepth)
        ? Math.max(1, Math.min(3, Math.floor(record.focusDepth)))
        : DEFAULT_PREFS.focusDepth;
    const sphereExpandFormal =
      typeof record.sphereExpandFormal === "boolean"
        ? record.sphereExpandFormal
        : DEFAULT_PREFS.sphereExpandFormal;
    const collapsedClusterIds = Array.isArray(record.collapsedClusterIds)
      ? record.collapsedClusterIds.filter(
          (item): item is string => typeof item === "string",
        )
      : DEFAULT_PREFS.collapsedClusterIds;
    return { focusDepth, sphereExpandFormal, collapsedClusterIds };
  } catch {
    return DEFAULT_PREFS;
  }
}

function writePrefs(
  scopeKey: string | null,
  prefs: PersistedGraphPrefs,
): void {
  if (!scopeKey || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(prefsKey(scopeKey), JSON.stringify(prefs));
  } catch {
    // Persisting view preferences is a progressive enhancement.
  }
}

interface GraphViewState extends PersistedGraphPrefs {
  scopeKey: string | null;
  filters: GraphFilters;
  filterSheetOpen: boolean;
  arrangeRequest: number;
  ensureScope: (scopeKey: string) => void;
  setFilters: (filters: GraphFilters) => void;
  clearFilters: () => void;
  setFocusDepth: (depth: number) => void;
  expandFocus: () => void;
  setSphereExpandFormal: (expanded: boolean) => void;
  toggleClusterCollapsed: (clusterId: string) => void;
  setCollapsedClusterIds: (clusterIds: string[]) => void;
  setFilterSheetOpen: (open: boolean) => void;
  requestArrange: () => void;
  reset: () => void;
}

function persistFromState(state: PersistedGraphPrefs & { scopeKey: string | null }) {
  writePrefs(state.scopeKey, {
    focusDepth: state.focusDepth,
    sphereExpandFormal: state.sphereExpandFormal,
    collapsedClusterIds: state.collapsedClusterIds,
  });
}

export const useGraphViewStore = create<GraphViewState>()((set, get) => ({
  scopeKey: null,
  filters: emptyGraphFilters,
  filterSheetOpen: false,
  arrangeRequest: 0,
  ...DEFAULT_PREFS,

  ensureScope: (scopeKey) => {
    if (get().scopeKey === scopeKey) return;
    const prefs = readPrefs(scopeKey);
    set({
      scopeKey,
      filters: emptyGraphFilters,
      ...prefs,
    });
  },

  setFilters: (filters) => set({ filters }),

  clearFilters: () => set({ filters: emptyGraphFilters }),

  setFocusDepth: (depth) => {
    const next = Math.max(1, Math.min(3, Math.floor(depth)));
    set({ focusDepth: next });
    persistFromState({ ...get(), focusDepth: next });
  },

  expandFocus: () => {
    const next = Math.max(1, Math.min(3, get().focusDepth + 1));
    set({ focusDepth: next });
    persistFromState({ ...get(), focusDepth: next });
  },

  setSphereExpandFormal: (expanded) => {
    set({ sphereExpandFormal: expanded });
    persistFromState({ ...get(), sphereExpandFormal: expanded });
  },

  toggleClusterCollapsed: (clusterId) => {
    const current = get().collapsedClusterIds;
    const next = current.includes(clusterId)
      ? current.filter((id) => id !== clusterId)
      : [...current, clusterId].sort();
    set({ collapsedClusterIds: next });
    persistFromState({ ...get(), collapsedClusterIds: next });
  },

  setCollapsedClusterIds: (clusterIds) => {
    const next = [...new Set(clusterIds)].sort();
    set({ collapsedClusterIds: next });
    persistFromState({ ...get(), collapsedClusterIds: next });
  },

  setFilterSheetOpen: (open) => set({ filterSheetOpen: open }),

  requestArrange: () => set((state) => ({ arrangeRequest: state.arrangeRequest + 1 })),

  reset: () => set({ scopeKey: null, filters: emptyGraphFilters, filterSheetOpen: false, arrangeRequest: 0, ...DEFAULT_PREFS }),
}));

export function graphPreferencesScope(
  workspaceId: string,
  userId: string,
): string {
  return `${workspaceId}:${userId}`;
}
