"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArchiveRestore, Save, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { EntityRef } from "@/domain/contracts";
import type { TipTapNode } from "@/domain/content";
import type { Note } from "@/domain/notes";
import { ResearchBlockEditor } from "@/features/research/components/research-block-editor";
import {
  validateResearchDraft,
} from "@/features/research/document-model";
import { NoteAttachmentsPanel } from "@/features/notes/components/note-attachments-panel";
import {
  noteKey,
  useArchiveNote,
  useCreateNote,
  useDeleteNote,
  useNote,
  useNoteAttachments,
  useUpdateNote,
} from "@/features/notes/queries/notes-queries";
import {
  clearLocalNoteDraft,
  formatTagsInput,
  isConflictError,
  loadLocalNoteDraft,
  noteBlocks,
  noteDocFromBlocks,
  noteDraftStorageKey,
  noteErrorMessage,
  noteUpdatedLabel,
  parseTagsInput,
  saveLocalNoteDraft,
  type LocalNoteDraft,
} from "@/features/notes/notes-model";
import { EntityPicker } from "@/features/workspace/components/entity-picker";
import {
  useWorkspaceAttachmentUrls,
  useWorkspaceEntityOptions,
} from "@/features/workspace/queries/workspace-queries";

type SaveState = "idle" | "saving" | "saved" | "dirty" | "error" | "conflict";

function payloadSignature(
  title: string,
  blocks: readonly TipTapNode[],
  tagsInput: string,
  entities: readonly EntityRef[],
): string {
  return JSON.stringify({
    title: title.trim(),
    blocks,
    tags: parseTagsInput(tagsInput),
    entities,
  });
}

function notePayloadSignature(note: Note): string {
  const blocks = noteBlocks(note.content);
  return payloadSignature(
    note.title,
    blocks,
    formatTagsInput(note.tags),
    note.entities,
  );
}

function saveStateLabel(state: SaveState, dirty: boolean): string {
  switch (state) {
    case "saving":
      return "Saving…";
    case "conflict":
      return "Conflict — review changes";
    case "error":
      return "Save failed — draft preserved";
    case "saved":
      return dirty ? "Unsaved changes" : "All changes saved";
    default:
      return dirty ? "Unsaved changes" : "All changes saved";
  }
}

export function NoteEditor({ noteId }: { noteId: string }) {
  const router = useRouter();
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  const noteQuery = useNote(noteId);
  const attachmentsQuery = useNoteAttachments(noteId);
  const entityOptions = useWorkspaceEntityOptions();
  const updateNote = useUpdateNote();
  const archiveNote = useArchiveNote();
  const createNote = useCreateNote();
  const deleteNote = useDeleteNote();
  const canDelete = runtime.workspace.permanentDeletion.notes;

  const attachments = attachmentsQuery.data ?? [];
  const attachmentUrls = useWorkspaceAttachmentUrls(attachments);

  const [initialized, setInitialized] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [blocks, setBlocks] = React.useState<TipTapNode[]>([]);
  const [tagsInput, setTagsInput] = React.useState("");
  const [entities, setEntities] = React.useState<EntityRef[]>([]);
  const [baseVersion, setBaseVersion] = React.useState(1);
  const [baselineSignature, setBaselineSignature] = React.useState<
    string | null
  >(null);
  const [saveState, setSaveState] = React.useState<SaveState>("idle");
  const [saveMessage, setSaveMessage] = React.useState<string | null>(null);
  const [saveTimestamp, setSaveTimestamp] = React.useState<string | null>(null);
  const [autoSavePaused, setAutoSavePaused] = React.useState(false);
  const [conflictServer, setConflictServer] = React.useState<Note | null>(null);
  const [recoveredDraft, setRecoveredDraft] =
    React.useState<LocalNoteDraft | null>(null);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = React.useState(false);
  const [archiveError, setArchiveError] = React.useState<string | null>(null);
  const [archivePending, setArchivePending] = React.useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [deletePending, setDeletePending] = React.useState(false);
  const [restorePending, setRestorePending] = React.useState(false);
  const [leaveOpen, setLeaveOpen] = React.useState(false);
  const [pendingHref, setPendingHref] = React.useState<string | null>(null);
  const [leaveSaving, setLeaveSaving] = React.useState(false);

  const initializedNoteRef = React.useRef<string | null>(null);
  const savingRef = React.useRef(false);
  const allowNavigationRef = React.useRef(false);
  const stateRef = React.useRef({
    title,
    blocks,
    tagsInput,
    entities,
    baseVersion,
    saveState,
    initialized,
  });
  React.useEffect(() => {
    stateRef.current = {
      title,
      blocks,
      tagsInput,
      entities,
      baseVersion,
      saveState,
      initialized,
    };
  }, [
    baseVersion,
    blocks,
    entities,
    initialized,
    saveState,
    tagsInput,
    title,
  ]);

  const draftKey = noteDraftStorageKey(session.workspaceId, session.userId, noteId);

  const currentSignature = payloadSignature(title, blocks, tagsInput, entities);
  const dirty =
    initialized &&
    baselineSignature !== null &&
    currentSignature !== baselineSignature;
  const note = noteQuery.data;
  const archived = note?.status === "archived";

  const applyNoteToLocal = React.useCallback((source: Note) => {
    const nextBlocks = noteBlocks(source.content);
    setTitle(source.title);
    setBlocks(nextBlocks);
    setTagsInput(formatTagsInput(source.tags));
    setEntities(source.entities);
    setBaseVersion(source.version);
    setBaselineSignature(notePayloadSignature(source));
    setSaveState("saved");
    setSaveMessage(null);
    setSaveTimestamp(source.updatedAt);
    setConflictServer(null);
  }, []);

  /* eslint-disable react-hooks/set-state-in-effect -- Hydrates editable form state from the async note query, saved draft recovery and external-version detection. */
  React.useEffect(() => {
    if (!note || initializedNoteRef.current === note.id) return;
    initializedNoteRef.current = note.id;
    const serverSignature = notePayloadSignature(note);
    const storage = typeof window !== "undefined" ? window.localStorage : null;
    const stored = loadLocalNoteDraft(storage, draftKey);
    if (stored && stored.baseVersion <= note.version) {
      const draftSignature = payloadSignature(
        stored.title,
        noteBlocks(stored.content),
        formatTagsInput(stored.tags),
        stored.entities ?? [],
      );
      if (draftSignature !== serverSignature) {
        setTitle(stored.title);
        setBlocks(noteBlocks(stored.content));
        setTagsInput(formatTagsInput(stored.tags));
        setEntities([...(stored.entities ?? [])]);
        setBaseVersion(stored.baseVersion);
        setBaselineSignature(serverSignature);
        setSaveState("dirty");
        setSaveMessage("Unsaved local draft recovered.");
        setAutoSavePaused(true);
        setRecoveredDraft(stored);
        setInitialized(true);
        return;
      }
      clearLocalNoteDraft(storage, draftKey);
    }
    applyNoteToLocal(note);
    setAutoSavePaused(false);
    setRecoveredDraft(null);
    setInitialized(true);
  }, [applyNoteToLocal, draftKey, note]);

  // Detect an external newer version while local edits exist.
  React.useEffect(() => {
    if (!note || !initialized || saveState === "saving") return;
    if (note.version <= baseVersion) return;
    if (currentSignature === baselineSignature) {
      applyNoteToLocal(note);
      return;
    }
    setConflictServer(note);
    setSaveState("conflict");
  }, [
    applyNoteToLocal,
    baseVersion,
    baselineSignature,
    currentSignature,
    initialized,
    note,
    saveState,
  ]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Persist unsaved drafts locally for recovery across reloads/navigation.
  React.useEffect(() => {
    if (!initialized) return;
    const storage = typeof window !== "undefined" ? window.localStorage : null;
    if (!storage) return;
    if (!dirty) {
      clearLocalNoteDraft(storage, draftKey);
      return;
    }
    try {
      const content = noteDocFromBlocks(blocks);
      saveLocalNoteDraft(storage, draftKey, {
        baseVersion,
        title,
        content,
        tags: parseTagsInput(tagsInput),
        entities,
        savedAt: new Date().toISOString(),
      });
    } catch {
      // Invalid intermediate drafts remain in memory until corrected.
    }
  }, [baseVersion, blocks, dirty, draftKey, entities, initialized, tagsInput, title]);

  const saveNow = React.useCallback(async (): Promise<boolean> => {
    const latest = stateRef.current;
    if (!latest.initialized || savingRef.current) return false;
    if (!latest.title.trim()) {
      setSaveState("error");
      setSaveMessage("Enter a title before saving.");
      return false;
    }
    const validation = validateResearchDraft(latest.title, latest.blocks);
    if (!validation.ok || !validation.doc) {
      setSaveState("error");
      setSaveMessage(
        validation.message ?? "The note could not be validated.",
      );
      return false;
    }
    const sentSignature = payloadSignature(
      latest.title,
      latest.blocks,
      latest.tagsInput,
      latest.entities,
    );
    const nextTags = parseTagsInput(latest.tagsInput);
    savingRef.current = true;
    setSaveState("saving");
    setSaveMessage(null);
    try {
      const updated = await updateNote.mutateAsync({
        id: noteId,
        input: {
          expectedVersion: latest.baseVersion,
          title: latest.title.trim(),
          content: validation.doc,
          tags: nextTags,
          entities: latest.entities,
        },
      });
      const current = payloadSignature(
        stateRef.current.title,
        stateRef.current.blocks,
        stateRef.current.tagsInput,
        stateRef.current.entities,
      );
      setBaseVersion(updated.version);
      setBaselineSignature(sentSignature);
      setConflictServer(null);
      setSaveTimestamp(updated.updatedAt);
      if (current === sentSignature) {
        setSaveState("saved");
        setSaveMessage(null);
        clearLocalNoteDraft(
          typeof window !== "undefined" ? window.localStorage : null,
          draftKey,
        );
      } else {
        setSaveState("dirty");
      }
      return true;
    } catch (error) {
      if (isConflictError(error)) {
        setSaveState("conflict");
        setSaveMessage(noteErrorMessage(error));
        try {
          const server = await runtime.workspace.getNote(noteId);
          queryClient.setQueryData(
            noteKey(session.workspaceId, session.userId, noteId),
            server,
          );
          setConflictServer(server);
        } catch {
          // The conflict panel can still reload on demand.
        }
      } else {
        setSaveState("error");
        setSaveMessage(noteErrorMessage(error));
      }
      return false;
    } finally {
      savingRef.current = false;
    }
  }, [
    draftKey,
    noteId,
    queryClient,
    runtime,
    session.userId,
    session.workspaceId,
    updateNote,
  ]);

  // Debounced autosave after edits settle.
  React.useEffect(() => {
    if (!initialized || archived || autoSavePaused) return;
    if (saveState === "saving" || saveState === "error" || saveState === "conflict") {
      return;
    }
    if (!dirty) return;
    const timer = window.setTimeout(() => {
      void saveNow();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    archived,
    autoSavePaused,
    dirty,
    initialized,
    saveNow,
    saveState,
  ]);

  const guardActive =
    initialized &&
    (dirty || saveState === "error" || saveState === "conflict" || saveState === "saving");

  // Native reload/close guard.
  React.useEffect(() => {
    if (!guardActive) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [guardActive]);

  // In-app anchor navigation guard.
  React.useEffect(() => {
    if (!guardActive) return;
    function handleClick(event: MouseEvent) {
      if (allowNavigationRef.current) {
        allowNavigationRef.current = false;
        return;
      }
      const target = event.target as Element | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (
        anchor.target === "_blank" ||
        anchor.hasAttribute("download") ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0
      ) {
        return;
      }
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      let url: URL;
      try {
        url = new URL(anchor.href, window.location.origin);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setPendingHref(url.pathname + url.search + url.hash);
      setLeaveOpen(true);
    }
    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [guardActive]);

  async function handleLeaveWithoutSaving() {
    const href = pendingHref;
    if (!href) return;
    try {
      saveLocalNoteDraft(
        typeof window !== "undefined" ? window.localStorage : null,
        draftKey,
        {
          baseVersion,
          title,
          content: noteDocFromBlocks(blocks),
          tags: parseTagsInput(tagsInput),
          entities,
          savedAt: new Date().toISOString(),
        },
      );
    } catch {
      // Draft may be temporarily invalid; navigation is still explicit.
    }
    allowNavigationRef.current = true;
    setLeaveOpen(false);
    setPendingHref(null);
    router.push(href);
  }

  async function handleSaveAndLeave() {
    if (!pendingHref) return;
    setLeaveSaving(true);
    const saved = await saveNow();
    setLeaveSaving(false);
    if (!saved) return;
    allowNavigationRef.current = true;
    const href = pendingHref;
    setLeaveOpen(false);
    setPendingHref(null);
    router.push(href);
  }

  async function reloadLatest() {
    try {
      const server = await runtime.workspace.getNote(noteId);
      queryClient.setQueryData(
        noteKey(session.workspaceId, session.userId, noteId),
        server,
      );
      applyNoteToLocal(server);
      clearLocalNoteDraft(
        typeof window !== "undefined" ? window.localStorage : null,
        draftKey,
      );
      setRecoveredDraft(null);
      setAutoSavePaused(false);
      setSaveState("saved");
      setSaveMessage("Loaded the latest saved version.");
    } catch (error) {
      setSaveMessage(noteErrorMessage(error));
    }
  }

  async function saveAsNewNote() {
    const validation = validateResearchDraft(title, blocks);
    if (!validation.ok || !validation.doc) {
      setSaveState("error");
      setSaveMessage(validation.message ?? "The note could not be validated.");
      return;
    }
    if (!title.trim()) {
      setSaveState("error");
      setSaveMessage("Enter a title before saving a copy.");
      return;
    }
    setSaveMessage(null);
    try {
      const copy = await createNote.mutateAsync({
        input: {
          title: title.trim(),
          content: validation.doc,
          tags: parseTagsInput(tagsInput),
          entities,
        },
        idempotencyKey: crypto.randomUUID(),
      });
      clearLocalNoteDraft(
        typeof window !== "undefined" ? window.localStorage : null,
        draftKey,
      );
      allowNavigationRef.current = true;
      setSaveState("saved");
      router.push(`/notes/${copy.id}`);
    } catch (error) {
      setSaveState("error");
      setSaveMessage(noteErrorMessage(error));
    }
  }

  async function handleArchive() {
    if (!note) return;
    setArchivePending(true);
    setArchiveError(null);
    try {
      await archiveNote.mutateAsync({
        id: note.id,
        input: { expectedVersion: baseVersion },
      });
      clearLocalNoteDraft(
        typeof window !== "undefined" ? window.localStorage : null,
        draftKey,
      );
      setArchiveConfirmOpen(false);
      allowNavigationRef.current = true;
      router.push("/notes");
    } catch (error) {
      setArchiveError(noteErrorMessage(error));
    } finally {
      setArchivePending(false);
    }
  }

  async function handleRestore() {
    if (!note) return;
    setRestorePending(true);
    setSaveMessage(null);
    try {
      const restored = await updateNote.mutateAsync({
        id: note.id,
        input: { expectedVersion: baseVersion, status: "active" },
      });
      applyNoteToLocal(restored);
      setSaveMessage("Note restored.");
    } catch (error) {
      if (isConflictError(error)) {
        setSaveState("conflict");
      }
      setSaveMessage(noteErrorMessage(error));
    } finally {
      setRestorePending(false);
    }
  }

  async function handleDelete() {
    if (!note) return;
    setDeletePending(true);
    setDeleteError(null);
    try {
      await deleteNote.mutateAsync({
        id: note.id,
        input: { expectedVersion: baseVersion },
      });
      clearLocalNoteDraft(
        typeof window !== "undefined" ? window.localStorage : null,
        draftKey,
      );
      initializedNoteRef.current = null;
      setDeleteConfirmOpen(false);
      allowNavigationRef.current = true;
      router.replace("/notes");
    } catch (error) {
      if (isConflictError(error)) {
        setSaveState("conflict");
      }
      setDeleteError(noteErrorMessage(error));
    } finally {
      setDeletePending(false);
    }
  }

  if (noteQuery.isPending) {
    return (
      <div className="scrollbar-subtle h-full overflow-y-auto">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-5 py-10 sm:px-8">
          <p role="status" className="text-caption text-subtle-foreground">
            Loading note…
          </p>
          <div className="h-12 w-2/3 animate-pulse rounded-2xl border border-hairline bg-surface/60" />
          <div className="h-64 animate-pulse rounded-2xl border border-hairline bg-surface/60" />
        </div>
      </div>
    );
  }

  if (noteQuery.isError || !note) {
    return (
      <div className="scrollbar-subtle h-full overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-5 py-12 sm:px-8">
          <Link
            href="/notes"
            className="inline-flex w-fit items-center gap-1.5 text-ui-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-ring"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            All notes
          </Link>
          <div
            role="alert"
            className="surface-card flex flex-col gap-3 rounded-2xl p-5"
          >
            <h1 className="text-title-lg font-semibold text-foreground">
              This note could not be opened
            </h1>
            <p className="text-ui-sm text-muted-foreground">
              {noteErrorMessage(noteQuery.error)}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void noteQuery.refetch()}
              >
                Retry
              </Button>
              <Button type="button" variant="ghost" size="sm" asChild>
                <Link href="/notes">Back to notes</Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const entityReferenceOptions = (entityOptions.data ?? []).map((option) => ({
    entityRef: option.ref,
    label: `${option.ref.type === "observation" ? "Observation" : "Connection"}: ${option.title}`,
  }));

  const leaveGuardOpen = leaveOpen || pendingHref !== null;

  return (
    <div className="scrollbar-subtle h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:px-8 sm:py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/notes"
            className="inline-flex items-center gap-1.5 text-ui-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-ring"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            All notes
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="note-save-status"
              role="status"
              aria-live="polite"
              className="text-caption text-subtle-foreground"
            >
              {saveStateLabel(saveState, dirty)}
              {saveState === "saved" && saveTimestamp
                ? ` · ${noteUpdatedLabel(saveTimestamp)}`
                : ""}
            </span>
            {archived ? (
              <Button
                type="button"
                size="sm"
                onClick={() => void handleRestore()}
                disabled={restorePending}
              >
                <ArchiveRestore className="size-4" aria-hidden="true" />
                {restorePending ? "Restoring…" : "Restore note"}
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void saveNow()}
                  disabled={saveState === "saving" || !dirty}
                >
                  <Save className="size-4" aria-hidden="true" />
                  {saveState === "saving" ? "Saving…" : "Save"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setArchiveError(null);
                    setArchiveConfirmOpen(true);
                  }}
                >
                  Archive
                </Button>
              </>
            )}
            {canDelete ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-danger hover:text-danger"
                data-testid="note-delete-button"
                aria-label="Delete this note permanently"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteConfirmOpen(true);
                }}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Delete
              </Button>
            ) : null}
          </div>
        </div>

        {!canDelete ? (
          <p className="text-caption text-subtle-foreground" data-testid="note-delete-unavailable">
            Permanent deletion is not available with the connected backend yet.
            Archive keeps this note recoverable and restorable.
          </p>
        ) : null}

        {archived ? (
          <div
            role="status"
            className="rounded-2xl border border-hairline bg-surface-recessed px-4 py-3 text-ui-sm text-muted-foreground"
          >
            This note is archived and read-only. Restore it to continue
            editing. Archived notes remain searchable with the Archived filter.
          </div>
        ) : null}

        {recoveredDraft ? (
          <div
            role="status"
            data-testid="note-draft-recovered"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-hairline bg-surface-recessed px-4 py-3"
          >
            <p className="text-ui-sm text-foreground">
              An unsaved draft from {noteUpdatedLabel(recoveredDraft.savedAt)}{" "}
              was recovered. It has not overwritten the saved version.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  clearLocalNoteDraft(
                    typeof window !== "undefined"
                      ? window.localStorage
                      : null,
                    draftKey,
                  );
                  applyNoteToLocal(note);
                  setRecoveredDraft(null);
                  setAutoSavePaused(false);
                  setSaveMessage("Discarded local draft.");
                }}
              >
                Discard draft
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setRecoveredDraft(null);
                  setAutoSavePaused(false);
                }}
              >
                Keep editing
              </Button>
            </div>
          </div>
        ) : null}

        {saveState === "error" ? (
          <div
            role="alert"
            data-testid="note-save-error"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-hairline bg-surface-recessed px-4 py-3"
          >
            <p className="text-ui-sm text-foreground">
              {saveMessage ?? "The note could not be saved. Your draft is preserved."}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void saveNow()}
            >
              Retry save
            </Button>
          </div>
        ) : null}

        {saveState === "conflict" ? (
          <div
            role="alert"
            data-testid="note-conflict-panel"
            className="rounded-2xl border border-hairline bg-surface-recessed px-4 py-4"
          >
            <h2 className="font-serif text-title-md font-semibold text-foreground">
              This note changed elsewhere
            </h2>
            <p className="mt-1 text-ui-sm text-muted-foreground">
              Your draft is preserved and will not overwrite the newer version.
              Review the latest saved version before continuing.
            </p>
            {conflictServer ? (
              <div className="mt-3 rounded-xl border border-hairline bg-surface px-3 py-2.5">
                <p className="label-mono text-subtle-foreground">
                  Latest saved version {conflictServer.version}
                </p>
                <p className="mt-1 text-ui-sm text-foreground">
                  {conflictServer.title}
                </p>
                <p className="mt-1 text-caption text-subtle-foreground">
                  Updated {noteUpdatedLabel(conflictServer.updatedAt)}
                </p>
              </div>
            ) : null}
            {saveMessage ? (
              <p className="mt-2 text-caption text-subtle-foreground">
                {saveMessage}
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void reloadLatest()}
              >
                Reload latest
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void saveAsNewNote()}
                disabled={createNote.isPending}
              >
                {createNote.isPending ? "Saving copy…" : "Save as new note"}
              </Button>
            </div>
          </div>
        ) : null}

        {saveMessage && saveState !== "error" && saveState !== "conflict" ? (
          <p role="status" className="text-caption text-subtle-foreground">
            {saveMessage}
          </p>
        ) : null}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)]">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="surface-card flex flex-col gap-4 rounded-2xl p-4 sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="outline">Note</Badge>
                {archived ? <Badge tone="neutral">Archived</Badge> : null}
                <span className="text-caption text-subtle-foreground">
                  Version {baseVersion} · Structured rich text
                </span>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="label-mono text-subtle-foreground">
                  Title
                </span>
                <Input
                  value={title}
                  disabled={archived}
                  maxLength={160}
                  aria-label="Note title"
                  placeholder="Note title"
                  onChange={(event) => {
                    setAutoSavePaused(false);
                    setTitle(event.target.value);
                  }}
                  className="h-12 font-serif text-title-lg"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="label-mono text-subtle-foreground">
                  Tags (comma separated)
                </span>
                <Input
                  value={tagsInput}
                  disabled={archived}
                  maxLength={300}
                  aria-label="Note tags"
                  placeholder="analysis, signals"
                  onChange={(event) => {
                    setAutoSavePaused(false);
                    setTagsInput(event.target.value);
                  }}
                  className="h-11"
                />
              </label>
            </div>

            <div className="surface-card flex flex-col gap-4 rounded-2xl p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-title-md font-semibold text-foreground">
                  Structured content
                </h2>
                <span className="text-caption text-subtle-foreground">
                  Headings, lists, links, code, tables and exact LaTeX
                </span>
              </div>
              <ResearchBlockEditor
                blocks={blocks}
                disabled={archived}
                imageAttachments={attachments}
                entityReferenceOptions={entityReferenceOptions}
                onChange={(next) => {
                  setAutoSavePaused(false);
                  setBlocks(next);
                }}
              />
            </div>
          </div>

          <aside className="flex min-w-0 flex-col gap-5">
            <section
              aria-labelledby="note-associations-heading"
              className="surface-card rounded-2xl p-4 sm:p-5"
            >
              <h2
                id="note-associations-heading"
                className="mb-3 font-serif text-title-md font-semibold text-foreground"
              >
                Knowledge associations
              </h2>
              <EntityPicker
                idPrefix="note"
                selected={entities}
                onChange={(next) => {
                  setAutoSavePaused(false);
                  setEntities(next);
                }}
                disabled={archived}
              />
            </section>

            <section
              aria-labelledby="note-attachments-heading"
              className="surface-card rounded-2xl p-4 sm:p-5"
            >
              <h2
                id="note-attachments-heading"
                className="mb-3 font-serif text-title-md font-semibold text-foreground"
              >
                Attachments
              </h2>
              <NoteAttachmentsPanel
                noteId={note.id}
                attachments={attachments}
                urls={attachmentUrls}
                isPending={attachmentsQuery.isPending}
                error={attachmentsQuery.error}
                onRetry={() => void attachmentsQuery.refetch()}
                disabled={archived}
              />
            </section>

            <section
              aria-labelledby="note-meta-heading"
              className="surface-card rounded-2xl p-4 sm:p-5"
            >
              <h2
                id="note-meta-heading"
                className="mb-2 font-serif text-title-md font-semibold text-foreground"
              >
                Saved version
              </h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-caption">
                <dt className="text-subtle-foreground">Created</dt>
                <dd className="text-foreground">
                  {noteUpdatedLabel(note.createdAt)}
                </dd>
                <dt className="text-subtle-foreground">Updated</dt>
                <dd className="text-foreground">
                  {noteUpdatedLabel(note.updatedAt)}
                </dd>
                <dt className="text-subtle-foreground">Status</dt>
                <dd className="text-foreground">
                  {archived ? "Archived" : "Active"}
                </dd>
              </dl>
            </section>
          </aside>
        </div>
      </div>

      <Dialog
        open={deleteConfirmOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteConfirmOpen(false);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Delete this note permanently?</DialogTitle>
          <DialogDescription>
            {title || note.title || "This note"} will be permanently deleted
            along with its structured content, tags, attachments and links to
            observations or connections. The linked observations, connections
            and other notes are not deleted. This cannot be undone; Archive
            keeps a recoverable copy instead.
            {dirty
              ? " Unsaved local changes and the recovered draft will also be discarded."
              : ""}
          </DialogDescription>
          {entities.length > 0 ? (
            <p className="mt-2 text-caption text-subtle-foreground">
              {entities.length} linked{" "}
              {entities.length === 1 ? "entity link is" : "entity links are"}{" "}
              removed; the linked{" "}
              {entities.length === 1 ? "entity remains" : "entities remain"}{" "}
              intact.
            </p>
          ) : null}
          {deleteError ? (
            <p role="alert" className="mt-3 text-ui-sm text-foreground">
              {deleteError}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDeleteConfirmOpen(false)}
              disabled={deletePending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              data-testid="note-delete-confirm"
              onClick={() => void handleDelete()}
              disabled={deletePending}
            >
              {deletePending ? "Deleting…" : "Delete permanently"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={archiveConfirmOpen} onOpenChange={setArchiveConfirmOpen}>
        <DialogContent>
          <DialogTitle>Archive this note?</DialogTitle>
          <DialogDescription>
            {title || "This note"} will move to the archived list. Its
            structured content, attachments and entity links are preserved and
            it can be restored later.
            {dirty
              ? " Unsaved local changes will remain in the local draft store but will not be applied to the archived note."
              : ""}
          </DialogDescription>
          {archiveError ? (
            <p role="alert" className="mt-3 text-ui-sm text-foreground">
              {archiveError}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setArchiveConfirmOpen(false)}
              disabled={archivePending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleArchive()}
              disabled={archivePending}
            >
              {archivePending ? "Archiving…" : "Archive note"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={leaveGuardOpen}
        onOpenChange={(open) => {
          if (!open) {
            setLeaveOpen(false);
            setPendingHref(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Leave with unsaved changes?</DialogTitle>
          <DialogDescription>
            Your draft is kept in local recovery storage for this workspace and
            account. Save now to persist it to the note before leaving.
          </DialogDescription>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setLeaveOpen(false);
                setPendingHref(null);
              }}
              disabled={leaveSaving}
            >
              Stay
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleLeaveWithoutSaving()}
              disabled={leaveSaving}
            >
              Leave without saving
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSaveAndLeave()}
              disabled={leaveSaving}
            >
              {leaveSaving ? "Saving…" : "Save and leave"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
