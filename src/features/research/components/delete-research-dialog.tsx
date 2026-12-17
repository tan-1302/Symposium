"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, LoaderCircle } from "lucide-react";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  isSymposiumError,
  toUserMessage,
  type EntityRef,
} from "@/domain/contracts";
import type { ResearchEntry } from "@/domain/research";

import {
  researchEntryTypeLabel,
} from "@/features/research/document-model";
import {
  invalidateResearchState,
  researchEntriesKey,
} from "@/features/research/queries/research-queries";

export function DeleteResearchDialog({
  entry,
  entityRef,
  onClose,
  onDeleted,
}: {
  entry: ResearchEntry;
  entityRef: EntityRef;
  onClose: () => void;
  onDeleted: (deletedId: string) => void;
}) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  const [target, setTarget] = React.useState(entry);
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  async function confirmDelete() {
    if (pending) return;
    setPending(true);
    setMessage(null);
    try {
      await runtime.knowledge.deleteResearch(target.id, {
        expectedVersion: target.version,
      });
      await invalidateResearchState(queryClient);
      onDeleted(target.id);
    } catch (error) {
      if (
        isSymposiumError(error) &&
        (error.code === "conflict" || error.code === "not_found")
      ) {
        try {
          const result = await runtime.knowledge.listResearchWithStatus(entityRef);
          queryClient.setQueryData(
            researchEntriesKey(session.workspaceId, session.userId, entityRef),
            result,
          );
          const latest = result.entries.find((item) => item.id === target.id);
          if (!latest) {
            await invalidateResearchState(queryClient);
            onDeleted(target.id);
            return;
          }
          setTarget(latest);
          setMessage(
            "This entry changed since it was loaded. Nothing was deleted — the latest version is now loaded. Confirm again to delete it.",
          );
          return;
        } catch {
          // Fall through to the generic failure message below.
        }
      }
      setMessage(
        isSymposiumError(error)
          ? error.message
          : `${toUserMessage(error)} Nothing was deleted.`,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !pending) onClose();
      }}
    >
      <DialogContent
        aria-describedby="delete-research-description"
        className="max-w-md"
      >
        <DialogTitle>Delete research entry?</DialogTitle>
        <DialogDescription id="delete-research-description">
          This permanently deletes the entry and its version history pointer.
          It does not affect your Observation, raw thought or generated research.
        </DialogDescription>

        <div className="glass-inset mt-4 rounded-2xl px-3.5 py-3">
          <p className="label-mono text-subtle-foreground">
            {researchEntryTypeLabel(target.type)} · v{target.version}
          </p>
          <p className="mt-1 text-ui font-medium text-foreground">
            {target.title || "Untitled research entry"}
          </p>
        </div>

        {message ? (
          <p
            role="alert"
            className="glass-inset mt-3 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
          >
            <AlertTriangle
              className="mt-0.5 size-5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            {message}
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() => void confirmDelete()}
          >
            {pending ? (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : null}
            Delete entry
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
