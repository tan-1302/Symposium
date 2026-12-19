import { z } from "zod";

import {
  LIMITS,
  entityRefSchema,
  isoDateSchema,
  uuidSchema,
} from "@/domain/contracts";
import { sourceTypeSchema, sourceVisibilitySchema } from "@/domain/research";

export function isSafeHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^\s*(?:javascript|data|vbscript|file|blob):/i.test(trimmed)) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export const manualSourceUrlSchema = z
  .string()
  .trim()
  .min(1, "Enter a source URL")
  .max(LIMITS.linkHref, `URLs must be at most ${LIMITS.linkHref} characters`)
  .refine(isSafeHttpUrl, "Enter a safe http or https URL");

const sourceAuthorsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(160, "Author names must be at most 160 characters"),
  )
  .max(20);

export const manualSourceInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Enter a source title")
      .max(300, "Titles must be at most 300 characters"),
    url: manualSourceUrlSchema,
    authors: sourceAuthorsSchema,
    publisher: z.string().trim().max(160).nullable(),
    publishedAt: isoDateSchema.nullable(),
    retrievedAt: isoDateSchema.nullable(),
    sourceType: z.enum(["manual", "web"]),
    snippet: z.string().trim().max(2_000).nullable(),
    citationKey: z.string().trim().max(80).nullable(),
  })
  .strict();

export type ManualSourceInput = z.infer<typeof manualSourceInputSchema>;

export const manualSourceDtoSchema = z
  .object({
    linkKey: z.string().min(1).max(400),
    id: uuidSchema,
    entityRef: entityRefSchema,
    title: z.string().min(1).max(300),
    url: manualSourceUrlSchema,
    authors: sourceAuthorsSchema,
    publisher: z.string().max(160).nullable(),
    publishedAt: isoDateSchema.nullable(),
    retrievedAt: isoDateSchema.nullable(),
    sourceType: sourceTypeSchema,
    snippet: z.string().max(2_000).nullable(),
    citationKey: z.string().max(80).nullable(),
    visibility: sourceVisibilitySchema,
    revisionId: uuidSchema.nullable(),
    manual: z.literal(true),
  })
  .strict();

export type ManualSourceDTO = z.infer<typeof manualSourceDtoSchema>;
