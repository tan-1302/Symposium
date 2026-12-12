"use client";

import { ArrowUpRight, SquareDashed, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const propertyRows = [
  { label: "Kind", value: "—" },
  { label: "Origin", value: "—" },
  { label: "Dimension", value: "—" },
  { label: "Links", value: "—" },
] as const;

interface InspectorContentProps {
  /** Supplied by the inline panel; the overlay sheet owns its own close button. */
  onClose?: () => void;
}

/**
 * Right-hand inspector. Phase 01 defines structure, hierarchy and empty
 * state; selection metadata is populated when the graph ships.
 */
export function InspectorContent({ onClose }: InspectorContentProps) {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-hairline pr-2 pl-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="label-mono text-subtle-foreground">Inspector</span>
          <Badge tone="outline">Empty</Badge>
        </div>
        {onClose ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Hide inspector"
          >
            <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <div className="scrollbar-subtle flex-1 overflow-y-auto px-3 py-3">
        <div className="flex flex-col items-center rounded-md border border-dashed border-hairline px-4 py-8 text-center">
          <SquareDashed
            className="size-4 text-subtle-foreground"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <p className="mt-3 text-[13px] font-medium text-foreground">
            No selection
          </p>
          <p className="mt-1 max-w-52 text-xs leading-relaxed text-muted-foreground">
            Select an observation or relationship on the canvas to inspect its
            metadata.
          </p>
        </div>

        <section aria-labelledby="inspector-properties" className="mt-5">
          <h2 id="inspector-properties" className="label-mono text-subtle-foreground">
            Properties
          </h2>
          <dl className="mt-2 divide-y divide-hairline overflow-hidden rounded-md border border-hairline bg-surface-raised/40">
            {propertyRows.map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between gap-3 px-2.5 py-2"
              >
                <dt className="text-[12px] text-muted-foreground">
                  {row.label}
                </dt>
                <dd className="numeric text-[12px] text-subtle-foreground">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="inspector-workspace" className="mt-5">
          <h2
            id="inspector-workspace"
            className="label-mono text-subtle-foreground"
          >
            Workspace
          </h2>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="mt-2 block">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled
                  className="w-full justify-between"
                  aria-label="Open workspace (available in Phase 03)"
                >
                  Open workspace
                  <ArrowUpRight
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" className="flex items-center gap-1.5">
              <span>Opens with the graph engine</span>
              <span className="text-subtle-foreground">· Phase 03</span>
            </TooltipContent>
          </Tooltip>
        </section>
      </div>

      <div className="shrink-0 border-t border-hairline px-3 py-2">
        <p className="flex items-center gap-1.5 text-[11px] text-subtle-foreground">
          <Kbd>]</Kbd>
          <span>toggles this panel</span>
        </p>
      </div>
    </div>
  );
}
