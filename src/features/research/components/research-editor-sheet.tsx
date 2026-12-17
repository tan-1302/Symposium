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
import { RichDocRenderer } from "@/components/content/rich-doc-renderer";
import {
  isSymposiumError,
  toUserMessage,
  type EntityRef,
} from "@/domain/contracts";
import type { TipTapNode } from "@/domain/content";
import type { ResearchEntry } from "@/domain/research";

import {
  blocksFromRichDoc,
  cloneBlocks,
  createDefaultBlocks,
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
import { useEntityAttachments } from "@/features/observations/queries/attachment-queries";

const AUTOSAVE_DELAY_MS = 1500;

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

interface RestoredDraftConflict {
  readonly latest: ResearchEntry | null;
  readonly draftBaseVersion: number | null;
  readonly legacy: boolean;
}

type AutosaveState =
  | "idle"
  | "unsaved"
  | "saving"
  | "saved"
  | "error"
  | "conflict"
  | "session-changed";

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
  const queryClient = useQueryClient();
  const runtimeRef = React.useRef(runtime);
  const onSavedRef = React.useRef(onSaved);

  const [sessionSnapshot] = React.useState(() => ({
    workspaceId: runtime.session.workspaceId,
    userId: runtime.session.userId,
  }));

  const draftStorageKey =
    intent.mode === "edit" && intent.entry
      ? `edit:${intent.entry.id}`
      : `new:${intent.entryType}`;
  const draftKey = researchDraftKey(
    sessionSnapshot.workspaceId,
    sessionSnapshot.userId,
    intent.entityRef,
    draftStorageKey,
  );
  const createDraftKey = researchDraftKey(
    sessionSnapshot.workspaceId,
    sessionSnapshot.userId,
    intent.entityRef,
    `new:${intent.entryType}`,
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
      draftId: crypto.randomUUID(),
      createKey: intent.mode === "create" ? crypto.randomUUID() : null,
      baseVersion:
        intent.mode === "edit" && intent.entry ? intent.entry.version : null,
      restored: false,
      restoredConflict: null as RestoredDraftConflict | null,
    };

    const stored = readResearchDraft(draftKey);
    if (!stored) return base;
    if (
      draftSignature(stored.title, stored.blocks) ===
      draftSignature(base.title, base.blocks)
    ) {
      return base;
    }

    const draftId = stored.draftId || base.draftId;
    const blocks =
      stored.blocks.length > 0
        ? cloneBlocks(stored.blocks)
        : createDefaultBlocks();

    if (base.mode === "create") {
      return {
        ...base,
        title: stored.title,
        type: stored.type,
        blocks,
        draftId,
        createKey: stored.createIdempotencyKey ?? base.createKey,
        restored: true,
      };
    }

    const latest = base.entry;
    const sameVersion =
      stored.baseVersion !== null &&
      latest !== null &&
      stored.baseVersion === latest.version;

    if (sameVersion) {
      return {
        ...base,
        title: stored.title,
        blocks,
        draftId,
        baseVersion: latest.version,
        restored: true,
      };
    }

    return {
      ...base,
      title: stored.title,
      blocks,
      draftId,
      baseVersion: stored.baseVersion,
      restored: false,
      restoredConflict: {
        latest,
        draftBaseVersion: stored.baseVersion,
        legacy: stored.legacy || stored.baseVersion === null,
      },
    };
  });

  const entityAttachments = useEntityAttachments(initial.entityRef, true);
  const [title, setTitle] = React.useState(initial.title);
  const [type, setType] = React.useState<ResearchEntryType>(initial.type);
  const [blocks, setBlocks] = React.useState<readonly TipTapNode[]>(
    initial.blocks,
  );
  const [currentEntry, setCurrentEntryState] =
    React.useState<ResearchEntry | null>(initial.entry);
  const currentEntryRef = React.useRef<ResearchEntry | null>(initial.entry);
  const [, setDraftBaseVersionState] = React.useState<number | null>(
    initial.baseVersion,
  );
  const draftBaseVersionRef = React.useRef<number | null>(initial.baseVersion);
  const [restoredConflict, setRestoredConflictState] =
    React.useState<RestoredDraftConflict | null>(initial.restoredConflict);
  const restoredConflictRef = React.useRef<RestoredDraftConflict | null>(
    initial.restoredConflict,
  );
  const [conflict, setConflictState] = React.useState<ResearchEntry | null>(
    null,
  );
  const conflictRef = React.useRef<ResearchEntry | null>(null);
  const [deletedElsewhere, setDeletedElsewhereState] = React.useState(false);
  const deletedElsewhereRef = React.useRef(false);
  const [recoveryUnavailable, setRecoveryUnavailable] = React.useState(false);

  const [past, setPast] = React.useState<readonly TipTapNode[][]>([]);
  const [future, setFuture] = React.useState<readonly TipTapNode[][]>([]);
  const [restoredNotice, setRestoredNotice] = React.useState(initial.restored);
  const [pending, setPending] = React.useState(false);
  const pendingRef = React.useRef(false);
  const [message, setMessage] = React.useState<EditorMessage | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>(
    {},
  );
  const [discardPrompt, setDiscardPrompt] = React.useState(false);
  const [autosaveState, setAutosaveState] = React.useState<AutosaveState>(
    initial.restored ? "unsaved" : "idle",
  );
  const createKeyRef = React.useRef<string | null>(initial.createKey);
  const draftIdRef = React.useRef(initial.draftId);
  const saveInFlightRef = React.useRef<Promise<void>>(Promise.resolve());
  const mountedRef = React.useRef(true);
  const executeSaveRef = React.useRef<(kind: "autosave" | "explicit") => Promise<void>>(
    async () => {},
  );

  const baselineBlocks = React.useMemo(
    () =>
      currentEntry
        ? blocksFromRichDoc(currentEntry.content)
        : createDefaultBlocks(),
    [currentEntry],
  );
  const baselineTitle = currentEntry?.title ?? "";
  const dirty =
    draftSignature(title, blocks) !==
    draftSignature(baselineTitle, baselineBlocks);
  const sessionChanged =
    runtime.session.workspaceId !== sessionSnapshot.workspaceId ||
    runtime.session.userId !== sessionSnapshot.userId;

  const stateRef = React.useRef({ title, type, blocks, dirty });

  React.useEffect(() => {
    runtimeRef.current = runtime;
    onSavedRef.current = onSaved;
  });

  React.useEffect(() => {
    stateRef.current = { title, type, blocks, dirty };
  });

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function applyEntry(entry: ResearchEntry) {
    currentEntryRef.current = entry;
    setCurrentEntryState(entry);
  }

  function setConflictBoth(entry: ResearchEntry | null) {
    conflictRef.current = entry;
    setConflictState(entry);
  }

  function setDeletedElsewhereBoth(value: boolean) {
    deletedElsewhereRef.current = value;
    setDeletedElsewhereState(value);
  }

  function setDraftBase(version: number | null) {
    draftBaseVersionRef.current = version;
    setDraftBaseVersionState(version);
  }

  function setRestoredConflictBoth(value: RestoredDraftConflict | null) {
    restoredConflictRef.current = value;
    setRestoredConflictState(value);
  }

  function persistDraftNow() {
    writeResearchDraft(draftKey, {
      schemaVersion: 2,
      draftId: draftIdRef.current,
      title,
      type,
      blocks,
      savedAt: new Date().toISOString(),
      baseVersion:
        initial.mode === "edit" ? draftBaseVersionRef.current : null,
      createIdempotencyKey:
        initial.mode === "create" ? createKeyRef.current : null,
      legacy: false,
    });
  }

  function isCurrentSession(): boolean {
    const latest = runtimeRef.current;
    return (
      latest.session.workspaceId === sessionSnapshot.workspaceId &&
      latest.session.userId === sessionSnapshot.userId
    );
  }

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = saveInFlightRef.current.then(task, task);
    saveInFlightRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function recheckAccess(): Promise<boolean> {
    const latest = runtimeRef.current;
    if (!isCurrentSession()) {
      setAutosaveState("session-changed");
      return false;
    }
    try {
      await latest.knowledge.getObservation(initial.entityRef.id);
      return true;
    } catch (error) {
      if (
        isSymposiumError(error) &&
        (error.code === "forbidden" || error.code === "unauthenticated")
      ) {
        setRecoveryUnavailable(true);
        setDeletedElsewhereBoth(false);
        setAutosaveState("error");
        setMessage({
          text: "Authorization could not be confirmed for this observation. Authorization failures are not treated as recoverable deletions. Your draft is preserved locally.",
          tone: "error",
        });
        return false;
      }
      if (isSymposiumError(error) && error.code === "not_found") {
        setRecoveryUnavailable(true);
        setDeletedElsewhereBoth(false);
        setAutosaveState("error");
        setMessage({
          text: "This observation is no longer available, so recovery could not be confirmed. Your draft is preserved locally.",
          tone: "error",
        });
        return false;
      }
      setAutosaveState("error");
      setMessage({
        text: "Access could not be rechecked before recovery. Your draft is preserved; try again.",
        tone: "error",
      });
      return false;
    }
  }

  async function handleNotFound(): Promise<void> {
    if (!(await recheckAccess())) return;
    setConflictBoth(null);
    setDeletedElsewhereBoth(true);
    setAutosaveState("conflict");
    setMessage(null);
  }

  function handleSaveError(error: unknown): void {
    if (isSymposiumError(error) && error.code === "conflict") {
      if (initial.mode === "create" && !currentEntryRef.current) {
        createKeyRef.current = crypto.randomUUID();
        setAutosaveState("error");
        setMessage({
          text: "The previous save attempt was already used with a different draft. A fresh save key is ready; save again to create a new entry. Your draft is preserved.",
          tone: "error",
        });
        return;
      }
      setAutosaveState("conflict");
      return;
    }
    if (isSymposiumError(error) && error.code === "not_found") {
      return;
    }
    if (
      isSymposiumError(error) &&
      (error.code === "forbidden" || error.code === "unauthenticated")
    ) {
      setRecoveryUnavailable(true);
      setAutosaveState("error");
      setMessage({
        text: "You are not authorized to save this entry. Nothing was overwritten and your draft is preserved locally.",
        tone: "error",
      });
      return;
    }
    const text = errorText(error);
    setAutosaveState("error");
    setMessage({
      text:
        isSymposiumError(error) && error.code === "validation"
          ? text
          : `${text} Your draft is preserved; save again to retry.`,
      tone: "error",
    });
  }

  async function executeSave(kind: "autosave" | "explicit"): Promise<void> {
    const latestRuntime = runtimeRef.current;
    if (!isCurrentSession()) {
      setAutosaveState("session-changed");
      if (kind === "explicit") {
        setMessage({
          text: "Your session or workspace changed. This draft was not saved to the new workspace; it remains stored locally for the original workspace.",
          tone: "error",
        });
      }
      return;
    }
    if (restoredConflictRef.current) {
      setAutosaveState("conflict");
      if (kind === "explicit") {
        setMessage({
          text: "Resolve the restored draft conflict before saving. Keep the draft on the latest version, load current content, or save it as a new entry.",
          tone: "error",
        });
      }
      return;
    }
    if (conflictRef.current || deletedElsewhereRef.current) {
      if (kind === "explicit") {
        setMessage({
          text: "Resolve the conflict or recovery choice before saving again. Your draft is preserved.",
          tone: "error",
        });
      }
      return;
    }
    if (recoveryUnavailable) {
      if (kind === "explicit") {
        setMessage({
          text: "Recovery is unavailable for this entry. Your draft is preserved locally.",
          tone: "error",
        });
      }
      return;
    }

    const state = stateRef.current;
    const target = currentEntryRef.current;

    if (!state.dirty && kind === "autosave") return;

    if (!state.dirty && kind === "explicit") {
      if (target) {
        clearResearchDraft(draftKey);
        await invalidateResearchState(queryClient);
        onSavedRef.current(target);
        return;
      }
    }

    const cleanedTitle = state.title.trim();
    if (
      initial.mode === "edit" &&
      target &&
      (target.title ?? "").length > 0 &&
      cleanedTitle.length === 0
    ) {
      const text =
        "Enter a title. Clearing an existing title is not supported by the current research contract.";
      if (kind === "explicit") {
        setFieldErrors({ title: text });
        setMessage({ text, tone: "error" });
      }
      return;
    }

    const validation = validateResearchDraft(state.title, state.blocks);
    if (!validation.ok || !validation.doc) {
      if (kind === "explicit") {
        const text = validation.message ?? "Check the research entry.";
        setFieldErrors({ ...validation.fieldErrors });
        setMessage({ text, tone: "error" });
      }
      return;
    }

    const doc = validation.doc;
    const snapshotSig = draftSignature(state.title, state.blocks);

    setAutosaveState("saving");
    if (kind === "explicit") {
      pendingRef.current = true;
      setPending(true);
      setMessage(null);
      setFieldErrors({});
    }

    const effectiveTarget = target;
    if (
      effectiveTarget &&
      draftSignature(state.title, state.blocks) ===
        draftSignature(
          effectiveTarget.title ?? "",
          blocksFromRichDoc(effectiveTarget.content),
        )
    ) {
      if (kind === "explicit") {
        clearResearchDraft(draftKey);
        await invalidateResearchState(queryClient);
        onSavedRef.current(effectiveTarget);
        setAutosaveState("saved");
        pendingRef.current = false;
        setPending(false);
      }
      return;
    }

    try {
      let saved: ResearchEntry;
      if (!effectiveTarget) {
        if (initial.mode !== "create") {
          throw new Error("Research entry is no longer available.");
        }
        if (!createKeyRef.current) {
          createKeyRef.current = crypto.randomUUID();
        }
        saved = await latestRuntime.knowledge.createResearch(
          {
            entityRef: initial.entityRef,
            type: state.type,
            content: doc,
            ...(cleanedTitle ? { title: cleanedTitle } : {}),
          },
          { idempotencyKey: createKeyRef.current },
        );
      } else {
        saved = await latestRuntime.knowledge.updateResearch(
          effectiveTarget.id,
          {
            expectedVersion: effectiveTarget.version,
            content: doc,
            ...(cleanedTitle ? { title: cleanedTitle } : {}),
          },
        );
      }

      applyEntry(saved);
      setDraftBase(saved.version);
      stateRef.current = { ...stateRef.current, dirty: false };
      setRestoredNotice(false);
      setAutosaveState("saved");
      await invalidateResearchState(queryClient);

      const latestState = stateRef.current;
      const latestSig = draftSignature(latestState.title, latestState.blocks);
      if (latestSig === snapshotSig) {
        clearResearchDraft(draftKey);
        if (kind === "explicit") {
          onSavedRef.current(saved);
        }
      } else {
        setAutosaveState("unsaved");
        if (kind === "explicit") {
          setMessage({
            text: "Saved a new version; newer edits remain unsaved in this draft.",
            tone: "info",
          });
        }
      }
    } catch (error) {
      if (isSymposiumError(error) && error.code === "not_found") {
        await handleNotFound();
        return;
      }
      if (isSymposiumError(error) && error.code === "conflict") {
        if (initial.mode === "create" && !currentEntryRef.current) {
          handleSaveError(error);
          return;
        }
        try {
          const result = await latestRuntime.knowledge.listResearchWithStatus(
            initial.entityRef,
          );
          queryClient.setQueryData(
            researchEntriesKey(
              sessionSnapshot.workspaceId,
              sessionSnapshot.userId,
              initial.entityRef,
            ),
            result,
          );
          const latest =
            result.entries.find(
              (entry) =>
                entry.id ===
                (currentEntryRef.current?.id ?? effectiveTarget?.id),
            ) ?? null;
          if (latest) {
            setConflictBoth(latest);
            setAutosaveState("conflict");
            setMessage(null);
          } else {
            await handleNotFound();
          }
        } catch {
          setAutosaveState("error");
          setMessage({
            text: "The latest version could not be loaded. Your draft is preserved; resolve the conflict before retrying.",
            tone: "error",
          });
        }
        return;
      }
      handleSaveError(error);
    } finally {
      if (kind === "explicit") {
        pendingRef.current = false;
        if (mountedRef.current) setPending(false);
      }
    }
  }

  React.useEffect(() => {
    executeSaveRef.current = executeSave;
  });

  function commitBlocks(next: readonly TipTapNode[]) {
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
    if (pending || pendingRef.current) return;
    if (
      dirty ||
      restoredConflict ||
      conflict ||
      deletedElsewhere
    ) {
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

  function closeKeepingDraft() {
    persistDraftNow();
    setDiscardPrompt(false);
    onClose();
  }

  function keepAsNewDraft() {
    const state = stateRef.current;
    writeResearchDraft(createDraftKey, {
      schemaVersion: 2,
      draftId: crypto.randomUUID(),
      title: state.title,
      type: state.type,
      blocks: state.blocks,
      savedAt: new Date().toISOString(),
      baseVersion: null,
      createIdempotencyKey: crypto.randomUUID(),
      legacy: false,
    });
    clearResearchDraft(draftKey);
    onClose();
  }

  async function saveAsNewEntry() {
    if (pending) return;
    if (!(await recheckAccess())) return;
    const state = stateRef.current;
    const validation = validateResearchDraft(state.title, state.blocks);
    if (!validation.ok || !validation.doc) {
      const text = validation.message ?? "Check the research entry.";
      setFieldErrors({ ...validation.fieldErrors });
      setMessage({ text, tone: "error" });
      return;
    }
    const cleanedTitle = state.title.trim();
    pendingRef.current = true;
    setPending(true);
    setMessage(null);
    setAutosaveState("saving");
    try {
      const latestRuntime = runtimeRef.current;
      if (!isCurrentSession()) {
        setAutosaveState("session-changed");
        setMessage({
          text: "Your session or workspace changed. The draft was not saved to the new workspace.",
          tone: "error",
        });
        return;
      }
      const newKey = crypto.randomUUID();
      createKeyRef.current = newKey;
      const created = await latestRuntime.knowledge.createResearch(
        {
          entityRef: initial.entityRef,
          type: state.type,
          content: validation.doc,
          ...(cleanedTitle ? { title: cleanedTitle } : {}),
        },
        { idempotencyKey: newKey },
      );
      clearResearchDraft(draftKey);
      setRestoredConflictBoth(null);
      setConflictBoth(null);
      setDeletedElsewhereBoth(false);
      await invalidateResearchState(queryClient);
      onSavedRef.current(created);
    } catch (error) {
      if (
        isSymposiumError(error) &&
        (error.code === "forbidden" || error.code === "unauthenticated")
      ) {
        setRecoveryUnavailable(true);
        setDeletedElsewhereBoth(false);
        setAutosaveState("error");
        setMessage({
          text: "Authorization failed while saving the recovery draft as a new entry. Your draft is preserved locally.",
          tone: "error",
        });
      } else {
        const text = errorText(error);
        setAutosaveState("error");
        setMessage({
          text: `${text} Your draft is preserved; save as a new entry again to retry.`,
          tone: "error",
        });
      }
    } finally {
      pendingRef.current = false;
      if (mountedRef.current) setPending(false);
    }
  }

  function keepMyDraftOnLatest() {
    const latest = restoredConflict?.latest ?? conflict;
    if (!latest) return;
    applyEntry(latest);
    setDraftBase(latest.version);
    setRestoredConflictBoth(null);
    setConflictBoth(null);
    setFieldErrors({});
    setAutosaveState("unsaved");
    setMessage({
      text: "The latest version is now the explicit save target. Your draft was kept; review it and save again.",
      tone: "info",
    });
  }

  function loadLatestVersion() {
    const latest = restoredConflict?.latest ?? conflict;
    if (!latest) return;
    applyEntry(latest);
    setTitle(latest.title ?? "");
    setBlocks(blocksFromRichDoc(latest.content));
    setDraftBase(latest.version);
    setRestoredConflictBoth(null);
    setConflictBoth(null);
    setPast([]);
    setFuture([]);
    setFieldErrors({});
    clearResearchDraft(draftKey);
    setAutosaveState("saved");
    setMessage({
      text: "Latest version loaded. Your unsaved changes were discarded.",
      tone: "info",
    });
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

  // Debounced local draft persistence; local storage is keyed to the original
  // session snapshot so switching users cannot redirect the draft.
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      if (dirty || restoredConflict || conflict || deletedElsewhere) {
        writeResearchDraft(draftKey, {
          schemaVersion: 2,
          draftId: draftIdRef.current,
          title,
          type,
          blocks,
          savedAt: new Date().toISOString(),
          baseVersion:
            initial.mode === "edit" ? draftBaseVersionRef.current : null,
          createIdempotencyKey:
            initial.mode === "create" ? createKeyRef.current : null,
          legacy: false,
        });
      } else {
        clearResearchDraft(draftKey);
      }
    }, 240);
    return () => window.clearTimeout(timer);
  }, [
    title,
    type,
    blocks,
    dirty,
    restoredConflict,
    conflict,
    deletedElsewhere,
    draftKey,
    initial.mode,
  ]);

  // Debounced repository autosave. It never runs while a conflict, stale
  // draft, deletion recovery or session switch needs explicit resolution.
  React.useEffect(() => {
    if (
      sessionChanged ||
      restoredConflict ||
      conflict ||
      deletedElsewhere ||
      recoveryUnavailable ||
      !dirty
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void enqueue(() => executeSaveRef.current("autosave"));
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [
    title,
    type,
    blocks,
    dirty,
    sessionChanged,
    restoredConflict,
    conflict,
    deletedElsewhere,
    recoveryUnavailable,
  ]);

  React.useEffect(() => {
    if (!dirty && !restoredConflict && !conflict && !deletedElsewhere) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, restoredConflict, conflict, deletedElsewhere]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pendingRef.current) return;
    setMessage(null);
    setFieldErrors({});
    await enqueue(() => executeSaveRef.current("explicit"));
  }

  const typeLabel = researchEntryTypeLabel(type);
  const heading =
    initial.mode === "edit"
      ? `Edit ${typeLabel.toLowerCase()}`
      : `New ${typeLabel.toLowerCase()}`;
  const conflictingEntry = restoredConflict?.latest ?? conflict;
  const isConflict = Boolean(restoredConflict || conflict);
  const fieldsDisabled = pending || Boolean(restoredConflict);
  const saveDisabled =
    pending ||
    Boolean(restoredConflict) ||
    Boolean(conflict) ||
    deletedElsewhere ||
    recoveryUnavailable ||
    sessionChanged;

  const effectiveStatus: AutosaveState =
    sessionChanged
      ? "session-changed"
      : isConflict
        ? "conflict"
        : pending || autosaveState === "saving"
          ? "saving"
          : recoveryUnavailable || autosaveState === "error"
            ? "error"
            : dirty
              ? "unsaved"
              : "saved";

  const statusText =
    effectiveStatus === "session-changed"
      ? "Session changed — saving paused; draft kept locally"
      : effectiveStatus === "conflict"
        ? "Conflict — review before saving"
        : effectiveStatus === "saving"
          ? "Saving…"
          : effectiveStatus === "error"
            ? "Save failed — draft preserved locally"
            : effectiveStatus === "unsaved"
              ? "Unsaved changes · draft stored locally"
              : currentEntry
                ? `Saved · v${currentEntry.version}`
                : "Saved state up to date";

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
          Personal research editor with draft recovery, serialized autosave,
          optimistic concurrency and structured content. No AI provider is
          called.
        </SheetDescription>

        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-hairline pr-16 pl-5">
          <div className="min-w-0">
            <p className="truncate text-title-lg font-semibold tracking-[-0.02em] text-foreground">
              {heading}
            </p>
            <p className="label-mono truncate text-subtle-foreground">
              Personal research
              {currentEntry
                ? ` · v${currentEntry.version}`
                : " · new draft"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={fieldsDisabled || past.length === 0}
              aria-label="Undo block change"
              onClick={undo}
            >
              Undo
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={fieldsDisabled || future.length === 0}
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
                  Discard this unsaved research draft, or keep it saved locally
                  for later?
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
                    onClick={closeKeepingDraft}
                  >
                    Keep draft & close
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

            {restoredConflict ? (
              <div
                role="alert"
                aria-label="Restored draft conflict"
                data-testid="restored-draft-conflict"
                className="glass-inset mb-4 rounded-2xl px-3.5 py-3"
              >
                <p className="text-ui-sm font-medium leading-relaxed text-foreground">
                  {restoredConflict.legacy
                    ? "A legacy local draft was restored without a recorded base version."
                    : `Your restored draft is based on v${restoredConflict.draftBaseVersion ?? "unknown"}, but the stored entry is now v${restoredConflict.latest?.version ?? "unavailable"}.`}
                </p>
                <p className="mt-1.5 text-ui-sm leading-relaxed text-muted-foreground">
                  It was not applied to the newer version and cannot autosave
                  until you resolve this conflict.
                </p>
                {conflictingEntry ? (
                  <details className="mt-3 rounded-xl border border-hairline bg-surface p-3">
                    <summary className="cursor-pointer text-ui-sm text-foreground">
                      Review current stored version (v{conflictingEntry.version})
                      {conflictingEntry.title
                        ? ` · ${conflictingEntry.title}`
                        : ""}
                    </summary>
                    <div className="scrollbar-subtle mt-3 max-h-64 overflow-y-auto pr-1">
                      <RichDocRenderer doc={conflictingEntry.content} />
                    </div>
                  </details>
                ) : (
                  <p className="mt-2 text-ui-sm text-muted-foreground">
                    The original entry is no longer available. You can still
                    save this draft as a new entry if access is confirmed.
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {conflictingEntry ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={pending}
                      onClick={keepMyDraftOnLatest}
                    >
                      <RefreshCw
                        className="size-4"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      Keep my draft on latest
                    </Button>
                  ) : null}
                  {conflictingEntry ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={loadLatestVersion}
                    >
                      Discard draft and load current
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => void saveAsNewEntry()}
                  >
                    Save draft as new entry
                  </Button>
                </div>
              </div>
            ) : null}

            {conflict ? (
              <div
                role="alert"
                aria-label="Research entry conflict"
                className="glass-inset mb-4 rounded-2xl px-3.5 py-3"
              >
                <p className="text-ui-sm leading-relaxed text-foreground">
                  This research entry changed since you opened it. Nothing was
                  overwritten and your draft is preserved.
                </p>
                <details className="mt-3 rounded-xl border border-hairline bg-surface p-3">
                  <summary className="cursor-pointer text-ui-sm text-foreground">
                    Review current stored version (v{conflict.version})
                  </summary>
                  <div className="scrollbar-subtle mt-3 max-h-64 overflow-y-auto pr-1">
                    <RichDocRenderer doc={conflict.content} />
                  </div>
                </details>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={keepMyDraftOnLatest}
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
                    disabled={pending}
                    onClick={loadLatestVersion}
                  >
                    Load latest version
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => void saveAsNewEntry()}
                  >
                    Save as new entry
                  </Button>
                </div>
              </div>
            ) : null}

            {deletedElsewhere ? (
              <div
                role="alert"
                aria-label="Deleted research entry recovery"
                className="glass-inset mb-4 rounded-2xl px-3.5 py-3"
              >
                <p className="text-ui-sm leading-relaxed text-foreground">
                  This entry was deleted elsewhere. Your draft is preserved and
                  can be saved as a new research entry with a new identifier and
                  idempotency key. The deleted entry will not be resurrected.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={() => void saveAsNewEntry()}
                  >
                    Save as new entry
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={keepAsNewDraft}
                  >
                    Keep as new draft
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDiscardPrompt(true)}
                  >
                    Cancel recovery
                  </Button>
                </div>
              </div>
            ) : null}

            {recoveryUnavailable ? (
              <p
                role="alert"
                className="glass-inset mb-4 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
              >
                Recovery is unavailable because access could not be confirmed.
                This is not treated as a recoverable deletion. Your draft is
                preserved locally and can be kept as a new draft or closed.
              </p>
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
                  disabled={fieldsDisabled || currentEntry !== null}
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
                disabled={fieldsDisabled}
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

            <div className="mt-5">
              <p className="label-mono mb-2.5 text-subtle-foreground">
                Research document
              </p>
              <ResearchBlockEditor
                blocks={blocks}
                disabled={fieldsDisabled}
                imageAttachments={entityAttachments.data ?? []}
                onChange={commitBlocks}
              />
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-hairline px-5 py-4">
            <p
              className="text-caption text-subtle-foreground"
              role="status"
              data-testid="research-autosave-status"
              data-status={effectiveStatus}
            >
              {statusText}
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
              <Button type="submit" size="sm" disabled={saveDisabled}>
                {pending ? (
                  <LoaderCircle
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : null}
                {initial.mode === "edit"
                  ? "Save changes"
                  : `Save ${typeLabel.toLowerCase()}`}
              </Button>
            </div>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
