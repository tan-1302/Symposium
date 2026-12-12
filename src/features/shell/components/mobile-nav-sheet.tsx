"use client";

import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { siteConfig } from "@/config/site";
import { BrandMark } from "@/features/shell/components/brand-mark";
import { SidebarNav } from "@/features/shell/components/sidebar-nav";
import { useShell } from "@/features/shell/shell-provider";

/**
 * Overlay navigation for screens below `lg`. The desktop sidebar and this sheet
 * share `SidebarNav`, so destinations and active states cannot drift.
 */
export function MobileNavSheet() {
  const { mobileNavOpen, setMobileNavOpen } = useShell();

  return (
    <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
      <SheetContent side="left" className="w-[276px] gap-0 p-0 lg:hidden">
        <SheetHeader className="h-12 flex-row items-center gap-2.5 border-b border-hairline pr-10 pl-3">
          <BrandMark />
          <div className="min-w-0">
            <SheetTitle className="truncate">{siteConfig.name}</SheetTitle>
            <SheetDescription className="label-mono mt-0.5 truncate text-subtle-foreground">
              {siteConfig.tagline}
            </SheetDescription>
          </div>
        </SheetHeader>

        <div className="scrollbar-subtle flex-1 overflow-y-auto py-2">
          <SidebarNav onNavigate={() => setMobileNavOpen(false)} />
        </div>

        <SheetFooter className="border-t border-hairline">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[12px] text-muted-foreground">
                {siteConfig.workspaceLabel}
              </p>
              <p className="label-mono mt-0.5 truncate text-subtle-foreground">
                {siteConfig.milestoneLabel}
              </p>
            </div>
            <Badge tone="outline">Local</Badge>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
