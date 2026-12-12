"use client";

import { Waypoints } from "lucide-react";

import { getGraphView } from "@/config/views";
import { useShell } from "@/features/shell/shell-provider";

/**
 * Empty Playground canvas: the drawable plane, instrumentation chrome and the
 * active view label. Nodes, edges, pan/zoom and selection are Phase 03.
 */
export function PlaygroundCanvas() {
  const { view } = useShell();
  const activeView = getGraphView(view);

  return (
    <div className="canvas-grid relative h-full w-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"
      >
        <div className="w-full max-w-sm text-center">
          <span
            data-glass=""
            className="glass mx-auto flex size-10 items-center justify-center rounded-full"
          >
            <Waypoints
              className="size-4 text-muted-foreground"
              strokeWidth={1.5}
            />
          </span>
          <p className="label-mono mt-4 text-subtle-foreground">
            {activeView.label} · {activeView.description}
          </p>
          <h2 className="mt-2 text-[15px] font-medium tracking-[-0.01em] text-foreground">
            Empty canvas
          </h2>
          <p className="mx-auto mt-1.5 max-w-[18rem] text-[13px] leading-relaxed text-muted-foreground">
            Observations and relationships render here once the graph engine
            ships.
          </p>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between px-3 py-2">
        <p className="numeric text-[11px] text-subtle-foreground">
          0 nodes · 0 edges
        </p>
        <p className="numeric text-[11px] text-subtle-foreground">100%</p>
      </div>
    </div>
  );
}
