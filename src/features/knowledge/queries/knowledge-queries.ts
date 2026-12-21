"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { EntityRef } from "@/domain/contracts";
import type {
  Connection,
  CreateConnectionInput,
  CreateObservationInput,
  KnowledgeSearchResult,
  Observation,
  UpdateConnectionInput,
  UpdateObservationInput,
} from "@/domain/graph";

export const knowledgeEntityKey = (
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) =>
  [
    "knowledge-entity",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;

export const knowledgeArchiveKey = (
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) =>
  [
    "knowledge-archive",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;

export const knowledgeSearchKey = (
  workspaceId: string,
  userId: string,
  text: string,
) => ["knowledge-search", workspaceId, userId, text] as const;

/** Every committed mutation refreshes reactive graph, detail and search state. */
export async function invalidateKnowledgeState(
  queryClient: QueryClient,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["graph"] }),
    queryClient.invalidateQueries({ queryKey: ["knowledge-search"] }),
    queryClient.invalidateQueries({ queryKey: ["knowledge-entity"] }),
    queryClient.invalidateQueries({ queryKey: ["knowledge-archive"] }),
  ]);
}

export function useKnowledgeMutations() {
  const runtime = useApplicationRuntime();
  const queryClient = useQueryClient();
  const knowledge = runtime.knowledge;

  const createObservation = useMutation({
    mutationFn: (variables: {
      input: CreateObservationInput;
      idempotencyKey: string;
    }) =>
      knowledge.createObservation(variables.input, {
        idempotencyKey: variables.idempotencyKey,
      }),
    onSuccess: () => invalidateKnowledgeState(queryClient),
  });

  const createConnection = useMutation({
    mutationFn: (variables: {
      input: CreateConnectionInput;
      idempotencyKey: string;
    }) =>
      knowledge.createConnection(variables.input, {
        idempotencyKey: variables.idempotencyKey,
      }),
    onSuccess: () => invalidateKnowledgeState(queryClient),
  });

  const updateObservation = useMutation({
    mutationFn: (variables: {
      id: string;
      input: UpdateObservationInput;
    }): Promise<Observation> =>
      knowledge.updateObservation(variables.id, variables.input),
    onSuccess: () => invalidateKnowledgeState(queryClient),
  });

  const updateConnection = useMutation({
    mutationFn: (variables: {
      id: string;
      input: UpdateConnectionInput;
    }): Promise<Connection> =>
      knowledge.updateConnection(variables.id, variables.input),
    onSuccess: () => invalidateKnowledgeState(queryClient),
  });

  const archive = useMutation({
    mutationFn: (variables: {
      entityRef: EntityRef;
      expectedVersion: number;
    }) =>
      knowledge.archive(variables.entityRef, {
        expectedVersion: variables.expectedVersion,
      }),
    onSuccess: () => invalidateKnowledgeState(queryClient),
  });

  return {
    createObservation,
    createConnection,
    updateObservation,
    updateConnection,
    archive,
  };
}

export function useEntityDetail(entityRef: EntityRef | null) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<Observation | Connection>({
    queryKey: entityRef
      ? knowledgeEntityKey(session.workspaceId, session.userId, entityRef)
      : (["knowledge-entity", "none"] as const),
    enabled: entityRef !== null,
    queryFn: async ({ signal }) => {
      if (!entityRef) {
        throw new Error("No entity was requested.");
      }
      return entityRef.type === "observation"
        ? runtime.knowledge.getObservation(entityRef.id, signal)
        : runtime.knowledge.getConnection(entityRef.id, signal);
    },
  });
}

export function useArchivePreview(entityRef: EntityRef | null) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery({
    queryKey: entityRef
      ? knowledgeArchiveKey(session.workspaceId, session.userId, entityRef)
      : (["knowledge-archive", "none"] as const),
    enabled: entityRef !== null,
    queryFn: async ({ signal }) => {
      if (!entityRef) {
        throw new Error("No entity was requested.");
      }
      return runtime.knowledge.previewArchive(entityRef, signal);
    },
  });
}

function useKnowledgeSearch(text: string) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const trimmed = text.trim();

  return useQuery<KnowledgeSearchResult[]>({
    queryKey: knowledgeSearchKey(
      session.workspaceId,
      session.userId,
      trimmed,
    ),
    enabled: trimmed.length >= 2,
    staleTime: 5_000,
    // Never retain user search strings/terms in the persistent query cache
    // once the query key changes or the palette closes.
    gcTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.knowledge.search({ text: trimmed }, signal);
    },
  });
}

export { useKnowledgeSearch };
