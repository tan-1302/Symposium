"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { EntityRef } from "@/domain/contracts";
import type { ManualSourceDTO, ManualSourceInput } from "@/domain/sources";

import { learningKey } from "@/features/research/queries/research-queries";

export function manualSourcesKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) {
  return [
    "manual-sources",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;
}

export function useManualSources(entityRef: EntityRef, enabled = true) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<ManualSourceDTO[]>({
    queryKey: manualSourcesKey(session.workspaceId, session.userId, entityRef),
    enabled,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.knowledge.listManualSources(entityRef, signal);
    },
  });
}

export function useManualSourceMutations(entityRef: EntityRef) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();

  async function invalidate() {
    await queryClient.invalidateQueries({
      queryKey: manualSourcesKey(session.workspaceId, session.userId, entityRef),
    });
    queryClient.invalidateQueries({
      queryKey: learningKey(session.workspaceId, session.userId, entityRef),
    });
  }

  const create = useMutation({
    mutationFn: async (input: ManualSourceInput) =>
      runtime.knowledge.createManualSource(entityRef, input),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: async (variables: {
      linkKey: string;
      input: ManualSourceInput;
    }) => runtime.knowledge.updateManualSource(variables.linkKey, variables.input),
    onSuccess: invalidate,
  });
  const unlink = useMutation({
    mutationFn: async (linkKey: string) =>
      runtime.knowledge.unlinkManualSource(linkKey),
    onSuccess: invalidate,
  });

  return { create, update, unlink };
}
