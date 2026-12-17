"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, LoaderCircle, RefreshCw } from "lucide-react";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  isSymposiumError,
  toUserMessage,
  type EntityRef,
} from "@/domain/contracts";
import type { RichDoc, TipTapNode } from "@/domain/content";
import type { ResearchEntry } from "@/domain/research";

import {
  createDefaultBlocks,
  blocksFromRichDoc,
  cloneBlocks,
  draftSignature,
  researchEntryTypeLabel,
  validateResearchDraft,
  type ResearchEntryType,
} from "@/features/research/document-model";
import {
  clearResearchDraft,
  readResearchDraft,
  researchDraftKey,
  writeResearchDraft,
} from "@/features/research/draft-storage";
import {
  invalidateResearchState,
  researchEntriesKey,
} from "@/features/research/queries/research-queries";
import { ResearchBlockEditor } from "@/features/research/components/research-block-editor";

export interface ResearchEditorIntent {
  readonly sessionId: number;
  readonly mode: "create" | "edit";
  readonly entityRef: EntityRef;
  readonly entityKind: "observation" | "self-observation";
  readonly entryType: ResearchEntryType;
  readonly entry?: ResearchEntry;
}

interface EditorMessage {
  readonly text: string;
  readonly tone: "error" | "info";
}

function errorText(error: unknown): string {
  if (isSymposiumError(error)) {
    const firstField = Object.values(error.fieldErrors ?? {})
      .flat()
      .find(Boolean);
    return firstField ?? error.message;
  }
  return toUserMessage(error);
}

export function ResearchEditorSheet({
  intent,
  onClose,
  onSaved,
}: {
  intent: ResearchEditorIntent;
  onClose: () => void;
  onSaved: (entry: ResearchEntry) => void;
}) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();

  const draftStorageKey =
    intent.mode === "edit" && intent.entry
      ? `edit:${intent.entry.id}`
      : `new:${intent.entryType}`;
  const draftKey = researchDraftKey(
    session.workspaceId,
    session.userId,
    intent.entityRef,
    draftStorageKey,
  );

  const [initial] = React.useState(() => {
    const base = {
      mode: intent.mode,
      entityRef: intent.entityRef,
      entityKind: intent.entityKind,
      title: intent.mode === "edit" ? (intent.entry?.title ?? "") : "",
      type:
        intent.mode === "edit"
          ? (intent.entry?.type ?? intent.entryType)
          : intent.entryType,
      blocks:
        intent.mode === "edit" && intent.entry
          ? blocksFromRichDoc(intent.entry.content)
          : createDefaultBlocks(),
      entry: intent.entry ?? null,
      restored: false,
    };

    const stored = readResearchDraft(draftKey);
    if (!stored) return base;
    if (draftSignature(stored.title, stored.blocks) === draftSignature(base.title, base.blocks)) {
      return base;
    }
    return {
      ...base,
      title: stored.title,
      type: stored.type,
      blocks:
        stored.blocks.length > 0
          ? cloneBlocks(stored.blocks)
          : createDefaultBlocks(),
      restored: true,
    };
  });

  const [title, setTitle] = React.useState(initial.title);
  const [type, setType] = React.useState<ResearchEntryType>(initial.type);
  const [blocks, setBlocks] = React.useState<readonly TipTapNode[]>(
    initial.blocks,
  );
  const [currentEntry, setCurrentEntry] = React.useState<ResearchEntry | null>(
    initial.entry,
 );

  const [past, setPast] = React.useState<Parameters<typeof cloneBlocks>[0][]>(
    [],
  );
  const [future, setFuture] = React.useState<Parameters<typeof cloneBlocks>[0][]>(
    [],
  );
  const [restoredNotice, setRestoredNotice] = React.useState(initial.restored);
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState<EditorMessage | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>(
    {},
  );
  const [conflict, setConflict] = React.useState<ResearchEntry | null>(null);
  const [deletedElsewhere, setDeletedElsewhere] = React.useState(false);
  const [discardPrompt, setDiscardPrompt] = React.useState(false);
  const createKeyRef = React.useRef<string | null>(null);

  const baselineBlocks = React.useMemo(
    () =>
      currentEntry ? blocksFromRichDoc(currentEntry.content) : createDefaultBlocks(),
    [currentEntry],
  );
  const baselineTitle = currentEntry?.title ?? "";
  const dirty =
    draftSignature(title, blocks) !==
    draftSignature(baselineTitle, baselineBlocks);

  const typeLabel = researchEntryTypeLabel(type);
  const heading =
    initial.mode === "edit"
      ? `Edit ${typeLabel.toLowerCase()}`
      : `New ${typeLabel.toLowerCase()}`;

  // Debounced local draft persistence. Storage failures never block editing.
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      if (dirty) {
        writeResearchDraft(draftKey, {
          schemaVersion: 1,
          title,
          type,
          blocks,
          savedAt: new Date().toISOString(),
        });
      } else {
        clearResearchDraft(draftKey);
      }
    }, 240);
    return () => window.clearTimeout(timer);
  }, [dirty, draftKey, title, type, blocks]);

  // Warn on accidental tab close/reload while a draft has unsaved edits.
  React.useEffect(() => {
    if (!dirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  function commitBlocks(next: Parameters<typeof cloneBlocks>[0]) {
    setPast((current) => [...current.slice(-49), cloneBlocks(blocks)]);
    setFuture([]);
    setBlocks(next);
    setFieldErrors({});
  }

  function undo() {
    if (past.length === 0 || pending) return;
    const previous = past[past.length - 1];
    if (!previous) return;
    setPast(past.slice(0, -1));
    setFuture((current) => [cloneBlocks(blocks), ...current].slice(0, 50));
    setBlocks(cloneBlocks(previous));
    setFieldErrors({});
  }

  function redo() {
    if (future.length === 0 || pending) return;
    const next = future[0];
    if (!next) return;
    setFuture(future.slice(1));
    setPast((current) => [...current.slice(-49), cloneBlocks(blocks)]);
    setBlocks(cloneBlocks(next));
    setFieldErrors({});
  }

  function requestClose() {
    if (pending) return;
    if (dirty) {
      setDiscardPrompt(true);
      return;
    }
    clearResearchDraft(draftKey);
    onClose();
  }

  function discardAndClose() {
    setDiscardPrompt(false);
    clearResearchDraft(draftKey);
    onClose();
  }

  function validate(): { doc: RichDoc; cleanTitle: string } | null {
    const cleaned = title.trim();
    if (
      initial.mode === "edit" &&
      (currentEntry?.title ?? "").length > 0 &&
      cleaned.length === 0
    ) {
      const text =
        "Enter a title. Clearing an existing title is not supported by the current research contract.";
      setFieldErrors({ title: text });
      setMessage({ text, tone: "error" });
      return null;
    }

    const result = validateResearchDraft(title, blocks);
    if (!result.ok || !result.doc) {
      const text = result.message ?? "Check the research entry.";
      setFieldErrors({ ...result.fieldErrors });
      setMessage({ text, tone: "error" });
      return null;
    }
    return { doc: result.doc, cleanTitle: cleaned };
  }

  async function invalidateAndClose(entry: ResearchEntry) {
    clearResearchDraft(draftKey);
    await invalidateResearchState(queryClient);
    onSaved(entry);
  }

  async function createFresh(
    doc: RichDoc,
    cleanTitle: string,
    rotatingKey = false,
  ): Promise<void> {
    if (!createKeyRef.current || rotatingKey) {
      createKeyRef.current = crypto.randomUUID();
    }
    const created = await runtime.knowledge.createResearch(
      {
        entityRef: initial.entityRef,
        type,
        content: doc,
        ...(cleanTitle ? { title: cleanTitle } : {}),
      },
      { idempotencyKey: createKeyRef.current },
    );
    await invalidateAndClose(created);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setMessage(null);
    setConflict(null);
    setDeletedElsewhere(false);

    const checked = validate();
    if (!checked) return;

    setPending(true);
    setRestoredNotice(false);

    try {
      if (initial.mode === "create") {
        await createFresh(checked.doc, checked.cleanTitle);
        return;
      }

      const target = currentEntry;
      if (!target) {
        setDeletedElsewhere(true);
        return;
      }

      try {
        const updated = await runtime.knowledge.updateResearch(target.id, {
          expectedVersion: target.version,
          content: checked.doc,
          ...(checked.cleanTitle ? { title: checked.cleanTitle } : {}),
        });
        await invalidateAndClose(updated);
      } catch (error) {
        if (isSymposiumError(error) && error.code === "conflict") {
          const list = await runtime.knowledge.listResearch(initial.entityRef);
          queryClient.setQueryData(
            researchEntriesKey(
              session.workspaceId,
              session.userId,
              initial.entityRef,
            ),
            list,
          );
          const latest = list.find((entry) => entry.id === target.id) ?? null;
          if (latest) {
            setConflict(latest);
          } else {
            setDeletedElsewhere(true);
          }
          return;
        }
        const text = errorText(error);
        setMessage({
          text:
            isSymposiumError(error) && error.code === "validation"
              ? text
              : `${text} Your draft is preserved; save again to retry.`,
          tone: "error",
        });
      }
    } catch (error) {
      if (initial.mode === "create" && isSymposiumError(error) && error.code === "conflict") {
        createKeyRef.current = crypto.randomUUID();
        setMessage({
          text: "The previous save attempt was already used with a different draft. A fresh save key is ready; save again to create a new entry. Your draft is preserved.",
          tone: "error",
        });
      } else {
        const text = errorText(error);
        setMessage({
          text:
            isSymposiumError(error) && error.code === "validation"
              ? text
              : `${text} Your draft is preserved; save again to retry.`,
          tone: "error",
        });
      }
    } finally {
      setPending(false);
    }
  }

  function keepMyEdits() {
    if (!conflict) return;
    setCurrentEntry(conflict);
    setConflict(null);
    setMessage({
      text: "The latest version is now the save target. Your edits were preserved; review them and save again.",
      tone: "info",
    });
  }

  function loadLatest() {
    if (!conflict) return;
    const latest = conflict;
    setCurrentEntry(latest);
    setTitle(latest.title ?? "");
    setBlocks(blocksFromRichDoc(latest.content));
    setPast([]);
    setFuture([]);
    setConflict(null);
    setFieldErrors({});
    clearResearchDraft(draftKey);
    setMessage({
      text: "Latest version loaded. Your unsaved changes were discarded.",
      tone: "info",
    });
  }

  async function saveAsNew() {
    if (pending) return;
    setMessage(null);
    const checked = validate();
    if (!checked) return;
    setPending(true);
    setDeletedElsewhere(false);
    try {
      await createFresh(checked.doc, checked.cleanTitle, true);
    } catch (error) {
      const text = errorText(error);
      setMessage({
        text: `${text} Your draft is preserved; save again to retry.`,
        tone: "error",
      });
    } finally {
      setPending(false);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!(event.ctrlKey || event.metaKey) || pending) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "z" && !event.shiftKey) {
      event.preventDefault();
      undo();
    } else if ((key === "z" && event.shiftKey) || key === "y") {
      event.preventDefault();
      redo();
    }
  }

  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-[780px] max-w-[100vw] gap-0 p-0 sm:max-w-[96vw]"
        aria-describedby="research-editor-description"
      >
        <SheetTitle className="sr-only">{heading}</SheetTitle>
        <SheetDescription id="research-editor-description" className="sr-only">
          Personal research editor. Drafts are stored locally and saved with
          optimistic concurrency. No AI provider is called.
        </SheetDescription>

        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-hairline pr-16 pl-5">
          <div className="min-w-0">
            <p className="truncate text-title-lg font-semibold tracking-[-0.02em] text-foreground">
              {heading}
            </p>
            <p className="label-mono truncate text-subtle-foreground">
              Personal research
              {initial.mode === "edit" && currentEntry
                ? ` · v${currentEntry.version}`
                : " · new draft"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending || past.length === 0}
              aria-label="Undo block change"
              onClick={undo}
            >
              Undo
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending || future.length === 0}
              aria-label="Redo block change"
              onClick={redo}
            >
              Redo
            </Button>
          </div>
        </div>

        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div
            className="scrollbar-subtle flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-8 pt-4"
            onKeyDown={handleKeyDown}
          >
            {restoredNotice ? (
              <p
                role="status"
                className="glass-inset mb-4 rounded-2xl px-3.5 py-2.5 text-ui-sm text-muted-foreground"
              >
                Unsaved local draft restored. Save to persist it or cancel to
                discard it.
              </p>
            ) : null}

            {discardPrompt ? (
              <div
                role="alertdialog"
                aria-label="Unsaved research draft"
                className="glass-inset mb-4 rounded-2xl px-3.5 py-3"
              >
                <p className="text-ui-sm text-foreground">
                  Discard this unsaved research draft?
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={discardAndClose}
                  >
                    Discard draft
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDiscardPrompt(false)}
                  >
                    Keep editing
                  </Button>
                </div>
              </div>
            ) : null}

            {initial.mode === "create" ? (
              <div className="mb-4">
                <label
                  htmlFor="research-entry-type"
                  className="label-mono block text-subtle-foreground"
                >
                  Entry type
                </label>
                <select
                  id="research-entry-type"
                  value={type}
                  disabled={pending}
                  onChange={(event) =>
                    setType(event.target.value as ResearchEntryType)
                  }
                  className="glass-inset mt-2 h-12 w-full rounded-2xl px-3.5 text-ui text-foreground outline-none focus-ring"
                >
                  <option value="hypothesis">Hypothesis or follow-up question</option>
                  <option value="investigation">Investigation</option>
                  <option value="raw_thought">Personal reflection</option>
                </select>
                <p className="mt-1.5 text-caption leading-relaxed text-subtle-foreground">
                  {initial.entityKind === "self-observation"
                    ? "Keep questions, investigations and reflections separate from your original personal thought."
                    : "Your personal thinking stays separate from generated research and is never overwritten by it."}
                </p>
              </div>
            ) : null}

            <div>
              <label
                htmlFor="research-entry-title"
                className="label-mono block text-subtle-foreground"
              >
                Title (optional)
              </label>
              <Input
                id="research-entry-title"
                value={title}
                disabled={pending}
                placeholder="Name this line of inquiry"
                aria-invalid={Boolean(fieldErrors.title)}
                className="mt-2"
                onChange={(event) => {
                  setTitle(event.target.value);
                  setFieldErrors({});
                }}
              />
              {fieldErrors.title ? (
                <p className="mt-1.5 text-ui-sm text-foreground">
                  {fieldErrors.title}
                </p>
              ) : null}
            </div>

            {message ? (
              <p
                role={message.tone === "error" ? "alert" : "status"}
                className="glass-inset mt-4 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
              >
                <AlertTriangle
                  className="mt-0.5 size-5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                {message.text}
              </p>
            ) : null}

            {fieldErrors.content ? (
              <p role="alert" className="mt-2 text-ui-sm text-foreground">
                {fieldErrors.content}
              </p>
            ) : null}

            {conflict ? (
              <div role="alert" className="glass-inset mt-4 rounded-2xl px-3.5 py-3">
                <p className="text-ui-sm leading-relaxed text-foreground">
                  This research entry changed since you opened it. Nothing was
                  overwritten and your draft is preserved.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={keepMyEdits}
                  >
                    <RefreshCw
                      className="size-4"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    Keep my edits
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={loadLatest}
                  >
                    Load latest version
                  </Button>
                </div>
              </div>
            ) : null}

            {deletedElsewhere ? (
              <div role="alert" className="glass-inset mt-4 rounded-2xl px-3.5 py-3">
                <p className="text-ui-sm leading-relaxed text-foreground">
                  This entry was deleted elsewhere. Your draft is preserved and
                  can be saved as a new research entry.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void saveAsNew()}
                  >
                    Save as new entry
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeletedElsewhere(false)}
                  >
                    Keep editing draft
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="mt-5">
              <p className="label-mono mb-2.5 text-subtle-foreground">
                Research document
              </p>
              <ResearchBlockEditor
                blocks={blocks}
                disabled={pending}
                onChange={commitBlocks}
              />
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-hairline px-5 py-4">
            <p className="text-caption text-subtle-foreground" role="status">
              {pending
                ? "Saving research entry…"
                : dirty
                  ? "Unsaved draft · stored locally"
                  : "Saved state up to date"}
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={requestClose}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={pending}>
                {pending ? (
                  <LoaderCircle
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : null}
                {initial.mode === "edit" ? "Save changes" : `Save ${typeLabel.toLowerCase()}`}
              </Button>
            </div>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
