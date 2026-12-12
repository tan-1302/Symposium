"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { primaryNavigation } from "@/config/navigation";
import { cn } from "@/lib/utils";

interface SidebarNavProps {
  /** Icon-only rail mode. Labels move into tooltips. */
  collapsed?: boolean;
  /** Called after a destination is chosen, used to close overlay navigation. */
  onNavigate?: () => void;
}

export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary navigation"
      className={cn("flex flex-col gap-1", collapsed ? "px-2" : "px-2")}
    >
      {collapsed ? null : (
        <p className="label-mono px-3 pt-1 pb-1.5 text-subtle-foreground">
          Workspace
        </p>
      )}

      {primaryNavigation.map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(`${item.href}/`);

        const link = (
          <Link
            href={item.href}
            onClick={onNavigate}
            data-glass=""
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex h-8 items-center gap-2.5 rounded-full text-[13px] outline-none",
              "transition-colors duration-150",
              "focus-ring",
              collapsed ? "w-8 justify-center px-0" : "px-3",
              active
                ? "glass text-foreground"
                : "text-muted-foreground glass-nav",
            )}
          >
            {active && !collapsed ? (
              <span
                aria-hidden="true"
                className="absolute inset-y-2.5 left-1 w-[2px] rounded-full bg-foreground/70"
              />
            ) : null}
            <item.icon
              className="size-4 shrink-0"
              strokeWidth={1.5}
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
