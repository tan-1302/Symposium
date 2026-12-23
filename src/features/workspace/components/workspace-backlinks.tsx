"use client";

import Link from "next/link";
import { CheckSquare, NotebookPen } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isListConsistencyError } from "@/application/services/list-consistency";
import type { EntityRef } from "@/domain/contracts";
import { humanizeToken } from "@/domain/contracts";
import { noteUpdatedLabel } from "@/features/notes/notes-model";
import {
  useEntityChecklistItems,
  useEntityNotes,
} from "@/features/workspace/queries/workspace-queries";

function linkedTaskStatusLabel(status: "todo" | "in_progress" | "done"): string {
  if (status === "done") return "Done";
  if (status === "in_progress") return "In progress";
  return "To do";
}

export function WorkspaceBacklinks({ entityRef }: { entityRef: EntityRef }) {
  const notes = useEntityNotes(entityRef);
  const tasks = useEntityChecklistItems(entityRef);

  return (
    <div className="flex flex-col gap-6" data-testid="workspace-backlinks">
      <section aria-labelledby="linked-notes-heading">
        <div className="flex items-center justify-between gap-2">
          <h3
            id="linked-notes-heading"
            className="flex items-center gap-2 text-title-md font-medium text-foreground"
          >
            <NotebookPen className="size-4" aria-hidden="true" />
            Linked notes
          </h3>
          <Link
            href="/notes"
            className="text-caption text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-ring"
          >
            Open notes
          </Link>
        </div>
        {notes.isPending && notes.items.length === 0 ? (
          <p role="status" className="mt-2 text-caption text-subtle-foreground">
            Loading linked notesâ€¦
          </p>
        ) : notes.isError && notes.items.length === 0 ? (
          <div role="alert" className="mt-2 flex items-center gap-2">
            <p className="text-caption text-foreground">
              Linked notes could not be loaded.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void notes.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : notes.items.length === 0 ? (
          <p className="mt-2 text-caption text-subtle-foreground">
            No notes are linked to this entity yet.
          </p>
        ) : (
          <>
            <ul className="mt-3 flex flex-col gap-2">
              {notes.items.map((note) => (
                <li
                  key={note.id}
                  className="rounded-xl border border-hairline bg-surface px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      href={`/notes/${note.id}`}
                      className="text-ui-sm text-foreground underline-offset-4 hover:underline focus-ring"
                    >
                      {note.title}
                    </Link>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {note.status === "archived" ? (
                        <Badge tone="neutral">Archived</Badge>
                      ) : null}
                      <span className="text-caption text-subtle-foreground">
                        {noteUpdatedLabel(note.updatedAt)}
                      </span>
                    </span>
                  </div>
                  {note.plainTextPreview ? (
                    <p className="mt-1 line-clamp-2 text-caption text-subtle-foreground">
                      {note.plainTextPreview}
                    </p>
                  ) : null}
                  {note.tags.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {note.tags.map((tag) => (
                        <Badge key={tag} tone="outline">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            {notes.isFetchNextPageError ? (
              <div
                role="alert"
                data-testid="linked-notes-continuation-error"
                className="mt-3 flex items-center gap-2"
              >
                <p className="text-caption text-foreground">
                  {notes.isConflict
                    ? "Linked notes changed while more records were loading. Reload to continue from a consistent view."
                    : "More linked notes could not be loaded."}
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
                  {notes.isConflict ? "Reload linked notes" : "Retry"}
                </Button>
              </div>
            ) : notes.hasNextPage ? (
              <div className="mt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={notes.isFetchingNextPage}
                  onClick={() => notes.fetchNextPage()}
                >
                  {notes.isFetchingNextPage
                    ? "Loading more linked notes…"
                    : `Load more linked notes (${notes.items.length} of ${notes.total})`}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <section aria-labelledby="linked-tasks-heading">
        <div className="flex items-center justify-between gap-2">
          <h3
            id="linked-tasks-heading"
            className="flex items-center gap-2 text-title-md font-medium text-foreground"
          >
            <CheckSquare className="size-4" aria-hidden="true" />
            Linked checklist tasks
          </h3>
          <Link
            href="/checklist"
            className="text-caption text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-ring"
          >
            Open checklist
          </Link>
        </div>
        {tasks.isPending ? (
          <p role="status" className="mt-2 text-caption text-subtle-foreground">
            Loading checklist tasks…
          </p>
        ) : tasks.isError ? (
          <div role="alert" className="mt-2 flex items-center gap-2">
            <p className="text-caption text-foreground">
              {isListConsistencyError(tasks.error)
                ? tasks.error.message
                : "Linked checklist tasks could not be loaded."}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void tasks.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : (tasks.data ?? []).length === 0 ? (
          <p className="mt-2 text-caption text-subtle-foreground">
            No checklist tasks are linked to this entity yet.
          </p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {(tasks.data ?? []).map((backlink) => (
              <li
                key={`${backlink.checklistId}:${backlink.item.id}`}
                className="rounded-xl border border-hairline bg-surface px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/checklist/${backlink.checklistId}`}
                    className="text-ui-sm text-foreground underline-offset-4 hover:underline focus-ring"
                  >
                    {backlink.item.title}
                  </Link>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      tone={
                        backlink.item.status === "done" ? "neutral" : "outline"
                      }
                    >
                      {linkedTaskStatusLabel(backlink.item.status)}
                    </Badge>
                    {backlink.checklistStatus === "archived" ? (
                      <Badge tone="neutral">Checklist archived</Badge>
                    ) : null}
                  </span>
                </div>
                <p className="mt-1 text-caption text-subtle-foreground">
                  {backlink.checklistTitle} ·{" "}
                  {humanizeToken(backlink.item.priority)} priority
                  {backlink.item.dueAt
                    ? ` · Due ${new Intl.DateTimeFormat(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(backlink.item.dueAt))}`
                    : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
