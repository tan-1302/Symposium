"use client";

import { Check } from "lucide-react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTheme } from "@/features/theme/theme-provider";
import { THEMES, type ThemeName } from "@/features/theme/theme";
import { cn } from "@/lib/utils";

/**
 * Small token-driven swatch. The nested `data-theme` attribute re-scopes the
 * semantic CSS variables, so each swatch renders in the theme it represents
 * without hard-coded hex values in components.
 */
function ThemeDot({ name }: { name: ThemeName }) {
  return (
    <span
      aria-hidden="true"
      data-theme={name}
      className="flex size-3.5 shrink-0 items-center justify-center rounded-full border border-hairline-strong bg-canvas"
    >
      <span className="block size-1.5 rounded-full bg-foreground/80" />
    </span>
  );
}

interface ThemeSwitcherProps {
  /** Segmented control (sidebar, mobile sheet), icon rail or preview cards. */
  variant?: "segmented" | "rail" | "cards";
  className?: string;
}

/**
 * Accessible application-wide theme selector. Every option is a toggle button
 * with `aria-pressed`, a visible label or tooltip, and a focus ring; changes
 * persist locally and apply instantly.
 */
export function ThemeSwitcher({
  variant = "segmented",
  className,
}: ThemeSwitcherProps) {
  const { theme, setTheme } = useTheme();

  if (variant === "rail") {
    return (
      <div
        role="group"
        aria-label="Appearance theme"
        className={cn("flex flex-col items-center gap-1.5", className)}
      >
        {THEMES.map((option) => {
          const active = option.value === theme;
          return (
            <Tooltip key={option.value}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  data-glass=""
                  aria-pressed={active}
                  aria-label={`${option.label} theme`}
                  onClick={() => setTheme(option.value)}
                  className={cn(
                    "flex size-11 items-center justify-center rounded-full outline-none",
                    "transition-[background-color,box-shadow,transform,color] duration-150",
                    "focus-ring active:scale-95",
                    active
                      ? "glass text-foreground"
                      : "text-muted-foreground glass-nav",
                  )}
                >
                  <ThemeDot name={option.value} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">{option.label}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    );
  }

  if (variant === "cards") {
    return (
      <div
        role="group"
        aria-label="Appearance theme"
        className={cn("grid gap-3 sm:grid-cols-3", className)}
      >
        {THEMES.map((option) => {
          const active = option.value === theme;
          return (
            <button
              key={option.value}
              type="button"
              data-glass=""
              aria-pressed={active}
              onClick={() => setTheme(option.value)}
              className={cn(
                "group flex flex-col gap-3 rounded-2xl border p-4 text-left outline-none",
                "transition-[transform,box-shadow,background-color,border-color] duration-200 ease-[var(--ease-spring)]",
                "focus-ring hover:-translate-y-0.5",
                active
                  ? "glass border-foreground/30"
                  : "border-hairline bg-surface/60 hover:border-hairline-strong hover:bg-surface-hover/60",
              )}
            >
              <span
                aria-hidden="true"
                data-theme={option.value}
                className="relative flex h-24 flex-col justify-end gap-2 overflow-hidden rounded-xl border border-hairline bg-canvas p-3"
              >
                <span className="absolute inset-x-0 top-0 h-9 bg-surface/70" />
                <span className="absolute inset-x-0 top-0 h-9 border-b border-hairline" />
                <span className="relative flex items-center gap-2">
                  <span className="h-2 w-10 rounded-full bg-foreground/80" />
                  <span className="h-2 w-6 rounded-full bg-hairline-strong" />
                </span>
                <span className="relative block rounded-lg border border-hairline-strong bg-surface px-2.5 py-2 shadow-sm">
                  <span className="block h-1.5 w-16 rounded-full bg-foreground/70" />
                  <span className="mt-1.5 block h-1.5 w-10 rounded-full bg-hairline-strong" />
                </span>
              </span>

              <span className="flex items-center justify-between gap-2">
                <span className="text-ui-lg font-medium tracking-[-0.01em] text-foreground">
                  {option.label}
                </span>
                {active ? (
                  <span className="flex size-6 items-center justify-center rounded-full border border-hairline-strong bg-surface text-foreground">
                    <Check
                      className="size-3.5"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </span>
                ) : null}
              </span>
              <span className="text-ui-sm leading-relaxed text-muted-foreground">
                {option.description}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="Appearance theme"
      className={cn(
        "glass-track flex items-center gap-1 rounded-2xl p-1",
        className,
      )}
    >
      {THEMES.map((option) => {
        const active = option.value === theme;
        return (
          <button
            key={option.value}
            type="button"
            data-glass=""
            aria-pressed={active}
            aria-label={`${option.label} theme`}
            title={option.description}
            onClick={() => setTheme(option.value)}
            className={cn(
              "flex h-10 min-w-0 flex-1 items-center justify-center rounded-xl px-2",
              "text-[13px] font-medium tracking-[-0.01em] outline-none",
              "transition-[background-color,box-shadow,transform,color] duration-150",
              "focus-ring active:scale-[0.97]",
              active
                ? "glass text-foreground"
                : "text-muted-foreground hover:bg-surface-hover/60 hover:text-foreground",
            )}
          >
            <span className="truncate">{option.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}

