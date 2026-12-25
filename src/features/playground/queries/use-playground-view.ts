"use client";

import * as React from "react";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { toPersistedViewKey, type GraphView } from "@/config/views";
import { buildGraphProjection } from "@/domain/graph-projection";
import { getFallbackPosition } from "@/domain/graph-projection";
import { buildSphereFallbackPositions } from "@/domain/graph-views";
import { projectGraphSnapshot } from "@/domain/graph-views";
import type {
  GraphPosition,
  GraphProjection,
  GraphSnapshot,
} from "@/domain/graph";

import { useClusters } from "@/features/playground/queries/use-clusters";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { useGraphSelection } from "@/features/playground/state/graph-selection-store";
import { useGraphViewStore } from "@/features/playground/state/graph-view-store";

export interface PlaygroundViewData {
  readonly snapshot: GraphSnapshot;
  readonly projection: GraphProjection;
}

const CARD_WIDTH = 320;
const CARD_HEIGHT = 180;
const COLLISION_GAP_X = 40;
const COLLISION_GAP_Y = 40;

/**
 * Deterministic placement for newly created observations without a saved
 * position. Starts from the node's stable grid cell and scans forward until it
 * no longer overlaps a saved card or another fallback card. Stable across
 * filters/view switches because it is derived from the unfiltered snapshot.
 */
function buildCollisionFreeFallbackPositions(
  snapshot: GraphSnapshot,
): Map<string, GraphPosition> {
  const positions = new Map<string, GraphPosition>();
  const occupied: GraphPosition[] = Object.values(snapshot.layout.positions);
  const collides = (candidate: GraphPosition) =>
    occupied.some(
      (other) =>
        Math.abs(other.x - candidate.x) < CARD_WIDTH + COLLISION_GAP_X &&
        Math.abs(other.y - candidate.y) < CARD_HEIGHT + COLLISION_GAP_Y,
    );

  for (const [index, node] of snapshot.nodes.entries()) {
    if (snapshot.layout.positions[node.id]) continue;
    let cursor = index;
    let candidate = getFallbackPosition(cursor);
    let guard = 0;
    const maxAttempts = snapshot.nodes.length * 4 + 64;
    while (collides(candidate) && guard < maxAttempts) {
      cursor += 1;
      candidate = getFallbackPosition(cursor);
      guard += 1;
    }
    positions.set(node.id, candidate);
    occupied.push(candidate);
  }
  return positions;
}

export interface PlaygroundViewResult {
  readonly query: ReturnType<typeof usePlaygroundGraph>;
  readonly data: PlaygroundViewData | undefined;
  readonly raw: ReturnType<typeof usePlaygroundGraph>["data"];
  readonly clusters: ReturnType<typeof useClusters>;
  readonly view: ReturnType<typeof projectGraphSnapshot> | null;
}

/**
 * Memoized FE-07 Playground lens over the canonical safe graph snapshot.
 *
 * The query cache still holds the renderer-neutral snapshot for the active
 * view layout. Filters, view-specific projections and cluster collapse are
 * derived without mutating canonical entities or persisted layout rows.
 */
export function usePlaygroundProjection(
  uiViewKey: GraphView = "canvas",
): PlaygroundViewResult {
  const runtime = useApplicationRuntime();
  // The Web mode is a pure presentation lens over the canonical Canvas
  // snapshot: it never sends `web` to repository endpoints and never reads or
  // writes persisted layout coordinates.
  const viewKey = toPersistedViewKey(uiViewKey);
  const query = usePlaygroundGraph(viewKey);
  const clusters = useClusters();
  const selection = useGraphSelection();
  const filters = useGraphViewStore((state) => state.filters);
  const focusDepth = useGraphViewStore((state) => state.focusDepth);
  const sphereExpandFormal = useGraphViewStore(
    (state) => state.sphereExpandFormal,
  );
  const collapsedClusterIds = useGraphViewStore(
    (state) => state.collapsedClusterIds,
  );

  const focusSelectionId =
    viewKey === "focus" && selection?.type === "node"
      ? selection.entityId
      : null;
  const clusterData = clusters.data;
  const raw = query.data;

  const view = React.useMemo(() => {
    if (!raw) return null;
    return projectGraphSnapshot(raw.snapshot, {
      viewKey,
      filters,
      focusId: focusSelectionId,
      focusDepth,
      sphereExpandFormal,
      clusters: clusterData ?? [],
      collapsedClusterIds,
    });
  }, [
    raw,
    viewKey,
    filters,
    focusSelectionId,
    focusDepth,
    sphereExpandFormal,
    clusterData,
    collapsedClusterIds,
  ]);

  const fallbackPositions = React.useMemo(() => {
    if (!raw) return undefined;
    if (uiViewKey === "web") return undefined;
    return viewKey === "sphere"
      ? buildSphereFallbackPositions(raw.snapshot.nodes)
      : buildCollisionFreeFallbackPositions(raw.snapshot);
  }, [raw, viewKey, uiViewKey]);

  const data = React.useMemo<PlaygroundViewData | undefined>(() => {
    if (!raw || !view) return undefined;
    const positionIndex = new Map(
      raw.snapshot.nodes.map((node, index) => [node.id, index]),
    );
    return {
      snapshot: view.snapshot,
      projection: buildGraphProjection(view.snapshot, {
        relationshipAliases: runtime.relationshipAliases,
        positionIndex,
        clusterAssignments: view.clusterAssignments,
        ...(fallbackPositions ? { fallbackPositions } : {}),
      }),
    };
  }, [raw, view, runtime.relationshipAliases, fallbackPositions]);

  return { query, data, raw, clusters, view };
}
