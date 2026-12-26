"use client";

import { graphViews } from "@/config/views";
import { useShell } from "@/features/shell/shell-provider";
import { cn } from "@/lib/utils";

/**
 * Filled segmented view selector. A recessed track holds a raised sliding
 * thumb sized for all five graph modes; each option keeps `aria-pressed` for
 * assistive technology and keyboard selection.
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
      className="glass-track relative hidden h-11 w-[clamp(320px,30vw,400px)] shrink-0 items-center rounded-[12px] p-1 lg:flex"
    >
      <span
        aria-hidden="true"
        data-glass=""
        className="pointer-events-none absolute inset-y-1 left-1 rounded-[9px] border border-[var(--button-secondary-border)] bg-[var(--button-secondary-fill)] shadow-[var(--button-secondary-shadow)] transition-transform duration-300 ease-[var(--ease-out-soft)] motion-reduce:transition-none"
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
            data-glass=""
            data-pointer=""
            onClick={() => setView(item.value)}
            aria-pressed={active}
            title={item.description}
            className={cn(
              "pointer-lit relative z-10 h-9 min-w-0 flex-1 rounded-[9px] border border-transparent font-mono text-[10.5px] font-semibold tracking-[0.1em] uppercase outline-none",
              "transition-[color,transform,background-color,border-color,box-shadow] duration-200 ease-[var(--ease-out-soft)]",
              "focus-ring active:scale-[0.97]",
              active
                ? "text-foreground"
                : "text-muted-foreground hover:bg-[var(--button-ghost-hover)] hover:text-foreground",
            )}
          >
            {item.label}
            {active ? (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 -bottom-[3px] mx-auto h-[2px] w-4 rounded-full bg-[var(--accent)]"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
