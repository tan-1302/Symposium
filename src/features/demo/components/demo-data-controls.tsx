"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { isSimulatedQuotaResetBlockedError } from "@/domain/quota";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useGraphDrawStore } from "@/features/playground/state/graph-draw-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { useGraphViewStore } from "@/features/playground/state/graph-view-store";

/**
 * Demo-only controls. Application features do not import the demo runtime:
 * capabilities are optional on the adapter-neutral runtime context.
 */
export function DemoDataControls({
  inline = false,
}: {
  inline?: boolean;
} = {}) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const demo = runtime.capabilities.demo;
  const queryClient = useQueryClient();
  const clearSelection = useGraphSelectionStore((state) => state.clearSelection);
  const [confirmingReset, setConfirmingReset] = React.useState(false);
  const [generationNotice, setGenerationNotice] = React.useState<string | null>(
    null,
  );

  if (!demo) return null;

  const demoCapabilities = demo;
  const sessions = demoCapabilities.sessions;
  const generationControls = demoCapabilities.generation;

  async function switchSession(sessionId: string) {
    if (
      sessionId ===
      demoCapabilities.sessions.find(
        (item) => item.userId === session.userId,
      )?.sessionId
    ) {
      return;
    }
    // Clear the previous scope before notifying the new session so the new
    // query is created after the cache reset rather than being cancelled by it.
    queryClient.clear();
    clearSelection();
    useKnowledgeEditorStore.getState().close();
    useKnowledgeEditorStore.getState().closeArchive();
    useGraphViewStore.getState().reset();
    useGraphDrawStore.getState().reset();
    await demoCapabilities.switchSession(sessionId);
  }

  async function resetDemo() {
    await demoCapabilities.resetDemoData();
    clearSelection();
    useKnowledgeEditorStore.getState().close();
    useKnowledgeEditorStore.getState().closeArchive();
    useGraphViewStore.getState().reset();
    useGraphDrawStore.getState().reset();
    // Drop every cached scope (graph views, entity details, archive previews
    // and local search) so a reset can never show pre-reset data.
    queryClient.clear();
    setConfirmingReset(false);
  }

  function simulateFailure() {
    demoCapabilities.simulateReadFailure();
    queryClient.invalidateQueries({ queryKey: ["graph"] });
  }

  function simulateLayoutFailure() {
    demoCapabilities.simulateLayoutWriteFailure();
  }

  function simulateResearchFailure() {
    demoCapabilities.simulateResearchWriteFailure();
  }

  async function resetSimulatedQuota() {
    if (!generationControls) return;
    try {
      await generationControls.resetQuota();
      setGenerationNotice(null);
      await queryClient.invalidateQueries({ queryKey: ["generation", "quota"] });
    } catch (error) {
      setGenerationNotice(
        isSimulatedQuotaResetBlockedError(error)
          ? "Simulated quota reset unavailable: complete or cancel pending generation reservations first."
          : "Simulated quota reset failed. Existing research was not changed.",
      );
    }
  }

  const content = (
    <>
      <p className="label-mono px-1 pb-1.5 text-subtle-foreground">Sessions</p>
        <div className="flex flex-col gap-1.5">
          {sessions.map((option) => (
            <Button
              key={option.sessionId}
              variant={option.userId === session.userId ? "secondary" : "ghost"}
              size="sm"
              className="justify-between"
              aria-pressed={option.userId === session.userId}
              onClick={() => switchSession(option.sessionId)}
            >
              <span>{option.displayName}</span>
              <Badge tone="outline">Demo</Badge>
            </Button>
          ))}
        </div>

        <div className="mt-3 border-t border-hairline pt-3">
          {confirmingReset ? (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={resetDemo}>
                Confirm reset
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmingReset(false)}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => setConfirmingReset(true)}
            >
              Reset demo data
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onClick={simulateFailure}
          >
            Simulate read failure
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onClick={simulateLayoutFailure}
          >
            Simulate layout write failure
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onClick={simulateResearchFailure}
          >
            Simulate research save failure
          </Button>
          {generationControls ? (
            <>
              <p className="label-mono px-1 pb-1.5 pt-3 text-subtle-foreground">
                Simulated generation
              </p>
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() =>
                  generationControls.failNextGeneration("validation")
                }
              >
                Fail next validation
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() =>
                  generationControls.failNextGeneration("publication")
                }
              >
                Fail next publication
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => generationControls.holdBeforePublish()}
              >
                Hold publication barrier
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => generationControls.releaseHeldGeneration()}
              >
                Release publication barrier
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => void resetSimulatedQuota()}
              >
                Reset simulated quota
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => void generationControls.clearCache()}
              >
                Clear simulated cache
              </Button>
              {generationNotice ? (
                <p
                  role="status"
                  data-testid="demo-generation-notice"
                  className="px-1 pt-1 text-caption leading-relaxed text-muted-foreground"
                >
                  {generationNotice}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
    </>
  );

  if (inline) {
    return (
      <div
        className="scrollbar-subtle mt-3 max-h-[46vh] overflow-y-auto border-t border-hairline pt-3 pr-1"
        data-testid="demo-controls-panel"
      >
        {content}
      </div>
    );
  }

  return (
    <details className="pointer-events-auto group w-full max-w-[300px]">
      <summary
        className="glass flex h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-full px-3.5"
        data-testid="demo-controls-summary"
      >
        <span className="label-mono text-subtle-foreground">
          Demo · IndexedDB
        </span>
        <span className="truncate text-ui-sm text-muted-foreground">
          {session.displayName}
        </span>
      </summary>

      <div className="glass-floating motion-pop-enter mt-2 rounded-2xl p-3">
        {content}
      </div>
    </details>
  );
}
