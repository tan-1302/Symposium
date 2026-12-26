"use client";

import * as React from "react";
import { Info, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { getGraphView, type GraphView } from "@/config/views";
import type { GraphSnapshot } from "@/domain/graph";
import { PlaygroundTooltip } from "@/features/playground/components/playground-tooltip";

export interface GraphInformationProps {
  view: GraphView;
  nodeCount: number;
  relationshipCount: number;
  loadedCounts: { readonly nodes: number; readonly relationships: number };
  totalCounts: { readonly nodes: number; readonly relationships: number };
  pageInfo?: GraphSnapshot["page"];
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  activeFilterCount: number;
}

function scopeLabel(
  scope: NonNullable<GraphSnapshot["page"]>["scope"] | undefined,
): string {
  return scope === "sphere"
    ? "Personal Thinking Sphere (one-hop bridged)"
    : "Workspace graph";
}

/**
 * On-demand Graph Information control. All ordinary statistics live in this
 * popover; nothing numeric occupies permanent canvas space. Meaningful
 * partial/loading/error warnings stay visible elsewhere in the HUD.
 */
export function GraphInformationControl({
  view,
  nodeCount,
  relationshipCount,
  loadedCounts,
  totalCounts,
  pageInfo,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  activeFilterCount,
}: GraphInformationProps) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const partial = Boolean(pageInfo?.partial || hasNextPage);
  const viewLabel = getGraphView(view).label;

  React.useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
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
  }, [open]);

  return (
    <div ref={rootRef} className="pointer-events-auto relative">
      <div className="playground-float-group">
        <PlaygroundTooltip label="Graph information" side="bottom" align="end">
          <button
            ref={triggerRef}
            type="button"
            className="playground-dock-button"
            data-glass=""
            data-pointer=""
            data-testid="graph-info-button"
            aria-label="Graph information"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
          >
            <Info
              className="size-[18px]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
          </button>
        </PlaygroundTooltip>
      </div>

      {open ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Graph information"
          data-state="open"
          data-testid="graph-info-panel"
          tabIndex={-1}
          className={cn(
            "playground-hud-panel absolute top-full right-0 z-40 mt-2 w-[302px] max-w-[calc(100vw-2rem)] p-3.5 outline-none",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="chapter-overline">Graph information</p>
            <PlaygroundTooltip label="Close graph information" align="end">
              <button
                type="button"
                className="playground-panel-close"
                data-glass=""
                data-pointer=""
                aria-label="Close graph information"
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus({ preventScroll: true });
                }}
              >
                <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              </button>
            </PlaygroundTooltip>
          </div>

          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-caption">
            <div>
              <dt className="label-mono text-subtle-foreground">Nodes in view</dt>
              <dd className="numeric mt-0.5 text-ui-sm text-foreground">
                {nodeCount}
              </dd>
            </div>
            <div>
              <dt className="label-mono text-subtle-foreground">
                Relationships
              </dt>
              <dd className="numeric mt-0.5 text-ui-sm text-foreground">
                {relationshipCount}
              </dd>
            </div>
            <div>
              <dt className="label-mono text-subtle-foreground">Loaded nodes</dt>
              <dd className="numeric mt-0.5 text-ui-sm text-foreground">
                {loadedCounts.nodes} of {totalCounts.nodes}
              </dd>
            </div>
            <div>
              <dt className="label-mono text-subtle-foreground">
                Loaded relationships
              </dt>
              <dd className="numeric mt-0.5 text-ui-sm text-foreground">
                {loadedCounts.relationships} of {totalCounts.relationships}
              </dd>
            </div>
          </dl>

          <div className="mt-3 grid gap-2 border-t border-hairline pt-3 text-caption">
            <div className="flex items-start justify-between gap-3">
              <span className="label-mono text-subtle-foreground">View</span>
              <span className="text-right text-foreground">{viewLabel}</span>
            </div>
            <div className="flex items-start justify-between gap-3">
              <span className="label-mono text-subtle-foreground">
                Data scope
              </span>
              <span className="text-right text-foreground">
                {scopeLabel(pageInfo?.scope)}
              </span>
            </div>
            <div className="flex items-start justify-between gap-3">
              <span className="label-mono text-subtle-foreground">
                Data status
              </span>
              <span className="flex flex-wrap items-center justify-end gap-1.5 text-right text-foreground">
                {partial ? (
                  <>
                    <Badge tone="outline">Partial</Badge>
                    <span>
                      {loadedCounts.nodes} of {totalCounts.nodes} nodes loaded
                    </span>
                  </>
                ) : (
                  "All nodes loaded"
                )}
              </span>
            </div>
            {isFetchingNextPage ? (
              <p role="status" className="text-subtle-foreground">
                Loading the next graph page…
              </p>
            ) : null}
            {isFetchNextPageError ? (
              <p role="alert" className="text-foreground">
                The next graph page could not be loaded. Loaded nodes are
                unchanged.
              </p>
            ) : null}
            {activeFilterCount > 0 ? (
              <div className="flex items-start justify-between gap-3">
                <span className="label-mono text-subtle-foreground">
                  Filters
                </span>
                <span className="text-right text-foreground">
                  {activeFilterCount} active
                </span>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
