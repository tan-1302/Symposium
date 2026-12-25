import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex w-fit items-center gap-1 rounded-[6px] border px-2 py-0.5 label-mono",
  {
    variants: {
      tone: {
        neutral: "glass-inset text-muted-foreground",
        outline: "border border-hairline bg-transparent text-muted-foreground",
        solid: "glass-primary text-primary-foreground",
        success:
          "border border-success-border bg-success-surface text-success",
        warning:
          "border border-warning-border bg-warning-surface text-warning",
        danger: "border border-danger-border bg-danger-surface text-danger",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  },
);

function Badge({
  className,
  tone,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ tone }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
