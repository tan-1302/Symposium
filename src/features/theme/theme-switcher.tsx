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
function ThemeDot({ name, className }: { name: ThemeName; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-theme={name}
      className={cn(
        "relative flex size-3 shrink-0 items-center justify-center overflow-hidden rounded-full border border-hairline-strong bg-canvas",
        className,
      )}
    >
      <span className="absolute inset-y-0 left-0 w-1/2 bg-surface" />
      <span className="relative block size-1.5 rounded-full bg-[var(--accent)]" />
    </span>
  );
}

/**
 * Representative miniature of the actual interface: editorial title, accent
 * rule, constellation graph and a filled action chip, all rendered with the
 * target theme's own semantic tokens via nested `data-theme`.
 */
function ThemePreview({ name }: { name: ThemeName }) {
  return (
    <span
      aria-hidden="true"
      data-theme={name}
      className="relative flex h-[118px] w-full flex-col justify-between overflow-hidden rounded-[10px] border border-hairline bg-canvas p-3 text-foreground"
    >
      <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(85%_70%_at_82%_0%,var(--atmosphere-glow),transparent_65%)]" />
      <span className="relative flex items-center justify-between">
        <span className="flex items-center gap-1.5">
          <span className="block size-2 rounded-[3px] bg-foreground" />
          <span className="font-mono text-[8px] tracking-[0.12em] text-subtle-foreground uppercase">
            Vol. 01
          </span>
        </span>
        <span className="flex items-center gap-1">
          <span className="block h-1 w-5 rounded-full bg-hairline-strong" />
          <span className="block h-1 w-3 rounded-full bg-hairline" />
        </span>
      </span>

      <span className="relative flex items-end justify-between gap-2">
        <span className="min-w-0">
          <span className="block h-[2px] w-5 bg-[var(--accent)]" />
          <span className="mt-1.5 block font-serif text-[13px] leading-[1.05] font-semibold tracking-[-0.02em] text-foreground">
            Curiosity,
            <br />
            observed.
          </span>
        </span>
        <svg viewBox="0 0 88 46" className="h-[46px] w-[88px] shrink-0">
          <line x1="12" y1="32" x2="40" y2="12" stroke="var(--edge-muted)" strokeWidth="0.9" />
          <line x1="40" y1="12" x2="72" y2="22" stroke="var(--edge-stroke)" strokeWidth="0.9" />
          <line x1="40" y1="12" x2="54" y2="38" stroke="var(--edge-muted)" strokeWidth="0.9" strokeDasharray="3 2.4" />
          <line x1="12" y1="32" x2="54" y2="38" stroke="var(--edge-muted)" strokeWidth="0.8" />
          <circle cx="12" cy="32" r="3.4" fill="var(--node-surface)" stroke="var(--node-border)" strokeWidth="1.2" />
          <circle cx="72" cy="22" r="3" fill="var(--node-surface)" stroke="var(--node-border)" strokeWidth="1.2" />
          <circle cx="54" cy="38" r="2.6" fill="var(--node-surface)" stroke="var(--node-border)" strokeWidth="1.1" strokeDasharray="2 1.6" />
          <circle cx="40" cy="12" r="4.6" fill="var(--web-node-selected)" />
          <circle cx="40" cy="12" r="7.4" fill="none" stroke="var(--web-node-selected)" strokeOpacity="0.35" strokeWidth="0.9" />
        </svg>
      </span>

      <span className="relative flex items-center justify-between gap-2">
        <span className="flex items-center gap-1">
          <span className="block h-1.5 w-9 rounded-full bg-hairline-strong" />
          <span className="block h-1.5 w-4 rounded-full bg-hairline" />
        </span>
        <span className="inline-flex h-5 items-center rounded-[5px] bg-[var(--button-primary-fill)] px-2 font-mono text-[7px] font-semibold tracking-[0.08em] text-[var(--button-primary-text)] uppercase">
          Observe
        </span>
      </span>
    </span>
  );
}

/** Compact palette strip for the cards (representative starting colours). */
function PaletteStrip({
  preview,
}: {
  preview: {
    canvas: string;
    surface: string;
    ink: string;
    accent: string;
  };
}) {
  return (
    <span aria-hidden="true" className="flex items-center gap-1">
      {[preview.canvas, preview.surface, preview.ink, preview.accent].map(
        (colour, index) => (
          <span
            key={`${colour}-${index}`}
            className="block size-2.5 rounded-full border border-hairline-strong"
            style={{ backgroundColor: colour }}
          />
        ),
      )}
    </span>
  );
}

interface ThemeSwitcherProps {
  /** Segmented grid (sidebar, auth, mobile sheet), icon rail or preview cards. */
  variant?: "segmented" | "rail" | "cards";
  className?: string;
}

/**
 * Accessible application-wide theme selector for all nine themes. Every option
 * is a toggle button with `aria-pressed`, an accessible label, and a visible
 * focus ring; changes persist locally and apply instantly.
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
        className={cn("grid grid-cols-2 gap-1.5", className)}
      >
        {THEMES.map((option) => {
          const active = option.value === theme;
          return (
            <Tooltip key={option.value}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  data-glass=""
                  data-pointer=""
                  aria-pressed={active}
                  aria-label={`${option.label} theme`}
                  onClick={() => setTheme(option.value)}
                  className={cn(
                    "pointer-lit relative flex size-6 items-center justify-center rounded-[7px] outline-none",
                    "transition-[background-color,box-shadow,transform,color] duration-150",
                    "focus-ring active:scale-95",
                    active
                      ? "glass ring-1 ring-[var(--accent-border)]"
                      : "hover:bg-tint",
                  )}
                >
                  <ThemeDot name={option.value} className="size-3" />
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
        className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", className)}
      >
        {THEMES.map((option) => {
          const active = option.value === theme;
          return (
            <button
              key={option.value}
              type="button"
              data-glass=""
              data-pointer=""
              aria-pressed={active}
              aria-label={`${option.label} theme — ${option.identity}`}
              onClick={() => setTheme(option.value)}
              className={cn(
                "group pointer-lit relative flex flex-col gap-3 overflow-hidden rounded-[14px] border p-3.5 text-left outline-none",
                "transition-[transform,box-shadow,background-color,border-color] duration-200 ease-[var(--ease-spring)]",
                "focus-ring hover:-translate-y-0.5",
                active
                  ? "glass border-[var(--accent-border)] shadow-[var(--glass-panel-shadow)]"
                  : "border-hairline bg-surface/70 hover:border-hairline-strong hover:bg-surface-hover/70",
              )}
            >
              <ThemePreview name={option.value} />

              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="block font-serif text-[1.15rem] leading-tight font-semibold tracking-[-0.02em] text-foreground">
                    {option.label}
                  </span>
                  <span className="mt-1 block font-mono text-[9.5px] tracking-[0.12em] text-subtle-foreground uppercase">
                    {option.identity}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <PaletteStrip preview={option.preview} />
                  {active ? (
                    <span className="flex size-6 items-center justify-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                      <Check
                        className="size-3.5"
                        strokeWidth={2.2}
                        aria-hidden="true"
                      />
                    </span>
                  ) : null}
                </span>
              </span>
              <span className="text-caption leading-relaxed text-muted-foreground">
                {option.description}
              </span>
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-[2px] bg-[var(--accent)]"
                />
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
      aria-label="Appearance theme"
      className={cn(
        "glass-track grid grid-cols-3 gap-1 rounded-[12px] p-1",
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
            data-pointer=""
            aria-pressed={active}
            aria-label={`${option.label} theme`}
            title={option.description}
            onClick={() => setTheme(option.value)}
            className={cn(
              "pointer-lit relative flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-[8px] px-1.5",
              "text-[10.5px] leading-none font-medium tracking-[-0.005em] outline-none",
              "transition-[background-color,box-shadow,transform,color] duration-150",
              "focus-ring active:scale-[0.97]",
              active
                ? "glass text-foreground shadow-none"
                : "text-muted-foreground hover:bg-[var(--button-ghost-hover)] hover:text-foreground",
            )}
          >
            <ThemeDot name={option.value} className="size-2.5" />
            <span className="truncate">{option.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
