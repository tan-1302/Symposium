"use client";

import * as React from "react";

import { defaultGraphView, isGraphView, type GraphView } from "@/config/views";

const STORAGE_KEY = "symposium.shell.v1";

export interface ShellPreferences {
  /** Desktop sidebar rendered as a 64px rail when true. */
  sidebarCollapsed: boolean;
  /** Inline inspector visible on xl screens when true. */
  inspectorOpen: boolean;
  /** Active Playground view; persisted so the shell restores on reload. */
  view: GraphView;
}

const defaultPreferences: ShellPreferences = {
  sidebarCollapsed: false,
  inspectorOpen: true,
  view: defaultGraphView,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readStoredPreferences(): ShellPreferences {
  if (typeof window === "undefined") return defaultPreferences;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultPreferences;

    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return defaultPreferences;

    return {
      sidebarCollapsed:
        typeof parsed.sidebarCollapsed === "boolean"
          ? parsed.sidebarCollapsed
          : defaultPreferences.sidebarCollapsed,
      inspectorOpen:
        typeof parsed.inspectorOpen === "boolean"
          ? parsed.inspectorOpen
          : defaultPreferences.inspectorOpen,
      view: isGraphView(parsed.view) ? parsed.view : defaultPreferences.view,
    };
  } catch {
    // Storage can be unavailable (private mode, quota, disabled cookies).
    return defaultPreferences;
  }
}

/**
 * Tiny external store for shell-only layout preferences.
 *
 * `useSyncExternalStore` is used instead of an effect that writes state after
 * mount: the server snapshot is the default layout, the client snapshot is the
 * persisted layout, and React reconciles the two without a cascading render.
 * No domain data lives here — server state belongs to the query layer.
 */
let snapshot: ShellPreferences | null = null;
const listeners = new Set<() => void>();

function getSnapshot(): ShellPreferences {
  if (!snapshot) {
    snapshot = readStoredPreferences();
  }

  return snapshot;
}

function getServerSnapshot(): ShellPreferences {
  return defaultPreferences;
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function commit(patch: Partial<ShellPreferences>) {
  const next: ShellPreferences = { ...getSnapshot(), ...patch };
  snapshot = next;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Persisting layout is a progressive enhancement; ignore failures.
  }

  for (const listener of listeners) {
    listener();
  }
}

interface ShellContextValue extends ShellPreferences {
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  setInspectorOpen: (open: boolean) => void;
  toggleInspector: () => void;
  setView: (view: GraphView) => void;
  /** Overlay navigation on screens below `lg`. */
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
  /** Overlay inspector on screens below `xl`. */
  mobileInspectorOpen: boolean;
  setMobileInspectorOpen: (open: boolean) => void;
}

const ShellContext = React.createContext<ShellContextValue | null>(null);

export function ShellProvider({ children }: { children: React.ReactNode }) {
  const preferences = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = React.useState(false);

  const setSidebarCollapsed = React.useCallback((collapsed: boolean) => {
    commit({ sidebarCollapsed: collapsed });
  }, []);

  const toggleSidebar = React.useCallback(() => {
    commit({ sidebarCollapsed: !getSnapshot().sidebarCollapsed });
  }, []);

  const setInspectorOpen = React.useCallback((open: boolean) => {
    commit({ inspectorOpen: open });
  }, []);

  const toggleInspector = React.useCallback(() => {
    commit({ inspectorOpen: !getSnapshot().inspectorOpen });
  }, []);

  const setView = React.useCallback((view: GraphView) => {
    commit({ view });
  }, []);

  const value = React.useMemo<ShellContextValue>(
    () => ({
      ...preferences,
      setSidebarCollapsed,
      toggleSidebar,
      setInspectorOpen,
      toggleInspector,
      setView,
      mobileNavOpen,
      setMobileNavOpen,
      mobileInspectorOpen,
      setMobileInspectorOpen,
    }),
    [
      preferences,
      setSidebarCollapsed,
      toggleSidebar,
      setInspectorOpen,
      toggleInspector,
      setView,
      mobileNavOpen,
      mobileInspectorOpen,
    ],
  );

  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell() {
  const context = React.useContext(ShellContext);

  if (!context) {
    throw new Error("useShell must be used inside <ShellProvider>.");
  }

  return context;
}
