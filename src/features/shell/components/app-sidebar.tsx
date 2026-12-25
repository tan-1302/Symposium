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
        "glass-chrome relative hidden shrink-0 flex-col border-r border-hairline lg:flex",
        "transition-[width] duration-300 ease-[var(--ease-out-soft)] motion-reduce:transition-none",
        "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-64 before:bg-[radial-gradient(120%_80%_at_0%_0%,var(--atmosphere-glow),transparent_70%)] before:content-['']",
        sidebarCollapsed ? "w-[84px]" : "w-[300px]",
      )}
    >
      <div
        className={cn(
          "relative flex h-[72px] shrink-0 items-center border-b border-hairline",
          sidebarCollapsed ? "justify-center px-3" : "justify-between gap-2 pr-3 pl-5",
        )}
      >
        <Link
          href="/home"
          data-glass=""
          data-pointer=""
          className={cn(
            "group pointer-lit relative flex min-w-0 items-center gap-3 rounded-[11px] p-1 pr-2 outline-none",
            "focus-ring",
          )}
          aria-label={`${siteConfig.name} — ${siteConfig.tagline}`}
        >
          <BrandMark />
          {sidebarCollapsed ? null : (
            <span className="min-w-0">
              <span className="block truncate font-serif text-[1.28rem] leading-none font-semibold tracking-[-0.028em] text-foreground">
                {siteConfig.name}
              </span>
              <span className="mt-1.5 block truncate font-mono text-[8px] leading-tight tracking-[0.1em] text-subtle-foreground uppercase">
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
                <PanelLeftClose className="size-[18px]" strokeWidth={1.75} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="flex items-center gap-1.5">
              Collapse sidebar <Kbd>[</Kbd>
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className="scrollbar-subtle relative flex-1 overflow-y-auto py-5">
        <SidebarNav collapsed={sidebarCollapsed} />
      </div>

      <div
        className={cn(
          "scrollbar-subtle relative shrink-0 overflow-y-auto border-t border-hairline p-3.5",
          sidebarCollapsed ? "max-h-[52%]" : "max-h-[58%]",
        )}
      >
        {sidebarCollapsed ? (
          <div className="flex flex-col items-center gap-2.5">
            <ThemeSwitcher variant="rail" className="justify-center" />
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
                  <PanelLeftOpen className="size-[18px]" strokeWidth={1.75} />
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
              data-pointer=""
              className="glass-inset pointer-lit relative flex items-center justify-between gap-2 rounded-[11px] px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-ui-sm leading-tight font-medium text-foreground">
                  Private workspace
                </p>
                <p
                  className="mt-1 truncate font-mono text-[8.5px] tracking-[0.12em] text-subtle-foreground uppercase"
                  title={session.workspaceName}
                >
                  {session.workspaceName}
                </p>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Link
                    href="/login"
                    data-pointer=""
                    className="button-secondary pointer-lit relative inline-flex h-8 shrink-0 items-center rounded-[8px] px-2.5 font-mono text-[9.5px] font-medium tracking-[0.1em] text-foreground uppercase focus-ring"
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
