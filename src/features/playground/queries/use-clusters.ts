"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type {
  Cluster,
  CreateClusterInput,
  UpdateClusterInput,
} from "@/domain/clusters";

export const clustersKey = (workspaceId: string, userId: string) =>
  ["clusters", workspaceId, userId] as const;

export function useClusters() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<Cluster[]>({
    queryKey: clustersKey(session.workspaceId, session.userId),
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.knowledge.listClusters(signal);
    },
  });
}

export function useClusterMutations() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  const key = clustersKey(session.workspaceId, session.userId);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: key });

  const createCluster = useMutation({
    mutationFn: (variables: {
      input: CreateClusterInput;
      idempotencyKey: string;
    }) =>
      runtime.knowledge.createCluster(variables.input, {
        idempotencyKey: variables.idempotencyKey,
      }),
    onSuccess: invalidate,
  });

  const updateCluster = useMutation({
    mutationFn: (variables: { id: string; input: UpdateClusterInput }) =>
      runtime.knowledge.updateCluster(variables.id, variables.input),
    onSuccess: invalidate,
  });

  const deleteCluster = useMutation({
    mutationFn: (variables: { id: string; expectedVersion: number }) =>
      runtime.knowledge.deleteCluster(variables.id, {
        expectedVersion: variables.expectedVersion,
      }),
    onSuccess: invalidate,
  });

  return { createCluster, updateCluster, deleteCluster };
}
