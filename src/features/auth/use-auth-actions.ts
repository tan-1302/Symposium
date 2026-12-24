"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useGraphDrawStore } from "@/features/playground/state/graph-draw-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { useGraphViewStore } from "@/features/playground/state/graph-view-store";

export function useAuthActions() {
  const runtime = useApplicationRuntime();
  const queryClient = useQueryClient();
  const router = useRouter();

  const clearActorState = React.useCallback(async () => {
    try {
      await queryClient.cancelQueries();
    } catch {
      // Cancellation is best-effort; clearing still isolates the next actor.
    }
    queryClient.clear();
    useGraphSelectionStore.getState().clearSelection();
    useKnowledgeEditorStore.getState().close();
    useKnowledgeEditorStore.getState().closeArchive();
    useGraphViewStore.getState().reset();
    useGraphDrawStore.getState().reset();
  }, [queryClient]);

  const signOut = React.useCallback(async () => {
    await clearActorState();
    await runtime.auth.signOut();
    router.replace("/login");
  }, [clearActorState, router, runtime]);

  return { clearActorState, signOut };
}
