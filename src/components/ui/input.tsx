import * as React from "react";

import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      data-glass=""
      className={cn(
        "flex h-10 w-full min-w-0 rounded-full px-4 py-1.5 text-ui text-foreground shadow-none outline-none",
        "glass-inset",
        "placeholder:text-subtle-foreground",
        "selection:bg-surface-active selection:text-foreground",
        "file:border-0 file:bg-transparent file:text-ui-sm file:font-medium",
        "transition-[border-color,background-color] duration-150",
        "focus-ring focus-visible:border-hairline-strong",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-hairline-strong",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
