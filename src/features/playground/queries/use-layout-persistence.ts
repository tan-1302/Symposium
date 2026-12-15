"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { PlaygroundData } from "@/application/services/knowledge-service";
import type { GraphLayout, GraphViewKey, GraphViewport } from "@/domain/graph";

import { graphQueryKey } from "@/features/playground/queries/use-playground-graph";

interface PositionWrite {
  x: number;
  y: number;
  pinned?: boolean;
}

interface LayoutWrite {
  positions: Map<string, PositionWrite>;
  viewport?: GraphViewport;
}

function emptyWrite(): LayoutWrite {
  return { positions: new Map() };
}

/**
 * Writes a committed layout into the graph cache, keeping the renderer-neutral
 * projection positions aligned. No refetch is triggered, so a drag is not
 * undone by a stale projection arriving after the save.
 */
export function applyLayoutToCache(
  queryClient: ReturnType<typeof useQueryClient>,
  key: readonly unknown[],
  layout: GraphLayout,
): void {
  queryClient.setQueryData<PlaygroundData>(key, (old) => {
    if (!old) return old;
    return {
      ...old,
      snapshot: { ...old.snapshot, layout },
      projection: {
        ...old.projection,
        nodes: old.projection.nodes.map((node) => {
          const position = layout.positions[node.id];
          return position ? { ...node, position } : node;
        }),
      },
    };
  });
}

/**
 * Serialises batched layout patches for one workspace + actor + view.
 *
 * Writes are queued, merged and applied one at a time with the latest cached
 * layout version, so drag-stop positions and a debounced viewport save can
 * never race each other into a 409. The returned layout is written straight
 * into the graph cache: no refetch, so the canvas keeps its local drag state.
 */
export function useLayoutPersistence(viewKey: GraphViewKey) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  const pending = React.useRef<LayoutWrite>(emptyWrite());
  const chain = React.useRef<Promise<void> | null>(null);
  const [error, setError] = React.useState<unknown>(null);

  const flush = React.useCallback(async () => {
    const key = graphQueryKey(session.workspaceId, session.userId, viewKey);

    for (;;) {
      const hasPositions = pending.current.positions.size > 0;
      if (!hasPositions && !pending.current.viewport) return;

      const data = queryClient.getQueryData<PlaygroundData>(key);
      if (!data) return;

      const write = pending.current;
      pending.current = emptyWrite();

      try {
        const layout = await runtime.knowledge.patchLayout(viewKey, {
          expectedVersion: data.snapshot.layout.version,
          positions: [...write.positions.entries()].map(
            ([observationId, position]) => ({
              observationId,
              x: position.x,
              y: position.y,
              pinned: position.pinned,
            }),
          ),
          viewport: write.viewport,
        });

        applyLayoutToCache(queryClient, key, layout);
        setError(null);
      } catch (failure) {
        // A stale version means another writer committed first. Refresh the
        // authoritative layout and surface a typed error; never overwrite.
        setError(failure);
        await queryClient.invalidateQueries({ queryKey: key });
        return;
      }
    }
  }, [
    queryClient,
    runtime,
    session.userId,
    session.workspaceId,
    viewKey,
  ]);

  const enqueue = React.useCallback(
    (write: LayoutWrite): Promise<void> => {
      for (const [id, position] of write.positions) {
        pending.current.positions.set(id, position);
      }
      if (write.viewport) pending.current.viewport = write.viewport;

      if (!chain.current) {
        chain.current = flush().finally(() => {
          chain.current = null;
        });
      }
      return chain.current;
    },
    [flush],
  );

  const savePositions = React.useCallback(
    (
      positions: readonly {
        observationId: string;
        x: number;
        y: number;
        pinned?: boolean;
      }[],
    ) =>
      enqueue({
        positions: new Map(
          positions.map((position) => [
            position.observationId,
            {
              x: position.x,
              y: position.y,
              pinned: position.pinned,
            },
          ]),
        ),
      }),
    [enqueue],
  );

  const saveViewport = React.useCallback(
    (viewport: GraphViewport) => enqueue({ positions: new Map(), viewport }),
    [enqueue],
  );

  return { savePositions, saveViewport, error };
}
