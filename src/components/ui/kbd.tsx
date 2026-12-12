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
        "pointer-events-none inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-hairline bg-surface px-1 font-mono text-[10px] leading-none text-subtle-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { Kbd };
