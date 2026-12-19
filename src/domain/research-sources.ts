/**
 * BE-04 additive source contracts.
 *
 * `sourceDtoSchema` in `@/domain/research` describes a source *as linked to a
 * research revision* (it carries link-level `visibility` and `citationKey`).
 * These backend contracts split the workspace source record from its links so
 * the API can create/list sources and attach them to an Observation or a
 * Connection (optionally pinned to one revision). Nothing existing is renamed or
 * changed; these are additive and documented in docs/BE-04-RESEARCH.md for the
 * FE-05/FE-06 source managers.
 */
import { z } from "zod";

import { entityRefSchema, isoDateSchema, uuidSchema } from "@/domain/contracts";
import { sourceTypeSchema, sourceVisibilitySchema } from "@/domain/research";

export const sourceRecordSchema = z
  .object({
    id: uuidSchema,
    title: z.string().min(1).max(300),
    url: z.string().url().nullable(),
    authors: z.array(z.string().max(160)).max(20),
    publisher: z.string().max(160).nullable(),
    publishedAt: isoDateSchema.nullable(),
    retrievedAt: isoDateSchema.nullable(),
    sourceType: sourceTypeSchema,
    snippet: z.string().max(2_000).nullable(),
  })
  .strict();

export type SourceRecord = z.infer<typeof sourceRecordSchema>;

export const createSourceInputSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    url: z
      .string()
      .trim()
      .max(2_048)
      .refine((value) => /^https?:\/\/[^\s]+$/i.test(value), "URL must use http or https")
      .nullable()
      .optional(),
    authors: z.array(z.string().trim().min(1).max(160)).max(20).optional(),
    publisher: z.string().trim().max(160).nullable().optional(),
    publishedAt: isoDateSchema.nullable().optional(),
    retrievedAt: isoDateSchema.nullable().optional(),
    sourceType: sourceTypeSchema.optional(),
    snippet: z.string().max(2_000).nullable().optional(),
  })
  .strict();

export type CreateSourceInput = z.infer<typeof createSourceInputSchema>;

export const linkSourceInputSchema = z
  .object({
    sourceId: uuidSchema,
    revisionId: uuidSchema.nullable().optional(),
    visibility: sourceVisibilitySchema.optional(),
    citationKey: z.string().trim().min(1).max(80),
    role: z.string().trim().min(1).max(32).nullable().optional(),
  })
  .strict();

export type LinkSourceInput = z.infer<typeof linkSourceInputSchema>;

export const sourceLinkSchema = z
  .object({
    id: uuidSchema,
    entityRef: entityRefSchema,
    revisionId: uuidSchema.nullable(),
    visibility: sourceVisibilitySchema,
    citationKey: z.string().min(1).max(80),
    role: z.string().max(32).nullable(),
    source: sourceRecordSchema,
  })
  .strict();

export type SourceLink = z.infer<typeof sourceLinkSchema>;

export const sourceUnlinkResultSchema = z
  .object({ id: uuidSchema, deleted: z.literal(true) })
  .strict();
