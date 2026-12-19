"use client";

import * as React from "react";
import { AlertTriangle, ImageIcon, LoaderCircle, Paperclip, RefreshCw, Trash2 } from "lucide-react";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isSymposiumError, toUserMessage, type EntityRef } from "@/domain/contracts";
import {
  MAX_ATTACHMENT_BYTES,
  validateAttachmentFile,
  type AttachmentDTO,
  type AttachmentMimeType,
} from "@/domain/attachments";

import { useInvalidateAttachments } from "@/features/observations/queries/attachment-queries";

function errorText(error: unknown): string {
  if (isSymposiumError(error)) {
    const first = Object.values(error.fieldErrors ?? {}).flat().find(Boolean);
    return first ?? error.message;
  }
  return toUserMessage(error);
}

function readFileWithProgress(
  file: File,
  onProgress: (percent: number) => void,
): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("The selected file could not be read."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Read failed."));
    reader.onabort = () => reject(new Error("Read cancelled."));
    reader.readAsArrayBuffer(file);
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AttachmentsPanel({
  entityRef,
  attachments,
  urls,
  isPending,
  error,
  onRetry,
  archived,
}: {
  entityRef: EntityRef;
  attachments: readonly AttachmentDTO[];
  urls: ReadonlyMap<string, string>;
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
  archived: boolean;
}) {
  const runtime = useApplicationRuntime();
  const invalidate = useInvalidateAttachments(entityRef);
  const [uploading, setUploading] = React.useState(false);
  const [uploadingName, setUploadingName] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState(0);
  const [message, setMessage] = React.useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = React.useState<string | null>(null);
  const [removing, setRemoving] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    if (uploading || archived) return;
    setMessage(null);
    const validation = validateAttachmentFile(file);
    if (!validation.ok || !validation.mime) {
      setMessage(validation.message ?? "The selected file is not supported.");
      return;
    }
    const mime: AttachmentMimeType = validation.mime;
    setUploading(true);
    setUploadingName(validation.filename);
    setProgress(2);
    let intent: AttachmentDTO | null = null;
    try {
      intent = await runtime.knowledge.createAttachmentIntent({
        entityRef,
        filename: validation.filename,
        mime,
        bytes: validation.bytes,
      });
      const buffer = await readFileWithProgress(file, setProgress);
      setProgress(100);
      await runtime.knowledge.finalizeAttachment(
        intent.id,
        entityRef,
        new Blob([buffer], { type: mime }),
      );
      await invalidate();
    } catch (caught) {
      if (intent) {
        try {
          await runtime.knowledge.failAttachment(intent.id, entityRef);
          await invalidate();
        } catch {
          // Preserve the original upload failure message.
        }
      }
      setMessage(errorText(caught));
    } finally {
      setUploading(false);
      setUploadingName(null);
      setProgress(0);
    }
  }

  async function removeAttachment(item: AttachmentDTO) {
    if (removing) return;
    setMessage(null);
    setRemoving(true);
    try {
      await runtime.knowledge.removeAttachment(item.id, entityRef);
      await invalidate();
      setConfirmRemove(null);
    } catch (caught) {
      setMessage(errorText(caught));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="mt-9 border-t border-hairline pt-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Local attachments</p>
          <h3 className="mt-1.5 font-serif text-title-lg font-semibold tracking-[-0.01em] text-foreground">
            Files and images for this workspace
          </h3>
          <p className="mt-1.5 max-w-[64ch] text-ui-sm leading-relaxed text-muted-foreground">
            Files are validated and stored locally in this demo workspace. PNG,
            JPEG, WebP, GIF and PDF up to{" "}
            {Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB are supported;
            HTML, SVG and other active content are rejected.
          </p>
        </div>
        <div>
          <input
            ref={inputRef}
            id="attachment-upload"
            type="file"
            className="sr-only"
            aria-label="Upload attachment"
            accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
            disabled={archived || uploading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void handleFile(file);
            }}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={archived || uploading}
            onClick={() => inputRef.current?.click()}
          >
            <Paperclip className="size-4" aria-hidden="true" />
            Choose file
          </Button>
        </div>
      </div>

      {uploading ? (
        <div
          className="glass-inset mt-4 rounded-2xl px-4 py-3"
          data-testid="attachment-upload-progress"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="flex min-w-0 items-center gap-2 text-ui-sm text-foreground">
              <LoaderCircle
                className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              <span className="truncate">
                Uploading {uploadingName ?? "attachment"}…
              </span>
            </p>
            <span className="numeric text-caption text-subtle-foreground">
              {progress}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Attachment upload progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-recessed"
          >
            <div
              className="h-full rounded-full bg-foreground transition-[width] duration-150 motion-reduce:transition-none"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      ) : null}

      {message ? (
        <p
          role="alert"
          className="glass-inset mt-4 flex items-start gap-2 rounded-xl px-3 py-2.5 text-ui-sm text-foreground"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {message}
        </p>
      ) : null}

      <div className="mt-5">
        {isPending ? (
          <p
            role="status"
            className="flex items-center gap-2 text-ui-sm text-muted-foreground"
          >
            <LoaderCircle
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            Loading attachments…
          </p>
        ) : error ? (
          <div
            role="alert"
            className="glass-inset flex flex-wrap items-center gap-3 rounded-2xl px-3.5 py-3"
          >
            <p className="text-ui-sm text-foreground">
              Attachments could not be loaded.
            </p>
            <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
              <RefreshCw className="size-4" aria-hidden="true" />
              Retry
            </Button>
          </div>
        ) : attachments.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-hairline px-4 py-6 text-center text-ui-sm text-muted-foreground">
            No local attachments yet. Choose a validated file to store it in this
            workspace.
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {attachments.map((item) => {
              const url = urls.get(item.id);
              const isImage = item.mime.startsWith("image/");
              return (
                <li
                  key={item.id}
                  data-attachment-id={item.id}
                  data-attachment-state={item.state}
                  className="surface-card rounded-2xl px-4 py-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="outline">
                          {item.mime.replace("image/", "").toUpperCase()}
                        </Badge>
                        <Badge
                          tone={item.state === "ready" ? "solid" : "neutral"}
                        >
                          {item.state === "ready"
                            ? "Ready"
                            : item.state === "pending"
                              ? "Uploading"
                              : "Failed"}
                        </Badge>
                        <span className="text-caption text-subtle-foreground">
                          {formatBytes(item.bytes)}
                        </span>
                      </div>
                      <p className="mt-2 break-all text-ui font-medium text-foreground">
                        {item.filename}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={archived || removing}
                      aria-label={`Remove attachment ${item.filename}`}
                      onClick={() => setConfirmRemove(item.id)}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      Remove
                    </Button>
                  </div>

                  {item.state === "ready" ? (
                    <div className="mt-3">
                      {url && isImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={url}
                          alt={item.filename}
                          data-testid="attachment-image-preview"
                          className="max-h-72 w-auto max-w-full rounded-xl border border-hairline object-contain"
                        />
                      ) : url && item.mime === "application/pdf" ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="glass glass-interactive inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-ui-sm text-foreground focus-ring"
                        >
                          Open PDF preview
                        </a>
                      ) : (
                        <p className="flex items-center gap-2 text-caption text-subtle-foreground">
                          <ImageIcon className="size-4" aria-hidden="true" />
                          Loading authorized preview…
                        </p>
                      )}
                    </div>
                  ) : null}

                  {confirmRemove === item.id ? (
                    <div
                      role="alertdialog"
                      aria-label={`Confirm remove ${item.filename}`}
                      className="glass-inset mt-3 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2.5"
                    >
                      <p className="min-w-0 flex-1 text-ui-sm text-foreground">
                        Remove this local attachment and release its preview URL?
                      </p>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={removing}
                        onClick={() => void removeAttachment(item)}
                      >
                        Confirm remove
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={removing}
                        onClick={() => setConfirmRemove(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
