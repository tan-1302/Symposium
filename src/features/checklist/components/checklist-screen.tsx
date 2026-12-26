"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArchiveRestore,
  CheckSquare,
  ListChecks,
  Plus,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { Checklist, ChecklistList } from "@/domain/checklist";
import {
  useArchiveChecklist,
  useChecklistsList,
  useCreateChecklist,
  useDeleteChecklist,
  useUpdateChecklist,
  type ChecklistsListState,
} from "@/features/checklist/queries/checklist-queries";
import {
  checklistTitleValid,
  taskErrorMessage,
} from "@/features/checklist/checklist-model";
import { noteUpdatedLabel } from "@/features/notes/notes-model";

type ChecklistSummary = ChecklistList["items"][number];

function ChecklistCard({
  checklist,
  onArchive,
  onRestore,
  onDelete,
  restoring,
  canDelete,
}: {
  checklist: ChecklistSummary;
  onArchive: (checklist: ChecklistSummary) => void;
  onRestore: (checklist: ChecklistSummary) => void;
  onDelete: (checklist: ChecklistSummary) => void;
  restoring: boolean;
  canDelete: boolean;
}) {  const archived = checklist.status === "archived";
  const percent =
    checklist.itemCount === 0
      ? 0
      : Math.round((checklist.doneCount / checklist.itemCount) * 100);
  return (
    <li
      data-testid="checklist-card"
      data-pointer=""
      className="surface-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <Link
            href={`/checklist/${checklist.id}`}
            className="font-serif text-title-md font-medium tracking-[-0.01em] text-foreground underline-offset-4 hover:underline focus-ring"
          >
            {checklist.title}
          </Link>
          {checklist.description ? (
            <p className="mt-1.5 line-clamp-2 text-ui-sm leading-relaxed text-muted-foreground">
              {checklist.description}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {archived ? <Badge tone="neutral">Archived</Badge> : null}
          {archived ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={restoring}
              aria-label={`Restore ${checklist.title}`}
              onClick={() => onRestore(checklist)}
            >
              Restore
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Archive ${checklist.title}`}
              onClick={() => onArchive(checklist)}
            >
              <ArchiveRestore className="size-4" aria-hidden="true" />
              Archive
            </Button>
          )}
          {canDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-danger hover:text-danger"
              aria-label={`Delete ${checklist.title} permanently`}
              onClick={() => onDelete(checklist)}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              Delete
            </Button>
          ) : null}
        </div>
      </div>
      <div className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-subtle-foreground">
          <span>
            {checklist.itemCount === 0
              ? "No items yet"
              : `${checklist.doneCount} of ${checklist.itemCount} complete`}
          </span>
          <span>{percent}%</span>
        </div>
        <div
          role="progressbar"
          aria-label={`${checklist.title} completion`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={
            checklist.itemCount === 0
              ? "No items"
              : `${checklist.doneCount} of ${checklist.itemCount} complete`
          }
          className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface-recessed"
        >
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200 motion-reduce:transition-none"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="mt-2 text-caption text-subtle-foreground">
          Updated {noteUpdatedLabel(checklist.updatedAt)} · v
          {checklist.version}
        </p>
      </div>
    </li>
  );
}

function ChecklistContinuation({
  state,
  section,
}: {
  state: ChecklistsListState;
  section: "active" | "archived";
}) {
  if (state.isFetchNextPageError) {
    return (
      <div
        role="alert"
        data-testid={`checklists-${section}-continuation-error`}
        className="mt-4 flex flex-wrap items-center gap-2"
      >
        <p className="text-ui-sm text-foreground">
          {state.isConflict
            ? `The ${section} checklist list changed while more records were loading. Reload to continue from a consistent view.`
            : `More ${section} checklists could not be loaded.`}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (state.isConflict) state.reload();
            else state.fetchNextPage();
          }}
        >
          {state.isConflict ? `Reload ${section} checklists` : "Retry"}
        </Button>
      </div>
    );
  }
  if (state.hasNextPage) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={state.isFetchingNextPage}
          onClick={() => state.fetchNextPage()}
        >
          Load more {section} checklists
        </Button>
        <span className="text-caption text-subtle-foreground">
          {state.isFetchingNextPage
            ? `Loading more ${section} checklists…`
            : `Showing ${state.items.length} of ${state.total}`}
        </span>
      </div>
    );
  }
  if (state.total === 0) return null;
  return (
    <p
      className="mt-4 text-caption text-subtle-foreground"
      data-testid={`checklists-${section}-end`}
    >
      All {state.total} {section}{" "}
      {state.total === 1 ? "checklist" : "checklists"} loaded.
    </p>
  );
}

export function ChecklistScreen() {
  const router = useRouter();
  const runtime = useApplicationRuntime();
  const active = useChecklistsList("active");
  const archived = useChecklistsList("archived");
  const createChecklist = useCreateChecklist();
  const updateChecklist = useUpdateChecklist();
  const archiveChecklist = useArchiveChecklist();
  const deleteChecklist = useDeleteChecklist();
  const canDelete = runtime.workspace.permanentDeletion.checklists;

  const [createOpen, setCreateOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [createPending, setCreatePending] = React.useState(false);
  const createKeyRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    createKeyRef.current = null;
  }, [title, description]);

  const [archiveTarget, setArchiveTarget] =
    React.useState<ChecklistSummary | null>(null);
  const [archivePreview, setArchivePreview] = React.useState<Checklist | null>(
    null,
  );
  const [archivePreviewPending, setArchivePreviewPending] = React.useState(false);
  const [archivePreviewError, setArchivePreviewError] = React.useState<
    string | null
  >(null);
  const [archivePending, setArchivePending] = React.useState(false);
  const [archiveError, setArchiveError] = React.useState<string | null>(null);
  const [restoringId, setRestoringId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] =
    React.useState<ChecklistSummary | null>(null);
  const [deletePreview, setDeletePreview] = React.useState<Checklist | null>(
    null,
  );
  const [deletePreviewPending, setDeletePreviewPending] = React.useState(false);
  const [deletePreviewError, setDeletePreviewError] = React.useState<
    string | null
  >(null);
  const [deletePending, setDeletePending] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  async function openArchiveDialog(summary: ChecklistSummary) {
    setArchiveTarget(summary);
    setArchivePreview(null);
    setArchivePreviewError(null);
    setArchiveError(null);
    setArchivePreviewPending(true);
    try {
      const preview = await runtime.workspace.getChecklist(summary.id);
      setArchivePreview(preview);
    } catch (error) {
      setArchivePreviewError(taskErrorMessage(error));
    } finally {
      setArchivePreviewPending(false);
    }
  }

  async function openDeleteDialog(summary: ChecklistSummary) {
    setDeleteTarget(summary);
    setDeletePreview(null);
    setDeletePreviewError(null);
    setDeleteError(null);
    setDeletePreviewPending(true);
    try {
      const preview = await runtime.workspace.getChecklist(summary.id);
      setDeletePreview(preview);
    } catch (error) {
      setDeletePreviewError(taskErrorMessage(error));
    } finally {
      setDeletePreviewPending(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || !deletePreview) return;
    setDeletePending(true);
    setDeleteError(null);
    try {
      await deleteChecklist.mutateAsync({
        id: deleteTarget.id,
        expectedVersion: deletePreview.version,
      });
      setDeleteTarget(null);
      setDeletePreview(null);
    } catch (error) {
      setDeleteError(taskErrorMessage(error));
    } finally {
      setDeletePending(false);
    }
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (!checklistTitleValid(title)) {
      setCreateError("Enter a checklist title of 120 characters or fewer.");
      return;
    }
    setCreatePending(true);
    setCreateError(null);
    try {
      const key =
        createKeyRef.current ?? (createKeyRef.current = crypto.randomUUID());
      const created = await createChecklist.mutateAsync({
        input: { title: title.trim(), description },
        idempotencyKey: key,
      });
      setCreateOpen(false);
      setTitle("");
      setDescription("");
      createKeyRef.current = null;
      router.push(`/checklist/${created.id}`);
    } catch (error) {
      setCreateError(taskErrorMessage(error));
    } finally {
      setCreatePending(false);
    }
  }

  async function handleArchive() {
    if (!archiveTarget || !archivePreview) return;
    setArchivePending(true);
    setArchiveError(null);
    try {
      await archiveChecklist.mutateAsync({
        id: archiveTarget.id,
        expectedVersion: archivePreview.version,
      });
      setArchiveTarget(null);
      setArchivePreview(null);
    } catch (error) {
      setArchiveError(taskErrorMessage(error));
    } finally {
      setArchivePending(false);
    }
  }

  async function handleRestore(summary: ChecklistSummary) {
    setRestoringId(summary.id);
    setActionError(null);
    try {
      await updateChecklist.mutateAsync({
        id: summary.id,
        input: { expectedVersion: summary.version, status: "active" },
      });
    } catch (error) {
      setActionError(taskErrorMessage(error));
    } finally {
      setRestoringId(null);
    }
  }

  const loading = active.isPending || archived.isPending;
  const error =
    (active.isError && active.items.length === 0) ||
    (archived.isError && archived.items.length === 0);
  const activeItems = active.items;
  const archivedItems = archived.items;
  const previewLinkCount =
    archivePreview?.items.reduce(
      (count, item) => count + item.entities.length,
      0,
    ) ?? 0;
  const deletePreviewLinkCount =
    deletePreview?.items.reduce(
      (count, item) => count + item.entities.length,
      0,
    ) ?? 0;

  return (
    <div data-scroll-region="" className="scrollbar-subtle relative h-full overflow-x-hidden overflow-y-auto">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(60%_100%_at_20%_0%,var(--atmosphere-glow),transparent_75%)]"
      />
      <div className="relative mx-auto flex w-full max-w-4xl flex-col gap-7 px-5 py-8 sm:px-8 sm:py-12">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-7">
          <div>
            <p className="chapter-overline">Checklist · Structured investigation</p>
            <h1 className="mt-3 font-serif text-[clamp(2.2rem,4.4vw,2.9rem)] leading-[1.04] font-medium tracking-[-0.03em] text-foreground">
              Research tracking
            </h1>
            <p className="mt-3 max-w-2xl font-serif text-[18px] leading-[1.7] text-muted-foreground">
              Track research steps in ordered checklists. Progress is derived
              from persisted task state and stays consistent across reloads.
            </p>
          </div>
          <Button
            type="button"
            size="default"
            className="h-11 gap-2 px-5"
            onClick={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden="true" />
            New checklist
          </Button>
        </header>

        {actionError ? (
          <p role="alert" className="text-ui-sm text-foreground">
            {actionError}
          </p>
        ) : null}

        {loading ? (
          <div role="status" className="flex flex-col gap-3">
            <p className="sr-only">Loading checklists…</p>
            {[0, 1].map((index) => (
              <div
                key={index}
                className="surface-card flex flex-col gap-3 rounded-2xl p-5"
              >
                <Skeleton className="h-5 w-52 max-w-[60%]" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-2 w-full rounded-full" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div
            role="alert"
            className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5"
          >
            <div>
              <h2 className="text-title-md font-medium text-foreground">
                Checklists could not be loaded
              </h2>
              <p className="mt-1 text-ui-sm text-muted-foreground">
                {taskErrorMessage(
                  (active.isError && active.items.length === 0
                    ? active.error
                    : null) ??
                    (archived.isError && archived.items.length === 0
                      ? archived.error
                      : null),
                )}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                if (active.isError && active.items.length === 0) {
                  void active.refetch();
                }
                if (archived.isError && archived.items.length === 0) {
                  void archived.refetch();
                }
              }}
            >
              Retry
            </Button>
          </div>
        ) : activeItems.length === 0 && archivedItems.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            label="Checklist"
            title="No checklists yet"
            description="Create your first checklist to plan revision steps and link tasks to observations or connections."
          >
            <Button type="button" onClick={() => setCreateOpen(true)}>
              <CheckSquare className="size-4" aria-hidden="true" />
              Create your first checklist
            </Button>
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-8">
            <section aria-labelledby="active-checklists-heading">
              <h2
                id="active-checklists-heading"
                className="label-mono text-subtle-foreground"
              >
                Active checklists ({active.total})
              </h2>
              {activeItems.length === 0 ? (
                <p className="mt-2 text-caption text-subtle-foreground">
                  No active checklists. Restore an archived checklist or create a
                  new one.
                </p>
              ) : (
                <>
                  <ul className="mt-3 flex flex-col gap-3">
                    {activeItems.map((checklist) => (
                      <ChecklistCard
                        key={checklist.id}
                        checklist={checklist}
                        onArchive={(target) => void openArchiveDialog(target)}
                        onRestore={(target) => void handleRestore(target)}
                        onDelete={(target) => void openDeleteDialog(target)}
                        restoring={restoringId === checklist.id}
                        canDelete={canDelete}
                      />
                    ))}
                  </ul>
                  <ChecklistContinuation state={active} section="active" />
                </>
              )}
            </section>
            {archivedItems.length > 0 ? (
              <section aria-labelledby="archived-checklists-heading">
                <h2
                  id="archived-checklists-heading"
                  className="label-mono text-subtle-foreground"
                >
                  Archived checklists ({archived.total})
                </h2>
                <ul className="mt-3 flex flex-col gap-3">
                  {archivedItems.map((checklist) => (
                    <ChecklistCard
                      key={checklist.id}
                      checklist={checklist}
                      onArchive={(target) => void openArchiveDialog(target)}
                      onRestore={(target) => void handleRestore(target)}
                      onDelete={(target) => void openDeleteDialog(target)}
                      restoring={restoringId === checklist.id}
                      canDelete={canDelete}
                    />
                  ))}
                </ul>
                <ChecklistContinuation state={archived} section="archived" />
              </section>
            ) : null}
          </div>
        )}
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogTitle>New checklist</DialogTitle>
          <DialogDescription>
            Group a small set of research tasks. Items can be added, reordered,
            completed, linked to knowledge entities and archived individually.
          </DialogDescription>
          <form
            onSubmit={(event) => void handleCreate(event)}
            className="mt-5 flex flex-col gap-4"
          >
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">Title</span>
              <Input
                value={title}
                required
                autoFocus
                maxLength={120}
                aria-label="Checklist title"
                placeholder="e.g. Fourier revision plan"
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Description
              </span>
              <Textarea
                value={description}
                maxLength={2000}
                aria-label="Checklist description"
                placeholder="Optional context for this checklist"
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            {createError ? (
              <p role="alert" className="text-ui-sm text-foreground">
                {createError}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setCreateOpen(false)}
                disabled={createPending}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={createPending}>
                {createPending ? "Creating…" : "Create checklist"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setArchiveTarget(null);
            setArchivePreview(null);
            setArchiveError(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Archive this checklist?</DialogTitle>
          <DialogDescription>
            {archiveTarget?.title} will leave the active list. Its items,
            completion state and entity links are preserved and it can be
            restored later.
          </DialogDescription>
          {archivePreviewPending ? (
            <p role="status" className="mt-3 text-caption text-subtle-foreground">
              Loading checklist preview…
            </p>
          ) : archivePreviewError ? (
            <div role="alert" className="mt-3 flex items-center gap-2">
              <p className="text-caption text-foreground">
                {archivePreviewError}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  archiveTarget && void openArchiveDialog(archiveTarget)
                }
              >
                Retry
              </Button>
            </div>
          ) : archivePreview ? (
            <div className="mt-3 rounded-xl border border-hairline bg-surface-recessed px-3 py-2.5 text-caption">
              <p className="text-foreground">
                {archivePreview.items.length}{" "}
                {archivePreview.items.length === 1 ? "item" : "items"} ·{" "}
                {archivePreview.items.filter((item) => item.status === "done").length}{" "}
                complete
              </p>
              <p className="mt-1 text-subtle-foreground">
                {previewLinkCount} entity{" "}
                {previewLinkCount === 1 ? "link" : "links"} will remain attached
                to the preserved items.
              </p>
            </div>
          ) : null}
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
              onClick={() => setArchiveTarget(null)}
              disabled={archivePending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleArchive()}
              disabled={
                archivePending ||
                archivePreviewPending ||
                archivePreview === null
              }
            >
              {archivePending ? "Archiving…" : "Archive checklist"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeletePreview(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Delete this checklist permanently?</DialogTitle>
          <DialogDescription>
            {deleteTarget?.title} and all of its tasks (active and archived),
            completion history and entity links will be permanently deleted.
            Observations, connections, notes, collections and other checklists
            are not deleted. This cannot be undone; Archive keeps the checklist
            recoverable and restorable instead.
          </DialogDescription>
          {deletePreviewPending ? (
            <p role="status" className="mt-3 text-caption text-subtle-foreground">
              Loading checklist details…
            </p>
          ) : deletePreviewError ? (
            <div role="alert" className="mt-3 flex items-center gap-2">
              <p className="text-caption text-foreground">
                {deletePreviewError}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  deleteTarget && void openDeleteDialog(deleteTarget)
                }
              >
                Retry
              </Button>
            </div>
          ) : deletePreview ? (
            <div className="mt-3 rounded-xl border border-hairline bg-surface-recessed px-3 py-2.5 text-caption">
              <p className="text-foreground">
                {deletePreview.items.length}{" "}
                {deletePreview.items.length === 1 ? "active task" : "active tasks"}{" "}
                ·{" "}
                {deletePreview.items.filter((item) => item.status === "done").length}{" "}
                complete
              </p>
              <p className="mt-1 text-subtle-foreground">
                {deletePreviewLinkCount} active entity{" "}
                {deletePreviewLinkCount === 1 ? "link" : "links"} will be
                removed. Archived tasks are deleted too; linked observations
                and connections remain untouched.
              </p>
            </div>
          ) : null}
          {!canDelete ? (
            <p role="status" className="mt-3 text-caption text-subtle-foreground">
              Permanent deletion is not supported by the connected API backend
              yet. Use Archive to keep this checklist recoverable.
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
              onClick={() => setDeleteTarget(null)}
              disabled={deletePending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              data-testid="checklist-delete-confirm"
              onClick={() => void handleDelete()}
              disabled={
                !canDelete ||
                deletePending ||
                deletePreviewPending ||
                deletePreview === null
              }
            >
              {deletePending ? "Deleting…" : "Delete permanently"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
