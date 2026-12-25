"use client";

import * as React from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { SymposiumError, type EntityRef } from "@/domain/contracts";
import type {
  AiAvailabilityDTO,
  CreateGenerationJobInput,
  GenerationJobDTO,
} from "@/domain/generation";
import type { GenerationQuotaDTO } from "@/domain/quota";

import { isJobPolling } from "@/features/generation/generation-model";

export function generationJobsKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) {
  return [
    "generation",
    "jobs",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;
}

export function generationJobKey(
  workspaceId: string,
  userId: string,
  jobId: string,
) {
  return ["generation", "job", workspaceId, userId, jobId] as const;
}

export function generationQuotaKey(workspaceId: string, userId: string) {
  return ["generation", "quota", workspaceId, userId] as const;
}

export function generationAvailabilityKey(
  workspaceId: string,
  userId: string,
) {
  return ["generation", "availability", workspaceId, userId] as const;
}

export function useGenerationAvailability(enabled = true) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<AiAvailabilityDTO>({
    queryKey: generationAvailabilityKey(session.workspaceId, session.userId),
    enabled: enabled && runtime.mode === "api",
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.knowledge.getGenerationAvailability(signal);
    },
  });
}

export function useGenerationQuota(enabled = true) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<GenerationQuotaDTO>({
    queryKey: generationQuotaKey(session.workspaceId, session.userId),
    enabled: enabled && runtime.mode === "demo",
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.knowledge.getGenerationQuota(signal);
    },
  });
}

export function useEntityGenerationJobs(
  entityRef: EntityRef,
  enabled = true,
) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;

  return useQuery<GenerationJobDTO[]>({
    queryKey: generationJobsKey(
      session.workspaceId,
      session.userId,
      entityRef,
    ),
    enabled,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.knowledge.listGenerationJobs({ target: entityRef }, signal);
    },
  });
}

export function useGenerationJob(jobId: string | null) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  const isApiMode = runtime.mode === "api";
  const [pausedForJobId, setPausedForJobId] = React.useState<string | null>(
    null,
  );
  const previousRef = React.useRef<{
    id: string;
    state: GenerationJobDTO["state"];
    revisionId: string | null;
  } | null>(null);

  React.useEffect(() => {
    if (!jobId || !isApiMode) return;
    // Bound automatic API-mode polling to a five-minute window; the panel
    // offers an explicit refresh after that instead of polling indefinitely.
    const timer = setTimeout(() => setPausedForJobId(jobId), 5 * 60 * 1000);
    return () => clearTimeout(timer);
  }, [jobId, isApiMode]);

  const pollingPaused =
    isApiMode && jobId !== null && pausedForJobId === jobId;

  const query = useQuery<GenerationJobDTO>({
    queryKey: generationJobKey(session.workspaceId, session.userId, jobId ?? "none"),
    enabled: jobId !== null,
    staleTime: 0,
    refetchInterval: (queryState) => {
      const data = queryState.state.data as GenerationJobDTO | undefined;
      if (!data) return false;
      const stillPolling =
        isJobPolling(data) || (isApiMode && data.state === "retry_wait");
      if (!stillPolling) return false;
      if (isApiMode) return pollingPaused ? false : 1500;
      return 300;
    },
    refetchIntervalInBackground: !isApiMode,
    queryFn: async ({ signal }) => {
      if (!jobId) {
        throw new Error("No generation job was requested.");
      }
      await runtime.initialize();
      return runtime.knowledge.getGenerationJob(jobId, signal);
    },
  });

  const data = query.data;
  const state = data?.state ?? null;
  const revisionId = data?.revisionId ?? null;

  React.useEffect(() => {
    if (!data) return;
    const previous = previousRef.current;
    const changed =
      !previous ||
      previous.id !== data.id ||
      previous.state !== data.state ||
      previous.revisionId !== data.revisionId;
    if (!changed) return;
    previousRef.current = {
      id: data.id,
      state: data.state,
      revisionId: data.revisionId,
    };

    void queryClient.invalidateQueries({ queryKey: ["generation", "jobs"] });
    void queryClient.invalidateQueries({ queryKey: ["generation", "quota"] });

    if (data.state === "succeeded") {
      void invalidateGeneratedResearch(queryClient);
    }
  }, [data, queryClient]);

  // Reset transition tracking when a different job is polled.
  React.useEffect(() => {
    previousRef.current = null;
  }, [jobId]);

  const refreshNow = React.useCallback(async () => {
    setPausedForJobId(null);
    return query.refetch();
  }, [query]);

  return { ...query, data, state, revisionId, pollingPaused, refreshNow };
}

function invalidateGeneratedResearch(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["observation-learning"] }),
    queryClient.invalidateQueries({ queryKey: ["research"] }),
    queryClient.invalidateQueries({ queryKey: ["knowledge-entity"] }),
    queryClient.invalidateQueries({ queryKey: ["graph"] }),
    queryClient.invalidateQueries({ queryKey: ["knowledge-search"] }),
    queryClient.invalidateQueries({ queryKey: ["knowledge-archive"] }),
  ]);
}

export function useStartGeneration(entityRef: EntityRef) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (variables: {
      input: CreateGenerationJobInput;
      idempotencyKey: string;
    }): Promise<GenerationJobDTO> => {
      await runtime.initialize();
      return runtime.knowledge.requestGeneration(variables.input, {
        idempotencyKey: variables.idempotencyKey,
      });
    },
    onSuccess: (job) => {
      queryClient.setQueryData(
        generationJobKey(session.workspaceId, session.userId, job.id),
        job,
      );
      void queryClient.invalidateQueries({
        queryKey: generationJobsKey(
          session.workspaceId,
          session.userId,
          entityRef,
        ),
      });
      void queryClient.invalidateQueries({
        queryKey: generationQuotaKey(session.workspaceId, session.userId),
      });
      if (job.state === "succeeded") {
        void invalidateGeneratedResearch(queryClient);
      }
    },
  });
}

export function useCancelGenerationJob(entityRef: EntityRef) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (jobId: string): Promise<GenerationJobDTO> => {
      await runtime.initialize();
      return runtime.knowledge.cancelGenerationJob(jobId);
    },
    onSuccess: (job) => {
      queryClient.setQueryData(
        generationJobKey(session.workspaceId, session.userId, job.id),
        job,
      );
      void queryClient.invalidateQueries({
        queryKey: generationJobsKey(
          session.workspaceId,
          session.userId,
          entityRef,
        ),
      });
      void queryClient.invalidateQueries({
        queryKey: generationQuotaKey(session.workspaceId, session.userId),
      });
    },
  });
}

export function useRetryGenerationJob(entityRef: EntityRef) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (jobId: string): Promise<GenerationJobDTO> => {
      await runtime.initialize();
      return runtime.knowledge.retryGenerationJob(jobId);
    },
    onSuccess: (job) => {
      queryClient.setQueryData(
        generationJobKey(session.workspaceId, session.userId, job.id),
        job,
      );
      void queryClient.invalidateQueries({
        queryKey: generationJobsKey(
          session.workspaceId,
          session.userId,
          entityRef,
        ),
      });
      void queryClient.invalidateQueries({
        queryKey: generationQuotaKey(session.workspaceId, session.userId),
      });
    },
  });
}

export function useResetSimulatedQuota() {
  const runtime = useApplicationRuntime();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (): Promise<void> => {
      const reset = runtime.capabilities.demo?.generation?.resetQuota;
      if (!reset) {
        throw new SymposiumError(
          "unsupported",
          "Simulated quota reset is only available in the IndexedDB demo.",
        );
      }
      await runtime.initialize();
      await reset();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["generation", "quota"],
      });
    },
    onError: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["generation", "quota"],
      });
    },
  });
}
