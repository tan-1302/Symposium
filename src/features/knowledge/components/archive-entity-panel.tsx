"use client";

import * as React from "react";
import { AlertTriangle, Archive, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { isSymposiumError, toUserMessage } from "@/domain/contracts";
import type { EntityRef } from "@/domain/contracts";
import {
  getRelationshipKindLabel,
  relationshipFallbackLabel,
} from "@/domain/graph";

import {
  useArchivePreview,
  useKnowledgeMutations,
} from "@/features/knowledge/queries/knowledge-queries";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";

export function ArchiveEntityPanel({
  entityRef,
  onClose,
}: {
  entityRef: EntityRef;
  onClose: () => void;
}) {
  const preview = useArchivePreview(entityRef);
  const graph = usePlaygroundGraph("canvas");
  const mutations = useKnowledgeMutations();
  const selection = useGraphSelectionStore((state) => state.selection);
  const clearSelection = useGraphSelectionStore((state) => state.clearSelection);

  const [confirming, setConfirming] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const title =
    entityRef.type === "observation"
      ? graph.data?.snapshot.nodes.find((node) => node.id === entityRef.id)?.title
      : (() => {
          const link = graph.data?.snapshot.relationships.find(
            (item) => item.id === entityRef.id,
          );
          return link
            ? (link.title ?? relationshipFallbackLabel(link.kind))
            : undefined;
        })();

  async function archive() {
    if (!preview.data) return;
    setMessage(null);
    try {
      const result = await mutations.archive.mutateAsync({
        entityRef,
        expectedVersion: preview.data.version,
      });
      const selectionCleared =
        (selection?.type === "node" &&
          entityRef.type === "observation" &&
          selection.entityId === entityRef.id) ||
        (selection?.type === "edge" &&
          (selection.relationshipId === entityRef.id ||
            result.archivedRelationshipIds.includes(selection.relationshipId)));
      if (selectionCleared) clearSelection();
      onClose();
    } catch (error) {
      if (isSymposiumError(error) && error.code === "conflict") {
        setMessage(
          "The entity changed since the preview was opened. Counts were refreshed; review and confirm again.",
        );
        await preview.refetch();
        setConfirming(false);
        return;
      }
      setMessage(toUserMessage(error));
    }
  }

  if (preview.isPending) {
    return (
      <div className="flex flex-1 items-center justify-center px-5 py-12">
        <p
          role="status"
          className="flex items-center gap-2.5 text-ui-sm text-muted-foreground"
        >
          <LoaderCircle
            className="size-5 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
          Building the archive preview…
        </p>
      </div>
    );
  }

  if (preview.isError || !preview.data) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-12 text-center">
        <AlertTriangle
          className="size-5 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p role="alert" className="text-ui-sm text-foreground">
          {toUserMessage(preview.error)}
        </p>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void preview.refetch()}
        >
          Retry
        </Button>
      </div>
    );
  }

  const data = preview.data;
  const pending = mutations.archive.isPending;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-subtle flex-1 overflow-y-auto px-5 pb-4">
        <div className="glass-inset rounded-2xl px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="label-mono text-subtle-foreground">
              {entityRef.type === "observation" ? "Observation" : "Relationship"}
            </span>
            <span className="numeric text-caption text-subtle-foreground">
              v{data.version}
            </span>
          </div>
          <p className="mt-1.5 text-ui-lg font-medium tracking-[-0.01em] text-foreground">
            {title ?? "Untitled entity"}
          </p>
        </div>

        <p className="mt-4 text-ui-sm leading-relaxed text-muted-foreground">
          Archiving removes this entity from the Playground. Nothing is
          permanently deleted in this milestone: ordered membership, research,
          revisions and sources are preserved for a future restore flow.
        </p>

        <dl className="glass-inset mt-4 divide-y divide-hairline overflow-hidden rounded-2xl">
          {[
            {
              label: "Incident relationships",
              value: data.counts.affectedRelationships,
            },
            {
              label: "Preserved research entries",
              value: data.counts.preservedResearchEntries,
            },
            {
              label: "Preserved revisions",
              value: data.counts.preservedRevisions,
            },
            {
              label: "Preserved source links",
              value: data.counts.preservedSourceLinks,
            },
            {
              label: "Saved layout positions",
              value: data.counts.preservedLayoutPositions,
            },
          ].map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5"
            >
              <dt className="text-ui-sm text-muted-foreground">{row.label}</dt>
              <dd className="numeric text-ui-sm text-foreground">{row.value}</dd>
            </div>
          ))}
        </dl>

        {data.affectedRelationships.length > 0 ? (
          <>
            <h3 className="label-mono mt-5 text-subtle-foreground">
              Relationships archived with this observation
            </h3>
            <ul className="glass-inset mt-2.5 divide-y divide-hairline overflow-hidden rounded-2xl">
              {data.affectedRelationships.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <span className="min-w-0 truncate text-ui-sm text-foreground">
                    {item.title ?? relationshipFallbackLabel(item.kind)}
                  </span>
                  <span className="label-mono shrink-0 text-subtle-foreground">
                    {getRelationshipKindLabel(item.kind)} ·{" "}
                    {item.memberIds.length} members
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {message ? (
          <p
            role="alert"
            className="glass-inset mt-4 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
          >
            <AlertTriangle
              className="mt-0.5 size-5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            {message}
          </p>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline px-5 py-4">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClose}
          disabled={pending}
        >
          Cancel
        </Button>
        {confirming ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirming(false)}
              disabled={pending}
            >
              Keep entity
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void archive()}
              disabled={pending}
            >
              <Archive
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              {pending ? "Archiving…" : "Confirm archive"}
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setConfirming(true)}
            disabled={pending}
          >
            <Archive
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Archive…
          </Button>
        )}
      </div>
    </div>
  );
}
