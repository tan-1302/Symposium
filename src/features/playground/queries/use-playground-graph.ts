"use client";

import { useQuery } from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { GraphViewKey } from "@/domain/graph";

export function graphQueryKey(
  workspaceId: string,
  userId: string,
  viewKey: GraphViewKey = "canvas",
) {
  return ["graph", workspaceId, userId, viewKey] as const;
}

/** Reactive, async loader for the Playground graph of one saved view. */
export function usePlaygroundGraph(viewKey: GraphViewKey = "canvas") {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery({
    // Workspace + actor + view scope: a late response from session A can only
    // ever write the session-A cache entry, and each view owns its layout.
    queryKey: graphQueryKey(session.workspaceId, session.userId, viewKey),
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.knowledge.getPlaygroundData({
        viewKey,
        relationshipAliases: runtime.relationshipAliases,
        signal,
      });
    },
  });
}

