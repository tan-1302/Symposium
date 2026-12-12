"use client";

import { graphViews } from "@/config/views";
import { useShell } from "@/features/shell/shell-provider";
import { cn } from "@/lib/utils";

/**
 * Liquid segmented control: a glass track with a sliding, cursor-lit thumb.
 * Tabs share equal widths so the thumb can travel by percentage, and every
 * button keeps its own `aria-pressed` state for assistive technology.
 */
export function ViewSwitcher() {
  const { view, setView } = useShell();
  const activeIndex = Math.max(
    0,
    graphViews.findIndex((item) => item.value === view),
  );

  return (
    <div
      role="group"
      aria-label="Graph view"
      className="glass-track relative hidden h-8 w-[252px] shrink-0 items-center rounded-full p-1 lg:flex"
    >
      <span
        aria-hidden="true"
        data-glass=""
        className="glass-thumb pointer-events-none absolute inset-y-1 left-1 rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
        style={{
          width: `calc((100% - 0.5rem) / ${graphViews.length})`,
          transform: `translateX(${activeIndex * 100}%)`,
        }}
      />

      {graphViews.map((item) => {
        const active = item.value === view;

        return (
          <button
            key={item.value}
            type="button"
            onClick={() => setView(item.value)}
            aria-pressed={active}
            title={item.description}
            className={cn(
              "relative z-10 h-6 min-w-0 flex-1 rounded-full font-mono text-[10px] font-medium tracking-[0.1em] uppercase outline-none",
              "transition-[color,translate,scale] duration-200",
              "focus-ring",
              "hover:-translate-y-px active:translate-y-0 active:scale-95",
              active
                ? "text-foreground"
                : "text-subtle-foreground hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
