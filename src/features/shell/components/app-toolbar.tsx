"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  Menu,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
  Play,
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
import { graphViews } from "@/config/views";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { useGraphViewStore } from "@/features/playground/state/graph-view-store";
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
    view,
    setView,
  } = useShell();
  const openCreate = useKnowledgeEditorStore((state) => state.openCreate);
  const selection = useGraphSelectionStore((state) => state.selection);
  const setFilterSheetOpen = useGraphViewStore(
    (state) => state.setFilterSheetOpen,
  );
  const requestArrange = useGraphViewStore((state) => state.requestArrange);
  const isPlayground = pathname === "/playground";
  const isHome = pathname === "/home";
  const canCreate = isPlayground || isHome;

  const handleCreate = () => {
    const seedMemberIds =
      selection?.type === "node" ? [selection.entityId] : [];
    openCreate("observation", seedMemberIds);
  };

  return (
    <header className="glass-chrome relative z-30 flex h-16 shrink-0 items-center gap-2 border-b border-hairline px-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <Button
          variant="secondary"
          size="icon-sm"
          className="lg:hidden"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open navigation"
        >
          <Menu className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </Button>

        <div className="flex min-w-0 items-baseline gap-3">
          <span className="label-mono hidden text-subtle-foreground lg:inline">
            Workspace
          </span>
          <span
            aria-hidden="true"
            className="hidden text-ui-sm text-hairline-strong lg:inline"
          >
            /
          </span>
          <span className="truncate text-ui-lg font-semibold tracking-[-0.02em] text-foreground">
            {activeItem?.label ?? "Playground"}
          </span>
        </div>
      </div>

      <div className="ml-2 hidden min-w-0 flex-1 items-center sm:ml-6 sm:flex">
        <CommandSearch />
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        {isPlayground ? (
          <>
            <ViewSwitcher />
            <label className="lg:hidden">
              <span className="sr-only">Graph view</span>
              <select
                aria-label="Graph view"
                value={view}
                data-testid="mobile-view-switcher"
                onChange={(event) =>
                  setView(
                    event.target.value as (typeof graphViews)[number]["value"],
                  )
                }
                className="glass-track h-10 max-w-[112px] rounded-full px-3 font-mono text-[11px] font-semibold tracking-[0.05em] text-foreground uppercase outline-none focus-ring"
              >
                {graphViews.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <Separator
              orientation="vertical"
              className="mx-1 hidden h-6 lg:block"
            />
            <ToolbarAction
              label="Filter"
              icon={SlidersHorizontal}
              onClick={() => setFilterSheetOpen(true)}
              className="hidden xl:inline-flex"
            />
            <ToolbarAction
              label="Arrange layout"
              icon={LayoutGrid}
              onClick={requestArrange}
              className="hidden xl:inline-flex"
            />
          </>
        ) : null}

        {isHome ? (
          <Button
            asChild
            size="sm"
            className="hidden h-12 gap-1.5 px-5 xl:inline-flex"
          >
            <Link href="/playground">
              <Play className="size-4" strokeWidth={1.9} aria-hidden="true" />
              Enter Playground
            </Link>
          </Button>
        ) : null}

        <Tooltip>
          <TooltipTrigger asChild>
            <span className="hidden xl:inline-flex">
              <Button
                variant="secondary"
                size="sm"
                className="gap-1.5"
                onClick={handleCreate}
                disabled={!canCreate}
                aria-label="Create knowledge"
              >
                <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                Create
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="flex items-center gap-1.5">
            <span>
              {canCreate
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
          disabled={!canCreate}
          aria-label="Create knowledge"
        >
          <Plus className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </Button>

        {isPlayground ? (
          <>
            <Separator orientation="vertical" className="mx-1 h-6" />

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
                {inspectorOpen ? "Hide inspector" : "Show inspector"}{" "}
                <Kbd>]</Kbd>
              </TooltipContent>
            </Tooltip>

            <Button
              variant="secondary"
              size="icon-sm"
              className="xl:hidden"
              onClick={() => setMobileInspectorOpen(true)}
              aria-label="Open inspector"
            >
              <PanelRight
                className="size-5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Button>
          </>
        ) : null}
      </div>
    </header>
  );
}
