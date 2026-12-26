"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { defaultLinkStyle, type GraphNode, type LinkStyle } from "@/domain/graph";
import { isSymposiumError, toUserMessage } from "@/domain/contracts";
import { LinkStyleField } from "@/features/knowledge/components/link-style-field";
import { useKnowledgeMutations } from "@/features/knowledge/queries/knowledge-queries";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { useGraphDrawStore } from "@/features/playground/state/graph-draw-store";

interface SelfStringDrawLayerProps {
  nodes: readonly GraphNode[];
}

function SelfStringDrawActive({ nodes }: SelfStringDrawLayerProps) {
  const sourceId = useGraphDrawStore((state) => state.sourceId);
  const targetId = useGraphDrawStore((state) => state.targetId);
  const dialogOpen = useGraphDrawStore((state) => state.dialogOpen);
  const storeError = useGraphDrawStore((state) => state.error);
  const openDialog = useGraphDrawStore((state) => state.openDialog);
  const cancelDrawing = useGraphDrawStore((state) => state.cancelDrawing);
  const setSource = useGraphDrawStore((state) => state.setSource);
  const setTarget = useGraphDrawStore((state) => state.setTarget);
  const mutations = useKnowledgeMutations();
  const setSelection = useGraphSelectionStore((state) => state.setSelection);

  const [title, setTitle] = React.useState("");
  const [rationale, setRationale] = React.useState("");
  const [style, setStyle] = React.useState<LinkStyle>(defaultLinkStyle);
  const [error, setError] = React.useState<string | null>(null);
  const draft = React.useRef<{ signature: string; idempotencyKey: string } | null>(
    null,
  );

  const nodeById = React.useMemo(
    () => new Map(nodes.map((node) => [node.id, node] as const)),
    [nodes],
  );

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !dialogOpen) {
        event.preventDefault();
        cancelDrawing();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialogOpen, cancelDrawing]);

  const sourceNode = sourceId ? nodeById.get(sourceId) : undefined;
  const targetNode = targetId ? nodeById.get(targetId) : undefined;
  const distinct = Boolean(sourceId && targetId && sourceId !== targetId);

  const confirm = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!sourceId || !targetId) {
      setError("Choose both a source and a target observation.");
      return;
    }
    if (sourceId === targetId) {
      setError("A Self-String needs two distinct endpoints.");
      return;
    }
    if (!nodeById.has(sourceId) || !nodeById.has(targetId)) {
      setError("Both endpoints must be visible, active observations in this view.");
      return;
    }
    if (rationale.trim().length === 0) {
      setError("Add your personal rationale for this Self-String.");
      return;
    }

    const signature = JSON.stringify({
      sourceId,
      targetId,
      title: title.trim(),
      rationale: rationale.trim(),
      style,
    });
    if (!draft.current || draft.current.signature !== signature) {
      draft.current = { signature, idempotencyKey: crypto.randomUUID() };
    }

    try {
      const created = await mutations.createConnection.mutateAsync({
        idempotencyKey: draft.current.idempotencyKey,
        input: {
          kind: "self-string",
          memberIds: [sourceId, targetId],
          title: title.trim().length > 0 ? title.trim() : undefined,
          rationale: rationale.trim(),
          style,
        },
      });
      draft.current = null;
      setSelection({
        type: "edge",
        relationshipId: created.id,
        relationshipKind: "self-string",
      });
      // Clear the drawing draft only; the canonical edge is selected.
      cancelDrawing();
    } catch (caught) {
      setError(
        isSymposiumError(caught) ? caught.message : toUserMessage(caught),
      );
    }
  };

  return (
    <>
      <div
        className="self-string-draw-bar glass-floating pointer-events-none absolute bottom-28 left-1/2 z-30 flex w-[min(680px,calc(100%-1.5rem))] -translate-x-1/2 flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 [&_button]:pointer-events-auto"
        role="region"
        aria-label="Self-String drawing"
        data-testid="self-string-draw-bar"
      >
        <div className="min-w-0">
          <p className="label-mono text-subtle-foreground">Draw Self-String</p>
          <p className="truncate text-ui-sm text-foreground" aria-live="polite">
            {!sourceNode
              ? "Select a source node on the canvas, or choose endpoints from the list."
              : !distinct
                ? `Source: ${sourceNode.title}. Select a different target node.`
                : `Source: ${sourceNode.title} → Target: ${targetNode?.title ?? ""}`}
          </p>
          {storeError ? (
            <p role="alert" className="mt-0.5 text-caption text-foreground">
              {storeError}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-testid="self-string-open-dialog"
            onClick={openDialog}
          >
            Choose endpoints
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="self-string-cancel-drawing"
            onClick={cancelDrawing}
          >
            Cancel
          </Button>
        </div>
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) cancelDrawing();
        }}
      >
        <DialogContent
          className="max-h-[90vh] max-w-xl overflow-y-auto"
          data-testid="self-string-draw-dialog"
        >
          <DialogTitle>Draw a Self-String</DialogTitle>
          <DialogDescription>
            Connect two distinct observations with your own rationale and style.
            Nothing is saved until you confirm; cancelling writes no relationship.
          </DialogDescription>

          <form onSubmit={(event) => void confirm(event)} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="self-string-source"
                  className="label-mono block pb-1 text-subtle-foreground"
                >
                  Source node
                </label>
                <select
                  id="self-string-source"
                  className="glass-inset h-11 w-full rounded-xl px-3 text-ui-sm text-foreground outline-none focus-ring"
                  data-testid="self-string-source"
                  value={sourceId ?? ""}
                  onChange={(event) => setSource(event.target.value || null)}
                >
                  <option value="">Choose source…</option>
                  {nodes.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="self-string-target"
                  className="label-mono block pb-1 text-subtle-foreground"
                >
                  Target node
                </label>
                <select
                  id="self-string-target"
                  className="glass-inset h-11 w-full rounded-xl px-3 text-ui-sm text-foreground outline-none focus-ring"
                  data-testid="self-string-target"
                  value={targetId ?? ""}
                  onChange={(event) => setTarget(event.target.value || null)}
                >
                  <option value="">Choose target…</option>
                  {nodes.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div
              className="glass-inset rounded-2xl px-3.5 py-3"
              aria-live="polite"
              data-testid="self-string-preview"
            >
              {distinct && sourceNode && targetNode ? (
                <div>
                  <p className="label-mono text-subtle-foreground">Preview</p>
                  <p className="mt-1 text-ui-sm text-foreground">
                    {sourceNode.title} → {targetNode.title}
                  </p>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 360 42"
                    className="mt-2 h-10 w-full"
                  >
                    <path
                      d="M 12 30 C 110 2, 250 2, 348 30"
                      fill="none"
                      stroke="var(--edge-strong)"
                      strokeWidth={style.weight}
                      strokeDasharray={style.dash === "dashed" ? "8 6" : undefined}
                      opacity={style.tone === "muted" ? 0.55 : style.tone === "strong" ? 1 : 0.8}
                    />
                  </svg>
                </div>
              ) : (
                <p className="text-ui-sm text-muted-foreground">
                  Select two distinct endpoints to preview the personal connection.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="self-string-label"
                className="label-mono block pb-1 text-subtle-foreground"
              >
                Optional label
              </label>
              <Input
                id="self-string-label"
                value={title}
                maxLength={180}
                placeholder="e.g. The evening light in Lisbon"
                data-testid="self-string-label"
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>

            <div>
              <label
                htmlFor="self-string-rationale"
                className="label-mono block pb-1 text-subtle-foreground"
              >
                Personal rationale {rationale.trim().length === 0 ? "(required)" : ""}
              </label>
              <Textarea
                id="self-string-rationale"
                value={rationale}
                required
                maxLength={10_000}
                placeholder="Why do these connect in your own thinking?"
                data-testid="self-string-rationale"
                onChange={(event) => setRationale(event.target.value)}
              />
            </div>

            <LinkStyleField
              style={style}
              onChange={setStyle}
              disabled={mutations.createConnection.isPending}
            />

            {error ? (
              <p role="alert" className="text-ui-sm text-foreground">
                {error}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="self-string-cancel"
                disabled={mutations.createConnection.isPending}
                onClick={cancelDrawing}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                data-testid="self-string-confirm"
                disabled={
                  !distinct ||
                  rationale.trim().length === 0 ||
                  mutations.createConnection.isPending
                }
              >
                {mutations.createConnection.isPending
                  ? "Saving…"
                  : "Create Self-String"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Quick-draw Self-String workflow.
 *
 * Pointer/touch users can click a source and a different target directly on
 * the graph. Keyboard and screen-reader users can open the same confirmation
 * dialog and choose endpoints with native selects. Cancelling clears the draft
 * and writes nothing. Confirming persists exactly one canonical Self-String.
 */
export function SelfStringDrawLayer({ nodes }: SelfStringDrawLayerProps) {
  const active = useGraphDrawStore((state) => state.active);
  if (!active) return null;
  return <SelfStringDrawActive nodes={nodes} />;
}
