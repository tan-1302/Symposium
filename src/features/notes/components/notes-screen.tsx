"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArchiveRestore,
  FilePlus2,
  NotebookPen,
  Search,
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
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import type { NoteSummary } from "@/domain/notes";
import { CollectionsPanel } from "@/features/notes/components/collections-panel";
import {
  useAllNoteTags,
  useArchiveNote,
  useCreateNote,
  useDeleteNote,
  useNotesInfiniteList,
  useUpdateNote,
} from "@/features/notes/queries/notes-queries";
import {
  emptyRichDoc,
  formatTagsInput,
  noteErrorMessage,
  noteUpdatedLabel,
  parseTagsInput,
} from "@/features/notes/notes-model";

type NotesTab = "notes" | "collections";

function NoteCard({
  note,
  onArchive,
  onRestore,
  onDelete,
  restoring,
  canDelete,
}: {
  note: NoteSummary;
  onArchive: (note: NoteSummary) => void;
  onRestore: (note: NoteSummary) => void;
  onDelete: (note: NoteSummary) => void;
  restoring: boolean;
  canDelete: boolean;
}) {
  const archived = note.status === "archived";
  return (
    <li
      data-testid="note-card"
      data-pointer=""
      className="surface-card p-4 transition-colors sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <Link
            href={`/notes/${note.id}`}
            className="font-serif text-title-md font-medium tracking-[-0.01em] text-foreground underline-offset-4 hover:underline focus-ring"
          >
            {note.title}
          </Link>
          <p className="mt-1.5 line-clamp-2 text-ui-sm leading-relaxed text-muted-foreground">
            {note.plainTextPreview || "No text content yet."}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {archived ? <Badge tone="neutral">Archived</Badge> : null}
          {archived ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={restoring}
              aria-label={`Restore ${note.title}`}
              onClick={() => onRestore(note)}
            >
              Restore
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Archive ${note.title}`}
              onClick={() => onArchive(note)}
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
              aria-label={`Delete ${note.title} permanently`}
              onClick={() => onDelete(note)}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              Delete
            </Button>
          ) : null}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {note.tags.map((tag) => (
          <Badge key={tag} tone="outline">
            {tag}
          </Badge>
        ))}
        {note.entities.length > 0 ? (
          <span className="text-caption text-subtle-foreground">
            {note.entities.length} linked{" "}
            {note.entities.length === 1 ? "entity" : "entities"}
          </span>
        ) : null}
        <span className="ml-auto text-caption text-subtle-foreground">
          Updated {noteUpdatedLabel(note.updatedAt)} · v{note.version}
        </span>
      </div>
    </li>
  );
}

export function NotesScreen() {
  const router = useRouter();
  const runtime = useApplicationRuntime();
  const canDelete = runtime.workspace.permanentDeletion.notes;
  const [tab, setTab] = React.useState<NotesTab>("notes");
  const [search, setSearch] = React.useState("");
  const [status, setStatus] = React.useState<"active" | "archived" | "all">(
    "active",
  );
  const [tag, setTag] = React.useState("");
  const deferredSearch = React.useDeferredValue(search.trim());

  const listQuery = React.useMemo(
    () => ({
      q: deferredSearch || undefined,
      tag: tag || undefined,
      status,
    }),
    [deferredSearch, tag, status],
  );
  const notes = useNotesInfiniteList(listQuery);
  const allTags = useAllNoteTags();
  const createNote = useCreateNote();
  const updateNote = useUpdateNote();
  const archiveNote = useArchiveNote();
  const deleteNote = useDeleteNote();

  const [createOpen, setCreateOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [tagsInput, setTagsInput] = React.useState("");
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [createPending, setCreatePending] = React.useState(false);
  const createKeyRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    createKeyRef.current = null;
  }, [title, tagsInput]);

  const [archiveTarget, setArchiveTarget] = React.useState<NoteSummary | null>(
    null,
  );
  const [archiveError, setArchiveError] = React.useState<string | null>(null);
  const [archivePending, setArchivePending] = React.useState(false);
  const [restoringId, setRestoringId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<NoteSummary | null>(
    null,
  );
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [deletePending, setDeletePending] = React.useState(false);

  const availableTags = React.useMemo(() => {
    const tags = new Set<string>(allTags.data ?? []);
    for (const note of notes.items) {
      for (const candidate of note.tags) tags.add(candidate);
    }
    return [...tags].sort((a, b) => a.localeCompare(b));
  }, [allTags.data, notes.items]);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) {
      setCreateError("Enter a title for the note.");
      return;
    }
    setCreatePending(true);
    setCreateError(null);
    try {
      const key =
        createKeyRef.current ?? (createKeyRef.current = crypto.randomUUID());
      const created = await createNote.mutateAsync({
        input: {
          title: title.trim(),
          content: emptyRichDoc(),
          tags: parseTagsInput(tagsInput),
        },
        idempotencyKey: key,
      });
      setCreateOpen(false);
      setTitle("");
      setTagsInput("");
      setCreateError(null);
      createKeyRef.current = null;
      router.push(`/notes/${created.id}`);
    } catch (error) {
      setCreateError(noteErrorMessage(error));
    } finally {
      setCreatePending(false);
    }
  }

  async function handleArchive() {
    if (!archiveTarget) return;
    setArchivePending(true);
    setArchiveError(null);
    try {
      await archiveNote.mutateAsync({
        id: archiveTarget.id,
        input: { expectedVersion: archiveTarget.version },
      });
      setArchiveTarget(null);
    } catch (error) {
      setArchiveError(noteErrorMessage(error));
    } finally {
      setArchivePending(false);
    }
  }

  async function handleRestore(note: NoteSummary) {
    setRestoringId(note.id);
    setActionError(null);
    try {
      await updateNote.mutateAsync({
        id: note.id,
        input: { expectedVersion: note.version, status: "active" },
      });
    } catch (error) {
      setActionError(noteErrorMessage(error));
    } finally {
      setRestoringId(null);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeletePending(true);
    setDeleteError(null);
    try {
      await deleteNote.mutateAsync({
        id: deleteTarget.id,
        input: { expectedVersion: deleteTarget.version },
      });
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(noteErrorMessage(error));
    } finally {
      setDeletePending(false);
    }
  }

  function clearFilters() {
    setSearch("");
    setTag("");
    setStatus("active");
  }

  const hasFilters = Boolean(deferredSearch || tag || status !== "active");
  const items = notes.items;

  return (
    <div data-scroll-region="" className="scrollbar-subtle relative h-full overflow-x-hidden overflow-y-auto">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(60%_100%_at_20%_0%,var(--atmosphere-glow),transparent_75%)]"
      />
      <div className="relative mx-auto flex w-full max-w-5xl flex-col gap-7 px-5 py-8 sm:px-8 sm:py-12">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-7">
          <div>
            <p className="chapter-overline">Notebook · Vol. II</p>
            <h1 className="mt-3 font-serif text-[clamp(2.2rem,4.4vw,2.9rem)] leading-[1.04] font-medium tracking-[-0.03em] text-foreground">
              Research notebook
            </h1>
            <p className="mt-3 max-w-2xl font-serif text-[18px] leading-[1.7] text-muted-foreground">
              Write hypotheses, derivations and source notes with structured
              rich text, exact LaTeX, private attachments and links to the
              knowledge graph.
            </p>
          </div>
          {tab === "notes" ? (
            <Button
              type="button"
              size="default"
              className="h-11 gap-2 px-5"
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
            >
              <FilePlus2 className="size-4" aria-hidden="true" />
              New note
            </Button>
          ) : null}
        </header>

        <div
          role="tablist"
          aria-label="Notes workspace sections"
          className="flex gap-1 border-b border-hairline"
        >
          {(
            [
              ["notes", "Notes"],
              ["collections", "Collections"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`-mb-px h-11 border-b-2 px-4 text-ui-sm transition-colors focus-ring ${
                tab === value
                  ? "border-[var(--accent)] font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "collections" ? (
          <CollectionsPanel />
        ) : (
          <>
            <section
              aria-label="Note filters"
              className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
            >
              <label className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="label-mono text-subtle-foreground">
                  Search notes
                </span>
                <span className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground"
                  />
                  <Input
                    type="search"
                    value={search}
                    aria-label="Search notes"
                    placeholder="Search titles, text and tags…"
                    maxLength={160}
                    onChange={(event) => setSearch(event.target.value)}
                    className="pl-9"
                  />
                </span>
              </label>
              <label className="flex flex-col gap-1.5 sm:w-40">
                <span className="label-mono text-subtle-foreground">
                  Status
                </span>
                <select
                  aria-label="Note status"
                  value={status}
                  onChange={(event) =>
                    setStatus(
                      event.target.value as "active" | "archived" | "all",
                    )
                  }
                  className="glass-inset h-11 rounded-xl px-3.5 text-ui text-foreground outline-none focus-ring"
                >
                  <option value="active">Active</option>
                  <option value="archived">Archived</option>
                  <option value="all">All notes</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5 sm:w-44">
                <span className="label-mono text-subtle-foreground">Tag</span>
                <select
                  aria-label="Filter by tag"
                  value={tag}
                  onChange={(event) => setTag(event.target.value)}
                  className="glass-inset h-11 rounded-xl px-3.5 text-ui text-foreground outline-none focus-ring"
                >
                  <option value="">All tags</option>
                  {availableTags.map((candidate) => (
                    <option key={candidate} value={candidate}>
                      {candidate}
                    </option>
                  ))}
                </select>
              </label>
            </section>

            {allTags.isError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-2 rounded-xl border border-hairline bg-surface px-3 py-2"
              >
                <p className="text-caption text-foreground">
                  Tag options could not be refreshed from a consistent snapshot.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void allTags.refetch()}
                >
                  Retry tags
                </Button>
              </div>
            ) : null}

            {actionError ? (
              <p role="alert" className="text-ui-sm text-foreground">
                {actionError}
              </p>
            ) : null}

            {notes.isPending && items.length === 0 ? (
              <div role="status" className="flex flex-col gap-3">
                <p className="sr-only">Loading notes…</p>
                {[0, 1].map((index) => (
                  <div
                    key={index}
                    className="surface-card flex flex-col gap-3 rounded-2xl p-5"
                  >
                    <Skeleton className="h-5 w-56 max-w-[60%]" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-2/3" />
                  </div>
                ))}
              </div>
            ) : notes.isError && items.length === 0 ? (
              <div
                role="alert"
                className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5"
              >
                <div>
                  <h2 className="text-title-md font-medium text-foreground">
                    Notes could not be loaded
                  </h2>
                  <p className="mt-1 text-ui-sm text-muted-foreground">
                    {noteErrorMessage(notes.error)}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void notes.refetch()}
                >
                  Retry
                </Button>
              </div>
            ) : items.length === 0 ? (
              hasFilters ? (
                <EmptyState
                  icon={Search}
                  label="No matches"
                  title="No notes match these filters"
                  description="Try a different search term, status or tag."
                >
                  <Button type="button" variant="outline" onClick={clearFilters}>
                    Clear filters
                  </Button>
                </EmptyState>
              ) : (
                <EmptyState
                  icon={NotebookPen}
                  label="Notes"
                  title="No notes yet"
                  description="Create your first note to capture hypotheses, derivations and source notes connected to your research."
                >
                  <Button type="button" onClick={() => setCreateOpen(true)}>
                    <FilePlus2 className="size-4" aria-hidden="true" />
                    Create your first note
                  </Button>
                </EmptyState>
              )
            ) : (
              <div>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="text-caption text-subtle-foreground">
                    {notes.total}{" "}
                    {notes.total === 1 ? "note" : "notes"}
                  </p>
                  {hasFilters ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={clearFilters}
                    >
                      Clear filters
                    </Button>
                  ) : null}
                </div>
                <ul className="flex flex-col gap-3">
                  {items.map((note) => (
                    <NoteCard
                      key={note.id}
                      note={note}
                      onArchive={(target) => {
                        setArchiveError(null);
                        setArchiveTarget(target);
                      }}
                      onRestore={(target) => void handleRestore(target)}
                      onDelete={(target) => {
                        setDeleteError(null);
                        setDeleteTarget(target);
                      }}
                      restoring={restoringId === note.id}
                      canDelete={canDelete}
                    />
                  ))}
                </ul>
                {notes.isFetchNextPageError ? (
                  <div
                    role="alert"
                    data-testid="notes-continuation-error"
                    className="mt-4 flex flex-wrap items-center gap-2"
                  >
                    <p className="text-ui-sm text-foreground">
                      {notes.isConflict
                        ? "Notes changed while more records were loading. Reload to continue from a consistent view."
                        : "More notes could not be loaded."}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (notes.isConflict) notes.reload();
                        else notes.fetchNextPage();
                      }}
                    >
                      {notes.isConflict ? "Reload notes" : "Retry"}
                    </Button>
                  </div>
                ) : notes.hasNextPage ? (
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={notes.isFetchingNextPage}
                      onClick={() => notes.fetchNextPage()}
                    >
                      Load more notes
                    </Button>
                    <span className="text-caption text-subtle-foreground">
                      {notes.isFetchingNextPage
                        ? "Loading more notes…"
                        : `Showing ${items.length} of ${notes.total}`}
                    </span>
                  </div>
                ) : (
                  <p
                    className="mt-4 text-caption text-subtle-foreground"
                    data-testid="notes-end"
                  >
                    All {notes.total} {notes.total === 1 ? "note" : "notes"}{" "}
                    loaded.
                  </p>
                )}
              </div>
            )}
          </>
        )}

        <Separator className="mt-2" />
        <p className="text-caption text-subtle-foreground">
          Notes are private to your active workspace session. Rich text is
          persisted as versioned structured content, never raw HTML.
          {canDelete
            ? " Deleting a note permanently removes its content, attachments and entity links; Archive keeps a recoverable copy."
            : " Permanent deletion requires backend support; Archive keeps notes recoverable and restorable."}
        </p>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogTitle>New note</DialogTitle>
          <DialogDescription>
            Start with a title and optional tags. You can add structured
            content, mathematics, attachments and graph links in the editor.
          </DialogDescription>
          <form onSubmit={(event) => void handleCreate(event)} className="mt-5 flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">Title</span>
              <Input
                value={title}
                required
                autoFocus
                maxLength={160}
                aria-label="Note title"
                placeholder="e.g. Fourier convolution derivation"
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Tags (comma separated)
              </span>
              <Input
                value={tagsInput}
                maxLength={300}
                aria-label="Note tags"
                placeholder="analysis, signals"
                onChange={(event) => setTagsInput(event.target.value)}
              />
              {tagsInput.trim() ? (
                <span className="text-caption text-subtle-foreground">
                  Preview: {formatTagsInput(parseTagsInput(tagsInput))}
                </span>
              ) : null}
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
                {createPending ? "Creating…" : "Create note"}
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
            setArchiveError(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Archive this note?</DialogTitle>
          <DialogDescription>
            {archiveTarget?.title} will leave active lists. Its structured
            content, attachments and entity links are preserved and the note can
            be restored later.
          </DialogDescription>
          {archiveTarget && archiveTarget.entities.length > 0 ? (
            <p className="mt-2 text-caption text-subtle-foreground">
              {archiveTarget.entities.length} linked{" "}
              {archiveTarget.entities.length === 1 ? "entity remains" : "entities remain"}{" "}
              intact.
            </p>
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
              disabled={archivePending}
            >
              {archivePending ? "Archiving…" : "Archive note"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Delete this note permanently?</DialogTitle>
          <DialogDescription>
            {deleteTarget?.title ?? "This note"} will be permanently deleted.
            Its structured content, tags, attachments, local draft and links to
            observations or connections are removed. The linked observations,
            connections and other notes are not deleted. This cannot be undone;
            Archive keeps a recoverable copy instead.
          </DialogDescription>
          {deleteTarget && deleteTarget.entities.length > 0 ? (
            <p className="mt-2 text-caption text-subtle-foreground">
              {deleteTarget.entities.length} linked{" "}
              {deleteTarget.entities.length === 1 ? "entity link is" : "entity links are"}{" "}
              removed; the linked{" "}
              {deleteTarget.entities.length === 1 ? "entity remains" : "entities remain"}{" "}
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
              onClick={() => setDeleteTarget(null)}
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
    </div>
  );
}
