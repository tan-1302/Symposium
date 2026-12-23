"use client";

import * as React from "react";
import { Paperclip, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  validateAttachmentFile,
} from "@/domain/attachments";
import type { AttachmentServerDTO } from "@/domain/workspace-attachments";
import {
  useRemoveNoteAttachment,
  useUploadNoteAttachment,
} from "@/features/notes/queries/notes-queries";
import { noteErrorMessage } from "@/features/notes/notes-model";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function NoteAttachmentsPanel({
  noteId,
  attachments,
  urls,
  isPending,
  error,
  onRetry,
  disabled = false,
}: {
  noteId: string;
  attachments: readonly AttachmentServerDTO[];
  urls: ReadonlyMap<string, string>;
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
  disabled?: boolean;
}) {
  const upload = useUploadNoteAttachment(noteId);
  const remove = useRemoveNoteAttachment(noteId);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [uploadingName, setUploadingName] = React.useState<string | null>(null);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [uploadMessage, setUploadMessage] = React.useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = React.useState<string | null>(null);
  const [removeError, setRemoveError] = React.useState<string | null>(null);
  const [removingId, setRemovingId] = React.useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file || upload.isPending) return;
    setUploadError(null);
    setUploadMessage(null);
    const validation = validateAttachmentFile(file);
    if (!validation.ok) {
      setUploadMessage(null);
      setUploadError(validation.message ?? "That file could not be uploaded.");
      return;
    }
    setUploadingName(validation.filename);
    try {
      const ready = await upload.mutateAsync(file);
      setUploadMessage(`${ready.filename} stored privately (${formatBytes(ready.bytes)}).`);
    } catch (cause) {
      setUploadError(noteErrorMessage(cause));
    } finally {
      setUploadingName(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleRemove(attachment: AttachmentServerDTO) {
    setRemovingId(attachment.id);
    setRemoveError(null);
    try {
      await remove.mutateAsync(attachment.id);
      setConfirmRemove(null);
    } catch (cause) {
      setRemoveError(noteErrorMessage(cause));
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="note-attachments">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          id="note-attachment-upload"
          type="file"
          aria-label="Upload note attachment"
          accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
          disabled={disabled || upload.isPending}
          className="sr-only"
          onChange={(event) => void handleFile(event.target.files?.[0])}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || upload.isPending}
          onClick={() => inputRef.current?.click()}
        >
          <Paperclip className="size-4" aria-hidden="true" />
          {upload.isPending ? "Uploading…" : "Attach file"}
        </Button>
        <span className="text-caption text-subtle-foreground">
          PNG, JPEG, WebP, GIF or PDF up to 5 MB. Private to your account.
        </span>
      </div>

      {uploadingName ? (
        <p role="status" className="text-caption text-subtle-foreground">
          Uploading {uploadingName}…
        </p>
      ) : null}
      {uploadMessage ? (
        <p role="status" className="text-caption text-foreground">
          {uploadMessage}
        </p>
      ) : null}
      {uploadError ? (
        <p role="alert" className="text-caption text-foreground">
          {uploadError}
        </p>
      ) : null}

      {isPending ? (
        <p role="status" className="text-caption text-subtle-foreground">
          Loading attachments…
        </p>
      ) : error ? (
        <div role="alert" className="flex items-center gap-2">
          <p className="text-caption text-foreground">
            Attachments could not be loaded.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Retry
          </Button>
        </div>
      ) : attachments.length === 0 ? (
        <p className="text-caption text-subtle-foreground">
          No attachments on this note yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {attachments.map((attachment) => {
            const url = urls.get(attachment.id);
            return (
              <li
                key={attachment.id}
                data-testid="note-attachment-row"
                className="rounded-xl border border-hairline bg-surface p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-ui-sm text-foreground">
                      <span className="truncate">{attachment.filename}</span>
                      <Badge tone="outline">
                        {attachment.state === "ready"
                          ? "Ready"
                          : attachment.state === "failed"
                            ? "Failed"
                            : attachment.state === "deleting"
                              ? "Removing"
                              : "Pending"}
                      </Badge>
                    </p>
                    <p className="mt-0.5 text-caption text-subtle-foreground">
                      {attachment.mime} · {formatBytes(attachment.bytes)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {attachment.state === "ready" && url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-9 items-center rounded-full border border-hairline px-3 text-caption text-foreground underline-offset-4 hover:underline focus-ring"
                      >
                        Open
                      </a>
                    ) : null}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled || removingId === attachment.id}
                      aria-label={`Remove attachment ${attachment.filename}`}
                      onClick={() => {
                        setRemoveError(null);
                        setConfirmRemove(attachment.id);
                      }}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      Remove
                    </Button>
                  </div>
                </div>
                {attachment.mime.startsWith("image/") &&
                attachment.state === "ready" &&
                url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={url}
                    alt={`Preview of ${attachment.filename}`}
                    className="mt-3 max-h-64 w-auto rounded-lg border border-hairline"
                  />
                ) : null}
                {confirmRemove === attachment.id ? (
                  <div
                    role="group"
                    aria-label={`Confirm remove ${attachment.filename}`}
                    className="mt-3 rounded-lg border border-hairline bg-surface-recessed p-3"
                  >
                    <p className="text-caption text-muted-foreground">
                      Remove this private attachment? Its metadata and bytes
                      will be queued for cleanup. Any image block referencing it
                      will no longer display.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={removingId === attachment.id}
                        onClick={() => void handleRemove(attachment)}
                      >
                        {removingId === attachment.id
                          ? "Removing…"
                          : "Confirm remove"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={removingId === attachment.id}
                        onClick={() => setConfirmRemove(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {removeError ? (
        <p role="alert" className="text-caption text-foreground">
          {removeError}
        </p>
      ) : null}
    </div>
  );
}
