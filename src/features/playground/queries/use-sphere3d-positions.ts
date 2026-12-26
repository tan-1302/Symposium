"use client";

import * as React from "react";

import type { Sphere3DPoint, Sphere3DPositionMap } from "@/domain/sphere-3d-layout";
import {
  clearSphere3DPositions,
  readSphere3DPositions,
  writeSphere3DPositions,
} from "@/features/playground/state/sphere3d-position-store";

/**
 * Manual 3D sphere position overrides (unit vectors) scoped to workspace +
 * account. Independent from Canvas coordinates and Web overrides. Dragging
 * updates the WebGL scene directly; state + storage commit only on release.
 */
export function useSphere3DPositions(scopeKey: string) {
  const [state, setState] = React.useState<{
    scope: string;
    positions: Sphere3DPositionMap;
  }>(() => ({ scope: scopeKey, positions: readSphere3DPositions(scopeKey) }));

  if (state.scope !== scopeKey) {
    setState({ scope: scopeKey, positions: readSphere3DPositions(scopeKey) });
  }
  const positions =
    state.scope === scopeKey ? state.positions : readSphere3DPositions(scopeKey);

  const persist = React.useCallback(
    (nodeId: string, point: Sphere3DPoint) => {
      setState((previous) => {
        const base =
          previous.scope === scopeKey
            ? previous.positions
            : readSphere3DPositions(scopeKey);
        const next = { ...base, [nodeId]: point };
        writeSphere3DPositions(scopeKey, next);
        return { scope: scopeKey, positions: next };
      });
    },
    [scopeKey],
  );

  const reset = React.useCallback(() => {
    clearSphere3DPositions(scopeKey);
    setState({ scope: scopeKey, positions: {} });
  }, [scopeKey]);

  return { positions, persist, reset };
}
