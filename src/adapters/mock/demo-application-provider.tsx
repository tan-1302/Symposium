"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

import {
  DEMO_AUTH_STORAGE_KEY,
  DEMO_SESSION_STORAGE_KEY,
  demoRuntime,
} from "@/adapters/mock/demo-runtime";
import { ApplicationProvider } from "@/application/runtime/application-provider";
import { useWorkspaceMutationSync } from "@/features/workspace/queries/workspace-mutation-sync";
import type {
  ApplicationRuntime,
  DemoGenerationFault,
  DemoSessionOption,
} from "@/application/runtime/application-runtime";
import type { AuthServiceApi } from "@/application/services/auth-service";
import type { AppSession } from "@/domain/identity";
import { assertDemoWiringAllowed } from "@/config/runtime";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useGraphDrawStore } from "@/features/playground/state/graph-draw-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { useGraphViewStore } from "@/features/playground/state/graph-view-store";

const GUEST_USER_ID = "00000000-0000-4000-8000-000000000000";
const GUEST_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001";
const GUEST_SESSION: AppSession = {
  userId: GUEST_USER_ID,
  workspaceId: GUEST_WORKSPACE_ID,
  role: "owner",
  displayName: "Signed out",
  workspaceName: "Signed out",
};

const demoAuthService: AuthServiceApi = {
  getState: () => demoRuntime.getAuthSnapshot(),
  refreshAuthorization: async () => {
    await demoRuntime.refreshAuthorizationFromPersistence();
    return demoRuntime.getAuthSnapshot();
  },
  listDemoAccounts: () => demoRuntime.listDemoAccounts(),
  signIn: (input) => demoRuntime.signIn(input),
  register: (input) => demoRuntime.register(input),
  signOut: () => demoRuntime.signOut(),
  expireSession: () => demoRuntime.expireSession(),
  requestPasswordReset: (input) =>
    Promise.resolve(demoRuntime.requestPasswordReset(input)),
};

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

  const authState = React.useSyncExternalStore(
    demoRuntime.subscribeAuth,
    demoRuntime.getAuthSnapshot,
    demoRuntime.getAuthServerSnapshot,
  );

  React.useEffect(() => {
    void demoRuntime
      .initialize()
      .then(() => demoRuntime.restoreAuthFromStorage())
      .catch(() => undefined);
  }, []);

  // Cross-tab account/session synchronization.
  React.useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (
        event.key !== DEMO_AUTH_STORAGE_KEY &&
        event.key !== DEMO_SESSION_STORAGE_KEY
      ) {
        return;
      }
      void demoRuntime.restoreAuthFromStorage().catch(() => undefined);
    }
    function revalidateAuthorization() {
      void demoRuntime
        .refreshAuthorizationFromPersistence()
        .catch(() => undefined);
    }
    function onVisibilityChange() {
      if (document.visibilityState === "visible") revalidateAuthorization();
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", revalidateAuthorization);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", revalidateAuthorization);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const authenticatedAccount =
    authState.status === "authenticated" ? authState.account : null;
  const effectiveSession = React.useMemo<AppSession>(
    () =>
      authenticatedAccount
        ? {
            userId: authenticatedAccount.userId,
            workspaceId: authenticatedAccount.workspaceId,
            role: "owner",
            displayName: authenticatedAccount.displayName,
            workspaceName: authenticatedAccount.workspaceName,
          }
        : GUEST_SESSION,
    [authenticatedAccount],
  );
  useWorkspaceMutationSync(
    effectiveSession.workspaceId,
    effectiveSession.userId,
  );

  // Cancel outstanding requests, clear actor-scoped caches and reset transient
  // selection/editor state synchronously when the actor/workspace changes or
  // the session ends. Subscribing directly (rather than clearing in a passive
  // effect) guarantees the reset happens before React renders the next scope's
  // queries, so newly created queries are never cancelled by a late reset.
  React.useEffect(() => {
    const scopeOf = (state: typeof authState): string | null =>
      state.status === "authenticated"
        ? `${state.account.userId}:${state.account.workspaceId}`
        : null;
    let lastScope = scopeOf(demoRuntime.getAuthSnapshot());
    return demoRuntime.subscribe(() => {
      const nextScope = scopeOf(demoRuntime.getAuthSnapshot());
      if (lastScope !== null && lastScope !== nextScope) {
        void queryClient.cancelQueries().catch(() => undefined);
        queryClient.clear();
        useGraphSelectionStore.getState().clearSelection();
        useKnowledgeEditorStore.getState().close();
        useKnowledgeEditorStore.getState().closeArchive();
        useGraphViewStore.getState().reset();
        useGraphDrawStore.getState().reset();
      }
      lastScope = nextScope;
    });
  }, [queryClient]);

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
      session: effectiveSession,
      authState,
      auth: demoAuthService,
      knowledge: demoRuntime.createKnowledgeService(effectiveSession),
      workspace: demoRuntime.createWorkspaceService(effectiveSession),
      account: demoRuntime.createAccountService(effectiveSession),
      admin: demoRuntime.createAdminService(effectiveSession.userId),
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
  }, [authState, effectiveSession]);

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
      auth: {
        expire: () => demoRuntime.expireSession(),
        restore: () => demoRuntime.restoreAuthFromStorage(),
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
