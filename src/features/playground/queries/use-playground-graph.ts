"use client";

import { useQuery } from "@tanstack/react-query";

import { useDemoRuntime, useDemoSession } from "@/features/demo/app-providers";

export function graphQueryKey(workspaceId: string, userId: string) {
  return ["graph", workspaceId, userId] as const;
}

/** Reactive, async loader for the Playground graph. */
export function usePlaygroundGraph() {
  const runtime = useDemoRuntime();
  const session = useDemoSession();

  return useQuery({
    // Workspace + actor scope: a late response from session A can only ever
    // write the session-A cache entry, never session B's.
    queryKey: graphQueryKey(session.workspaceId, session.userId),
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.createKnowledgeService(session).getPlaygroundData({
        relationshipAliases: runtime.getRelationshipAliases(),
        signal,
      });
    },
  });
}
