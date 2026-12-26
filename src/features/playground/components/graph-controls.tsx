"use client";

import * as React from "react";
import { Minus, Plus, Scan } from "lucide-react";
import { useReactFlow, useStore } from "@xyflow/react";

import { cn } from "@/lib/utils";
import { PlaygroundTooltip } from "@/features/playground/components/playground-tooltip";

const ZOOM_STEP_OPTIONS = { duration: 200 } as const;
const FIT_OPTIONS = { padding: 0.16, duration: 300, maxZoom: 1 } as const;

/**
 * Zoom controls and fit-to-screen. Must be mounted inside <ReactFlowProvider>.
 * The component subscribes to the zoom scalar only, so panning the canvas does
 * not re-render it. Rendered as the single bottom-right zoom group.
 */
export function GraphControls({ className }: { className?: string }) {
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const zoom = useStore((state) => state.transform[2]);

  const percentage = Math.round(zoom * 100);

  return (
    <div
      role="group"
      aria-label="Canvas controls"
      className={cn("playground-zoom-group pointer-events-auto", className)}
    >
      <PlaygroundTooltip label="Zoom out">
        <button
          type="button"
          className="playground-zoom-button"
          data-glass=""
          data-pointer=""
          onClick={() => zoomOut(ZOOM_STEP_OPTIONS)}
          aria-label="Zoom out"
        >
          <Minus strokeWidth={1.75} aria-hidden="true" />
        </button>
      </PlaygroundTooltip>

      <output
        aria-label="Current zoom"
        className="numeric playground-zoom-value"
      >
        {percentage}%
      </output>

      <PlaygroundTooltip label="Zoom in">
        <button
          type="button"
          className="playground-zoom-button"
          data-glass=""
          data-pointer=""
          onClick={() => zoomIn(ZOOM_STEP_OPTIONS)}
          aria-label="Zoom in"
        >
          <Plus strokeWidth={1.75} aria-hidden="true" />
        </button>
      </PlaygroundTooltip>

      <span className="playground-zoom-divider" aria-hidden="true" />

      <PlaygroundTooltip label="Fit graph to screen" shortcut="F">
        <button
          type="button"
          className="playground-zoom-button"
          data-glass=""
          data-pointer=""
          onClick={() => fitView(FIT_OPTIONS)}
          aria-label="Fit graph to screen"
          aria-keyshortcuts="F"
        >
          <Scan strokeWidth={1.75} aria-hidden="true" />
        </button>
      </PlaygroundTooltip>
    </div>
  );
}
