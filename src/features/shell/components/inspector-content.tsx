"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowUpRight, SquareDashed, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  getObservationKindLabel,
  getRelationshipKindLabel,
} from "@/domain/graph";
import { resolveSelection } from "@/domain/graph-projection";
import { toPersistedViewKey } from "@/config/views";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { GraphEntityInspector } from "@/features/playground/components/graph-entity-inspector";
import {
  NodeArrangeControls,
  SelectionActions,
} from "@/features/knowledge/components/entity-actions";
import { useGraphSelection } from "@/features/playground/state/graph-selection-store";
import { useShell } from "@/features/shell/shell-provider";

const propertyRows = [
  { label: "Kind", value: "—" },
  { label: "Origin", value: "—" },
  { label: "Dimension", value: "—" },
  { label: "Links", value: "—" },
] as const;

interface InspectorContentProps {
  onClose?: () => void;
}

export function InspectorContent({ onClose }: InspectorContentProps) {
  const selection = useGraphSelection();
  const uiView = useShell().view;
  const view = toPersistedViewKey(uiView);
  const graph = usePlaygroundGraph(view);
  const details = useMemo(
    () => (graph.data ? resolveSelection(graph.data.snapshot, selection) : null),
    [graph.data, selection],
  );

  const selectionLabel = details
    ? details.type === "node"
      ? getObservationKindLabel(details.node.kind)
      : getRelationshipKindLabel(details.link.kind)
    : null;


  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-hairline pr-3 pl-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="label-mono text-subtle-foreground">Inspector</span>
          <Badge tone="outline">{selectionLabel ?? "Empty"}</Badge>
        </div>
        {onClose ? (
          <Button
            variant="secondary"
            size="icon-sm"
            onClick={onClose}
            aria-label="Hide inspector"
          >
            <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <div className="scrollbar-subtle flex-1 overflow-y-auto px-5 py-5">
        {details ? (
          <>
            <GraphEntityInspector details={details} />
            <SelectionActions details={details} />
            {details.type === "node" && uiView !== "web" ? (
              <NodeArrangeControls nodeId={details.node.id} />
            ) : null}
          </>
        ) : (
          <>
            <div className="glass-inset flex flex-col items-center rounded-2xl px-5 py-10 text-center">
              <SquareDashed
                className="size-6 text-subtle-foreground"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <p className="mt-4 text-title font-medium text-foreground">
                No selection
              </p>
              <p className="mt-2 max-w-64 text-ui-sm leading-relaxed text-muted-foreground">
                Select an observation or relationship in the Playground —
                canvas or web — to inspect its metadata.
              </p>
            </div>

            <section aria-labelledby="inspector-properties" className="mt-6">
              <h2
                id="inspector-properties"
                className="label-mono text-subtle-foreground"
              >
                Properties
              </h2>
              <dl className="glass-inset mt-2.5 divide-y divide-hairline overflow-hidden rounded-2xl">
                {propertyRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <dt className="text-ui-sm text-muted-foreground">
                      {row.label}
                    </dt>
                    <dd className="numeric text-ui-sm text-subtle-foreground">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </>
        )}

        <section aria-labelledby="inspector-workspace" className="mt-6">
          <h2
            id="inspector-workspace"
            className="label-mono text-subtle-foreground"
          >
            Workspace
          </h2>
          {details?.type === "node" ? (
            <Button
              asChild
              variant="secondary"
              size="sm"
              className="mt-2.5 w-full justify-between"
            >
              <Link
                href={`/observations/${details.node.id}`}
                aria-label={`Open workspace for ${details.node.title}`}
              >
                Open workspace
                <ArrowUpRight
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </Link>
            </Button>
          ) : details?.type === "edge" ? (
            <Button
              asChild
              variant="secondary"
              size="sm"
              className="mt-2.5 w-full justify-between"
            >
              <Link
                href={`/connections/${details.link.id}`}
                aria-label={`Open workspace for ${details.link.title ?? "this relationship"}`}
              >
                Open workspace
                <ArrowUpRight
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </Link>
            </Button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="mt-2.5 block">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled
                    className="w-full justify-between"
                    aria-label="Open workspace (select an observation or relationship first)"
                  >
                    Open workspace
                    <ArrowUpRight
                      className="size-4"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="flex items-center gap-1.5">
                <span>Select an observation or relationship to open its workspace</span>
              </TooltipContent>
            </Tooltip>
          )}
        </section>
      </div>

      <div className="shrink-0 border-t border-hairline px-5 py-3">
        <p className="flex items-center gap-2 text-ui-sm text-subtle-foreground">
          <Kbd>]</Kbd>
          <span>toggles this panel</span>
        </p>
      </div>
    </div>
  );
}
