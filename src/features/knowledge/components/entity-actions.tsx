"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Pencil,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { toPersistedViewKey } from "@/config/views";
import { toUserMessage } from "@/domain/contracts";
import type { EntityRef } from "@/domain/contracts";
import type { SelectionDetails } from "@/domain/graph-projection";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { graphQueryKey } from "@/features/playground/queries/use-playground-graph";
import { usePlaygroundProjection } from "@/features/playground/queries/use-playground-view";
import { applyLayoutToCache } from "@/features/playground/queries/use-layout-persistence";
import { useShell } from "@/features/shell/shell-provider";

export function selectionEntityRef(details: SelectionDetails): EntityRef {
  return details.type === "node"
    ? { type: "observation", id: details.node.id }
    : { type: "connection", id: details.link.id };
}

/** Edit/archive/delete actions shared by the desktop and mobile inspector. */
export function SelectionActions({ details }: { details: SelectionDetails }) {
  const runtime = useApplicationRuntime();
  const openEdit = useKnowledgeEditorStore((state) => state.openEdit);
  const openArchive = useKnowledgeEditorStore((state) => state.openArchive);
  const openDelete = useKnowledgeEditorStore((state) => state.openDelete);
  const entityRef = selectionEntityRef(details);
  const canDeleteObservation =
    details.type === "node" &&
    runtime.knowledge.permanentDeletion.observations;

  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="flex-1"
        onClick={() => openEdit(entityRef)}
      >
        <Pencil className="size-4" strokeWidth={1.75} aria-hidden="true" />
        Edit
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="flex-1"
        onClick={() => openArchive(entityRef)}
      >
        <Archive className="size-4" strokeWidth={1.75} aria-hidden="true" />
        Archive
      </Button>
      {canDeleteObservation ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full text-danger hover:text-danger"
          data-testid="inspector-delete-observation"
          onClick={() => openDelete(entityRef)}
        >
          <Trash2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Delete permanently
        </Button>
      ) : null}
    </div>
  );
}

const NUDGE = 16;

/**
 * Keyboard-accessible alternative to pointer dragging. Each press commits one
 * batched layout patch and refreshes the authoritative layout version.
 */
export function NodeArrangeControls({ nodeId }: { nodeId: string }) {
  const view = toPersistedViewKey(useShell().view);
  const projection = usePlaygroundProjection(view);
  const runtime = useApplicationRuntime();
  const queryClient = useQueryClient();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const data = projection.data;
  if (!data) return null;

  const node = data.projection.nodes.find((item) => item.id === nodeId);
  if (!node) return null;
  const position = node.position;
  const saved = data.snapshot.layout.positions[nodeId];
  const key = graphQueryKey(
    runtime.session.workspaceId,
    runtime.session.userId,
    view,
  );

  async function nudge(dx: number, dy: number) {
    if (!data) return;
    setPending(true);
    setError(null);
    try {
      const layout = await runtime.knowledge.patchLayout(view, {
        expectedVersion: data.snapshot.layout.version,
        positions: [
          {
            observationId: nodeId,
            x: position.x + dx,
            y: position.y + dy,
            pinned: saved?.pinned,
          },
        ],
      });
      applyLayoutToCache(queryClient, key, layout);
    } catch (failure) {
      setError(toUserMessage(failure));
      await queryClient.invalidateQueries({ queryKey: key });
    } finally {
      setPending(false);
    }
  }

  function direction(
    label: string,
    dx: number,
    dy: number,
    icon: React.ReactNode,
  ) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        title={label}
        disabled={pending}
        onClick={() => void nudge(dx, dy)}
      >
        {icon}
      </Button>
    );
  }

  return (
    <section aria-labelledby="inspector-position" className="mt-6">
      <h2 id="inspector-position" className="label-mono text-subtle-foreground">
        Position
      </h2>
      <div className="glass-inset mt-2.5 flex items-center justify-between gap-3 rounded-2xl px-3 py-2.5">
        <div
          role="group"
          aria-label="Nudge node position"
          className="grid grid-cols-3 gap-0.5"
        >
          <span />
          {direction(
            "Move node up",
            0,
            -NUDGE,
            <ArrowUp
              className="size-4"
              strokeWidth={1.75}
              aria-hidden="true"
            />,
          )}
          <span />
          {direction(
            "Move node left",
            -NUDGE,
            0,
            <ArrowLeft
              className="size-4"
              strokeWidth={1.75}
              aria-hidden="true"
            />,
          )}
          <span className="numeric flex items-center justify-center text-[11px] text-subtle-foreground">
            {NUDGE}
          </span>
          {direction(
            "Move node right",
            NUDGE,
            0,
            <ArrowRight
              className="size-4"
              strokeWidth={1.75}
              aria-hidden="true"
            />,
          )}
          <span />
          {direction(
            "Move node down",
            0,
            NUDGE,
            <ArrowDown
              className="size-4"
              strokeWidth={1.75}
              aria-hidden="true"
            />,
          )}
          <span />
        </div>
        <p className="numeric text-right text-ui-sm text-subtle-foreground">
          x {Math.round(position.x)}
          <br />y {Math.round(position.y)}
        </p>
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-ui-sm text-foreground">
          {error}
        </p>
      ) : (
        <p className="mt-1.5 text-caption leading-relaxed text-subtle-foreground">
          Keyboard alternative to dragging. Saves on every press.
        </p>
      )}
    </section>
  );
}

