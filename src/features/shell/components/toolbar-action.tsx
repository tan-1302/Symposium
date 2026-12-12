"use client";

import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface ToolbarActionProps {
  label: string;
  icon: LucideIcon;
  /** Keyboard hint rendered in the tooltip. */
  shortcut?: string;
  /** Shown after the label, e.g. the milestone that delivers the action. */
  hint?: string;
  onClick?: () => void;
  disabled?: boolean;
  /** Extra responsive classes, e.g. `hidden md:inline-flex`. */
  className?: string;
}

/**
 * Icon-only toolbar control with a tooltip legend. Disabled actions stay
 * visible (the shell shows the real information architecture) but announce
 * the milestone that will wire them up.
 */
export function ToolbarAction({
  label,
  icon: Icon,
  shortcut,
  hint,
  onClick,
  disabled,
  className,
}: ToolbarActionProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn("inline-flex", className)}>
          <Button
            variant="secondary"
            size="icon-sm"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
          >
            <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="flex items-center gap-1.5">
        <span>{label}</span>
        {shortcut ? <Kbd>{shortcut}</Kbd> : null}
        {hint ? <span className="text-subtle-foreground">· {hint}</span> : null}
      </TooltipContent>
    </Tooltip>
  );
}
