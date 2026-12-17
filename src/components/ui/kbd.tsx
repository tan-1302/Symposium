import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Keyboard shortcut hint. Uses monospace tabular glyphs so shortcut legends
 * do not shimmer while the surrounding UI updates.
 */
function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "glass-inset pointer-events-none inline-flex h-6 min-w-6 items-center justify-center rounded-[7px] px-1.5 font-mono text-[11px] leading-none text-subtle-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { Kbd };
