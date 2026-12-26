"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArchiveRestore,
  CheckCircle2,
  Circle,
  Pencil,
  Trash2,
} from "lucide-react";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { EntityRef } from "@/domain/contracts";
import { isSymposiumError } from "@/domain/contracts";
import type {
  ChecklistItem,
  TaskPriority,
  TaskStatus,
} from "@/domain/checklist";
import { EntityPicker } from "@/features/workspace/components/entity-picker";
import { useWorkspaceEntityOptions } from "@/features/workspace/queries/workspace-queries";
import {
  checklistItemTitleValid,
  checklistTitleValid,
  computeChecklistProgress,
  dueFilterLabel,
  filterChecklistItems,
  formatDueLabel,
  isOverdue,
  localInputToUtcIso,
  moveItemInOrder,
  taskErrorMessage,
  taskPriorityLabel,
  taskStatusLabel,
  utcIsoToLocalInput,
  type DueFilter,
} from "@/features/checklist/checklist-model";
import {
  useArchiveChecklist,
  useArchiveChecklistItem,
  useChecklist,
  useCreateChecklistItem,
  useDeleteChecklist,
  useReorderChecklistItems,
  useUpdateChecklist,
  useUpdateChecklistItem,
} from "@/features/checklist/queries/checklist-queries";

function refKey(ref: EntityRef): string {
  return `${ref.type}:${ref.id}`;
}

function entityHref(ref: EntityRef): string {
  return ref.type === "observation"
    ? `/observations/${ref.id}`
    : `/connections/${ref.id}`;
}

function isConflict(error: unknown): boolean {
  return isSymposiumError(error) && error.code === "conflict";
}

interface ItemDraft {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueInput: string;
  entities: EntityRef[];
}

function emptyItemDraft(): ItemDraft {
  return {
    title: "",
    description: "",
    status: "todo",
    priority: "normal",
    dueInput: "",
    entities: [],
  };
}

function entityTitles(
  refs: readonly EntityRef[],
  options: readonly { ref: EntityRef; title: string; archived: boolean }[],
): { ref: EntityRef; title: string; archived: boolean }[] {
  return refs.map((ref) => {
    const option = options.find(
      (candidate) => refKey(candidate.ref) === refKey(ref),
    );
    return {
      ref,
      title: option?.title ?? `${ref.type} ${ref.id.slice(0, 8)}`,
      archived: option?.archived ?? false,
    };
  });
}

function ItemForm({
  idPrefix,
  initial,
  submitLabel,
  pending,
  disabled,
  onSubmit,
  onCancel,
}: {
  idPrefix: string;
  initial: ItemDraft;
  submitLabel: string;
  pending: boolean;
  disabled?: boolean;
  onSubmit: (draft: ItemDraft) => void;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = React.useState<ItemDraft>(initial);
  const [error, setError] = React.useState<string | null>(null);


  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!checklistItemTitleValid(draft.title)) {
      setError("Enter a task title of 160 characters or fewer.");
      return;
    }
    if (draft.dueInput.trim() && localInputToUtcIso(draft.dueInput) === null) {
      setError("Enter a valid local due date and time, or clear the field.");
      return;
    }
    setError(null);
    onSubmit({
      ...draft,
      title: draft.title.trim(),
      description: draft.description.trim(),
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5">
        <span className="label-mono text-subtle-foreground">Task title</span>
        <Input
          value={draft.title}
          disabled={disabled || pending}
          maxLength={160}
          required
          aria-label={`${idPrefix} task title`}
          placeholder="e.g. Re-derive the convolution theorem"
          onChange={(event) =>
            setDraft((current) => ({ ...current, title: event.target.value }))
          }
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="label-mono text-subtle-foreground">Description</span>
        <Textarea
          value={draft.description}
          disabled={disabled || pending}
          maxLength={10000}
          aria-label={`${idPrefix} task description`}
          placeholder="Optional details"
          onChange={(event) =>
            setDraft((current) => ({
              ...current,
              description: event.target.value,
            }))
          }
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="label-mono text-subtle-foreground">Status</span>
          <select
            value={draft.status}
            disabled={disabled || pending}
            aria-label={`${idPrefix} task status`}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                status: event.target.value as TaskStatus,
              }))
            }
            className="h-12 rounded-2xl glass-inset px-3 text-ui text-foreground outline-none focus-ring"
          >
            <option value="todo">To do</option>
            <option value="in_progress">In progress</option>
            <option value="done">Done</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="label-mono text-subtle-foreground">Priority</span>
          <select
            value={draft.priority}
            disabled={disabled || pending}
            aria-label={`${idPrefix} task priority`}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                priority: event.target.value as TaskPriority,
              }))
            }
            className="h-12 rounded-2xl glass-inset px-3 text-ui text-foreground outline-none focus-ring"
          >
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="label-mono text-subtle-foreground">
          Due date and time (local timezone)
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="datetime-local"
            value={draft.dueInput}
            disabled={disabled || pending}
            aria-label={`${idPrefix} task due date in local time`}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                dueInput: event.target.value,
              }))
            }
            className="max-w-xs"
          />
          {draft.dueInput ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || pending}
              onClick={() =>
                setDraft((current) => ({ ...current, dueInput: "" }))
              }
            >
              Clear due date
            </Button>
          ) : null}
        </div>
        <span className="text-caption text-subtle-foreground">
          Entered and displayed in your local timezone; stored as a UTC
          timestamp. Leave empty for no due date.
        </span>
      </label>
      <EntityPicker
        idPrefix={idPrefix}
        selected={draft.entities}
        disabled={disabled || pending}
        onChange={(entities) =>
          setDraft((current) => ({ ...current, entities }))
        }
      />
      {error ? (
        <p role="alert" className="text-caption text-foreground">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={disabled || pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        {onCancel ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function ChecklistDetail({ checklistId }: { checklistId: string }) {
  const router = useRouter();
  const checklistQuery = useChecklist(checklistId);
  const entityOptions = useWorkspaceEntityOptions();
  const createItem = useCreateChecklistItem();
  const updateItem = useUpdateChecklistItem();
  const archiveItem = useArchiveChecklistItem();
  const reorder = useReorderChecklistItems();
  const runtime = useApplicationRuntime();
  const canDelete = runtime.workspace.permanentDeletion.checklists;
  const updateChecklist = useUpdateChecklist();
  const archiveChecklist = useArchiveChecklist();
  const deleteChecklist = useDeleteChecklist();

  const checklist = checklistQuery.data;
  const archived = checklist?.status === "archived";

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [headerError, setHeaderError] = React.useState<string | null>(null);
  const [headerMessage, setHeaderMessage] = React.useState<string | null>(null);
  const [headerPending, setHeaderPending] = React.useState(false);

  const [newDraft, setNewDraft] = React.useState<ItemDraft>(() => emptyItemDraft());
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [createMessage, setCreateMessage] = React.useState<string | null>(null);
  const [createPending, setCreatePending] = React.useState(false);
  const createKeyRef = React.useRef<string | null>(null);
  const [createFormKey, setCreateFormKey] = React.useState(0);

  const [editingItemId, setEditingItemId] = React.useState<string | null>(null);
  const [itemError, setItemError] = React.useState<string | null>(null);
  const [itemMessage, setItemMessage] = React.useState<string | null>(null);
  const [busyItemId, setBusyItemId] = React.useState<string | null>(null);
  const [undo, setUndo] = React.useState<{
    itemId: string;
    checklistId: string;
    previousStatus: TaskStatus;
    newVersion: number;
    title: string;
  } | null>(null);
  const [confirmRemove, setConfirmRemove] = React.useState<ChecklistItem | null>(
    null,
  );
  const [removePending, setRemovePending] = React.useState(false);

  const [filterStatus, setFilterStatus] = React.useState<"all" | TaskStatus>(
    "all",
  );
  const [filterPriority, setFilterPriority] = React.useState<
    "all" | TaskPriority
  >("all");
  const [filterDue, setFilterDue] = React.useState<DueFilter>("all");
  const [filterSearch, setFilterSearch] = React.useState("");

  const [archiveChecklistOpen, setArchiveChecklistOpen] = React.useState(false);
  const [archiveChecklistPending, setArchiveChecklistPending] =
    React.useState(false);
  const [archiveChecklistError, setArchiveChecklistError] = React.useState<
    string | null
  >(null);
  const [restorePending, setRestorePending] = React.useState(false);
  const [deleteChecklistOpen, setDeleteChecklistOpen] = React.useState(false);
  const [deleteChecklistPending, setDeleteChecklistPending] =
    React.useState(false);
  const [deleteChecklistError, setDeleteChecklistError] = React.useState<
    string | null
  >(null);
  const [now] = React.useState(() => Date.now());

  const initializedChecklistVersionRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!checklist) return;
    const marker = `${checklist.id}:${checklist.version}:${checklist.status}`;
    if (initializedChecklistVersionRef.current === marker) return;
    initializedChecklistVersionRef.current = marker;
    setTitle(checklist.title);
    setDescription(checklist.description);
  }, [checklist]);

  const headerDirty =
    checklist !== undefined &&
    (title.trim() !== checklist.title ||
      description !== checklist.description);

  React.useEffect(() => {
    createKeyRef.current = null;
  }, [newDraft]);

  const progress = checklist
    ? computeChecklistProgress(checklist.items)
    : { total: 0, done: 0, percent: 0 };
  const items = React.useMemo(() => checklist?.items ?? [], [checklist?.items]);
  const entityRows = entityOptions.data ?? [];
  const filteredItems = React.useMemo(
    () =>
      filterChecklistItems(items, {
        status: filterStatus,
        priority: filterPriority,
        due: filterDue,
        search: filterSearch,
      }),
    [filterDue, filterPriority, filterSearch, filterStatus, items],
  );
  const hasFilters =
    filterStatus !== "all" ||
    filterPriority !== "all" ||
    filterDue !== "all" ||
    filterSearch.trim().length > 0;

  function clearItemFeedback() {
    setItemError(null);
    setItemMessage(null);
  }

  async function reloadChecklist() {
    setItemError(null);
    setHeaderError(null);
    setCreateError(null);
    setEditingItemId(null);
    await checklistQuery.refetch();
  }

  async function saveHeader(event: React.FormEvent) {
    event.preventDefault();
    if (!checklist) return;
    if (!checklistTitleValid(title)) {
      setHeaderError("Enter a checklist title of 120 characters or fewer.");
      return;
    }
    setHeaderPending(true);
    setHeaderError(null);
    setHeaderMessage(null);
    try {
      await updateChecklist.mutateAsync({
        id: checklist.id,
        input: {
          expectedVersion: checklist.version,
          title: title.trim(),
          description,
        },
      });
      setHeaderMessage("Checklist details saved.");
    } catch (error) {
      setHeaderError(
        isConflict(error)
          ? "This checklist changed elsewhere. Reload the latest version before saving."
          : taskErrorMessage(error),
      );
    } finally {
      setHeaderPending(false);
    }
  }

  async function handleRestoreChecklist() {
    if (!checklist) return;
    setRestorePending(true);
    setItemError(null);
    try {
      await updateChecklist.mutateAsync({
        id: checklist.id,
        input: { expectedVersion: checklist.version, status: "active" },
      });
      setItemMessage("Checklist restored.");
    } catch (error) {
      setItemError(
        isConflict(error)
          ? "This checklist changed elsewhere. Reload the latest version."
          : taskErrorMessage(error),
      );
    } finally {
      setRestorePending(false);
    }
  }

  async function handleArchiveChecklist() {
    if (!checklist) return;
    setArchiveChecklistPending(true);
    setArchiveChecklistError(null);
    try {
      await archiveChecklist.mutateAsync({
        id: checklist.id,
        expectedVersion: checklist.version,
      });
      setArchiveChecklistOpen(false);
      router.push("/checklist");
    } catch (error) {
      setArchiveChecklistError(
        isConflict(error)
          ? "This checklist changed elsewhere. Reload the latest version before archiving."
          : taskErrorMessage(error),
      );
    } finally {
      setArchiveChecklistPending(false);
    }
  }

  async function handleDeleteChecklist() {
    if (!checklist) return;
    setDeleteChecklistPending(true);
    setDeleteChecklistError(null);
    try {
      await deleteChecklist.mutateAsync({
        id: checklist.id,
        expectedVersion: checklist.version,
      });
      setDeleteChecklistOpen(false);
      router.replace("/checklist");
    } catch (error) {
      setDeleteChecklistError(
        isConflict(error)
          ? "This checklist changed elsewhere. Reload the latest version before deleting."
          : taskErrorMessage(error),
      );
    } finally {
      setDeleteChecklistPending(false);
    }
  }

  async function submitNewItem(draft: ItemDraft) {
    if (!checklist) return;
    setCreatePending(true);
    setCreateError(null);
    setCreateMessage(null);
    clearItemFeedback();
    try {
      const dueAt = draft.dueInput.trim()
        ? localInputToUtcIso(draft.dueInput)
        : null;
      const key =
        createKeyRef.current ?? (createKeyRef.current = crypto.randomUUID());
      const created = await createItem.mutateAsync({
        checklistId: checklist.id,
        input: {
          title: draft.title,
          description: draft.description,
          status: draft.status,
          priority: draft.priority,
          dueAt,
          entities: draft.entities,
        },
        idempotencyKey: key,
      });
      createKeyRef.current = null;
      setNewDraft(emptyItemDraft());
      setCreateFormKey((value) => value + 1);
      setCreateMessage(`Added “${created.title}”.`);
      setUndo(null);
    } catch (error) {
      setCreateError(
        isConflict(error)
          ? "The checklist changed elsewhere. Reload before adding this item; your draft is preserved."
          : taskErrorMessage(error),
      );
    } finally {
      setCreatePending(false);
    }
  }

  async function toggleCompletion(item: ChecklistItem) {
    if (!checklist || busyItemId) return;
    const nextStatus: TaskStatus =
      item.status === "done" ? "todo" : "done";
    setBusyItemId(item.id);
    clearItemFeedback();
    try {
      const updated = await updateItem.mutateAsync({
        id: item.id,
        input: { expectedVersion: item.version, status: nextStatus },
      });
      setUndo({
        itemId: item.id,
        checklistId: checklist.id,
        previousStatus: item.status,
        newVersion: updated.version,
        title: item.title,
      });
      setItemMessage(
        nextStatus === "done"
          ? `Marked “${item.title}” complete.`
          : `Reopened “${item.title}”.`,
      );
    } catch (error) {
      setUndo(null);
      setItemError(
        isConflict(error)
          ? "This task changed elsewhere. Reload the latest version; no stale state was written."
          : taskErrorMessage(error),
      );
    } finally {
      setBusyItemId(null);
    }
  }

  async function undoLastToggle() {
    if (!undo || busyItemId) return;
    setBusyItemId(undo.itemId);
    clearItemFeedback();
    try {
      await updateItem.mutateAsync({
        id: undo.itemId,
        input: {
          expectedVersion: undo.newVersion,
          status: undo.previousStatus,
        },
      });
      setItemMessage(
        undo.previousStatus === "done"
          ? `Undid change to “${undo.title}”.`
          : `Restored “${undo.title}” to open.`,
      );
      setUndo(null);
    } catch (error) {
      setItemError(
        isConflict(error)
          ? "This task changed elsewhere. Reload the latest version before undoing."
          : taskErrorMessage(error),
      );
      setUndo(null);
    } finally {
      setBusyItemId(null);
    }
  }

  async function saveEditedItem(item: ChecklistItem, draft: ItemDraft) {
    setBusyItemId(item.id);
    clearItemFeedback();
    try {
      const dueAt = draft.dueInput.trim()
        ? localInputToUtcIso(draft.dueInput)
        : null;
      await updateItem.mutateAsync({
        id: item.id,
        input: {
          expectedVersion: item.version,
          title: draft.title,
          description: draft.description,
          status: draft.status,
          priority: draft.priority,
          dueAt,
          entities: draft.entities,
        },
      });
      setEditingItemId(null);
      setItemMessage(`Updated “${draft.title}”.`);
      setUndo(null);
    } catch (error) {
      setItemError(
        isConflict(error)
          ? "This task was modified elsewhere. Your edit remains in the form; reload the latest version before saving."
          : taskErrorMessage(error),
      );
    } finally {
      setBusyItemId(null);
    }
  }

  async function moveItem(item: ChecklistItem, direction: "up" | "down") {
    if (!checklist || archived || busyItemId) return;
    const order = [...items]
      .sort((a, b) =>
        a.sortOrder !== b.sortOrder
          ? a.sortOrder - b.sortOrder
          : a.id.localeCompare(b.id),
      )
      .map((candidate) => candidate.id);
    const next = moveItemInOrder(order, item.id, direction);
    if (next.every((id, index) => id === order[index])) return;
    setBusyItemId(item.id);
    clearItemFeedback();
    try {
      await reorder.mutateAsync({
        checklistId: checklist.id,
        input: { expectedVersion: checklist.version, itemIds: next },
      });
      setItemMessage(`Reordered “${item.title}”.`);
      setUndo(null);
    } catch (error) {
      setItemError(
        isConflict(error)
          ? "The checklist changed elsewhere. Reload the latest version before reordering."
          : taskErrorMessage(error),
      );
    } finally {
      setBusyItemId(null);
    }
  }

  async function removeItem() {
    if (!confirmRemove || busyItemId) return;
    setRemovePending(true);
    clearItemFeedback();
    try {
      await archiveItem.mutateAsync({
        id: confirmRemove.id,
        checklistId: confirmRemove.checklistId,
        expectedVersion: confirmRemove.version,
      });
      setConfirmRemove(null);
      setItemMessage(`Removed “${confirmRemove.title}”.`);
      setUndo(null);
    } catch (error) {
      setConfirmRemove(null);
      setItemError(
        isConflict(error)
          ? "This task changed elsewhere. Reload the latest version before removing it."
          : taskErrorMessage(error),
      );
    } finally {
      setRemovePending(false);
    }
  }

  if (checklistQuery.isPending) {
    return (
      <div className="scrollbar-subtle h-full overflow-y-auto">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-5 py-10 sm:px-8">
          <p role="status" className="text-caption text-subtle-foreground">
            Loading checklist…
          </p>
          <div className="h-12 w-2/3 animate-pulse rounded-2xl border border-hairline bg-surface/60" />
          <div className="h-64 animate-pulse rounded-2xl border border-hairline bg-surface/60" />
        </div>
      </div>
    );
  }

  if (checklistQuery.isError || !checklist) {
    return (
      <div className="scrollbar-subtle h-full overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-5 py-12 sm:px-8">
          <Link
            href="/checklist"
            className="inline-flex w-fit items-center gap-1.5 text-ui-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-ring"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            All checklists
          </Link>
          <div
            role="alert"
            className="surface-card flex flex-col gap-3 rounded-2xl p-5"
          >
            <h1 className="text-title-lg font-semibold text-foreground">
              This checklist could not be opened
            </h1>
            <p className="text-ui-sm text-muted-foreground">
              {taskErrorMessage(checklistQuery.error)}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void checklistQuery.refetch()}
              >
                Retry
              </Button>
              <Button type="button" variant="ghost" size="sm" asChild>
                <Link href="/checklist">Back to checklists</Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const linkedCount = items.reduce(
    (count, item) => count + item.entities.length,
    0,
  );

  return (
    <div className="scrollbar-subtle h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-8 sm:py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/checklist"
            className="inline-flex items-center gap-1.5 text-ui-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-ring"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            All checklists
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            {archived ? (
              <Button
                type="button"
                size="sm"
                disabled={restorePending}
                onClick={() => void handleRestoreChecklist()}
              >
                <ArchiveRestore className="size-4" aria-hidden="true" />
                {restorePending ? "Restoring…" : "Restore checklist"}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setArchiveChecklistError(null);
                  setArchiveChecklistOpen(true);
                }}
              >
                Archive checklist
              </Button>
            )}
            {canDelete ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-danger hover:text-danger"
                data-testid="checklist-delete-button"
                aria-label="Delete this checklist permanently"
                onClick={() => {
                  setDeleteChecklistError(null);
                  setDeleteChecklistOpen(true);
                }}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Delete
              </Button>
            ) : null}
          </div>
        </div>

        {!canDelete ? (
          <p
            className="text-caption text-subtle-foreground"
            data-testid="checklist-delete-unavailable"
          >
            Permanent deletion is not available with the connected backend yet.
            Archive keeps this checklist recoverable and restorable.
          </p>
        ) : null}

        {archived ? (
          <div
            role="status"
            className="rounded-2xl border border-hairline bg-surface-recessed px-4 py-3 text-ui-sm text-muted-foreground"
          >
            This checklist is archived and read-only. Restore it to edit items,
            reorder tasks or change completion state.
          </div>
        ) : null}

        <section className="surface-card rounded-2xl p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="label-mono text-subtle-foreground">Checklist</p>
              <h1 className="mt-2 font-serif text-heading-lg font-medium leading-[1.15] tracking-[-0.02em] text-foreground">
                {checklist.title}
              </h1>
            </div>
            <div className="flex items-center gap-2">
              {archived ? <Badge tone="neutral">Archived</Badge> : null}
              <Badge tone="outline">Version {checklist.version}</Badge>
            </div>
          </div>

          <div className="mt-5" data-testid="checklist-progress">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-ui-sm text-foreground">
                {progress.total === 0
                  ? "No items yet"
                  : `${progress.done} of ${progress.total} complete`}
              </p>
              <p className="text-caption text-subtle-foreground">
                {progress.percent}%
              </p>
            </div>
            <div
              role="progressbar"
              aria-label="Checklist progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.percent}
              aria-valuetext={
                progress.total === 0
                  ? "No items yet"
                  : `${progress.done} of ${progress.total} complete`
              }
              className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-surface-recessed"
            >
              <div
                className="h-full rounded-full bg-foreground transition-[width] duration-200 motion-reduce:transition-none"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>

          <form
            onSubmit={(event) => void saveHeader(event)}
            className="mt-6 grid gap-4 border-t border-hairline pt-5"
          >
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Checklist title
              </span>
              <Input
                value={title}
                disabled={archived || headerPending}
                maxLength={120}
                aria-label="Edit checklist title"
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Description
              </span>
              <Textarea
                value={description}
                disabled={archived || headerPending}
                maxLength={2000}
                aria-label="Edit checklist description"
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            {headerMessage ? (
              <p role="status" className="text-caption text-foreground">
                {headerMessage}
              </p>
            ) : null}
            {headerError ? (
              <div role="alert" className="flex flex-wrap items-center gap-2">
                <p className="text-caption text-foreground">{headerError}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void reloadChecklist()}
                >
                  Reload latest
                </Button>
              </div>
            ) : null}
            {!archived ? (
              <div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={headerPending || !headerDirty}
                >
                  {headerPending ? "Saving…" : "Save checklist details"}
                </Button>
              </div>
            ) : null}
          </form>
        </section>

        {itemMessage ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-hairline bg-surface-recessed px-4 py-2.5"
          >
            <p className="text-ui-sm text-foreground">{itemMessage}</p>
            {undo ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyItemId !== null}
                onClick={() => void undoLastToggle()}
              >
                Undo
              </Button>
            ) : null}
          </div>
        ) : null}
        {itemError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-hairline bg-surface-recessed px-4 py-2.5"
          >
            <p className="text-ui-sm text-foreground">{itemError}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void reloadChecklist()}
            >
              Reload latest
            </Button>
          </div>
        ) : null}

        <section
          aria-labelledby="checklist-items-heading"
          className="surface-card rounded-2xl p-4 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                id="checklist-items-heading"
                className="text-title-lg font-medium text-foreground"
              >
                Tasks
              </h2>
              <p className="mt-1 text-caption text-subtle-foreground">
                {filteredItems.length} of {items.length} shown · {linkedCount}{" "}
                linked {linkedCount === 1 ? "entity" : "entities"}
              </p>
            </div>
            {hasFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setFilterStatus("all");
                  setFilterPriority("all");
                  setFilterDue("all");
                  setFilterSearch("");
                }}
              >
                Clear filters
              </Button>
            ) : null}
          </div>

          <div
            aria-label="Task filters"
            className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <label className="flex flex-col gap-1">
              <span className="label-mono text-subtle-foreground">Status</span>
              <select
                aria-label="Filter tasks by status"
                value={filterStatus}
                onChange={(event) =>
                  setFilterStatus(event.target.value as "all" | TaskStatus)
                }
                className="h-10 rounded-xl glass-inset px-3 text-ui-sm text-foreground outline-none focus-ring"
              >
                <option value="all">All statuses</option>
                <option value="todo">To do</option>
                <option value="in_progress">In progress</option>
                <option value="done">Done</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="label-mono text-subtle-foreground">
                Priority
              </span>
              <select
                aria-label="Filter tasks by priority"
                value={filterPriority}
                onChange={(event) =>
                  setFilterPriority(
                    event.target.value as "all" | TaskPriority,
                  )
                }
                className="h-10 rounded-xl glass-inset px-3 text-ui-sm text-foreground outline-none focus-ring"
              >
                <option value="all">All priorities</option>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="label-mono text-subtle-foreground">
                Due date
              </span>
              <select
                aria-label="Filter tasks by due date"
                value={filterDue}
                onChange={(event) =>
                  setFilterDue(event.target.value as DueFilter)
                }
                className="h-10 rounded-xl glass-inset px-3 text-ui-sm text-foreground outline-none focus-ring"
              >
                {(
                  [
                    "all",
                    "overdue",
                    "today",
                    "next7",
                    "none",
                  ] as const
                ).map((value) => (
                  <option key={value} value={value}>
                    {dueFilterLabel(value)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="label-mono text-subtle-foreground">Search</span>
              <Input
                type="search"
                value={filterSearch}
                aria-label="Search tasks"
                placeholder="Title or description"
                onChange={(event) => setFilterSearch(event.target.value)}
                className="h-10 rounded-xl"
              />
            </label>
          </div>

          {items.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-hairline px-5 py-8 text-center">
              <CheckCircle2
                className="mx-auto size-6 text-subtle-foreground"
                aria-hidden="true"
              />
              <p className="mt-2 text-title-md font-medium text-foreground">
                No items yet
              </p>
              <p className="mt-1 text-ui-sm text-muted-foreground">
                {archived
                  ? "Restore this checklist to add items."
                  : "Add the first task below. Progress starts at 0 of 0 until an item is added."}
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <p className="mt-6 text-center text-ui-sm text-muted-foreground">
              No tasks match the current filters.
            </p>
          ) : (
            <ol className="mt-5 flex flex-col gap-3" data-testid="checklist-items">
              {filteredItems.map((item, index) => {
                const done = item.status === "done";
                const overdue = isOverdue(item, now);
                const busy = busyItemId === item.id;
                const editing = editingItemId === item.id;
                const linked = entityTitles(item.entities, entityRows);
                const itemOrder = [...items]
                  .sort((a, b) =>
                    a.sortOrder !== b.sortOrder
                      ? a.sortOrder - b.sortOrder
                      : a.id.localeCompare(b.id),
                  )
                  .map((candidate) => candidate.id);
                const position = itemOrder.indexOf(item.id);
                const canMoveUp = position > 0;
                const canMoveDown =
                  position >= 0 && position < itemOrder.length - 1;
                return (
                  <li
                    key={item.id}
                    data-testid="checklist-item"
                    data-item-id={item.id}
                    className="rounded-2xl border border-hairline bg-surface px-3 py-3 sm:px-4"
                  >
                    {editing ? (
                      <div>
                        <h3 className="mb-3 text-ui-sm font-medium text-foreground">
                          Edit task
                        </h3>
                        <ItemForm
                          idPrefix={`edit-${item.id}`}
                          initial={{
                            title: item.title,
                            description: item.description,
                            status: item.status,
                            priority: item.priority,
                            dueInput: utcIsoToLocalInput(item.dueAt),
                            entities: item.entities,
                          }}
                          submitLabel="Save task"
                          pending={busy}
                          disabled={archived}
                          onSubmit={(draft) => void saveEditedItem(item, draft)}
                          onCancel={() => setEditingItemId(null)}
                        />
                      </div>
                    ) : (
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={done}
                          aria-label={
                            done
                              ? `Reopen ${item.title}`
                              : `Mark ${item.title} complete`
                          }
                          disabled={archived || busy}
                          onClick={() => void toggleCompletion(item)}
                          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-recessed text-foreground transition-colors hover:border-hairline-strong focus-ring disabled:opacity-50"
                        >
                          {done ? (
                            <CheckCircle2
                              className="size-5"
                              aria-hidden="true"
                            />
                          ) : (
                            <Circle className="size-5" aria-hidden="true" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="label-mono text-subtle-foreground">
                              {String(index + 1).padStart(2, "0")}
                            </span>
                            <h3
                              className={`text-ui font-medium text-foreground ${
                                done ? "line-through decoration-1 opacity-70" : ""
                              }`}
                            >
                              {item.title}
                            </h3>
                            <Badge tone={done ? "neutral" : "outline"}>
                              {taskStatusLabel(item.status)}
                            </Badge>
                            <Badge tone="outline">
                              {taskPriorityLabel(item.priority)} priority
                            </Badge>
                            {overdue ? (
                              <Badge tone="solid">Overdue</Badge>
                            ) : null}
                          </div>
                          {item.description ? (
                            <p className="mt-1.5 text-ui-sm leading-relaxed text-muted-foreground">
                              {item.description}
                            </p>
                          ) : null}
                          <p className="mt-1.5 text-caption text-subtle-foreground">
                            {formatDueLabel(item.dueAt)}
                            {item.dueAt ? " (local time)" : ""}
                            {item.completedAt
                              ? ` · Completed ${formatDueLabel(item.completedAt)}`
                              : ""}
                          </p>
                          {linked.length > 0 ? (
                            <ul className="mt-2 flex flex-wrap gap-1.5">
                              {linked.map((entry) => (
                                <li key={refKey(entry.ref)}>
                                  <Link
                                    href={entityHref(entry.ref)}
                                    className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface-recessed px-2 py-0.5 text-caption text-foreground underline-offset-4 hover:underline focus-ring"
                                  >
                                    {entry.ref.type === "observation"
                                      ? "Observation"
                                      : "Connection"}
                                    : {entry.title}
                                    {entry.archived ? " (archived)" : ""}
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                        {!archived ? (
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <div className="flex flex-wrap items-center justify-end gap-0.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                disabled={busy || !canMoveUp}
                                aria-label={`Move ${item.title} up`}
                                onClick={() => void moveItem(item, "up")}
                              >
                                <ArrowUp
                                  className="size-4"
                                  aria-hidden="true"
                                />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                disabled={busy || !canMoveDown}
                                aria-label={`Move ${item.title} down`}
                                onClick={() => void moveItem(item, "down")}
                              >
                                <ArrowDown
                                  className="size-4"
                                  aria-hidden="true"
                                />
                              </Button>
                            </div>
                            <div className="flex items-center gap-0.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                aria-label={`Edit ${item.title}`}
                                onClick={() => {
                                  clearItemFeedback();
                                  setEditingItemId(item.id);
                                }}
                              >
                                <Pencil
                                  className="size-4"
                                  aria-hidden="true"
                                />
                                Edit
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                aria-label={`Remove ${item.title}`}
                                onClick={() => setConfirmRemove(item)}
                              >
                                <Trash2
                                  className="size-4"
                                  aria-hidden="true"
                                />
                                Remove
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {!archived ? (
          <section
            aria-labelledby="add-item-heading"
            className="surface-card rounded-2xl p-4 sm:p-6"
          >
            <h2
              id="add-item-heading"
              className="text-title-lg font-medium text-foreground"
            >
              Add a task
            </h2>
            <p className="mt-1 text-caption text-subtle-foreground">
              New tasks are appended to the end of the persisted order. Retrying
              after an error reuses the same idempotency key.
            </p>
            {createError ? (
              <div role="alert" className="mt-3 flex flex-wrap items-center gap-2">
                <p className="text-caption text-foreground">{createError}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void reloadChecklist()}
                >
                  Reload latest
                </Button>
              </div>
            ) : null}
            {createMessage ? (
              <p role="status" className="mt-3 text-caption text-foreground">
                {createMessage}
              </p>
            ) : null}
            <div className="mt-4">
              <ItemForm
                key={createFormKey}
                idPrefix="new"
                initial={newDraft}
                submitLabel="Add task"
                pending={createPending}
                disabled={archived}
                onSubmit={(draft) => void submitNewItem(draft)}
              />
            </div>
          </section>
        ) : null}
      </div>

      <Dialog
        open={confirmRemove !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmRemove(null);
        }}
      >
        <DialogContent>
          <DialogTitle>Remove this task?</DialogTitle>
          <DialogDescription>
            {confirmRemove?.title} will be removed from this checklist and
            excluded from progress. Its entity links ({confirmRemove?.entities.length ?? 0})
            and completion history are preserved with the archived item record.
          </DialogDescription>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmRemove(null)}
              disabled={removePending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void removeItem()}
              disabled={removePending}
            >
              {removePending ? "Removing…" : "Remove task"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteChecklistOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteChecklistOpen(false);
            setDeleteChecklistError(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Delete this checklist permanently?</DialogTitle>
          <DialogDescription>
            {checklist.title} and all of its tasks (active and archived),
            completion history and entity links will be permanently deleted.
            {items.length > 0
              ? ` This includes ${items.length} active ${items.length === 1 ? "task" : "tasks"} (${progress.done} complete) and ${linkedCount} linked ${linkedCount === 1 ? "entity" : "entities"}.`
              : linkedCount > 0
                ? ` Its ${linkedCount} linked ${linkedCount === 1 ? "entity link" : "entity links"} will be removed.`
                : ""}{" "}
            Observations, connections, notes, collections and other checklists
            are not deleted. This cannot be undone; Archive keeps the checklist
            recoverable and restorable instead.
          </DialogDescription>
          {deleteChecklistError ? (
            <p role="alert" className="mt-3 text-ui-sm text-foreground">
              {deleteChecklistError}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDeleteChecklistOpen(false)}
              disabled={deleteChecklistPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              data-testid="checklist-delete-confirm"
              onClick={() => void handleDeleteChecklist()}
              disabled={deleteChecklistPending}
            >
              {deleteChecklistPending ? "Deleting…" : "Delete permanently"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={archiveChecklistOpen}
        onOpenChange={setArchiveChecklistOpen}
      >
        <DialogContent>
          <DialogTitle>Archive this checklist?</DialogTitle>
          <DialogDescription>
            {checklist.title} has {items.length}{" "}
            {items.length === 1 ? "item" : "items"} ({progress.done} complete)
            and {linkedCount} linked{" "}
            {linkedCount === 1 ? "entity" : "entities"}. Archiving hides the
            checklist from active lists while preserving every item, completion
            record and entity link so it can be restored.
          </DialogDescription>
          {archiveChecklistError ? (
            <p role="alert" className="mt-3 text-ui-sm text-foreground">
              {archiveChecklistError}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setArchiveChecklistOpen(false)}
              disabled={archiveChecklistPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleArchiveChecklist()}
              disabled={archiveChecklistPending}
            >
              {archiveChecklistPending ? "Archiving…" : "Archive checklist"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
