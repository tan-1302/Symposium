"use client";

import * as React from "react";

export type PlaygroundBackground = "grid" | "dotted";

export const PLAYGROUND_BACKGROUND_STORAGE_KEY =
  "symposium.playground.background.v1";

export const DEFAULT_PLAYGROUND_BACKGROUND: PlaygroundBackground = "grid";

export const PLAYGROUND_BACKGROUND_OPTIONS = [
  {
    value: "grid",
    label: "Grid",
    description:
      "Fine scientific grid lines with a major-line rhythm and pointer-lit illumination.",
  },
  {
    value: "dotted",
    label: "Dotted",
    description:
      "A calm dot lattice whose nearby dots brighten softly around the pointer.",
  },
] as const satisfies ReadonlyArray<{
  value: PlaygroundBackground;
  label: string;
  description: string;
}>;

/** Defensive parser for the device-local background preference. */
export function parseStoredBackground(raw: string | null): PlaygroundBackground {
  return raw === "dotted" ? "dotted" : DEFAULT_PLAYGROUND_BACKGROUND;
}

export function isPlaygroundBackground(
  value: unknown,
): value is PlaygroundBackground {
  return value === "grid" || value === "dotted";
}

let cached: PlaygroundBackground | null = null;
const listeners = new Set<() => void>();

function readSnapshot(): PlaygroundBackground {
  if (cached !== null) return cached;
  if (typeof window === "undefined") return DEFAULT_PLAYGROUND_BACKGROUND;
  try {
    cached = parseStoredBackground(
      window.localStorage.getItem(PLAYGROUND_BACKGROUND_STORAGE_KEY),
    );
  } catch {
    cached = DEFAULT_PLAYGROUND_BACKGROUND;
  }
  return cached;
}

function getServerSnapshot(): PlaygroundBackground {
  return DEFAULT_PLAYGROUND_BACKGROUND;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setPlaygroundBackground(next: PlaygroundBackground): void {
  cached = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PLAYGROUND_BACKGROUND_STORAGE_KEY, next);
    } catch {
      // The preference remains active for this session when storage is blocked.
    }
  }
  for (const listener of listeners) listener();
}

/**
 * Shared Playground background preference (Grid / Dotted). Device-local and
 * backward-compatible: unknown or missing values resolve to the atmospheric
 * Grid. Read through useSyncExternalStore so every Playground surface and the
 * Settings selector stay in sync without a provider.
 */
export function usePlaygroundBackground(): readonly [
  PlaygroundBackground,
  (next: PlaygroundBackground) => void,
] {
  const value = React.useSyncExternalStore(
    subscribe,
    readSnapshot,
    getServerSnapshot,
  );
  return [value, setPlaygroundBackground] as const;
}
