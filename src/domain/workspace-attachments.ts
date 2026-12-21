import { z } from "zod";

import { attachmentMimeSchema, MAX_ATTACHMENT_BYTES } from "@/domain/attachments";
import { isoDateSchema, uuidSchema } from "@/domain/contracts";

/** Private Storage bucket holding attachment binaries. */
export const ATTACHMENT_BUCKET = "attachments";

export const attachmentParentTypeSchema = z.enum([
  "observation",
  "connection",
  "note",
  "research_entry",
]);
export type AttachmentParentType = z.infer<typeof attachmentParentTypeSchema>;

export const attachmentParentSchema = z
  .object({ type: attachmentParentTypeSchema, id: uuidSchema })
  .strict();
export type AttachmentParent = z.infer<typeof attachmentParentSchema>;

/** Server lifecycle states (the shared browser DTO exposes pending/ready/failed). */
export const attachmentServerStateSchema = z.enum([
  "pending",
  "ready",
  "deleting",
  "failed",
]);
export type AttachmentServerState = z.infer<typeof attachmentServerStateSchema>;

export const attachmentServerSchema = z
  .object({
    id: uuidSchema,
    parent: attachmentParentSchema,
    entityRef: z
      .object({ type: z.enum(["observation", "connection"]), id: uuidSchema })
      .strict()
      .optional(),
    filename: z.string().min(1).max(255),
    mime: attachmentMimeSchema,
    bytes: z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
    state: attachmentServerStateSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type AttachmentServerDTO = z.infer<typeof attachmentServerSchema>;

export const attachmentUploadIntentRequestSchema = z
  .object({
    parent: attachmentParentSchema,
    filename: z.string().trim().min(1).max(255),
    mime: attachmentMimeSchema,
    bytes: z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
  })
  .strict();
export type AttachmentUploadIntentRequest = z.infer<
  typeof attachmentUploadIntentRequestSchema
>;

export const attachmentUploadTicketSchema = z
  .object({
    attachment: attachmentServerSchema,
    bucket: z.literal(ATTACHMENT_BUCKET),
    path: z.string().min(1).max(500),
    token: z.string().min(1),
    signedUrl: z.string().min(1),
    expiresAt: isoDateSchema,
  })
  .strict();
export type AttachmentUploadTicket = z.infer<typeof attachmentUploadTicketSchema>;

export const attachmentContentTicketSchema = z
  .object({
    attachment: attachmentServerSchema,
    bucket: z.literal(ATTACHMENT_BUCKET),
    url: z.string().min(1),
    expiresInSeconds: z.number().int().positive(),
  })
  .strict();
export type AttachmentContentTicket = z.infer<
  typeof attachmentContentTicketSchema
>;

export const attachmentCleanupItemSchema = z
  .object({
    id: uuidSchema,
    attachmentId: uuidSchema,
    storagePath: z.string().min(1).max(500),
    reason: z.enum(["removed", "expired_intent", "failed_upload"]),
    attempts: z.number().int().nonnegative(),
  })
  .strict();
export type AttachmentCleanupItem = z.infer<typeof attachmentCleanupItemSchema>;

export const attachmentCleanupListSchema = z
  .object({ items: z.array(attachmentCleanupItemSchema) })
  .strict();
