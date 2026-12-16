"use client";

import { GlassPointer } from "@/components/ui/glass-pointer";
import { KnowledgeEditorSheet } from "@/features/knowledge/components/knowledge-editor-sheet";
import { AppSidebar } from "@/features/shell/components/app-sidebar";
import { AppToolbar } from "@/features/shell/components/app-toolbar";
import { InspectorPanel } from "@/features/shell/components/inspector-panel";
import { MobileInspectorSheet } from "@/features/shell/components/mobile-inspector-sheet";
import { MobileNavSheet } from "@/features/shell/components/mobile-nav-sheet";
import { useShellShortcuts } from "@/features/shell/hooks/use-shell-shortcuts";

/**
 * Permanent application shell: collapsible navigation, main toolbar, routed
 * surface and collapsible inspector. Pages render inside <main> only.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  useShellShortcuts();

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-canvas text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:border focus:border-hairline-strong focus:bg-surface-raised focus:px-3 focus:py-2 focus:text-[13px] focus:text-foreground focus:outline-none"
      >
        Skip to content
      </a>

      <AppSidebar />
      <MobileNavSheet />
      <GlassPointer />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppToolbar />

        <div className="flex min-h-0 flex-1">
          <main
            id="main-content"
            tabIndex={-1}
            className="relative min-w-0 flex-1 overflow-hidden outline-none"
          >
            {children}
          </main>

          <InspectorPanel />
        </div>
      </div>

      <MobileInspectorSheet />
      <KnowledgeEditorSheet />
    </div>
  );
}
