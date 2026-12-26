"use client";

import * as React from "react";
import { Check, Grip, LayoutGrid } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  PLAYGROUND_BACKGROUND_OPTIONS,
  usePlaygroundBackground,
  type PlaygroundBackground,
} from "@/features/playground/state/playground-background-store";

function BackgroundIcon({
  variant,
  className,
}: {
  variant: PlaygroundBackground;
  className?: string;
}) {
  return variant === "grid" ? (
    <LayoutGrid className={className} strokeWidth={1.8} aria-hidden="true" />
  ) : (
    <Grip className={className} strokeWidth={1.8} aria-hidden="true" />
  );
}

/**
 * Accessible selector for the shared atmospheric Playground backgrounds.
 * - `panel`: inside the consolidated Playground Appearance popover.
 * - `compact`: legacy floating control (kept for compatibility).
 * - `settings`: option cards inside Settings → Appearance.
 */
export function PlaygroundBackgroundSelector({
  variant = "compact",
  className,
}: {
  variant?: "compact" | "settings" | "panel";
  className?: string;
}) {
  const [value, setValue] = usePlaygroundBackground();

  if (variant === "settings") {
    return (
      <div
        role="group"
        aria-label="Playground background"
        className={cn("grid gap-2.5 sm:grid-cols-2", className)}
      >
        {PLAYGROUND_BACKGROUND_OPTIONS.map((option) => {
          const active = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              data-testid={`settings-background-${option.value}`}
              onClick={() => setValue(option.value)}
              className={cn(
                "background-option group flex items-center gap-3.5 rounded-[12px] border p-3 text-left transition-colors",
                active
                  ? "border-[var(--accent-border)] bg-[var(--surface-selected)]"
                  : "border-hairline bg-surface hover:border-[var(--hairline-strong)]",
              )}
            >
              <span
                aria-hidden="true"
                data-variant={option.value}
                className="background-option-preview"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  <BackgroundIcon
                    variant={option.value}
                    className="size-3.5 text-[var(--accent-ink)]"
                  />
                  <span className="font-serif text-[1.05rem] font-semibold tracking-[-0.015em] text-foreground">
                    {option.label}
                  </span>
                  {active ? (
                    <span className="label-mono rounded-[5px] border border-[var(--accent-border)] px-1.5 py-0.5 text-[9.5px] text-[var(--accent-ink)]">
                      Active
                    </span>
                  ) : null}
                </span>
                <span className="mt-1 block text-caption leading-relaxed text-muted-foreground">
                  {option.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === "panel") {
    return (
      <div
        role="group"
        aria-label="Playground background"
        data-testid="playground-background-selector"
        className={cn("grid grid-cols-2 gap-1.5", className)}
      >
        {PLAYGROUND_BACKGROUND_OPTIONS.map((option) => {
          const active = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              data-testid={`background-${option.value}`}
              onClick={() => setValue(option.value)}
              className={cn(
                "appearance-option",
                active && "is-selected",
              )}
            >
              <BackgroundIcon variant={option.value} className="size-4" />
              <span className="min-w-0 truncate">{option.label}</span>
              {active ? (
                <Check className="ml-auto size-3.5 shrink-0" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="Playground background"
      data-testid="playground-background-selector"
      className={cn(
        "glass-float flex items-center gap-1 rounded-[11px] p-1",
        className,
      )}
    >
      {PLAYGROUND_BACKGROUND_OPTIONS.map((option) => {
        const active = value === option.value;
        return (
          <Button
            key={option.value}
            type="button"
            variant={active ? "default" : "ghost"}
            size="sm"
            className="h-9 gap-1.5 px-2.5"
            aria-pressed={active}
            aria-label={`${option.label} background`}
            data-testid={`background-${option.value}`}
            onClick={() => setValue(option.value)}
          >
            <BackgroundIcon variant={option.value} className="size-4" />
            <span className="hidden sm:inline">{option.label}</span>
          </Button>
        );
      })}
    </div>
  );
}
