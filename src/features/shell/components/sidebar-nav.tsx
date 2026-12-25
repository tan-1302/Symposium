"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";

import { useApplicationRuntime } from "@/application/runtime/application-provider";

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
  const runtime = useApplicationRuntime();
  const activeHref = findNavItem(pathname)?.href;
  const isAdmin =
    runtime.authState.status === "authenticated" &&
    runtime.authState.account.platformRole === "admin";
  const items = isAdmin
    ? [
        ...primaryNavigation,
        {
          href: "/admin",
          label: "Administration",
          icon: ShieldCheck,
        },
      ]
    : primaryNavigation;

  return (
    <nav
      aria-label="Primary navigation"
      className={cn("flex flex-col gap-1.5", collapsed ? "px-3.5" : "px-3.5")}
    >
      {collapsed ? null : (
        <p className="label-mono px-4 pt-1 pb-2 text-subtle-foreground">
          Workspace
        </p>
      )}

      {items.map((item) => {
        const active =
          activeHref === item.href ||
          (item.href === "/admin" && pathname.startsWith("/admin"));

        const link = (
          <Link
            href={item.href}
            onClick={onNavigate}
            data-glass=""
            data-pointer=""
            aria-current={active ? "page" : undefined}
            className={cn(
              "group pointer-lit relative flex h-12 items-center gap-3.5 rounded-[11px] text-ui outline-none",
              "transition-[background-color,color,transform,box-shadow] duration-150",
              "focus-ring",
              collapsed ? "w-12 justify-center px-0" : "px-4",
              active
                ? "glass font-medium text-foreground shadow-none"
                : "text-muted-foreground glass-nav",
            )}
          >
            {active ? (
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute rounded-full bg-[var(--accent)]",
                  collapsed
                    ? "inset-x-3 bottom-1 h-[2px]"
                    : "inset-y-3 left-1.5 w-[3px]",
                )}
              />
            ) : null}
            <item.icon
              className={cn(
                "size-[21px] shrink-0 transition-colors duration-150",
                active
                  ? "text-[var(--accent-ink)]"
                  : "text-subtle-foreground group-hover:text-foreground",
              )}
              strokeWidth={1.65}
              aria-hidden="true"
            />
            {collapsed ? (
              <span className="sr-only">{item.label}</span>
            ) : (
              <span className="truncate tracking-[-0.008em]">{item.label}</span>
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
