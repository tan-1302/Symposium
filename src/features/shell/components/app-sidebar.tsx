"use client";

import Link from "next/link";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { useApplicationSession } from "@/application/runtime/application-provider";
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
  const session = useApplicationSession();

  return (
    <aside
      aria-label="Sidebar"
      data-collapsed={sidebarCollapsed}
      className={cn(
        "glass-chrome hidden shrink-0 flex-col border-r border-hairline lg:flex",
        "transition-[width] duration-300 ease-[var(--ease-out-soft)] motion-reduce:transition-none",
        sidebarCollapsed ? "w-[84px]" : "w-[300px]",
      )}
    >
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-hairline",
          sidebarCollapsed ? "justify-center px-3" : "justify-between gap-2 pr-3 pl-5",
        )}
      >
        <Link
          href="/home"
          data-glass=""
          className={cn(
            "flex min-w-0 items-center gap-3 rounded-2xl p-1 pr-2 outline-none",
            "focus-ring",
          )}
          aria-label={`${siteConfig.name} — ${siteConfig.tagline}`}
        >
          <BrandMark />
          {sidebarCollapsed ? null : (
            <span className="min-w-0">
              <span className="block truncate text-title font-semibold tracking-[-0.025em] text-foreground">
                {siteConfig.name}
              </span>
              <span className="mt-0.5 block truncate font-mono text-[9px] leading-tight tracking-[0.035em] text-subtle-foreground uppercase">
                Learning Across Dimensions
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

      <div className="scrollbar-subtle flex-1 overflow-y-auto py-4">
        <SidebarNav collapsed={sidebarCollapsed} />
      </div>

      <div className="shrink-0 border-t border-hairline p-3.5">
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
          <div className="flex flex-col gap-3">
            <div>
              <p className="label-mono mb-2 px-1 text-subtle-foreground">
                Appearance
              </p>
              <ThemeSwitcher variant="segmented" />
            </div>
            <div
              data-glass=""
              className="glass-inset flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-ui-sm leading-tight text-foreground">
                  Private workspace
                </p>
                <p
                  className="mt-1 truncate font-mono text-[9px] tracking-[0.04em] text-subtle-foreground uppercase"
                  title={session.workspaceName}
                >
                  {session.workspaceName}
                </p>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Link
                    href="/login"
                    className="label-mono inline-flex h-9 shrink-0 items-center rounded-full border border-hairline px-2.5 text-muted-foreground transition-colors hover:border-hairline-strong hover:text-foreground focus-ring"
                  >
                    Account
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="top">
                  Account, session and sign-in options
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
