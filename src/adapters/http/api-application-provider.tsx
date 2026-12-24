"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

import { ApplicationProvider } from "@/application/runtime/application-provider";
import type { ApplicationRuntime } from "@/application/runtime/application-runtime";
import type { UUID } from "@/domain/contracts";
import { ApiRuntime } from "@/adapters/http/api-runtime";
import { useWorkspaceMutationSync } from "@/features/workspace/queries/workspace-mutation-sync";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useGraphDrawStore } from "@/features/playground/state/graph-draw-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { useGraphViewStore } from "@/features/playground/state/graph-view-store";
import { assertApiWiringAllowed, getRuntimeConfiguration } from "@/config/runtime";

const SHARED_RUNTIME_KEY = "__SYMPOSIUM_API_RUNTIME__";

interface SharedRuntimeSlot {
  readonly baseUrl: string;
  readonly runtime: ApiRuntime;
}

function getSharedApiRuntime(apiBaseUrl: string): ApiRuntime {
  // Never share runtime state across server-side renders/requests.
  if (typeof window === "undefined") {
    return new ApiRuntime({ apiBaseUrl });
  }
  const target = window as unknown as Record<string, unknown>;
  const existing = target[SHARED_RUNTIME_KEY] as SharedRuntimeSlot | undefined;
  if (existing?.baseUrl === apiBaseUrl) return existing.runtime;
  const runtime = new ApiRuntime({ apiBaseUrl });
  target[SHARED_RUNTIME_KEY] = { baseUrl: apiBaseUrl, runtime } satisfies SharedRuntimeSlot;
  return runtime;
}

export function ApiApplicationProvider({
  children,
  apiBaseUrl,
  runtimeOverride,
}: {
  children: React.ReactNode;
  apiBaseUrl?: string;
  runtimeOverride?: ApiRuntime;
}) {
  const queryClient = useQueryClient();
  const runtime = React.useMemo<ApiRuntime>(() => {
    if (runtimeOverride) return runtimeOverride;
    const configuration = getRuntimeConfiguration();
    assertApiWiringAllowed(configuration);
    const resolvedBaseUrl = apiBaseUrl ?? configuration.apiBaseUrl;
    if (!resolvedBaseUrl) {
      throw new Error(
        "API mode requires NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL. Refusing to fall back to demo data.",
      );
    }
    return getSharedApiRuntime(resolvedBaseUrl);
  }, [apiBaseUrl, runtimeOverride]);

  const authState = React.useSyncExternalStore(
    runtime.subscribeAuth,
    runtime.getAuthSnapshot,
    runtime.getAuthServerSnapshot,
  );

  React.useEffect(() => {
    void runtime.initialize().catch(() => undefined);
  }, [runtime]);

  React.useEffect(() => {
    function revalidateAuthorization() {
      void runtime.refreshAuthorization().catch(() => undefined);
    }
    function onVisibilityChange() {
      if (document.visibilityState === "visible") revalidateAuthorization();
    }
    window.addEventListener("focus", revalidateAuthorization);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", revalidateAuthorization);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [runtime]);

  const effectiveSession = runtime.getSnapshot();
  useWorkspaceMutationSync(
    effectiveSession.workspaceId,
    effectiveSession.userId,
  );

  React.useEffect(() => {
    const scopeOf = (state: typeof authState): string | null =>
      state.status === "authenticated"
        ? `${state.account.userId}:${state.account.workspaceId}`
        : null;
    let lastScope = scopeOf(runtime.getAuthSnapshot());
    return runtime.subscribe(() => {
      const nextScope = scopeOf(runtime.getAuthSnapshot());
      if (lastScope !== null || nextScope !== null) {
        if (lastScope !== nextScope) {
          void queryClient.cancelQueries().catch(() => undefined);
          queryClient.clear();
          useGraphSelectionStore.getState().clearSelection();
          useKnowledgeEditorStore.getState().close();
          useKnowledgeEditorStore.getState().closeArchive();
          useGraphViewStore.getState().reset();
          useGraphDrawStore.getState().reset();
        }
      }
      lastScope = nextScope;
    });
  }, [queryClient, runtime]);

  const runtimeValue = React.useMemo<ApplicationRuntime>(
    () => ({
      mode: "api",
      session: effectiveSession,
      authState,
      auth: runtime.authClient,
      knowledge: runtime.createKnowledgeService(effectiveSession),
      workspace: runtime.createWorkspaceService(effectiveSession),
      account: runtime.createAccountService(effectiveSession),
      admin: runtime.createAdminService(effectiveSession.userId as UUID),
      relationshipAliases: runtime.getRelationshipAliases(),
      initialize: () => runtime.initialize(),
      capabilities: {},
    }),
    [authState, effectiveSession, runtime],
  );

  return (
    <ApplicationProvider runtime={runtimeValue}>
      {children}
    </ApplicationProvider>
  );
}
