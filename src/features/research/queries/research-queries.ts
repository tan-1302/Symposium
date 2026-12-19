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

export function useRevealStage2(entityRef: EntityRef) {
  const runtime = useApplicationRuntime();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (revisionId: string) =>
      runtime.knowledge.reveal(entityRef, revisionId),
    onSuccess: async (learning) => {
      queryClient.setQueryData(
        learningKey(
          runtime.session.workspaceId,
          runtime.session.userId,
          entityRef,
        ),
        learning,
      );
      await invalidateResearchState(queryClient);
    },
  });
}
