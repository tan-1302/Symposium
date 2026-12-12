import { TooltipProvider } from "@/components/ui/tooltip";
import { AppShell } from "@/features/shell/components/app-shell";
import { ShellProvider } from "@/features/shell/shell-provider";

/**
 * Route-group layout for every authenticated workstation surface. The shell is
 * mounted once; navigation swaps only the <main> subtree.
 */
export default function WorkstationLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <TooltipProvider>
      <ShellProvider>
        <AppShell>{children}</AppShell>
      </ShellProvider>
    </TooltipProvider>
  );
}
