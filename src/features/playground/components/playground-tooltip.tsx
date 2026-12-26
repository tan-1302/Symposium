"use client";

import * as React from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

let suppressed = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Suppresses Playground tooltips while a graph gesture (node drag, pan,
 * Self-String endpoint pick) is in progress so floating labels never obscure
 * the canvas mid-drag.
 */
export function suppressPlaygroundTooltips(): void {
  if (suppressed) return;
  suppressed = true;
  emit();
}

export function releasePlaygroundTooltips(): void {
  if (!suppressed) return;
  suppressed = false;
  emit();
}

export function usePlaygroundTooltipsSuppressed(): boolean {
  return React.useSyncExternalStore(
    subscribe,
    () => suppressed,
    () => false,
  );
}

/**
 * Accessible tooltip for icon-only Playground controls. Opens on pointer
 * hover and keyboard focus after a short delay, renders through a portal
 * (never clipped by HUD containers), avoids viewport collisions and ignores
 * pointer events so it cannot block clicks or drags.
 */
export function PlaygroundTooltip({
  label,
  shortcut,
  side = "top",
  align = "center",
  children,
}: {
  label: string;
  shortcut?: string;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  children: React.ReactElement;
}) {
  const [open, setOpen] = React.useState(false);
  const isSuppressed = usePlaygroundTooltipsSuppressed();

  return (
    <Tooltip
      open={open && !isSuppressed}
      onOpenChange={setOpen}
      delayDuration={140}
      disableHoverableContent
    >
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side={side}
        align={align}
        sideOffset={8}
        collisionPadding={12}
        hideWhenDetached
        className="pointer-events-none rounded-[9px] px-2.5 py-1.5 text-caption leading-snug text-foreground shadow-[var(--glass-float-shadow)]"
      >
        <span>{label}</span>
        {shortcut ? (
          <span className="ml-1.5 font-mono text-[10px] text-subtle-foreground">
            {shortcut}
          </span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}
