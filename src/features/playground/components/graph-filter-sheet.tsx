"use client";

import * as React from "react";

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
  activeGraphFilterCount,
  getObservationKindLabel,
  getOriginLabel,
  getRelationshipKindLabel,
  getStatusLabel,
  observationKinds,
  observationOrigins,
  relationshipKinds,
  type GraphFilters,
  type GraphNodeDTO,
} from "@/domain/graph";
import type { Cluster } from "@/domain/clusters";
import { cn } from "@/lib/utils";
import { useGraphViewStore } from "@/features/playground/state/graph-view-store";

const FILTER_STATUSES = ["draft", "ready"] as const;

interface GraphFilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodes: readonly GraphNodeDTO[];
  clusters: readonly Cluster[];
  projectedNodeCount: number;
  totalNodeCount: number;
  projectedRelationshipCount: number;
  totalRelationshipCount: number;
}

function toggleValue<T extends string>(list: readonly T[] | undefined, value: T): T[] {
  const current = list ?? [];
  return current.includes(value)
    ? current.filter((item) => item !== value)
    : [...current, value];
}

function CheckOption({
  checked,
  onChange,
  label,
  testId,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  testId?: string;
}) {
  return (
    <label
      className={cn(
        "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2.5 py-1.5 text-ui-sm text-foreground",
        "transition-colors hover:bg-surface-hover",
      )}
    >
      <input
        type="checkbox"
        className="size-4 shrink-0 accent-foreground focus-ring"
        checked={checked}
        data-testid={testId}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="truncate">{label}</span>
    </label>
  );
}

/**
 * Safe metadata filters (kind, origin, dimension, tags, status, relationship
 * kind, cluster membership). Selecting a filter hides entities; relationships
 * with any hidden endpoint are omitted by the projection (no dangling edges).
 */
export function GraphFilterSheet({
  open,
  onOpenChange,
  nodes,
  clusters,
  projectedNodeCount,
  totalNodeCount,
  projectedRelationshipCount,
  totalRelationshipCount,
}: GraphFilterSheetProps) {
  const filters = useGraphViewStore((state) => state.filters);
  const setFilters = useGraphViewStore((state) => state.setFilters);
  const clearFilters = useGraphViewStore((state) => state.clearFilters);
  const activeCount = activeGraphFilterCount(filters);

  const dimensions = React.useMemo(
    () =>
      [...new Set(nodes.map((node) => node.dimension?.trim()).filter((value): value is string => Boolean(value)))]
        .sort((left, right) => left.localeCompare(right)),
    [nodes],
  );
  const tags = React.useMemo(
    () =>
      [...new Set(nodes.flatMap((node) => node.tags.map((tag) => tag.trim())).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right)),
    [nodes],
  );
  const dimensionsWithSelected = [...new Set([...dimensions, ...(filters.dimensions ?? [])])].sort((a, b) => a.localeCompare(b));
  const tagsWithSelected = [...new Set([...tags, ...(filters.tags ?? [])])].sort((a, b) => a.localeCompare(b));

  const update = (patch: Partial<GraphFilters>) => {
    setFilters({ ...filters, ...patch });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-[380px] overflow-y-auto" data-testid="graph-filter-sheet">
        <SheetHeader>
          <SheetTitle>Filter graph</SheetTitle>
          <SheetDescription>
            Safe metadata only. Edges with a hidden endpoint are omitted, not left dangling.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-5 px-5 pb-5">
          <div className="glass-inset rounded-2xl px-3.5 py-3 text-ui-sm text-muted-foreground">
            Showing{" "}
            <span className="numeric text-foreground">{projectedNodeCount}</span> of{" "}
            <span className="numeric text-foreground">{totalNodeCount}</span> observations
            {" · "}
            <span className="numeric text-foreground">{projectedRelationshipCount}</span> of{" "}
            <span className="numeric text-foreground">{totalRelationshipCount}</span> relationships
            {activeCount > 0 ? (
              <Badge tone="outline" className="ml-2">
                {activeCount} active
              </Badge>
            ) : null}
          </div>

          <fieldset className="space-y-1">
            <legend className="label-mono px-1 pb-1 text-subtle-foreground">Observation kind</legend>
            {observationKinds.map((kind) => (
              <CheckOption
                key={kind}
                testId={`filter-kind-${kind}`}
                checked={Boolean(filters.kinds?.includes(kind))}
                onChange={(checked) =>
                  update({ kinds: checked ? toggleValue(filters.kinds, kind) : (filters.kinds ?? []).filter((item) => item !== kind) })
                }
                label={getObservationKindLabel(kind)}
              />
            ))}
          </fieldset>

          <fieldset className="space-y-1">
            <legend className="label-mono px-1 pb-1 text-subtle-foreground">Origin</legend>
            {observationOrigins.map((origin) => (
              <CheckOption
                key={origin}
                testId={`filter-origin-${origin}`}
                checked={Boolean(filters.origins?.includes(origin))}
                onChange={(checked) =>
                  update({ origins: checked ? toggleValue(filters.origins, origin) : (filters.origins ?? []).filter((item) => item !== origin) })
                }
                label={getOriginLabel(origin)}
              />
            ))}
          </fieldset>

          <fieldset className="space-y-1">
            <legend className="label-mono px-1 pb-1 text-subtle-foreground">Relationship kind</legend>
            {relationshipKinds.map((kind) => (
              <CheckOption
                key={kind}
                testId={`filter-relationship-${kind}`}
                checked={Boolean(filters.relationshipKinds?.includes(kind))}
                onChange={(checked) =>
                  update({
                    relationshipKinds: checked
                      ? toggleValue(filters.relationshipKinds, kind)
                      : (filters.relationshipKinds ?? []).filter((item) => item !== kind),
                  })
                }
                label={getRelationshipKindLabel(kind)}
              />
            ))}
          </fieldset>

          <fieldset className="space-y-1">
            <legend className="label-mono px-1 pb-1 text-subtle-foreground">Status</legend>
            {FILTER_STATUSES.map((status) => (
              <CheckOption
                key={status}
                testId={`filter-status-${status}`}
                checked={Boolean(filters.statuses?.includes(status))}
                onChange={(checked) =>
                  update({ statuses: checked ? toggleValue(filters.statuses, status) : (filters.statuses ?? []).filter((item) => item !== status) })
                }
                label={getStatusLabel(status)}
              />
            ))}
          </fieldset>

          {dimensionsWithSelected.length > 0 ? (
            <fieldset className="space-y-1">
              <legend className="label-mono px-1 pb-1 text-subtle-foreground">Dimensions</legend>
              <div className="max-h-44 overflow-y-auto pr-1">
                {dimensionsWithSelected.map((dimension) => (
                  <CheckOption
                    key={dimension}
                    testId={`filter-dimension-${dimension}`}
                    checked={Boolean(filters.dimensions?.includes(dimension))}
                    onChange={(checked) =>
                      update({
                        dimensions: checked
                          ? toggleValue(filters.dimensions, dimension)
                          : (filters.dimensions ?? []).filter((item) => item !== dimension),
                      })
                    }
                    label={dimension}
                  />
                ))}
              </div>
            </fieldset>
          ) : null}

          {tagsWithSelected.length > 0 ? (
            <fieldset className="space-y-1">
              <legend className="label-mono px-1 pb-1 text-subtle-foreground">Tags</legend>
              <div className="max-h-44 overflow-y-auto pr-1">
                {tagsWithSelected.map((tag) => (
                  <CheckOption
                    key={tag}
                    testId={`filter-tag-${tag}`}
                    checked={Boolean(filters.tags?.includes(tag))}
                    onChange={(checked) =>
                      update({
                        tags: checked
                          ? toggleValue(filters.tags, tag)
                          : (filters.tags ?? []).filter((item) => item !== tag),
                      })
                    }
                    label={tag}
                  />
                ))}
              </div>
            </fieldset>
          ) : null}

          <fieldset className="space-y-1">
            <legend className="label-mono px-1 pb-1 text-subtle-foreground">
              Cluster membership
            </legend>
            {clusters.length === 0 ? (
              <p className="px-1 text-caption leading-relaxed text-muted-foreground">
                Create a manual cluster in Cluster view to filter by membership.
              </p>
            ) : (
              clusters.map((cluster) => (
                <CheckOption
                  key={cluster.id}
                  testId={`filter-cluster-${cluster.id}`}
                  checked={Boolean(filters.clusterIds?.includes(cluster.id))}
                  onChange={(checked) =>
                    update({
                      clusterIds: checked
                        ? toggleValue(filters.clusterIds, cluster.id)
                        : (filters.clusterIds ?? []).filter((item) => item !== cluster.id),
                    })
                  }
                  label={`${cluster.name} (${cluster.members.length})`}
                />
              ))
            )}
          </fieldset>
        </div>

        <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-hairline bg-surface px-5 py-4">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="filter-clear"
            disabled={activeCount === 0}
            onClick={clearFilters}
          >
            Clear all
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
