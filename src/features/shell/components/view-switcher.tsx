"use client";

import { graphViews } from "@/config/views";
import { useShell } from "@/features/shell/shell-provider";
import { cn } from "@/lib/utils";

/**
 * Graph view switcher. Selecting a view persists the preference; projections
 * arrive with the graph engine. `aria-pressed` keeps the state legible without
 * relying on colour.
 */
export function ViewSwitcher() {
  const { view, setView } = useShell();

  return (
    <div
      role="group"
      aria-label="Graph view"
      className="hidden items-center gap-0.5 rounded-md border border-hairline bg-canvas p-0.5 lg:flex"
    >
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
              "h-6 rounded-[4px] px-2 font-mono text-[10px] font-medium tracking-[0.1em] uppercase outline-none transition-colors duration-150",
              "focus-visible:ring-2 focus-visible:ring-ring/50",
              active
                ? "bg-surface-raised text-foreground"
                : "text-subtle-foreground hover:text-muted-foreground",
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
