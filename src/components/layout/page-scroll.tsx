import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Shared vertical scroll region for content pages rendered inside the fixed
 * application shell. The shell's `<main>` deliberately clips overflow so the
 * graph canvas can own its viewport; content pages must therefore own a single
 * predictable scroll container. Using this component everywhere prevents the
 * clipped-content regressions that occur when a page forgets that contract.
 */
export const PageScroll = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(function PageScroll({ className, children, ...props }, ref) {
  return (
    <div
      ref={ref}
      data-scroll-region=""
      tabIndex={-1}
      className={cn(
        "page-scroll scrollbar-subtle h-full min-h-0 w-full bg-canvas outline-none",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
});
