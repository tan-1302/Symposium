import { z } from "zod";

import { richDocSchema } from "@/domain/content";
import {
  datasetRevisionSchema,
  entityRefSchema,
  isoDateSchema,
  tagsSchema,
  uuidSchema,
  versionSchema,
} from "@/domain/contracts";

/** Note entity associations (typed observation / connection references). */
export const noteEntitiesSchema = z.array(entityRefSchema).max(24);
export type NoteEntities = z.infer<typeof noteEntitiesSchema>;

export const noteStatusSchema = z.enum(["active", "archived"]);
export type NoteStatus = z.infer<typeof noteStatusSchema>;

export const noteSchema = z
  .object({
    id: uuidSchema,
    title: z.string().min(1).max(160),
    content: richDocSchema,
    tags: tagsSchema,
    status: noteStatusSchema,
    version: versionSchema,
    entities: noteEntitiesSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type Note = z.infer<typeof noteSchema>;

export const noteSummarySchema = noteSchema
  .omit({ content: true })
  .extend({ plainTextPreview: z.string().max(200) })
  .strict();
export type NoteSummary = z.infer<typeof noteSummarySchema>;

export const noteListSchema = z
  .object({
    items: z.array(noteSummarySchema),
    total: z.number().int().nonnegative(),
    revision: datasetRevisionSchema.optional(),
  })
  .strict();
export type NoteList = z.infer<typeof noteListSchema>;

export const createNoteInputSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    content: richDocSchema,
    tags: tagsSchema.optional(),
    entities: noteEntitiesSchema.optional(),
  })
  .strict();
export type CreateNoteInput = z.infer<typeof createNoteInputSchema>;

export const updateNoteInputSchema = z
  .object({
    expectedVersion: versionSchema,
    title: z.string().trim().min(1).max(160).optional(),
    content: richDocSchema.optional(),
    tags: tagsSchema.optional(),
    status: noteStatusSchema.optional(),
    entities: noteEntitiesSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.content !== undefined ||
      value.tags !== undefined ||
      value.status !== undefined ||
      value.entities !== undefined,
    { message: "At least one note field is required" },
  );
export type UpdateNoteInput = z.infer<typeof updateNoteInputSchema>;

export const noteListQuerySchema = z
  .object({
    q: z.string().trim().max(160).optional(),
    tag: z.string().trim().max(48).optional(),
    status: z.enum(["active", "archived", "all"]).optional(),
    entityType: z.enum(["observation", "connection"]).optional(),
    entityId: uuidSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().nonnegative().optional(),
  })
  .strict();
export type NoteListQuery = z.infer<typeof noteListQuerySchema>;

export const archiveNoteInputSchema = z
  .object({ expectedVersion: versionSchema })
  .strict();
export type ArchiveNoteInput = z.infer<typeof archiveNoteInputSchema>;

/**
 * Permanent deletion input. Only demo adapters currently implement permanent
 * deletion; the accepted HTTP backend exposes archive-only semantics.
 */
export const deleteNoteInputSchema = z
  .object({ expectedVersion: versionSchema })
  .strict();
export type DeleteNoteInput = z.infer<typeof deleteNoteInputSchema>;
