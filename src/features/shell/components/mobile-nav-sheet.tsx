"use client";

import Link from "next/link";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { siteConfig } from "@/config/site";
import { useApplicationSession } from "@/application/runtime/application-provider";
import { BrandMark } from "@/features/shell/components/brand-mark";
import { SidebarNav } from "@/features/shell/components/sidebar-nav";
import { useShell } from "@/features/shell/shell-provider";
import { ThemeSwitcher } from "@/features/theme/theme-switcher";

/**
 * Overlay navigation for screens below `lg`. The desktop sidebar and this sheet
 * share `SidebarNav`, so destinations and active states cannot drift.
 */
export function MobileNavSheet() {
  const { mobileNavOpen, setMobileNavOpen } = useShell();
  const session = useApplicationSession();

  return (
    <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
      <SheetContent side="left" className="w-[330px] gap-0 p-0 lg:hidden">
        <SheetHeader className="h-16 flex-row items-center gap-3 border-b border-hairline pr-16 pl-4">
          <BrandMark />
          <div className="min-w-0">
            <SheetTitle className="truncate">{siteConfig.name}</SheetTitle>
            <SheetDescription className="label-mono mt-1 truncate text-subtle-foreground">
              {siteConfig.tagline}
            </SheetDescription>
          </div>
        </SheetHeader>

        <div className="scrollbar-subtle flex-1 overflow-y-auto py-3">
          <SidebarNav onNavigate={() => setMobileNavOpen(false)} />
        </div>

        <SheetFooter className="gap-3 border-t border-hairline">
          <div>
            <p className="label-mono mb-1.5 px-1 text-subtle-foreground">
              Appearance
            </p>
            <ThemeSwitcher variant="segmented" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-ui-sm text-foreground">
                Private workspace
              </p>
              <p className="label-mono mt-1 truncate text-subtle-foreground">
                {session.workspaceName}
              </p>
            </div>
            <Link
              href="/login"
              onClick={() => setMobileNavOpen(false)}
              className="label-mono inline-flex h-10 shrink-0 items-center rounded-full border border-hairline px-3 text-muted-foreground transition-colors hover:border-hairline-strong hover:text-foreground focus-ring"
            >
              Account
            </Link>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
