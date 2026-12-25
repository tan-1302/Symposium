import { z } from "zod";

import {
  datasetRevisionSchema,
  entityRefSchema,
  isoDateSchema,
  uuidSchema,
  versionSchema,
  type UUID,
} from "@/domain/contracts";

export const taskStatusSchema = z.enum(["todo", "in_progress", "done"]);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const taskPrioritySchema = z.enum(["low", "normal", "high"]);
export type TaskPriority = z.infer<typeof taskPrioritySchema>;

export const checklistEntitiesSchema = z.array(entityRefSchema).max(24);

export const checklistItemSchema = z
  .object({
    id: uuidSchema,
    checklistId: uuidSchema,
    title: z.string().min(1).max(160),
    description: z.string().max(10_000),
    status: taskStatusSchema,
    priority: taskPrioritySchema,
    dueAt: isoDateSchema.nullable(),
    sortOrder: z.number().int().nonnegative(),
    completedAt: isoDateSchema.nullable(),
    archivedAt: isoDateSchema.nullable(),
    version: versionSchema,
    entities: checklistEntitiesSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type ChecklistItem = z.infer<typeof checklistItemSchema>;

export const checklistSummarySchema = z
  .object({
    id: uuidSchema,
    title: z.string().min(1).max(160),
    description: z.string().max(10_000),
    status: z.enum(["active", "archived"]),
    version: versionSchema,
    itemCount: z.number().int().nonnegative(),
    doneCount: z.number().int().nonnegative(),
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type ChecklistSummary = z.infer<typeof checklistSummarySchema>;

export const checklistSchema = z
  .object({
    id: uuidSchema,
    title: z.string().min(1).max(160),
    description: z.string().max(10_000),
    status: z.enum(["active", "archived"]),
    version: versionSchema,
    items: z.array(checklistItemSchema),
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type Checklist = z.infer<typeof checklistSchema>;

export const checklistListSchema = z
  .object({
    items: z.array(checklistSummarySchema),
    total: z.number().int().nonnegative(),
    revision: datasetRevisionSchema.optional(),
  })
  .strict();
export type ChecklistList = z.infer<typeof checklistListSchema>;

/**
 * Additive entity-scoped backlink DTO. Only active (non-archived) checklist
 * items are surfaced, matching `getChecklist` visibility.
 */
export interface ChecklistItemBacklink {
  readonly checklistId: UUID;
  readonly checklistTitle: string;
  readonly checklistStatus: "active" | "archived";
  readonly checklistVersion: number;
  readonly item: ChecklistItem;
}

export const createChecklistInputSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(10_000).optional(),
  })
  .strict();
export type CreateChecklistInput = z.infer<typeof createChecklistInputSchema>;

export const updateChecklistInputSchema = z
  .object({
    expectedVersion: versionSchema,
    title: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(10_000).optional(),
    status: z.enum(["active", "archived"]).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.description !== undefined ||
      value.status !== undefined,
    { message: "At least one checklist field is required" },
  );
export type UpdateChecklistInput = z.infer<typeof updateChecklistInputSchema>;

export const createChecklistItemInputSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(10_000).optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    dueAt: isoDateSchema.nullable().optional(),
    entities: checklistEntitiesSchema.optional(),
  })
  .strict();
export type CreateChecklistItemInput = z.infer<
  typeof createChecklistItemInputSchema
>;

export const updateChecklistItemInputSchema = z
  .object({
    expectedVersion: versionSchema,
    title: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(10_000).optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    dueAt: isoDateSchema.nullable().optional(),
    entities: checklistEntitiesSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.description !== undefined ||
      value.status !== undefined ||
      value.priority !== undefined ||
      value.dueAt !== undefined ||
      value.entities !== undefined,
    { message: "At least one task field is required" },
  );
export type UpdateChecklistItemInput = z.infer<
  typeof updateChecklistItemInputSchema
>;

export const reorderChecklistItemsInputSchema = z
  .object({
    expectedVersion: versionSchema,
    itemIds: z.array(uuidSchema).min(1).max(200),
  })
  .strict();
export type ReorderChecklistItemsInput = z.infer<
  typeof reorderChecklistItemsInputSchema
>;

export const checklistListQuerySchema = z
  .object({
    status: z.enum(["active", "archived", "all"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().nonnegative().optional(),
  })
  .strict();

export const checklistItemBacklinkSchema = z
  .object({
    id: uuidSchema,
    checklistId: uuidSchema,
    checklistTitle: z.string().min(1).max(160),
    checklistDescription: z.string().max(10_000),
    checklistStatus: z.enum(["active", "archived"]),
    checklistVersion: versionSchema,
    itemId: uuidSchema,
    itemTitle: z.string().min(1).max(160),
    itemDescription: z.string().max(10_000),
    itemStatus: taskStatusSchema,
    itemPriority: taskPrioritySchema,
    dueAt: isoDateSchema.nullable(),
    sortOrder: z.number().int().nonnegative(),
    completedAt: isoDateSchema.nullable(),
    archivedAt: isoDateSchema.nullable(),
    itemVersion: versionSchema,
    entities: checklistEntitiesSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type ChecklistItemBacklinkRecord = z.infer<typeof checklistItemBacklinkSchema>;

export const checklistItemBacklinkListSchema = z
  .object({
    items: z.array(checklistItemBacklinkSchema),
    total: z.number().int().nonnegative(),
    revision: datasetRevisionSchema.optional(),
  })
  .strict();
export type ChecklistItemBacklinkList = z.infer<typeof checklistItemBacklinkListSchema>;

export const checklistItemBacklinkQuerySchema = z
  .object({
    entityType: z.enum(["observation", "connection"]),
    entityId: uuidSchema,
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().nonnegative().optional(),
  })
  .strict();
export type ChecklistItemBacklinkQuery = z.infer<typeof checklistItemBacklinkQuerySchema>;
