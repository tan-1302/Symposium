import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-medium select-none outline-none disabled:pointer-events-none disabled:opacity-60 focus-ring [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "glass-primary glass-primary-interactive text-primary-foreground",
        secondary: "glass glass-interactive text-foreground",
        outline: "glass glass-interactive text-foreground",
        ghost:
          "rounded-full text-muted-foreground transition-colors duration-150 hover:bg-surface-hover/70 hover:text-foreground active:bg-surface-hover",
        link: "text-foreground underline-offset-4 hover:underline",
      },
      size: {
        default: "h-8 rounded-full px-3.5 text-[13px]",
        sm: "h-7 rounded-full px-3 text-xs",
        lg: "h-9 rounded-full px-4 text-sm",
        icon: "size-8 rounded-full",
        "icon-sm": "size-7 rounded-full",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return (
    <Comp
      data-slot="button"
      data-glass=""
      data-variant={variant ?? "default"}
      data-size={size ?? "default"}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
