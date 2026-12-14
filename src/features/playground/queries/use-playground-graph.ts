"use client";

import { useQuery } from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";

export function graphQueryKey(workspaceId: string, userId: string) {
  return ["graph", workspaceId, userId] as const;
}

/** Reactive, async loader for the Playground graph. */
export function usePlaygroundGraph() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery({
    // Workspace + actor scope: a late response from session A can only ever
    // write the session-A cache entry, never session B's.
    queryKey: graphQueryKey(session.workspaceId, session.userId),
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.knowledge.getPlaygroundData({
        relationshipAliases: runtime.relationshipAliases,
        signal,
      });
    },
  });
}
