"use client";

import * as React from "react";

import {
  clearWebPositions,
  readWebPositions,
  writeWebPositions,
  type WebPositionMap,
  type WebPositionPoint,
} from "@/features/playground/state/web-position-store";

/**
 * Manual Web-sphere position overrides scoped to workspace + account.
 * Overrides never touch Canvas/Sphere layout rows. High-frequency dragging
 * updates DOM directly; state (and storage) changes only on drag release.
 */
export function useWebPositions(scopeKey: string) {
  const [state, setState] = React.useState<{
    scope: string;
    positions: WebPositionMap;
  }>(() => ({ scope: scopeKey, positions: readWebPositions(scopeKey) }));

  // If the scope changes without a remount, switch to that scope's stored
  // positions during render (React's documented derived-state pattern).
  if (state.scope !== scopeKey) {
    setState({ scope: scopeKey, positions: readWebPositions(scopeKey) });
  }
  const positions =
    state.scope === scopeKey ? state.positions : readWebPositions(scopeKey);

  const persist = React.useCallback(
    (nodeId: string, point: WebPositionPoint) => {
      setState((previous) => {
        const base =
          previous.scope === scopeKey
            ? previous.positions
            : readWebPositions(scopeKey);
        const next = { ...base, [nodeId]: { x: point.x, y: point.y } };
        writeWebPositions(scopeKey, next);
        return { scope: scopeKey, positions: next };
      });
    },
    [scopeKey],
  );

  const reset = React.useCallback(() => {
    clearWebPositions(scopeKey);
    setState({ scope: scopeKey, positions: {} });
  }, [scopeKey]);

  return { positions, persist, reset };
}
