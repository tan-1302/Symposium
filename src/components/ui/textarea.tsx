import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      data-glass=""
      className={cn(
        "flex min-h-[72px] w-full min-w-0 resize-y rounded-xl px-3 py-2 text-[13px] leading-relaxed text-foreground shadow-none outline-none",
        "glass-inset",
        "placeholder:text-subtle-foreground",
        "selection:bg-surface-active selection:text-foreground",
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

export { Textarea };
