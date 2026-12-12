"use client";

import Link from "next/link";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { siteConfig } from "@/config/site";
import { BrandMark } from "@/features/shell/components/brand-mark";
import { SidebarNav } from "@/features/shell/components/sidebar-nav";
import { useShell } from "@/features/shell/shell-provider";
import { cn } from "@/lib/utils";

export function AppSidebar() {
  const { sidebarCollapsed, toggleSidebar } = useShell();

  return (
    <aside
      aria-label="Sidebar"
      data-collapsed={sidebarCollapsed}
      className={cn(
        "hidden shrink-0 flex-col border-r border-hairline bg-surface lg:flex",
        "transition-[width] duration-200 ease-out motion-reduce:transition-none",
        sidebarCollapsed ? "w-16" : "w-[248px]",
      )}
    >
      <div
        className={cn(
          "flex h-12 shrink-0 items-center border-b border-hairline",
          sidebarCollapsed ? "justify-center px-2" : "justify-between gap-1 pr-2 pl-3",
        )}
      >
        <Link
          href="/playground"
          data-glass=""
          className={cn(
            "flex min-w-0 items-center gap-2.5 rounded-full p-0.5 pr-1.5 outline-none",
            "focus-ring",
          )}
          aria-label={`${siteConfig.name} — ${siteConfig.tagline}`}
        >
          <BrandMark />
          {sidebarCollapsed ? null : (
            <span className="min-w-0">
              <span className="block truncate text-[13px] leading-tight font-medium tracking-[-0.01em] text-foreground">
                {siteConfig.name}
              </span>
              <span className="label-mono mt-0.5 block truncate text-subtle-foreground">
                Workstation
              </span>
            </span>
          )}
        </Link>

        {sidebarCollapsed ? null : (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="secondary"
                size="icon-sm"
                onClick={toggleSidebar}
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="size-4" strokeWidth={1.75} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="flex items-center gap-1.5">
              Collapse sidebar <Kbd>[</Kbd>
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className="scrollbar-subtle flex-1 overflow-y-auto py-2">
        <SidebarNav collapsed={sidebarCollapsed} />
      </div>

      <div className="shrink-0 border-t border-hairline p-2">
        {sidebarCollapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="secondary"
                size="icon-sm"
                className="mx-auto flex"
                onClick={toggleSidebar}
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen className="size-4" strokeWidth={1.75} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right" className="flex items-center gap-1.5">
              Expand sidebar <Kbd>[</Kbd>
            </TooltipContent>
          </Tooltip>
        ) : (
          <div
            data-glass=""
            className="glass-inset flex items-center justify-between gap-2 rounded-xl px-2 py-1.5"
          >
            <div className="min-w-0">
              <p className="truncate text-[12px] leading-tight text-muted-foreground">
                {siteConfig.workspaceLabel}
              </p>
              <p className="label-mono mt-0.5 truncate text-subtle-foreground">
                {siteConfig.milestoneLabel}
              </p>
            </div>
            <Badge tone="outline">Local</Badge>
          </div>
        )}
      </div>
    </aside>
  );
}
