"use client";

import { AlertTriangle, LoaderCircle, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

export function RevealStage2Dialog({
  revisionNo,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  revisionNo: number | null;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !pending) onClose();
      }}
    >
      <DialogContent
        aria-describedby="reveal-stage2-description"
        className="max-w-md"
      >
        <div className="glass-inset flex size-12 items-center justify-center rounded-full">
          <Lock className="size-5 text-muted-foreground" strokeWidth={1.6} aria-hidden="true" />
        </div>
        <DialogTitle className="mt-4">Reveal Stage 2?</DialogTitle>
        <DialogDescription id="reveal-stage2-description">
          Stage 2 contains the researched solution and subsequent developments
          for this revision. Revealing is explicit, tied to this revision and
          persisted for your account. Your hypotheses and personal research
          entries are never modified.
        </DialogDescription>

        {revisionNo !== null ? (
          <p className="glass-inset mt-4 rounded-2xl px-3.5 py-2.5 text-ui-sm text-muted-foreground">
            Target revision · Revision {revisionNo}
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="glass-inset mt-3 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
          >
            <AlertTriangle
              className="mt-0.5 size-5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            {error}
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
            size="sm"
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : null}
            Reveal Stage 2
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
