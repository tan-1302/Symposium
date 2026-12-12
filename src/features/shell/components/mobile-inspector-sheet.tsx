"use client";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { InspectorContent } from "@/features/shell/components/inspector-content";
import { useShell } from "@/features/shell/shell-provider";

/**
 * Overlay inspector for screens below `xl`, where an inline column would
 * squeeze the canvas. Shares `InspectorContent` with the desktop panel.
 */
export function MobileInspectorSheet() {
  const { mobileInspectorOpen, setMobileInspectorOpen } = useShell();

  return (
    <Sheet open={mobileInspectorOpen} onOpenChange={setMobileInspectorOpen}>
      <SheetContent
        side="right"
        className="w-[320px] max-w-[88vw] gap-0 p-0 xl:hidden"
      >
        <SheetTitle className="sr-only">Inspector</SheetTitle>
        <SheetDescription className="sr-only">
          Metadata for the current canvas selection
        </SheetDescription>
        <InspectorContent />
      </SheetContent>
    </Sheet>
  );
}
