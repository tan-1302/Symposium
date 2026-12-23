"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

import { asAppSession } from "@/adapters/mock/demo-sessions";
import { demoRuntime } from "@/adapters/mock/demo-runtime";
import { ApplicationProvider } from "@/application/runtime/application-provider";
import { useWorkspaceMutationSync } from "@/features/workspace/queries/workspace-mutation-sync";
import type {
  ApplicationRuntime,
  DemoGenerationFault,
  DemoSessionOption,
} from "@/application/runtime/application-runtime";
import { assertDemoWiringAllowed } from "@/config/runtime";

/**
 * Demo composition root. This is the only browser module that imports the
 * IndexedDB runtime. It is guarded against API/production mode.
 */
export function DemoApplicationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  assertDemoWiringAllowed();
  const queryClient = useQueryClient();

  const session = React.useSyncExternalStore(
    demoRuntime.subscribe,
    demoRuntime.getSnapshot,
    demoRuntime.getServerSnapshot,
  );
  useWorkspaceMutationSync(session.workspaceId, session.userId);

  const runtime = React.useMemo<ApplicationRuntime>(() => {
    const sessions: DemoSessionOption[] = demoRuntime
      .getDemoSessionOptions()
      .map((option) => ({
        sessionId: option.sessionId,
        userId: option.userId,
        workspaceId: option.workspaceId,
        displayName: option.displayName,
        workspaceName: option.workspaceName,
      }));

    return {
      mode: "demo",
      session: asAppSession(session),
      knowledge: demoRuntime.createKnowledgeService(session),
      workspace: demoRuntime.createWorkspaceService(session),
      relationshipAliases: demoRuntime.getRelationshipAliases(),
      initialize: () => demoRuntime.initialize(),
      capabilities: {
        demo: {
          sessions,
          switchSession: async (sessionId) => {
            await demoRuntime.switchDemoSession(sessionId);
          },
          resetDemoData: () => demoRuntime.resetDemoData(),
          simulateReadFailure: () => demoRuntime.failNextRead(),
          simulateLayoutWriteFailure: () =>
            demoRuntime.failNextLayoutWriteOnce(),
          simulateResearchWriteFailure: () =>
            demoRuntime.failNextResearchWriteOnce(),
          simulateWorkspaceWriteFailure: () =>
            demoRuntime.failNextWorkspaceWriteOnce(),
          simulateWorkspaceReadFailure: () =>
            demoRuntime.failNextWorkspaceReadOnce(),
          generation: {
            holdBeforePublish: () =>
              demoRuntime.holdGenerationBeforePublish(),
            releaseHeldGeneration: () =>
              demoRuntime.releaseHeldGeneration(),
            failNextGeneration: (fault: DemoGenerationFault) =>
              demoRuntime.failNextGeneration(fault),
            corruptNextFixture: () =>
              demoRuntime.corruptNextGenerationFixture(),
            clearFaults: () => demoRuntime.clearGenerationFaults(),
            snapshot: () => demoRuntime.getGenerationSimulatorSnapshot(),
            setQuotaAllowance: (units: number) =>
              demoRuntime.setGenerationQuotaAllowance(units),
            resetQuota: () => demoRuntime.resetGenerationQuota(),
            clearCache: () => demoRuntime.clearGenerationCache(),
          },
        },
      },
    };
  }, [session]);

  /**
   * Demo-only, read-only test instrumentation. It is mounted solely by the
   * IndexedDB demo composition root (never by API production wiring) and only
   * exposes projections that are already authorized for the active demo
   * session. Browser verification uses it to inspect the real TanStack Query
   * cache and to control deterministic simulation barriers/faults.
   */
  React.useEffect(() => {
    const target = window as unknown as Record<string, unknown>;
    target.__SYMPOSIUM_DEMO__ = {
      generation: {
        holdBeforePublish: () => demoRuntime.holdGenerationBeforePublish(),
        release: () => demoRuntime.releaseHeldGeneration(),
        failNext: (fault: DemoGenerationFault) =>
          demoRuntime.failNextGeneration(fault),
        corruptNextFixture: () =>
          demoRuntime.corruptNextGenerationFixture(),
        clearFaults: () => demoRuntime.clearGenerationFaults(),
        clearCache: () => demoRuntime.clearGenerationCache(),
        status: () => demoRuntime.getGenerationSimulatorSnapshot(),
      },
      quota: {
        setAllowance: (units: number) =>
          demoRuntime.setGenerationQuotaAllowance(units),
        reset: () => demoRuntime.resetGenerationQuota(),
      },
      graph: {
        holdNextRead: () => demoRuntime.holdNextGraphReadOnce(),
        releaseRead: () => demoRuntime.releaseHeldGraphRead(),
        failNextRead: () => demoRuntime.failNextRead(),
      },
      workspace: {
        failNextWrite: () => demoRuntime.failNextWorkspaceWriteOnce(),
        failNextRead: () => demoRuntime.failNextWorkspaceReadOnce(),
        holdNextListRead: () => demoRuntime.holdNextWorkspaceListReadOnce(),
        releaseListRead: () => demoRuntime.releaseHeldWorkspaceListRead(),
      },
      queryCache: () =>
        queryClient.getQueryCache().getAll().map((query) => ({
          queryKey: query.queryKey,
          status: query.state.status,
          fetchStatus: query.state.fetchStatus,
          data: query.state.data ?? null,
          error:
            query.state.error instanceof Error
              ? query.state.error.message
              : null,
        })),
    };
    return () => {
      delete target.__SYMPOSIUM_DEMO__;
    };
  }, [queryClient]);

  return (
    <ApplicationProvider runtime={runtime}>{children}</ApplicationProvider>
  );
}
