import * as React from "react";

import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-8 w-full min-w-0 rounded-md border border-hairline bg-canvas px-2.5 py-1 text-[13px] text-foreground shadow-none outline-none transition-colors",
        "placeholder:text-subtle-foreground",
        "selection:bg-surface-active selection:text-foreground",
        "file:border-0 file:bg-transparent file:text-[13px] file:font-medium",
        "focus-visible:border-hairline-strong focus-visible:ring-2 focus-visible:ring-ring/25",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-hairline-strong",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
