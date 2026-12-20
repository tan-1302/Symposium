"use client";

import * as React from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  getObservationKindLabel,
  getRelationshipKindLabel,
  relationshipFallbackLabel,
  type GraphProjection,
  type GraphSelection,
} from "@/domain/graph";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";

interface GraphEntityListSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projection: GraphProjection | null;
  selection: GraphSelection | null;
}

/**
 * Keyboard and screen-reader accessible alternative to pointer-only graph
 * manipulation. Every projected observation and relationship is reachable in
 * DOM order with native buttons and links.
 */
export function GraphEntityListSheet({
  open,
  onOpenChange,
  projection,
  selection,
}: GraphEntityListSheetProps) {
  const setSelection = useGraphSelectionStore((state) => state.setSelection);
  const requestFocus = useKnowledgeEditorStore((state) => state.requestFocus);

  const selectNode = (id: string) => {
    setSelection({ type: "node", entityId: id, entityKind: "observation" });
    requestFocus(id);
  };

  const selectEdge = (relationship: GraphProjection["edges"][number]) => {
    setSelection({
      type: "edge",
      relationshipId: relationship.relationshipId,
      relationshipKind: relationship.relationshipKind,
    });
  };

  const nodeTitle = (id: string) =>
    projection?.nodes.find((node) => node.id === id)?.title ?? "Excluded endpoint";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-[400px] overflow-y-auto" data-testid="graph-entity-list">
        <SheetHeader>
          <SheetTitle>Accessible graph list</SheetTitle>
          <SheetDescription>
            Select or focus any projected observation without dragging or hovering.
          </SheetDescription>
        </SheetHeader>

        {!projection ? (
          <p className="px-5 text-ui-sm text-muted-foreground">Loading graph…</p>
        ) : (
          <div className="flex-1 space-y-5 px-5 pb-6">
            <section aria-labelledby="graph-list-nodes">
              <h3 id="graph-list-nodes" className="label-mono pb-2 text-subtle-foreground">
                Observations ({projection.nodes.length})
              </h3>
              {projection.nodes.length === 0 ? (
                <p className="text-ui-sm text-muted-foreground">
                  No observations in this view or filter.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {projection.nodes.map((node) => {
                    const isSelected =
                      selection?.type === "node" &&
                      selection.entityId === node.id;
                    return (
                      <li key={node.id} className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant={isSelected ? "secondary" : "ghost"}
                          size="sm"
                          className="h-auto min-h-11 flex-1 justify-between gap-3 py-2 text-left"
                          aria-pressed={isSelected}
                          data-testid={`graph-list-node-${node.id}`}
                          onClick={() => selectNode(node.id)}
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-ui-sm text-foreground">
                              {node.title}
                            </span>
                            <span className="label-mono block truncate text-[10px] text-subtle-foreground">
                              {getObservationKindLabel(node.entityKind)}
                              {node.dimensionLabel ? ` · ${node.dimensionLabel}` : ""}
                            </span>
                          </span>
                          <Badge tone="outline" className="shrink-0">
                            {node.relationshipCount}
                          </Badge>
                        </Button>
                        <Link
                          href={`/observations/${node.id}`}
                          className="glass glass-interactive flex h-11 items-center rounded-full px-3 text-caption text-muted-foreground outline-none focus-ring"
                          aria-label={`Open workspace for ${node.title}`}
                        >
                          Open
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section aria-labelledby="graph-list-relationships">
              <h3 id="graph-list-relationships" className="label-mono pb-2 text-subtle-foreground">
                Relationships ({projection.edges.length})
              </h3>
              {projection.edges.length === 0 ? (
                <p className="text-ui-sm text-muted-foreground">
                  No relationships have both endpoints in this view.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {projection.edges.map((edge) => {
                    const isSelected =
                      selection?.type === "edge" &&
                      selection.relationshipId === edge.relationshipId;
                    const label = edge.label ?? relationshipFallbackLabel(edge.relationshipKind);
                    const kindLabel = getRelationshipKindLabel(edge.relationshipKind);
                    return (
                      <li key={edge.id} className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant={isSelected ? "secondary" : "ghost"}
                          size="sm"
                          className="h-auto min-h-11 flex-1 justify-start py-2 text-left"
                          aria-pressed={isSelected}
                          data-testid={`graph-list-edge-${edge.relationshipId}`}
                          onClick={() => selectEdge(edge)}
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-ui-sm text-foreground">
                              {label}
                            </span>
                            <span className="label-mono block truncate text-[10px] text-subtle-foreground">
                              {kindLabel} · {nodeTitle(edge.source)} → {nodeTitle(edge.target)}
                            </span>
                          </span>
                        </Button>
                        <Link
                          href={
                            edge.relationshipKind === "self-string"
                              ? `/connections/${edge.relationshipId}`
                              : `/connections/${edge.relationshipId}`
                          }
                          className="glass glass-interactive flex h-11 items-center rounded-full px-3 text-caption text-muted-foreground outline-none focus-ring"
                          aria-label={`Open workspace for ${label}`}
                        >
                          Open
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
