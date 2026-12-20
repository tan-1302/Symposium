"use client";

import * as React from "react";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { buildGraphProjection } from "@/domain/graph-projection";
import { buildSphereFallbackPositions } from "@/domain/graph-views";
import { projectGraphSnapshot } from "@/domain/graph-views";
import type {
  GraphProjection,
  GraphSnapshot,
  GraphViewKey,
} from "@/domain/graph";

import { useClusters } from "@/features/playground/queries/use-clusters";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { useGraphSelection } from "@/features/playground/state/graph-selection-store";
import { useGraphViewStore } from "@/features/playground/state/graph-view-store";

export interface PlaygroundViewData {
  readonly snapshot: GraphSnapshot;
  readonly projection: GraphProjection;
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
  viewKey: GraphViewKey = "canvas",
): PlaygroundViewResult {
  const runtime = useApplicationRuntime();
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

  const data = React.useMemo<PlaygroundViewData | undefined>(() => {
    if (!raw || !view) return undefined;
    const positionIndex = new Map(
      raw.snapshot.nodes.map((node, index) => [node.id, index]),
    );
    const sphereFallback =
      viewKey === "sphere"
        ? buildSphereFallbackPositions(raw.snapshot.nodes)
        : undefined;
    return {
      snapshot: view.snapshot,
      projection: buildGraphProjection(view.snapshot, {
        relationshipAliases: runtime.relationshipAliases,
        positionIndex,
        clusterAssignments: view.clusterAssignments,
        ...(sphereFallback ? { fallbackPositions: sphereFallback } : {}),
      }),
    };
  }, [raw, view, runtime.relationshipAliases, viewKey]);

  return { query, data, raw, clusters, view };
}
