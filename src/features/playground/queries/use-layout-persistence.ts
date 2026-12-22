"use client";

import * as React from "react";
import {
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { PlaygroundData } from "@/application/services/knowledge-service";
import { isSymposiumError, toUserMessage } from "@/domain/contracts";
import type { GraphLayout, GraphViewKey, GraphViewport } from "@/domain/graph";

import { graphQueryKey } from "@/features/playground/queries/use-playground-graph";
import {
  LayoutWriteQueue,
  type LayoutWrite,
} from "@/features/playground/queries/layout-write-queue";

export interface LayoutFailureState {
  readonly message: string;
  readonly retryable: boolean;
}

type CachedGraphData = PlaygroundData | InfiniteData<PlaygroundData, string | null>;

function withLayout(data: PlaygroundData, layout: GraphLayout): PlaygroundData {
  return {
    ...data,
    snapshot: { ...data.snapshot, layout },
    projection: {
      ...data.projection,
      nodes: data.projection.nodes.map((node) => {
        const position = layout.positions[node.id];
        return position ? { ...node, position } : node;
      }),
    },
  };
}

function cachedGraphData(
  queryClient: ReturnType<typeof useQueryClient>,
  key: readonly unknown[],
): PlaygroundData | undefined {
  const cached = queryClient.getQueryData<CachedGraphData>(key);
  if (!cached) return undefined;
  if ("pages" in cached) {
    return cached.pages[cached.pages.length - 1];
  }
  return cached;
}

/**
 * Writes a committed layout into the graph cache, keeping every loaded page
 * and the renderer-neutral projection positions aligned. No refetch is
 * triggered, so a drag is not undone by a stale projection arriving after the
 * save.
 */
export function applyLayoutToCache(
  queryClient: ReturnType<typeof useQueryClient>,
  key: readonly unknown[],
  layout: GraphLayout,
): void {
  queryClient.setQueryData<CachedGraphData>(key, (old) => {
    if (!old) return old;
    if ("pages" in old) {
      return {
        ...old,
        pages: old.pages.map((page) => withLayout(page, layout)),
      };
    }
    return withLayout(old, layout);
  });
}

/**
 * Serialises batched layout patches for one workspace + actor + view.
 *
 * - Writes are merged and applied with the latest cached layout version.
 * - Retryable failures keep the attempted write for an explicit retry.
 * - Retry is refused once the layout version advanced, so a stale retry can
 *   never overwrite newer committed layouts.
 * - A version conflict drops the stale patch and asks the caller to reload.
 * - No automatic retries are performed.
 */
export function useLayoutPersistence(viewKey: GraphViewKey) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  const scope = `${session.workspaceId}:${session.userId}:${viewKey}`;
  const queue = React.useMemo(() => new LayoutWriteQueue(scope), [scope]);
  const chain = React.useRef<Promise<void> | null>(null);
  const [failureState, setFailureState] = React.useState<
    (LayoutFailureState & { scope: string }) | null
  >(null);

  const failure =
    failureState?.scope === scope
      ? { message: failureState.message, retryable: failureState.retryable }
      : null;

  const key = graphQueryKey(session.workspaceId, session.userId, viewKey);

  const commit = React.useCallback(
    async (write: LayoutWrite): Promise<boolean> => {
      const data = cachedGraphData(queryClient, key);
      if (!data) return false;

      const expectedVersion = data.snapshot.layout.version;

      try {
        const layout = await runtime.knowledge.patchLayout(viewKey, {
          expectedVersion,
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
        queue.discardFailure();
        setFailureState(null);
        return true;
      } catch (error) {
        const conflict = isSymposiumError(error) && error.code === "conflict";
        queue.recordFailure(
          write,
          expectedVersion,
          conflict ? "conflict" : "retryable",
          error,
        );
        setFailureState({
          scope,
          message: conflict
            ? "The layout changed elsewhere. The failed change was not re-applied; reload the canvas before moving it again."
            : toUserMessage(error),
          retryable: queue.canRetry(expectedVersion),
        });
        await queryClient.invalidateQueries({ queryKey: key });
        return false;
      }
    },
    [key, queryClient, queue, runtime, scope, viewKey],
  );

  const flush = React.useCallback(async () => {
    for (;;) {
      const write = queue.takePending();
      if (!write) return;
      const committed = await commit(write);
      if (!committed) return;
    }
  }, [commit, queue]);

  const start = React.useCallback((): Promise<void> => {
    if (chain.current) return chain.current;
    chain.current = flush().finally(() => {
      chain.current = null;
    });
    return chain.current;
  }, [flush]);

  const enqueue = React.useCallback(
    (write: LayoutWrite): Promise<void> => {
      queue.enqueue(write);
      return start();
    },
    [queue, start],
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

  const retry = React.useCallback(async (): Promise<void> => {
    if (chain.current) return;

    const data = cachedGraphData(queryClient, key);
    if (!data) return;

    const write = queue.takeRetry(data.snapshot.layout.version);
    if (!write) {
      setFailureState({
        scope,
        message:
          "The layout changed since the failed save. The failed change was not re-applied.",
        retryable: false,
      });
      return;
    }

    setFailureState(null);
    chain.current = (async () => {
      const committed = await commit(write);
      if (committed) await flush();
    })().finally(() => {
      chain.current = null;
    });
    await chain.current;
  }, [commit, flush, key, queryClient, queue, scope]);

  return { savePositions, saveViewport, failure, retry };
}
