import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-medium select-none outline-none disabled:pointer-events-none disabled:opacity-55 focus-ring [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "glass-primary glass-primary-interactive text-primary-foreground",
        secondary: "glass glass-interactive text-foreground",
        outline:
          "border border-hairline bg-transparent text-foreground transition-[background-color,border-color,transform] duration-150 ease-[var(--ease-out-soft)] hover:border-hairline-strong hover:bg-tint active:scale-[0.98] focus-ring",
        destructive:
          "border border-danger-border bg-danger-surface text-danger transition-[background-color,border-color,transform] duration-150 ease-[var(--ease-out-soft)] hover:bg-danger-hover active:scale-[0.98] focus-ring",
        ghost:
          "rounded-full text-muted-foreground transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-soft)] hover:bg-surface-hover/70 hover:text-foreground active:scale-[0.97] active:bg-surface-hover active:duration-100",
        link: "text-foreground underline-offset-4 hover:underline",
      },
      size: {
        default: "h-12 rounded-full px-5 text-ui",
        sm: "h-11 rounded-full px-4 text-ui-sm",
        lg: "h-14 rounded-full px-6 text-ui-lg",
        icon: "size-12 rounded-full",
        "icon-sm": "size-11 rounded-full",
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
