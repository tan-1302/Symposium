import { z } from "zod";

import {
  entityRefSchema,
  isoDateSchema,
  uuidSchema,
} from "@/domain/contracts";

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const ATTACHMENT_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
] as const;

export type AttachmentMimeType = (typeof ATTACHMENT_MIME_TYPES)[number];

export const attachmentMimeSchema = z.enum(ATTACHMENT_MIME_TYPES);

export const attachmentStateSchema = z.enum(["pending", "ready", "failed"]);
export type AttachmentState = z.infer<typeof attachmentStateSchema>;

export const attachmentDtoSchema = z
  .object({
    id: uuidSchema,
    entityRef: entityRefSchema,
    filename: z.string().min(1).max(255),
    mime: attachmentMimeSchema,
    bytes: z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
    state: attachmentStateSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

export type AttachmentDTO = z.infer<typeof attachmentDtoSchema>;

export const attachmentUploadIntentInputSchema = z
  .object({
    entityRef: entityRefSchema,
    filename: z.string().trim().min(1).max(255),
    mime: attachmentMimeSchema,
    bytes: z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
  })
  .strict();

export type AttachmentUploadIntentInput = z.infer<
  typeof attachmentUploadIntentInputSchema
>;

export interface AttachmentValidationResult {
  readonly ok: boolean;
  readonly message: string | null;
  readonly filename: string;
  readonly mime: AttachmentMimeType | null;
  readonly bytes: number;
}

export function sanitizeAttachmentFilename(filename: string): string {
  const base = filename.replace(/^.*[\\/]/, "");
  return base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255);
}

export function validateAttachmentFile(file: {
  name: string;
  type: string;
  size: number;
}): AttachmentValidationResult {
  const filename = sanitizeAttachmentFilename(file.name);
  const mimeResult = attachmentMimeSchema.safeParse(file.type);
  if (!filename) {
    return {
      ok: false,
      message: "Choose a file with a valid filename.",
      filename,
      mime: null,
      bytes: file.size,
    };
  }
  if (!mimeResult.success) {
    return {
      ok: false,
      message:
        "Only PNG, JPEG, WebP, GIF and PDF files are supported. HTML, SVG and other active content are rejected.",
      filename,
      mime: null,
      bytes: file.size,
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      message: "The selected file is empty.",
      filename,
      mime: mimeResult.data,
      bytes: file.size,
    };
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return {
      ok: false,
      message: `Files must be ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB or smaller.`,
      filename,
      mime: mimeResult.data,
      bytes: file.size,
    };
  }
  return {
    ok: true,
    message: null,
    filename,
    mime: mimeResult.data,
    bytes: file.size,
  };
}

function startsWithBytes(bytes: Uint8Array, expected: readonly number[]): boolean {
  if (bytes.length < expected.length) return false;
  return expected.every((value, index) => bytes[index] === value);
}

function startsWithAscii(bytes: Uint8Array, ascii: string): boolean {
  if (bytes.length < ascii.length) return false;
  for (let index = 0; index < ascii.length; index += 1) {
    if (bytes[index] !== ascii.charCodeAt(index)) return false;
  }
  return true;
}

/**
 * Verifies the stored bytes match the declared safe media type. This rejects
 * HTML, SVG scripts and other active content mislabeled with an image MIME.
 */
export function attachmentSignatureMatches(
  mime: AttachmentMimeType,
  bytes: Uint8Array,
): boolean {
  switch (mime) {
    case "image/png":
      return startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg":
      return startsWithBytes(bytes, [0xff, 0xd8, 0xff]);
    case "image/gif":
      return (
        startsWithAscii(bytes, "GIF87a") || startsWithAscii(bytes, "GIF89a")
      );
    case "image/webp":
      return (
        startsWithAscii(bytes, "RIFF") &&
        bytes.length >= 12 &&
        startsWithAscii(bytes.subarray(8), "WEBP")
      );
    case "application/pdf":
      return startsWithAscii(bytes, "%PDF-");
  }
}
