import { z } from "zod";

import {
  datasetRevisionSchema,
  entityRefSchema,
  isoDateSchema,
  uuidSchema,
  versionSchema,
} from "@/domain/contracts";

export const collectionEntitiesSchema = z.array(entityRefSchema).max(200);

export const collectionMemberSchema = z
  .object({
    entityRef: entityRefSchema,
    ordinal: z.number().int().nonnegative(),
    kind: z.string().min(1).max(64),
    title: z.string().nullable(),
    safeSummary: z.string().nullable(),
    archived: z.boolean(),
  })
  .strict();
export type CollectionMember = z.infer<typeof collectionMemberSchema>;

export const collectionSchema = z
  .object({
    id: uuidSchema,
    name: z.string().min(1).max(160),
    description: z.string().max(10_000),
    status: z.enum(["active", "archived"]),
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
    members: z.array(collectionMemberSchema),
  })
  .strict();
export type Collection = z.infer<typeof collectionSchema>;

export const collectionSummarySchema = z
  .object({
    id: uuidSchema,
    name: z.string().min(1).max(160),
    description: z.string().max(10_000),
    status: z.enum(["active", "archived"]),
    version: versionSchema,
    memberCount: z.number().int().nonnegative(),
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type CollectionSummary = z.infer<typeof collectionSummarySchema>;

export const collectionListSchema = z
  .object({
    items: z.array(collectionSummarySchema),
    total: z.number().int().nonnegative(),
    revision: datasetRevisionSchema.optional(),
  })
  .strict();
export type CollectionList = z.infer<typeof collectionListSchema>;

export const createCollectionInputSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().max(10_000).optional(),
  })
  .strict();
export type CreateCollectionInput = z.infer<typeof createCollectionInputSchema>;

export const updateCollectionInputSchema = z
  .object({
    expectedVersion: versionSchema,
    name: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(10_000).optional(),
    status: z.enum(["active", "archived"]).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.description !== undefined ||
      value.status !== undefined,
    { message: "At least one collection field is required" },
  );
export type UpdateCollectionInput = z.infer<typeof updateCollectionInputSchema>;

export const setCollectionMembersInputSchema = z
  .object({
    expectedVersion: versionSchema,
    members: collectionEntitiesSchema,
  })
  .strict();
export type SetCollectionMembersInput = z.infer<
  typeof setCollectionMembersInputSchema
>;

export const collectionListQuerySchema = z
  .object({
    status: z.enum(["active", "archived", "all"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().nonnegative().optional(),
  })
  .strict();

export const activityEntityTypeSchema = z.enum([
  "note",
  "checklist",
  "checklist_item",
  "collection",
  "attachment",
  "observation",
  "connection",
]);

export const activityEventSchema = z
  .object({
    id: uuidSchema,
    actorId: uuidSchema,
    entityType: activityEntityTypeSchema,
    entityId: uuidSchema,
    event: z.string().min(1).max(64),
    metadata: z.record(z.string(), z.unknown()),
    createdAt: isoDateSchema,
  })
  .strict();
export type ActivityEvent = z.infer<typeof activityEventSchema>;

export const activityListSchema = z
  .object({
    items: z.array(activityEventSchema),
    total: z.number().int().nonnegative(),
  })
  .strict();
export type ActivityList = z.infer<typeof activityListSchema>;

export const activityListQuerySchema = z
  .object({
    entityType: activityEntityTypeSchema.optional(),
    entityId: uuidSchema.optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
    offset: z.coerce.number().int().nonnegative().optional(),
  })
  .strict();
