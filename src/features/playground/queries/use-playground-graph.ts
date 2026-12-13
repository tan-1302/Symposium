"use client";

import { useQuery } from "@tanstack/react-query";

import { useDemoRuntime, useDemoSession } from "@/features/demo/app-providers";

export function graphQueryKey(workspaceId: string) {
  return ["graph", workspaceId] as const;
}

/** Reactive, async loader for the Playground graph. */
export function usePlaygroundGraph() {
  const runtime = useDemoRuntime();
  const session = useDemoSession();

  return useQuery({
    queryKey: graphQueryKey(session.workspaceId),
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.createKnowledgeService().getPlaygroundData({
        relationshipAliases: runtime.getRelationshipAliases(),
        signal,
      });
    },
  });
}
