"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  LoaderCircle,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  isSymposiumError,
  toUserMessage,
  type EntityRef,
} from "@/domain/contracts";
import {
  getObservationKindLabel,
  getRelationshipKindLabel,
  relationshipFallbackLabel,
} from "@/domain/graph";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import {
  useKnowledgeMutations,
  useObservationDeletePreview,
} from "@/features/knowledge/queries/knowledge-queries";
import { useKnowledgeStatusStore } from "@/features/knowledge/state/knowledge-status-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { graphPreferencesScope } from "@/features/playground/state/graph-view-store";
import { pruneSphere3DPositions } from "@/features/playground/state/sphere3d-position-store";

/**
 * Permanent deletion confirmation for an Observation or Self-Observation.
 * Reuses the shared right-side knowledge sheet and the archive preview
 * visual language, but shows a dedicated, accurate consequence breakdown.
 * The action is only reachable when the connected adapter exposes genuine
 * permanent deletion; API mode hides the entry points and the service fails
 * closed with an explicit unsupported error.
 */
export function DeleteObservationPanel({
  entityRef,
  onClose,
}: {
  entityRef: EntityRef;
  onClose: () => void;
}) {
  const runtime = useApplicationRuntime();
  const router = useRouter();
  const pathname = usePathname();
  const preview = useObservationDeletePreview(entityRef);
  const mutations = useKnowledgeMutations();
  const selection = useGraphSelectionStore((state) => state.selection);
  const clearSelection = useGraphSelectionStore((state) => state.clearSelection);
  const notify = useKnowledgeStatusStore((state) => state.notify);

  const [confirming, setConfirming] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  async function removeObservation() {
    if (!preview.data) return;
    if (preview.data.counts.activeGenerationJobs > 0) return;
    setMessage(null);
    try {
      const result = await mutations.deleteObservation.mutateAsync({
        observationId: entityRef.id,
        expectedVersion: preview.data.version,
      });
      const deletedRelationships = new Set(result.deletedRelationshipIds);
      const selectionCleared =
        (selection?.type === "node" &&
          selection.entityId === entityRef.id) ||
        (selection?.type === "edge" &&
          (selection.relationshipId === entityRef.id ||
            deletedRelationships.has(selection.relationshipId)));
      if (selectionCleared) clearSelection();
      pruneSphere3DPositions(
        graphPreferencesScope(
          runtime.session.workspaceId,
          runtime.session.userId,
        ),
        [entityRef.id],
      );
      notify(
        `${getObservationKindLabel(preview.data.kind)} permanently deleted.`,
      );
      onClose();
      if (pathname === `/observations/${entityRef.id}`) {
        router.replace("/playground");
      }
    } catch (error) {
      if (isSymposiumError(error) && error.code === "conflict") {
        setMessage(
          "The observation changed since the preview was opened. Counts were refreshed; review and confirm again. Nothing was deleted.",
        );
        await preview.refetch();
        setConfirming(false);
        return;
      }
      setMessage(`${toUserMessage(error)} Nothing was deleted.`);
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
          Building the deletion preview…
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
  const pending = mutations.deleteObservation.isPending;
  const kindLabel = getObservationKindLabel(data.kind);
  const kindLower = kindLabel.toLowerCase();
  const referenceLinks =
    data.counts.removedNoteLinks +
    data.counts.removedChecklistLinks +
    data.counts.removedCollectionLinks;
  const blockedByGeneration = data.counts.activeGenerationJobs > 0;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-testid="delete-observation-panel"
    >
      <div className="scrollbar-subtle flex-1 overflow-y-auto px-5 pb-4">
        <div className="glass-inset rounded-2xl px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="label-mono text-subtle-foreground">
              {kindLabel}
            </span>
            <span className="numeric text-caption text-subtle-foreground">
              v{data.version}
            </span>
          </div>
          <p className="mt-1.5 text-ui-lg font-medium tracking-[-0.01em] text-foreground">
            {data.title ?? `Untitled ${kindLower}`}
          </p>
        </div>

        <p className="mt-4 text-ui-sm leading-relaxed text-muted-foreground">
          This permanently deletes this {kindLower} and cannot be undone.
          Archive is a separate, reversible operation that preserves its
          research, revisions and relationships.
        </p>

        <div className="mt-4 rounded-xl border border-[color-mix(in_srgb,var(--danger)_32%,transparent)] bg-[color-mix(in_srgb,var(--danger)_7%,transparent)] px-3.5 py-3 text-caption leading-relaxed text-foreground">
          <p>
            The {kindLower} and every relationship connected to it (active and
            archived) are permanently deleted. Its personal research entries,
            attachments, learning revisions and source links are deleted with
            it. Other observations or self-observations in those relationships
            are kept.
          </p>
          <p className="mt-2 text-muted-foreground">
            Notes, checklist items, collections and clusters that reference it
            are kept; their links to it are removed. The workspace source
            library is kept.
          </p>
        </div>

        <dl className="glass-inset mt-4 divide-y divide-hairline overflow-hidden rounded-2xl">
          {[
            {
              label: "Connected relationships deleted",
              value: data.counts.affectedRelationships,
            },
            {
              label: "Personal research entries deleted",
              value: data.counts.deletedResearchEntries,
            },
            {
              label: "Learning revisions deleted",
              value: data.counts.deletedRevisions,
            },
            {
              label: "Attachments deleted",
              value: data.counts.removedAttachments,
            },
            {
              label: "Source links removed (sources kept)",
              value: data.counts.removedSourceLinks,
            },
            {
              label: "Reference links removed (notes, checklists, collections)",
              value: referenceLinks,
            },
            {
              label: "Cluster memberships removed (clusters kept)",
              value: data.counts.removedClusterMemberships,
            },
            {
              label: "Saved layout positions removed",
              value: data.counts.removedLayoutPositions,
            },
            {
              label: "Suggestions removed",
              value: data.counts.removedSuggestions,
            },
            {
              label: "Active AI generation jobs (must be cancelled first)",
              value: data.counts.activeGenerationJobs,
            },
          ].map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5"
            >
              <dt className="text-ui-sm text-muted-foreground">{row.label}</dt>
              <dd className="numeric text-ui-sm text-foreground">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>

        {data.affectedRelationships.length > 0 ? (
          <>
            <h3 className="label-mono mt-5 text-subtle-foreground">
              Connected relationships deleted with this {kindLower}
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
            <p className="mt-2 text-caption leading-relaxed text-subtle-foreground">
              Deleting these relationships removes the relationship records
              only; their other member observations and self-observations
              remain in your workspace.
            </p>
          </>
        ) : (
          <p className="mt-4 text-caption text-subtle-foreground">
            No connected relationships reference this {kindLower}.
          </p>
        )}

        {blockedByGeneration ? (
          <p
            role="alert"
            data-testid="observation-delete-generation-block"
            className="glass-inset mt-4 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
          >
            <AlertTriangle
              className="mt-0.5 size-5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            {data.counts.activeGenerationJobs} active AI generation{" "}
            {data.counts.activeGenerationJobs === 1 ? "job targets" : "jobs target"}{" "}
            this {kindLower} or its connected relationships. Cancel them in the
            workspace before deleting; nothing will be deleted while they are
            active.
          </p>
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
              Keep {kindLower}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              data-testid="observation-delete-confirm"
              onClick={() => void removeObservation()}
              disabled={pending || blockedByGeneration}
            >
              <Trash2
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              {pending ? "Deleting…" : "Delete permanently"}
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            data-testid="observation-delete-open-confirm"
            onClick={() => setConfirming(true)}
            disabled={pending || blockedByGeneration}
          >
            <Trash2
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Delete permanently…
          </Button>
        )}
      </div>
    </div>
  );
}
