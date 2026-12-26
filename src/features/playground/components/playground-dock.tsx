"use client";

import * as React from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Feather,
  Filter,
  Layers,
  LayoutGrid,
  Link2,
  List,
  Palette,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { GraphView } from "@/config/views";
import { PlaygroundBackgroundSelector } from "@/features/playground/components/playground-background-selector";
import { PlaygroundTooltip } from "@/features/playground/components/playground-tooltip";
import { SphereExperienceSwitch } from "@/features/playground/components/sphere-experience-switch";
import { useGraphViewStore } from "@/features/playground/state/graph-view-store";

const DOCK_STORAGE_KEY = "symposium.playground.dock.v1";
const dockListeners = new Set<() => void>();
let fallbackCollapsed = false;

function readDockCollapsed(): boolean {
  try {
    const stored = window.localStorage.getItem(DOCK_STORAGE_KEY);
    if (stored === "collapsed") return true;
    if (stored === "expanded") return false;
    return fallbackCollapsed;
  } catch {
    return fallbackCollapsed;
  }
}

function subscribeDockCollapsed(listener: () => void): () => void {
  dockListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    dockListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function writeDockCollapsed(next: boolean): void {
  fallbackCollapsed = next;
  try {
    window.localStorage.setItem(
      DOCK_STORAGE_KEY,
      next ? "collapsed" : "expanded",
    );
  } catch {
    // Persistence is a progressive enhancement.
  }
  for (const listener of dockListeners) listener();
}

type DockPanel = "appearance" | "layout" | null;

export interface PlaygroundDockProps {
  view: GraphView;
  sphere3D: boolean;
  drawingActive: boolean;
  activeFilterCount: number;
  onCapture: () => void;
  onToggleSelfString: () => void;
  onOpenFilters: () => void;
  onOpenClusters: () => void;
  onOpenSuggestions: () => void;
  onOpenList: () => void;
  onArrangeLayout: () => void;
  onResetWebLayout: () => void;
  onResetSphereLayout: () => void;
}

/**
 * Single centred floating Playground dock. Replaces the individually boxed
 * bottom action buttons with one lightweight container, compact icon controls,
 * theme-aware full-surface hover illumination and anchored Appearance/Layout
 * popovers. Centring is pure CSS inside the available Playground area, so it
 * follows sidebar and inspector state changes automatically.
 */
export function PlaygroundDock({
  view,
  sphere3D,
  drawingActive,
  activeFilterCount,
  onCapture,
  onToggleSelfString,
  onOpenFilters,
  onOpenClusters,
  onOpenSuggestions,
  onOpenList,
  onArrangeLayout,
  onResetWebLayout,
  onResetSphereLayout,
}: PlaygroundDockProps) {
  const [panel, setPanel] = React.useState<DockPanel>(null);
  const collapsed = React.useSyncExternalStore(
    subscribeDockCollapsed,
    readDockCollapsed,
    () => false,
  );
  const rootRef = React.useRef<HTMLDivElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const appearanceTriggerRef = React.useRef<HTMLButtonElement>(null);
  const layoutTriggerRef = React.useRef<HTMLButtonElement>(null);
  const sphereExpandFormal = useGraphViewStore(
    (state) => state.sphereExpandFormal,
  );
  const setSphereExpandFormal = useGraphViewStore(
    (state) => state.setSphereExpandFormal,
  );

  function persistCollapsed(next: boolean) {
    setPanel(null);
    writeDockCollapsed(next);
  }

  React.useEffect(() => {
    if (!panel) return;
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setPanel(null);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      const trigger =
        panel === "appearance"
          ? appearanceTriggerRef.current
          : layoutTriggerRef.current;
      setPanel(null);
      trigger?.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [panel]);

  function closePanelAndRestoreFocus() {
    const trigger =
      panel === "appearance"
        ? appearanceTriggerRef.current
        : layoutTriggerRef.current;
    setPanel(null);
    trigger?.focus({ preventScroll: true });
  }

  const selfStringLabel = drawingActive
    ? "Cancel Self-String drawing"
    : "Draw a Self-String between two nodes";
  const filterLabel = `Filter graph${activeFilterCount > 0 ? ` (${activeFilterCount} active)` : ""}`;

  return (
    <div
      className="playground-dock-wrap pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3 sm:bottom-4"
      data-testid="playground-dock-wrap"
    >
      <div
        ref={rootRef}
        className="pointer-events-auto relative"
        data-testid="playground-dock"
        data-collapsed={String(collapsed)}
      >
        {panel === "appearance" && !collapsed ? (
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Playground appearance"
            data-state="open"
            data-testid="playground-appearance-panel"
            tabIndex={-1}
            className="playground-hud-panel absolute bottom-full left-1/2 z-40 mb-2 w-[324px] max-w-[calc(100vw-1.5rem)] -translate-x-1/2 p-3.5 outline-none"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="chapter-overline">Appearance</p>
              <PlaygroundTooltip label="Close appearance" align="end">
                <button
                  type="button"
                  className="playground-panel-close"
                  data-glass=""
                  data-pointer=""
                  aria-label="Close appearance"
                  onClick={closePanelAndRestoreFocus}
                >
                  <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                </button>
              </PlaygroundTooltip>
            </div>

            <div className="mt-3 space-y-3">
              <section aria-labelledby="playground-appearance-background">
                <h3
                  id="playground-appearance-background"
                  className="label-mono text-subtle-foreground"
                >
                  Background
                </h3>
                <PlaygroundBackgroundSelector
                  variant="panel"
                  className="mt-1.5"
                />
              </section>

              {view === "sphere" ? (
                <section
                  aria-labelledby="playground-appearance-sphere"
                  className="border-t border-hairline pt-3"
                >
                  <h3
                    id="playground-appearance-sphere"
                    className="label-mono text-subtle-foreground"
                  >
                    Sphere renderer
                  </h3>
                  <SphereExperienceSwitch className="mt-1.5" />
                  <button
                    type="button"
                    aria-pressed={sphereExpandFormal}
                    data-testid="sphere-expand-toggle"
                    className={cn(
                      "appearance-option mt-1.5 w-full",
                      sphereExpandFormal && "is-selected",
                    )}
                    onClick={() => setSphereExpandFormal(!sphereExpandFormal)}
                  >
                    <span className="min-w-0 flex-1 text-left">
                      {sphereExpandFormal
                        ? "Hide one-hop formal context"
                        : "Include one-hop formal context"}
                    </span>
                    {sphereExpandFormal ? (
                      <Check
                        className="size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                  <p className="mt-1.5 text-caption leading-relaxed text-subtle-foreground">
                    Adds formal observations directly bridged from your
                    personal thoughts to the Sphere.
                  </p>
                </section>
              ) : null}
            </div>

            <p className="mt-3 border-t border-hairline pt-2.5 text-caption text-subtle-foreground">
              {view === "sphere"
                ? "Options apply to the Personal Thinking Sphere."
                : "Background applies to every Playground view."}
            </p>
          </div>
        ) : null}

        {panel === "layout" && !collapsed ? (
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Playground layout"
            data-state="open"
            data-testid="playground-layout-panel"
            tabIndex={-1}
            className="playground-hud-panel absolute bottom-full left-1/2 z-40 mb-2 w-[286px] max-w-[calc(100vw-1.5rem)] -translate-x-1/2 p-3.5 outline-none"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="chapter-overline">Layout</p>
              <PlaygroundTooltip label="Close layout" align="end">
                <button
                  type="button"
                  className="playground-panel-close"
                  data-glass=""
                  data-pointer=""
                  aria-label="Close layout"
                  onClick={closePanelAndRestoreFocus}
                >
                  <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                </button>
              </PlaygroundTooltip>
            </div>

            {sphere3D ? (
              <>
                <p className="mt-2 text-caption leading-relaxed text-subtle-foreground">
                  Clears manual 3D sphere positions and restores automatic
                  placement and default orientation.
                </p>
                <button
                  type="button"
                  className="appearance-option mt-3 w-full"
                  data-testid="sphere3d-reset-layout"
                  aria-label="Reset 3D sphere layout"
                  onClick={() => {
                    setPanel(null);
                    onResetSphereLayout();
                  }}
                >
                  <RotateCcw
                    className="size-4 shrink-0"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 text-left">
                    Reset 3D sphere layout
                  </span>
                </button>
              </>
            ) : view === "web" ? (
              <>
                <p className="mt-2 text-caption leading-relaxed text-subtle-foreground">
                  Clears custom Web node positions for this workspace and
                  account, then returns to the automatic constellation.
                </p>
                <button
                  type="button"
                  className="appearance-option mt-3 w-full"
                  data-testid="web-reset-layout"
                  aria-label="Reset layout"
                  onClick={() => {
                    setPanel(null);
                    onResetWebLayout();
                  }}
                >
                  <RotateCcw
                    className="size-4 shrink-0"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 text-left">
                    Reset layout
                  </span>
                </button>
              </>
            ) : (
              <>
                <p className="mt-2 text-caption leading-relaxed text-subtle-foreground">
                  Spaces every entity in the current view onto a clean grid.
                  Saved positions for this view are replaced after you confirm.
                </p>
                <button
                  type="button"
                  className="appearance-option mt-3 w-full"
                  data-testid="arrange-layout-button"
                  aria-label="Arrange graph layout"
                  onClick={() => {
                    setPanel(null);
                    onArrangeLayout();
                  }}
                >
                  <LayoutGrid
                    className="size-4 shrink-0"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 text-left">
                    Arrange layout…
                  </span>
                </button>
              </>
            )}
          </div>
        ) : null}

        <div
          className="playground-dock"
          role="group"
          aria-label="Playground actions"
        >
          {collapsed ? (
            <PlaygroundTooltip label="Expand Playground dock">
              <button
                type="button"
                className="playground-dock-button"
                data-glass=""
                data-pointer=""
                data-testid="playground-dock-expand"
                aria-label="Expand Playground dock"
                aria-expanded={false}
                onClick={() => persistCollapsed(false)}
              >
                <ChevronUp strokeWidth={1.8} aria-hidden="true" />
              </button>
            </PlaygroundTooltip>
          ) : (
            <>
              <PlaygroundTooltip label="Capture a personal thought">
                <button
                  type="button"
                  className="playground-dock-button"
                  data-glass=""
                  data-pointer=""
                  data-testid="quick-capture-button"
                  aria-label="Capture a personal thought"
                  onClick={onCapture}
                >
                  <Feather strokeWidth={1.7} aria-hidden="true" />
                </button>
              </PlaygroundTooltip>

              {sphere3D ? null : (
                <PlaygroundTooltip label={selfStringLabel}>
                  <button
                    type="button"
                    className="playground-dock-button"
                    data-glass=""
                    data-pointer=""
                    data-testid="draw-self-string-button"
                    aria-label={selfStringLabel}
                    aria-pressed={drawingActive}
                    onClick={onToggleSelfString}
                  >
                    <Link2 strokeWidth={1.7} aria-hidden="true" />
                  </button>
                </PlaygroundTooltip>
              )}

              <span className="playground-dock-divider" aria-hidden="true" />

              <PlaygroundTooltip label={filterLabel}>
                <button
                  type="button"
                  className="playground-dock-button"
                  data-glass=""
                  data-pointer=""
                  data-testid="filters-button"
                  aria-label={filterLabel}
                  onClick={onOpenFilters}
                >
                  <Filter strokeWidth={1.7} aria-hidden="true" />
                  {activeFilterCount > 0 ? (
                    <span className="playground-dock-badge" aria-hidden="true">
                      {activeFilterCount > 99 ? "99+" : activeFilterCount}
                    </span>
                  ) : null}
                </button>
              </PlaygroundTooltip>

              <PlaygroundTooltip label="Manage clusters">
                <button
                  type="button"
                  className="playground-dock-button"
                  data-glass=""
                  data-pointer=""
                  data-testid="clusters-button"
                  aria-label="Manage clusters"
                  onClick={onOpenClusters}
                >
                  <Layers strokeWidth={1.7} aria-hidden="true" />
                </button>
              </PlaygroundTooltip>

              <PlaygroundTooltip label="Open simulated suggestions">
                <button
                  type="button"
                  className="playground-dock-button"
                  data-glass=""
                  data-pointer=""
                  data-testid="suggestions-button"
                  aria-label="Open simulated suggestions"
                  onClick={onOpenSuggestions}
                >
                  <Sparkles strokeWidth={1.7} aria-hidden="true" />
                </button>
              </PlaygroundTooltip>

              <PlaygroundTooltip label="Open accessible graph list">
                <button
                  type="button"
                  className="playground-dock-button"
                  data-glass=""
                  data-pointer=""
                  data-testid="list-button"
                  aria-label="Open accessible graph list"
                  onClick={onOpenList}
                >
                  <List strokeWidth={1.7} aria-hidden="true" />
                </button>
              </PlaygroundTooltip>

              <span className="playground-dock-divider" aria-hidden="true" />

              <PlaygroundTooltip label="Playground appearance">
                <button
                  ref={appearanceTriggerRef}
                  type="button"
                  className="playground-dock-button"
                  data-glass=""
                  data-pointer=""
                  data-testid="playground-appearance-button"
                  aria-label="Playground appearance"
                  aria-haspopup="dialog"
                  aria-expanded={panel === "appearance"}
                  onClick={() =>
                    setPanel((current) =>
                      current === "appearance" ? null : "appearance",
                    )
                  }
                >
                  <Palette strokeWidth={1.7} aria-hidden="true" />
                </button>
              </PlaygroundTooltip>

              <PlaygroundTooltip label="Layout options">
                <button
                  ref={layoutTriggerRef}
                  type="button"
                  className="playground-dock-button"
                  data-glass=""
                  data-pointer=""
                  data-testid="playground-layout-button"
                  aria-label="Layout options"
                  aria-haspopup="dialog"
                  aria-expanded={panel === "layout"}
                  onClick={() =>
                    setPanel((current) =>
                      current === "layout" ? null : "layout",
                    )
                  }
                >
                  <LayoutGrid strokeWidth={1.7} aria-hidden="true" />
                </button>
              </PlaygroundTooltip>

              <span className="playground-dock-divider" aria-hidden="true" />

              <PlaygroundTooltip label="Collapse Playground dock">
                <button
                  type="button"
                  className="playground-dock-button"
                  data-glass=""
                  data-pointer=""
                  data-testid="playground-dock-collapse"
                  aria-label="Collapse Playground dock"
                  aria-expanded={true}
                  onClick={() => persistCollapsed(true)}
                >
                  <ChevronDown strokeWidth={1.8} aria-hidden="true" />
                </button>
              </PlaygroundTooltip>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
