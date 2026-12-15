"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";

/**
 * Demo-only controls. Application features do not import the demo runtime:
 * capabilities are optional on the adapter-neutral runtime context.
 */
export function DemoDataControls() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const demo = runtime.capabilities.demo;
  const queryClient = useQueryClient();
  const clearSelection = useGraphSelectionStore((state) => state.clearSelection);
  const [confirmingReset, setConfirmingReset] = React.useState(false);

  if (!demo) return null;

  const demoCapabilities = demo;
  const sessions = demoCapabilities.sessions;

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
    await demoCapabilities.switchSession(sessionId);
  }

  async function resetDemo() {
    await demoCapabilities.resetDemoData();
    clearSelection();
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

  return (
    <details className="pointer-events-auto group w-full max-w-[260px]">
      <summary className="glass flex cursor-pointer list-none items-center justify-between gap-2 rounded-full px-2.5 py-1">
        <span className="label-mono text-subtle-foreground">
          Demo · IndexedDB
        </span>
        <span className="truncate text-[11px] text-muted-foreground">
          {session.displayName}
        </span>
      </summary>

      <div className="glass-panel mt-2 rounded-xl p-2">
        <p className="label-mono px-1 pb-1 text-subtle-foreground">Sessions</p>
        <div className="flex flex-col gap-1">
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

        <div className="mt-2 border-t border-hairline pt-2">
          {confirmingReset ? (
            <div className="flex items-center gap-1">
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
        </div>
      </div>
    </details>
  );
}
