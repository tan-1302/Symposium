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
        <div className="flex size-12 items-center justify-center rounded-full border border-hairline-strong bg-surface-recessed">
          <Lock className="size-5 text-foreground" strokeWidth={1.6} aria-hidden="true" />
        </div>
        <p className="label-mono mt-4 text-subtle-foreground">
          Independent investigation comes first
        </p>
        <DialogTitle className="mt-1.5 font-serif text-heading-lg font-medium tracking-[-0.015em]">
          Reveal Stage 2?
        </DialogTitle>
        <DialogDescription id="reveal-stage2-description">
          Stage 2 contains the model-generated solution and subsequent
          developments for this revision. It is model output, not externally
          verified research. Revealing is explicit, tied to this revision and
          persisted for your account. Your hypotheses and personal research
          entries are never modified.
        </DialogDescription>

        {revisionNo !== null ? (
          <p className="glass-inset mt-4 rounded-xl px-3.5 py-2.5 text-ui-sm text-muted-foreground">
            Target revision · Revision {revisionNo}
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="mt-3 flex items-start gap-2.5 rounded-xl border border-danger-border bg-danger-surface px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
          >
            <AlertTriangle
              className="mt-0.5 size-5 shrink-0 text-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            {error}
          </p>
        ) : null}

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-11 px-4"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-11 px-5"
            disabled={pending}
            data-testid="reveal-stage2-confirm"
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
