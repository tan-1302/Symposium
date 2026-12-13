"use client";

import * as React from "react";
import { Minus, Plus, Scan } from "lucide-react";
import { useReactFlow, useStore } from "@xyflow/react";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

const ZOOM_STEP_OPTIONS = { duration: 160 } as const;
const FIT_OPTIONS = { padding: 0.18, duration: 260, maxZoom: 1.1 } as const;

/**
 * Zoom controls and fit-to-screen. Must be mounted inside <ReactFlowProvider>.
 * The component subscribes to the zoom scalar only, so panning the canvas does
 * not re-render it.
 */
export function GraphControls({ className }: { className?: string }) {
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const zoom = useStore((state) => state.transform[2]);

  const percentage = Math.round(zoom * 100);

  return (
    <div
      role="group"
      aria-label="Canvas controls"
      className={cn(
        "glass pointer-events-auto flex items-center gap-0.5 rounded-full p-1",
        className,
      )}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => zoomOut(ZOOM_STEP_OPTIONS)}
        aria-label="Zoom out"
        title="Zoom out"
      >
        <Minus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
      </Button>

      <output
        aria-label="Current zoom"
        className="numeric w-11 text-center text-[11px] text-muted-foreground"
      >
        {percentage}%
      </output>

      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => zoomIn(ZOOM_STEP_OPTIONS)}
        aria-label="Zoom in"
        title="Zoom in"
      >
        <Plus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
      </Button>

      <Separator orientation="vertical" className="mx-0.5 h-3.5" />

      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => fitView(FIT_OPTIONS)}
        aria-label="Fit graph to screen"
        title="Fit graph to screen (F)"
        aria-keyshortcuts="F"
      >
        <Scan className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
      </Button>
    </div>
  );
}
