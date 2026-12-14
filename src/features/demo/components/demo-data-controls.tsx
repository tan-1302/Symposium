"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDemoRuntime, useDemoSession } from "@/features/demo/app-providers";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";

/**
 * Development-only demo controls. Switching identities or resetting data
 * clears the query cache and transient selection; nothing here is security.
 */
export function DemoDataControls() {
  const runtime = useDemoRuntime();
  const session = useDemoSession();
  const queryClient = useQueryClient();
  const clearSelection = useGraphSelectionStore((state) => state.clearSelection);
  const [confirmingReset, setConfirmingReset] = React.useState(false);
  const sessions = runtime.getDemoSessionOptions();

  async function switchSession(sessionId: string) {
    if (sessionId === session.sessionId) return;
    // Clear the previous scope before notifying the new session so the new
    // query is created after the cache reset rather than being cancelled by it.
    queryClient.clear();
    clearSelection();
    await runtime.switchDemoSession(sessionId);
  }

  async function resetDemo() {
    await runtime.resetDemoData();
    clearSelection();
    await queryClient.invalidateQueries({ queryKey: ["graph"] });
    setConfirmingReset(false);
  }

  function simulateFailure() {
    runtime.failNextRead();
    queryClient.invalidateQueries({ queryKey: ["graph"] });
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
              variant={option.sessionId === session.sessionId ? "secondary" : "ghost"}
              size="sm"
              className="justify-between"
              aria-pressed={option.sessionId === session.sessionId}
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
        </div>
      </div>
    </details>
  );
}
