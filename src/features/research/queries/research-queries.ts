"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { UUID_PATTERN, SymposiumError, type EntityRef } from "@/domain/contracts";
import type { Connection, Observation } from "@/domain/graph";
import type {
  Learning,
  ResearchEntryList,
  RevisionSummary,
} from "@/domain/research";

export function isValidEntityId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function observationEntityKey(
  workspaceId: string,
  userId: string,
  id: string,
) {
  return ["knowledge-entity", workspaceId, userId, "observation", id] as const;
}

export function connectionEntityKey(
  workspaceId: string,
  userId: string,
  id: string,
) {
  return ["knowledge-entity", workspaceId, userId, "connection", id] as const;
}

export function learningKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) {
  return [
    "observation-learning",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;
}

export function revisionsKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) {
  return [
    "research",
    "revisions",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;
}

export function revisionLearningKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
  revisionId: string,
) {
  return [
    "observation-learning",
    "revision",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
    revisionId,
  ] as const;
}

export function researchEntriesKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) {
  return [
    "research",
    "entries",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;
}

export function useObservationEntity(id: string) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<Observation>({
    queryKey: observationEntityKey(session.workspaceId, session.userId, id),
    queryFn: async ({ signal }) => {
      if (!isValidEntityId(id)) {
        throw new SymposiumError("not_found", "Observation was not found.");
      }
      await runtime.initialize();
      return runtime.knowledge.getObservation(id, signal);
    },
  });
}

export function useConnectionEntity(id: string) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<Connection>({
    queryKey: connectionEntityKey(session.workspaceId, session.userId, id),
    queryFn: async ({ signal }) => {
      if (!isValidEntityId(id)) {
        throw new SymposiumError("not_found", "Connection was not found.");
      }
      await runtime.initialize();
      return runtime.knowledge.getConnection(id, signal);
    },
  });
}

export function useObservationLearning(
  entityRef: EntityRef,
  enabled = true,
) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<Learning>({
    queryKey: learningKey(session.workspaceId, session.userId, entityRef),
    enabled,
    queryFn: async ({ signal }) => {
      if (!isValidEntityId(entityRef.id)) {
        throw new SymposiumError("not_found", "Observation was not found.");
      }
      await runtime.initialize();
      return runtime.knowledge.getLearning(entityRef, signal);
    },
  });
}

export function useConnectionLearning(
  entityRef: EntityRef,
  enabled = true,
) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<Learning>({
    queryKey: learningKey(session.workspaceId, session.userId, entityRef),
    enabled,
    queryFn: async ({ signal }) => {
      if (!isValidEntityId(entityRef.id)) {
        throw new SymposiumError("not_found", "Connection was not found.");
      }
      await runtime.initialize();
      return runtime.knowledge.getLearning(entityRef, signal);
    },
  });
}

export function useRevisionLearning(
  entityRef: EntityRef,
  revisionId: string | null,
  enabled = true,
) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<Learning>({
    queryKey: revisionLearningKey(
      session.workspaceId,
      session.userId,
      entityRef,
      revisionId ?? "none",
    ),
    enabled: enabled && revisionId !== null,
    queryFn: async ({ signal }) => {
      if (!revisionId || !isValidEntityId(revisionId)) {
        throw new SymposiumError("not_found", "Revision was not found.");
      }
      await runtime.initialize();
      return runtime.knowledge.getRevisionLearning(
        entityRef,
        revisionId,
        signal,
      );
    },
  });
}

export function useObservationRevisions(
  entityRef: EntityRef,
  enabled = true,
) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<RevisionSummary[]>({
    queryKey: revisionsKey(session.workspaceId, session.userId, entityRef),
    enabled,
    queryFn: async ({ signal }) => {
      if (!isValidEntityId(entityRef.id)) {
        throw new SymposiumError("not_found", "Observation was not found.");
      }
      await runtime.initialize();
      return runtime.knowledge.listRevisions(entityRef, signal);
    },
  });
}

export function useConnectionRevisions(
  entityRef: EntityRef,
  enabled = true,
) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<RevisionSummary[]>({
    queryKey: revisionsKey(session.workspaceId, session.userId, entityRef),
    enabled,
    queryFn: async ({ signal }) => {
      if (!isValidEntityId(entityRef.id)) {
        throw new SymposiumError("not_found", "Connection was not found.");
      }
      await runtime.initialize();
      return runtime.knowledge.listRevisions(entityRef, signal);
    },
  });
}

export function useResearchEntries(entityRef: EntityRef, enabled = true) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<ResearchEntryList>({
    queryKey: researchEntriesKey(session.workspaceId, session.userId, entityRef),
    enabled,
    queryFn: async ({ signal }) => {
      if (!isValidEntityId(entityRef.id)) {
        throw new SymposiumError("not_found", "Entity was not found.");
      }
      await runtime.initialize();
      return runtime.knowledge.listResearchWithStatus(entityRef, signal);
    },
  });
}

export async function invalidateResearchState(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ["research"] });
  await queryClient.invalidateQueries({ queryKey: ["observation-learning"] });
}

export function useRevealStage2(
  entityRef: EntityRef,
  activeRevisionId?: string | null,
) {
  const runtime = useApplicationRuntime();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (revisionId: string) =>
      runtime.knowledge.reveal(entityRef, revisionId),
    onSuccess: async (learning) => {
      const workspaceId = runtime.session.workspaceId;
      const userId = runtime.session.userId;
      if (learning.revisionId) {
        queryClient.setQueryData(
          revisionLearningKey(
            workspaceId,
            userId,
            entityRef,
            learning.revisionId,
          ),
          learning,
        );
      }
      // Only populate the active projection when this reveal belongs to the
      // active revision. Revealing a historical revision must never overwrite
      // the active (still locked) projection in the query cache.
      if (
        learning.revisionId &&
        (!activeRevisionId || learning.revisionId === activeRevisionId)
      ) {
        queryClient.setQueryData(
          learningKey(workspaceId, userId, entityRef),
          learning,
        );
      }
      await invalidateResearchState(queryClient);
    },
  });
}
