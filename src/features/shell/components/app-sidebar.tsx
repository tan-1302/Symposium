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
import { ThemeSwitcher } from "@/features/theme/theme-switcher";
import { cn } from "@/lib/utils";

export function AppSidebar() {
  const { sidebarCollapsed, toggleSidebar } = useShell();

  return (
    <aside
      aria-label="Sidebar"
      data-collapsed={sidebarCollapsed}
      className={cn(
        "glass-chrome hidden shrink-0 flex-col border-r border-hairline lg:flex",
        "transition-[width] duration-300 ease-[var(--ease-out-soft)] motion-reduce:transition-none",
        sidebarCollapsed ? "w-[76px]" : "w-[288px]",
      )}
    >
      <div
        className={cn(
          "flex h-14 shrink-0 items-center border-b border-hairline",
          sidebarCollapsed
            ? "justify-center px-3"
            : "justify-between gap-2 pr-3 pl-4",
        )}
      >
        <Link
          href="/playground"
          data-glass=""
          className={cn(
            "flex min-w-0 items-center gap-3 rounded-full p-0.5 pr-2 outline-none",
            "focus-ring",
          )}
          aria-label={`${siteConfig.name} — ${siteConfig.tagline}`}
        >
          <BrandMark />
          {sidebarCollapsed ? null : (
            <span className="min-w-0">
              <span className="block truncate text-ui font-semibold tracking-[-0.02em] text-foreground">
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
                <PanelLeftClose className="size-5" strokeWidth={1.75} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="flex items-center gap-1.5">
              Collapse sidebar <Kbd>[</Kbd>
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className="scrollbar-subtle flex-1 overflow-y-auto py-3">
        <SidebarNav collapsed={sidebarCollapsed} />
      </div>

      <div className="shrink-0 border-t border-hairline p-3">
        {sidebarCollapsed ? (
          <div className="flex flex-col items-center gap-2.5">
            <ThemeSwitcher variant="rail" />
            <div className="h-px w-8 bg-hairline" aria-hidden="true" />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="secondary"
                  size="icon-sm"
                  className="mx-auto flex"
                  onClick={toggleSidebar}
                  aria-label="Expand sidebar"
                >
                  <PanelLeftOpen className="size-5" strokeWidth={1.75} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right" className="flex items-center gap-1.5">
                Expand sidebar <Kbd>[</Kbd>
              </TooltipContent>
            </Tooltip>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <div>
              <p className="label-mono mb-1.5 px-1 text-subtle-foreground">
                Appearance
              </p>
              <ThemeSwitcher variant="segmented" />
            </div>
            <div
              data-glass=""
              className="glass-inset flex items-center justify-between gap-2 rounded-2xl px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-ui-sm leading-tight text-muted-foreground">
                  {siteConfig.workspaceLabel}
                </p>
                <p className="label-mono mt-1 truncate text-subtle-foreground">
                  {siteConfig.milestoneLabel}
                </p>
              </div>
              <Badge tone="outline">Local</Badge>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
