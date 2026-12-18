"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { findNavItem, primaryNavigation } from "@/config/navigation";
import { cn } from "@/lib/utils";

interface SidebarNavProps {
  /** Icon-only rail mode. Labels move into tooltips. */
  collapsed?: boolean;
  /** Called after a destination is chosen, used to close overlay navigation. */
  onNavigate?: () => void;
}

export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const pathname = usePathname();
  const activeHref = findNavItem(pathname)?.href;

  return (
    <nav
      aria-label="Primary navigation"
      className={cn("flex flex-col gap-2", collapsed ? "px-3.5" : "px-3.5")}
    >
      {collapsed ? null : (
        <p className="label-mono px-4 pt-1 pb-1 text-subtle-foreground">
          Workspace
        </p>
      )}

      {primaryNavigation.map((item) => {
        const active = activeHref === item.href;

        const link = (
          <Link
            href={item.href}
            onClick={onNavigate}
            data-glass=""
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex h-12 items-center gap-3.5 rounded-2xl text-ui outline-none",
              "transition-[background-color,color,transform,box-shadow] duration-150",
              "focus-ring",
              collapsed ? "w-12 justify-center px-0" : "px-4",
              active
                ? "glass font-medium text-foreground"
                : "text-muted-foreground glass-nav",
            )}
          >
            {active && !collapsed ? (
              <span
                aria-hidden="true"
                className="absolute inset-y-3 left-1.5 w-[3px] rounded-full bg-foreground"
              />
            ) : null}
            <item.icon
              className="size-[22px] shrink-0"
              strokeWidth={1.65}
              aria-hidden="true"
            />
            {collapsed ? (
              <span className="sr-only">{item.label}</span>
            ) : (
              <span className="truncate">{item.label}</span>
            )}
          </Link>
        );

        if (!collapsed) {
          return <div key={item.href}>{link}</div>;
        }

        return (
          <Tooltip key={item.href}>
            <TooltipTrigger asChild>{link}</TooltipTrigger>
            <TooltipContent side="right">{item.label}</TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}
