import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { LoaderCircle } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * Filled, tactile button system.
 *
 * - `default`: filled primary (theme-aware silver, black, espresso, ocean, ...)
 * - `secondary`: filled elevated surface with a hairline border
 * - `outline`: calm outlined control for dense toolbars / tertiary actions
 * - `destructive`: filled danger action with accessible contrast
 * - `ghost`: quiet tertiary control
 * - `link`: inline text action
 *
 * Radii stay in the 9–10 px instrument range (never pill-shaped by default).
 * Every button carries `data-pointer` so the global delegated pointer engine
 * can render a localized reflection without any React state updates.
 */
const buttonVariants = cva(
  "group/button pointer-lit relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-medium select-none outline-none disabled:pointer-events-none disabled:opacity-50 focus-ring [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "button-primary font-semibold",
        secondary: "button-secondary",
        outline: "button-outline",
        destructive: "button-destructive font-semibold",
        ghost: "button-ghost",
        link: "rounded-md px-1 text-foreground underline-offset-4 hover:underline",
      },
      size: {
        default: "h-11 rounded-[10px] px-5 text-ui-sm",
        sm: "h-9 rounded-[9px] px-3.5 text-caption",
        lg: "h-12 rounded-[10px] px-6 text-ui",
        icon: "size-11 rounded-[10px]",
        "icon-sm": "size-9 rounded-[9px]",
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
  loading = false,
  children,
  disabled,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** Preserves button dimensions and announces a genuine pending state. */
    loading?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  if (asChild) {
    return (
      <Comp
        data-slot="button"
        data-glass=""
        data-pointer=""
        data-variant={variant ?? "default"}
        data-size={size ?? "default"}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {children}
      </Comp>
    );
  }

  return (
    <Comp
      data-slot="button"
      data-glass=""
      data-pointer=""
      data-variant={variant ?? "default"}
      data-size={size ?? "default"}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {loading ? (
        <LoaderCircle
          className="size-4 animate-spin motion-reduce:animate-none"
          strokeWidth={1.8}
          aria-hidden="true"
        />
      ) : null}
      {children}
    </Comp>
  );
}

export { Button, buttonVariants };
