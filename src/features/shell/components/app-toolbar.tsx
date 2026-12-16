"use client";

import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  Menu,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  SlidersHorizontal,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { findNavItem } from "@/config/navigation";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { CommandSearch } from "@/features/shell/components/command-search";
import { ToolbarAction } from "@/features/shell/components/toolbar-action";
import { ViewSwitcher } from "@/features/shell/components/view-switcher";
import { useShell } from "@/features/shell/shell-provider";

export function AppToolbar() {
  const pathname = usePathname();
  const activeItem = findNavItem(pathname);
  const {
    inspectorOpen,
    toggleInspector,
    setMobileNavOpen,
    setMobileInspectorOpen,
  } = useShell();
  const openCreate = useKnowledgeEditorStore((state) => state.openCreate);
  const selection = useGraphSelectionStore((state) => state.selection);
  const isPlayground = pathname === "/playground";

  const handleCreate = () => {
    const seedMemberIds =
      selection?.type === "node" ? [selection.entityId] : [];
    openCreate("observation", seedMemberIds);
  };

  return (
    <header className="glass-chrome relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-hairline px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <Button
          variant="secondary"
          size="icon-sm"
          className="lg:hidden"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open navigation"
        >
          <Menu className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </Button>

        <div className="flex min-w-0 items-baseline gap-2.5">
          <span className="label-mono hidden text-subtle-foreground lg:inline">
            Workspace
          </span>
          <span
            aria-hidden="true"
            className="hidden text-ui-sm text-hairline-strong lg:inline"
          >
            /
          </span>
          <span className="truncate text-ui font-medium tracking-[-0.01em] text-foreground">
            {activeItem?.label ?? "Playground"}
          </span>
        </div>
      </div>

      <div className="ml-2 hidden min-w-0 flex-1 items-center sm:ml-4 sm:flex">
        <CommandSearch />
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <ViewSwitcher />

        <Separator
          orientation="vertical"
          className="mx-1 hidden h-5 lg:block"
        />

        <ToolbarAction
          label="Filter"
          icon={SlidersHorizontal}
          disabled
          hint="M02"
          className="hidden xl:inline-flex"
        />
        <ToolbarAction
          label="Layout"
          icon={LayoutGrid}
          disabled
          hint="M02"
          className="hidden xl:inline-flex"
        />

        <Tooltip>
          <TooltipTrigger asChild>
            <span className="hidden xl:inline-flex">
              <Button
                variant="secondary"
                size="sm"
                className="gap-1.5"
                onClick={handleCreate}
                disabled={!isPlayground}
                aria-label="Create knowledge"
              >
                <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                Create
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="flex items-center gap-1.5">
            <span>
              {isPlayground
                ? "Create an observation, self-observation or relationship"
                : "Open the Playground to create knowledge"}
            </span>
          </TooltipContent>
        </Tooltip>

        <Button
          variant="secondary"
          size="icon-sm"
          className="xl:hidden"
          onClick={handleCreate}
          disabled={!isPlayground}
          aria-label="Create knowledge"
        >
          <Plus className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </Button>

        <Separator orientation="vertical" className="mx-1 h-5" />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="secondary"
              size="icon-sm"
              className="hidden xl:inline-flex"
              onClick={toggleInspector}
              aria-label={inspectorOpen ? "Hide inspector" : "Show inspector"}
              aria-pressed={inspectorOpen}
            >
              {inspectorOpen ? (
                <PanelRightClose
                  className="size-5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <PanelRightOpen
                  className="size-5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="flex items-center gap-1.5">
            {inspectorOpen ? "Hide inspector" : "Show inspector"} <Kbd>]</Kbd>
          </TooltipContent>
        </Tooltip>

        <Button
          variant="secondary"
          size="icon-sm"
          className="xl:hidden"
          onClick={() => setMobileInspectorOpen(true)}
          aria-label="Open inspector"
        >
          <PanelRight className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}
