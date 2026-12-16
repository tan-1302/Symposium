"use client";

import { usePathname } from "next/navigation";

import { InspectorContent } from "@/features/shell/components/inspector-content";
import { useShell } from "@/features/shell/shell-provider";
import { cn } from "@/lib/utils";

const INSPECTOR_WIDTH = "w-[380px]";

/**
 * Inline inspector for xl+ screens. The outer element animates its width while
 * the inner column keeps a fixed width so text never reflows mid-transition.
 * Rendered only inside the Playground route.
 */
export function InspectorPanel() {
  const pathname = usePathname();
  const { inspectorOpen, toggleInspector } = useShell();

  if (pathname !== "/playground") return null;

  return (
    <aside
      aria-label="Inspector"
      data-state={inspectorOpen ? "open" : "closed"}
      className={cn(
        "glass-chrome hidden shrink-0 overflow-hidden xl:flex",
        "transition-[width] duration-300 ease-[var(--ease-out-soft)] motion-reduce:transition-none",
        inspectorOpen
          ? cn(INSPECTOR_WIDTH, "border-l border-hairline")
          : "w-0 border-l-0",
      )}
      aria-hidden={inspectorOpen ? undefined : true}
    >
      <div className={cn("h-full shrink-0", INSPECTOR_WIDTH)}>
        {inspectorOpen ? (
          <InspectorContent onClose={toggleInspector} />
        ) : null}
      </div>
    </aside>
  );
}
