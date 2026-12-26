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
  ObservationDeletePreview,
  ObservationDeleteResult,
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

export const knowledgeDeletePreviewKey = (
  workspaceId: string,
  userId: string,
  observationId: string,
) =>
  [
    "knowledge-delete-preview",
    workspaceId,
    userId,
    "observation",
    observationId,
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

  /**
   * Permanent observation / self-observation deletion (demo adapters only).
   * Removes deleted entity caches, then invalidates every query so all
   * Playground views, search results, entity lists, backlinks, research,
   * clusters, suggestions and generation state refresh from source.
   */
  const deleteObservation = useMutation({
    mutationFn: (variables: {
      observationId: string;
      expectedVersion: number;
    }): Promise<ObservationDeleteResult> =>
      knowledge.deleteObservation(variables.observationId, {
        expectedVersion: variables.expectedVersion,
      }),
    onSuccess: async (result, variables) => {
      const { workspaceId, userId } = runtime.session;
      queryClient.removeQueries({
        queryKey: knowledgeEntityKey(workspaceId, userId, {
          type: "observation",
          id: variables.observationId,
        }),
      });
      queryClient.removeQueries({
        queryKey: knowledgeArchiveKey(workspaceId, userId, {
          type: "observation",
          id: variables.observationId,
        }),
      });
      queryClient.removeQueries({
        queryKey: knowledgeDeletePreviewKey(
          workspaceId,
          userId,
          variables.observationId,
        ),
      });
      for (const relationshipId of result.deletedRelationshipIds) {
        queryClient.removeQueries({
          queryKey: knowledgeEntityKey(workspaceId, userId, {
            type: "connection",
            id: relationshipId,
          }),
        });
        queryClient.removeQueries({
          queryKey: knowledgeArchiveKey(workspaceId, userId, {
            type: "connection",
            id: relationshipId,
          }),
        });
      }
      // Broad invalidation refreshes Canvas/Web/Focus/Cluster/Sphere
      // projections, workspace search, accessible entity lists, notes and
      // checklist backlinks, collections, clusters, suggestions, generation
      // jobs and activity counters.
      await queryClient.invalidateQueries();
    },
  });

  return {
    createObservation,
    createConnection,
    updateObservation,
    updateConnection,
    archive,
    deleteObservation,
  };
}

export function useObservationDeletePreview(
  entityRef: EntityRef | null,
  enabled = true,
) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<ObservationDeletePreview>({
    queryKey:
      entityRef?.type === "observation"
        ? knowledgeDeletePreviewKey(
            session.workspaceId,
            session.userId,
            entityRef.id,
          )
        : (["knowledge-delete-preview", "none"] as const),
    enabled:
      enabled &&
      entityRef?.type === "observation" &&
      runtime.knowledge.permanentDeletion.observations,
    queryFn: async ({ signal }) => {
      if (!entityRef || entityRef.type !== "observation") {
        throw new Error("No observation was requested.");
      }
      return runtime.knowledge.previewObservationDelete(entityRef.id, signal);
    },
  });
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
