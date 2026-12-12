import * as React from "react";

import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      data-glass=""
      className={cn(
        "flex h-8 w-full min-w-0 rounded-full px-3 py-1 text-[13px] text-foreground shadow-none outline-none",
        "glass-inset",
        "placeholder:text-subtle-foreground",
        "selection:bg-surface-active selection:text-foreground",
        "file:border-0 file:bg-transparent file:text-[13px] file:font-medium",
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
