"use client";

import * as React from "react";
import {
  useInfiniteQuery,
  type InfiniteData,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { PlaygroundData } from "@/application/services/knowledge-service";
import {
  GRAPH_PAGE_DEFAULT_LIMIT,
  type GraphLinkDTO,
  type GraphNodeDTO,
  type GraphSnapshot,
  type GraphViewKey,
} from "@/domain/graph";
import { buildGraphProjection } from "@/domain/graph-projection";

export function graphQueryKey(
  workspaceId: string,
  userId: string,
  viewKey: GraphViewKey = "canvas",
) {
  return ["graph", workspaceId, userId, viewKey] as const;
}

/**
 * Merges bounded pages into one canonical snapshot. Nodes and relationships
 * are deduplicated by their stable UUID, so loading another page never creates
 * duplicate identities. Layout metadata follows the newest page while positions
 * from every loaded page are preserved; existing loaded node positions and the
 * viewport therefore remain stable during incremental expansion.
 */
export function mergePlaygroundPages(
  pages: readonly PlaygroundData[],
  relationshipAliases: Readonly<Record<string, string>> = {},
): PlaygroundData | undefined {
  if (pages.length === 0) return undefined;

  const nodes = new Map<string, GraphNodeDTO>();
  const relationships = new Map<string, GraphLinkDTO>();
  const positions: GraphSnapshot["layout"]["positions"] = {};

  for (const page of pages) {
    for (const node of page.snapshot.nodes) {
      nodes.set(node.id, node);
    }
    for (const relationship of page.snapshot.relationships) {
      relationships.set(relationship.id, relationship);
    }
    Object.assign(positions, page.snapshot.layout.positions);
  }

  const first = pages[0]!.snapshot;
  const last = pages[pages.length - 1]!.snapshot;
  const loaded = {
    nodes: nodes.size,
    relationships: relationships.size,
  };
  const nextCursor = last.nextCursor;
  const snapshot: GraphSnapshot = {
    nodes: [...nodes.values()],
    relationships: [...relationships.values()],
    layout: {
      ...last.layout,
      // Preserve the first page viewport unless a newer layout commit changed
      // it; incremental loading never rewrites the persisted viewport.
      viewport:
        last.layout.version >= first.layout.version
          ? last.layout.viewport
          : first.layout.viewport,
      positions,
    },
    counts: last.counts,
    nextCursor,
    ...(last.page
      ? {
          page: {
            ...last.page,
            loaded,
            hasMore: nextCursor !== null,
            partial:
              nextCursor !== null ||
              loaded.nodes < last.counts.nodes ||
              loaded.relationships < last.counts.relationships,
          },
        }
      : {}),
  };

  return {
    snapshot,
    projection: buildGraphProjection(snapshot, { relationshipAliases }),
  };
}

export interface PlaygroundGraphQuery {
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
  readonly data: PlaygroundData | undefined;
  readonly refetch: () => Promise<unknown>;
  readonly hasNextPage: boolean;
  readonly isFetchingNextPage: boolean;
  readonly isFetchNextPageError: boolean;
  readonly pageCount: number;
  readonly fetchNextPage: () => void;
}

/** Reactive, async loader for bounded pages of one saved graph view. */
export function usePlaygroundGraph(
  viewKey: GraphViewKey = "canvas",
): PlaygroundGraphQuery {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  const query = useInfiniteQuery<
    PlaygroundData,
    Error,
    InfiniteData<PlaygroundData, string | null>,
    ReturnType<typeof graphQueryKey>,
    string | null
  >({
    // Workspace + actor + view scope: a late response from session A or a
    // previous view can only ever write its own cache entry, so stale pending
    // responses and incompatible cursors can never populate the active scope.
    queryKey: graphQueryKey(session.workspaceId, session.userId, viewKey),
    initialPageParam: null,
    getNextPageParam: (lastPage) => lastPage.snapshot.nextCursor ?? undefined,
    queryFn: async ({ signal, pageParam }) => {
      await runtime.initialize();
      return runtime.knowledge.getPlaygroundData({
        viewKey,
        cursor: pageParam,
        limit: GRAPH_PAGE_DEFAULT_LIMIT,
        relationshipAliases: runtime.relationshipAliases,
        signal,
      });
    },
  });

  const pages = query.data?.pages;
  const merged = React.useMemo(
    () => mergePlaygroundPages(pages ?? [], runtime.relationshipAliases),
    [pages, runtime.relationshipAliases],
  );

  const queryRef = React.useRef(query);
  React.useEffect(() => {
    queryRef.current = query;
  }, [query]);
  const requestInFlight = React.useRef(false);
  const fetchNextPage = React.useCallback(() => {
    const current = queryRef.current;
    if (
      requestInFlight.current ||
      current.isFetchingNextPage ||
      !current.hasNextPage ||
      current.isPending
    ) {
      return;
    }
    requestInFlight.current = true;
    void current
      .fetchNextPage({ cancelRefetch: false })
      .catch(() => undefined)
      .finally(() => {
        requestInFlight.current = false;
      });
  }, []);

  return {
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    data: merged,
    refetch: query.refetch,
    hasNextPage: Boolean(query.hasNextPage),
    isFetchingNextPage: query.isFetchingNextPage,
    isFetchNextPageError: query.isFetchNextPageError,
    pageCount: pages?.length ?? 0,
    fetchNextPage,
  };
}
