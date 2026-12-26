"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";

import { ArchiveEntityPanel } from "@/features/knowledge/components/archive-entity-panel";
import { CreateEntityPanel } from "@/features/knowledge/components/create-entity-panel";
import { DeleteObservationPanel } from "@/features/knowledge/components/delete-observation-panel";
import { EditEntityPanel } from "@/features/knowledge/components/edit-entity-panel";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";

/**
 * Single mounted drawer for creation, editing and archive preview. Toolbar and
 * inspector only publish intent; no form state is shared through Zustand.
 */
export function KnowledgeEditorSheet() {
  const intent = useKnowledgeEditorStore((state) => state.intent);
  const archiveRef = useKnowledgeEditorStore((state) => state.archiveRef);
  const deleteRef = useKnowledgeEditorStore((state) => state.deleteRef);
  const close = useKnowledgeEditorStore((state) => state.close);
  const closeArchive = useKnowledgeEditorStore((state) => state.closeArchive);
  const closeDelete = useKnowledgeEditorStore((state) => state.closeDelete);

  const guard = React.useRef<(() => boolean) | null>(null);
  const intentKey = deleteRef
    ? `delete:${deleteRef.type}:${deleteRef.id}`
    : archiveRef
      ? `archive:${archiveRef.type}:${archiveRef.id}`
      : intent
        ? intent.mode === "create"
          ? `create:${intent.kind}:${intent.seedTitle ?? ""}`
          : `edit:${intent.entityRef.type}:${intent.entityRef.id}`
        : "closed";
  const [promptFor, setPromptFor] = React.useState<string | null>(null);

  const open = intent !== null || archiveRef !== null || deleteRef !== null;
  const discardPrompt = promptFor === intentKey;

  const registerDirtyGuard = React.useCallback(
    (next: (() => boolean) | null) => {
      guard.current = next;
    },
    [],
  );

  const dismiss = React.useCallback(() => {
    setPromptFor(null);
    guard.current = null;
    close();
    closeArchive();
    closeDelete();
  }, [close, closeArchive, closeDelete]);

  const requestClose = React.useCallback(() => {
    if (guard.current?.()) {
      setPromptFor(intentKey);
      return;
    }
    dismiss();
  }, [dismiss, intentKey]);

  const title = deleteRef
    ? "Delete knowledge permanently"
    : archiveRef
      ? "Archive preview"
      : intent?.mode === "edit"
        ? "Edit knowledge"
        : "Create knowledge";

  const description = deleteRef
    ? "Review exactly what will be permanently deleted, then confirm."
    : archiveRef
      ? "Review affected relationships and preserved records before archiving."
      : intent?.mode === "edit"
        ? "Manual edits reuse the shared validation schemas and expected-version checks."
        : "Manual knowledge capture. No AI provider is called in this milestone.";

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-[500px] max-w-[96vw] gap-0 p-0"
        aria-describedby="knowledge-editor-description"
      >
        <SheetTitle className="sr-only">{title}</SheetTitle>
        <SheetDescription id="knowledge-editor-description" className="sr-only">
          {description}
        </SheetDescription>

        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-hairline pr-16 pl-5">
          <div className="min-w-0">
            <p className="truncate text-title-lg font-semibold tracking-[-0.02em] text-foreground">
              {title}
            </p>
            <p className="label-mono truncate text-subtle-foreground">
              {intent?.mode === "create"
                ? "Manual · no provider"
                : deleteRef
                  ? "Permanent · irreversible"
                  : archiveRef
                    ? "Preserved history"
                    : "Expected-version edit"}
            </p>
          </div>
        </div>

        {discardPrompt ? (
          <div
            role="alertdialog"
            aria-label="Unsaved changes"
            className="glass-inset m-4 rounded-2xl px-3.5 py-3"
          >
            <p className="text-ui-sm text-foreground">
              Discard unsaved changes?
            </p>
            <div className="mt-2.5 flex gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={dismiss}
              >
                Discard
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPromptFor(null)}
              >
                Keep editing
              </Button>
            </div>
          </div>
        ) : null}

        {deleteRef ? (
          <DeleteObservationPanel
            key={`delete:${deleteRef.type}:${deleteRef.id}`}
            entityRef={deleteRef}
            onClose={dismiss}
          />
        ) : archiveRef ? (
          <ArchiveEntityPanel
            key={`${archiveRef.type}:${archiveRef.id}`}
            entityRef={archiveRef}
            onClose={dismiss}
          />
        ) : intent?.mode === "create" ? (
          <CreateEntityPanel
            key={`create:${intent.kind}:${intent.seedMemberIds.join(",")}:${intent.seedTitle ?? ""}`}
            initialKind={intent.kind}
            seedMemberIds={intent.seedMemberIds}
            seedTitle={intent.seedTitle}
            onClose={dismiss}
            registerDirtyGuard={registerDirtyGuard}
          />
        ) : intent?.mode === "edit" ? (
          <EditEntityPanel
            key={`edit:${intent.entityRef.type}:${intent.entityRef.id}`}
            entityRef={intent.entityRef}
            onClose={dismiss}
            registerDirtyGuard={registerDirtyGuard}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
