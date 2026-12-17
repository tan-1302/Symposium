"use client";

import * as React from "react";

import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  isThemeName,
  parseStoredTheme,
  themeMeta,
  type ThemeMeta,
  type ThemeName,
} from "@/features/theme/theme";

interface ThemeContextValue {
  theme: ThemeName;
  meta: ThemeMeta;
  /** `dark` or `light`; consumed by the React Flow colour mode. */
  scheme: "dark" | "light";
  setTheme: (theme: ThemeName) => void;
}

let snapshot: ThemeName | null = null;
const listeners = new Set<() => void>();
let transitionTimer: number | null = null;

function readStoredTheme(): ThemeName {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    return parseStoredTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

function getSnapshot(): ThemeName {
  if (snapshot === null) snapshot = readStoredTheme();
  return snapshot;
}

function getServerSnapshot(): ThemeName {
  return DEFAULT_THEME;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify() {
  for (const listener of listeners) listener();
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Switches the application theme, persists it locally and marks the document
 * for a short one-shot colour transition (skipped for reduced motion).
 */
export function setStoredTheme(theme: ThemeName) {
  if (!isThemeName(theme)) return;
  snapshot = theme;

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Persisting appearance is a progressive enhancement.
  }

  const root = document.documentElement;

  if (!prefersReducedMotion()) {
    root.setAttribute("data-theme-transition", "");
    if (transitionTimer !== null) window.clearTimeout(transitionTimer);
    transitionTimer = window.setTimeout(() => {
      root.removeAttribute("data-theme-transition");
      transitionTimer = null;
    }, 320);
  }

  applyThemeToDocument(theme, root);
  notify();
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  React.useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  // Keep multiple tabs in sync without mutating through React state.
  React.useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== THEME_STORAGE_KEY || event.newValue === null) return;
      const next = parseStoredTheme(event.newValue);
      snapshot = next;
      applyThemeToDocument(next);
      notify();
    }

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  React.useEffect(
    () => () => {
      if (transitionTimer !== null) window.clearTimeout(transitionTimer);
      transitionTimer = null;
    },
    [],
  );

  const value = React.useMemo<ThemeContextValue>(() => {
    const meta = themeMeta(theme);
    return {
      theme,
      meta,
      scheme: meta.scheme,
      setTheme: setStoredTheme,
    };
  }, [theme]);

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = React.useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used inside <ThemeProvider>.");
  }
  return context;
}
