import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      data-glass=""
      className={cn(
        "flex min-h-[112px] w-full min-w-0 resize-y rounded-[10px] px-3.5 py-3 text-ui leading-relaxed text-foreground shadow-none outline-none",
        "glass-inset",
        "placeholder:text-subtle-foreground",
        "selection:bg-surface-active selection:text-foreground",
        "transition-[border-color,background-color] duration-150",
        "hover:border-hairline-strong",
        "focus-ring focus-visible:border-[var(--accent-border)]",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-danger-border",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
