/**
 * Canonical graph contracts (C03) plus the renderer-neutral projection.
 *
 * Domain entities are UUID-keyed, workspace-scoped and versioned. React Flow
 * never appears here; the Playground adapter converts `GraphSnapshot` into
 * renderable elements.
 */
import { z } from "zod";

import {
  LIMITS,
  dimensionSchema,
  entityStatusSchema,
  humanizeToken,
  isoDateSchema,
  safeSummarySchema,
  tagSchema,
  tagsSchema,
  titleSchema,
  uuidSchema,
  versionSchema,
  type EntityStatus,
} from "@/domain/contracts";
import { richDocSchema } from "@/domain/content";

/* ---------------------------------------------------------------------------
   Vocabulary (C03 mapping keeps the DB vocabulary separate)
   ------------------------------------------------------------------------- */

export const graphViewKeys = ["canvas", "focus", "cluster", "sphere"] as const;
export type GraphViewKey = (typeof graphViewKeys)[number];

export const observationKinds = ["observation", "self-observation"] as const;
export type ObservationKind = (typeof observationKinds)[number];

export const relationshipKinds = ["connection", "self-string"] as const;
export type RelationshipKind = (typeof relationshipKinds)[number];

export const observationOrigins = [
  "manual",
  "ai_generated",
  "self_observation",
] as const;
export type ObservationOrigin = (typeof observationOrigins)[number];

export const linkTones = ["muted", "normal", "strong"] as const;
export const linkDashStyles = ["solid", "dashed"] as const;

export const linkStyleSchema = z
  .object({
    tone: z.enum(linkTones),
    weight: z.number().int().min(1).max(4),
    dash: z.enum(linkDashStyles),
  })
  .strict();

export type LinkStyle = z.infer<typeof linkStyleSchema>;

/** Personal rationale for a Self-String (C03). */
export const rationaleSchema = z
  .string()
  .refine((value) => value.trim().length > 0, "Rationale is required")
  .refine(
    (value) => value.length <= LIMITS.description,
    `Rationale must be at most ${LIMITS.description} characters`,
  );

export const defaultLinkStyle: LinkStyle = {
  tone: "normal",
  weight: 1,
  dash: "dashed",
};

/* ---------------------------------------------------------------------------
   Entities
   ------------------------------------------------------------------------- */

const versionedSchema = z
  .object({
    id: uuidSchema,
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

const observationBaseSchema = versionedSchema.extend({
  title: titleSchema,
  safeSummary: safeSummarySchema,
  dimension: dimensionSchema,
  tags: tagsSchema,
  status: entityStatusSchema,
  activeRevisionId: uuidSchema.nullable(),
});

export const observationSchema = z.union([
  observationBaseSchema
    .extend({
      kind: z.literal("observation"),
      origin: z.enum(["manual", "ai_generated"]),
    })
    .strict(),
  observationBaseSchema
    .extend({
      kind: z.literal("self-observation"),
      origin: z.literal("self_observation"),
      rawContext: richDocSchema.nullable(),
    })
    .strict(),
]);

export type Observation = z.infer<typeof observationSchema>;
export type SelfObservation = Extract<
  Observation,
  { kind: "self-observation" }
>;
export type FormalObservation = Extract<
  Observation,
  { kind: "observation" }
>;

const relationshipBaseSchema = versionedSchema.extend({
  safeSummary: safeSummarySchema,
  memberIds: z.array(uuidSchema).min(2).max(LIMITS.members),
  status: entityStatusSchema,
  activeRevisionId: uuidSchema.nullable(),
});

function distinctMembers(memberIds: readonly string[]): boolean {
  return new Set(memberIds).size === memberIds.length;
}

export const connectionSchema = z.union([
  relationshipBaseSchema
    .extend({
      kind: z.literal("connection"),
      title: titleSchema,
    })
    .strict()
    .superRefine((value, ctx) => {
      if (!distinctMembers(value.memberIds)) {
        ctx.addIssue({
          code: "custom",
          message: "Relationship members must be distinct.",
          path: ["memberIds"],
        });
      }
    }),
  relationshipBaseSchema
    .extend({
      kind: z.literal("self-string"),
      title: titleSchema.nullable(),
      rationale: rationaleSchema,
      style: linkStyleSchema,
    })
    .strict()
    .superRefine((value, ctx) => {
      if (value.memberIds.length !== 2) {
        ctx.addIssue({
          code: "custom",
          message: "A Self-String must connect exactly two nodes.",
          path: ["memberIds"],
        });
      }
      if (!distinctMembers(value.memberIds)) {
        ctx.addIssue({
          code: "custom",
          message: "Self-String endpoints must be distinct.",
          path: ["memberIds"],
        });
      }
    }),
]);

export type Connection = z.infer<typeof connectionSchema>;
export type SelfString = Extract<Connection, { kind: "self-string" }>;
export type StructuredConnection = Extract<
  Connection,
  { kind: "connection" }
>;

export type GraphEntity = Observation | Connection;

/* ---------------------------------------------------------------------------
   Create inputs (client cannot set origin/version/status/activeRevision)
   ------------------------------------------------------------------------- */

const createObservationBaseSchema = z.object({
  title: titleSchema.optional(),
  safeSummary: safeSummarySchema.optional(),
  dimension: dimensionSchema.optional(),
  tags: tagsSchema.optional(),
});

export const createObservationInputSchema = z.union([
  createObservationBaseSchema
    .extend({
      kind: z.literal("observation"),
      title: titleSchema,
    })
    .strict(),
  createObservationBaseSchema
    .extend({
      kind: z.literal("self-observation"),
      rawContext: richDocSchema.nullable().optional(),
    })
    .strict()
    .refine(
      (value) => Boolean(value.title || value.rawContext),
      "A Self-Observation requires a title or raw context.",
    ),
]);

export type CreateObservationInput = z.infer<
  typeof createObservationInputSchema
>;

const createConnectionBaseSchema = z.object({
  title: titleSchema.optional(),
  safeSummary: safeSummarySchema.optional(),
  memberIds: z.array(uuidSchema).min(2).max(LIMITS.members),
});

export const createConnectionInputSchema = z.union([
  createConnectionBaseSchema
    .extend({
      kind: z.literal("connection"),
    })
    .strict()
    .refine(
      (value) => new Set(value.memberIds).size === value.memberIds.length,
      {
        message: "Relationship members must be distinct.",
        path: ["memberIds"],
      },
    ),
  createConnectionBaseSchema
    .extend({
      kind: z.literal("self-string"),
      rationale: rationaleSchema,
      style: linkStyleSchema.optional(),
    })
    .strict()
    .refine((value) => value.memberIds.length === 2, {
      message: "A Self-String must connect exactly two nodes.",
      path: ["memberIds"],
    })
    .refine(
      (value) => new Set(value.memberIds).size === value.memberIds.length,
      {
        message: "Self-String endpoints must be distinct.",
        path: ["memberIds"],
      },
    ),
]);

export type CreateConnectionInput = z.infer<
  typeof createConnectionInputSchema
>;

/* ---------------------------------------------------------------------------
   Edit, archive and search contracts (FE-03B, C05 semantics)
   ------------------------------------------------------------------------- */

/**
 * Editable Observation fields only; server-owned `status`, `origin`, `version`
 * and `activeRevisionId` are never accepted from a patch. `expectedVersion` is
 * the loaded entity version and drives optimistic concurrency.
 */
export const updateObservationInputSchema = z
  .object({
    expectedVersion: versionSchema,
    title: titleSchema.optional(),
    safeSummary: safeSummarySchema.optional(),
    dimension: dimensionSchema.optional(),
    tags: tagsSchema.optional(),
    rawContext: richDocSchema.nullable().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.safeSummary !== undefined ||
      value.dimension !== undefined ||
      value.tags !== undefined ||
      value.rawContext !== undefined,
    { message: "At least one editable field is required." },
  );

export type UpdateObservationInput = z.infer<
  typeof updateObservationInputSchema
>;

/**
 * Editable relationship fields. Membership replacement is atomic with the
 * parent version; ordered members are preserved. `title: null` is valid only
 * for a Self-String.
 */
export const updateConnectionInputSchema = z
  .object({
    expectedVersion: versionSchema,
    title: titleSchema.nullable().optional(),
    safeSummary: safeSummarySchema.optional(),
    rationale: rationaleSchema.optional(),
    style: linkStyleSchema.optional(),
    memberIds: z.array(uuidSchema).min(2).max(LIMITS.members).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.safeSummary !== undefined ||
      value.rationale !== undefined ||
      value.style !== undefined ||
      value.memberIds !== undefined,
    { message: "At least one editable field is required." },
  );

export type UpdateConnectionInput = z.infer<
  typeof updateConnectionInputSchema
>;

export const archiveEntityTypeSchema = z.enum(["observation", "connection"]);
export type ArchiveEntityType = z.infer<typeof archiveEntityTypeSchema>;

export const archiveRelationshipSummarySchema = z
  .object({
    id: uuidSchema,
    kind: z.enum(relationshipKinds),
    title: titleSchema.nullable(),
    memberIds: z.array(uuidSchema).min(2).max(LIMITS.members),
  })
  .strict();

export type ArchiveRelationshipSummary = z.infer<
  typeof archiveRelationshipSummarySchema
>;

/**
 * Archive preview (C05 `previewDelete`). Counts describe what is affected and
 * what is retained: archival never permanently deletes knowledge, research,
 * revisions, sources or historical membership.
 */
export const archivePreviewSchema = z
  .object({
    entityType: archiveEntityTypeSchema,
    entityId: uuidSchema,
    version: versionSchema,
    affectedRelationships: z
      .array(archiveRelationshipSummarySchema)
      .max(200),
    counts: z
      .object({
        affectedRelationships: z.number().int().nonnegative(),
        preservedResearchEntries: z.number().int().nonnegative(),
        preservedRevisions: z.number().int().nonnegative(),
        preservedSourceLinks: z.number().int().nonnegative(),
        preservedLayoutPositions: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

export type ArchivePreview = z.infer<typeof archivePreviewSchema>;

export const archiveResultSchema = z
  .object({
    entityType: archiveEntityTypeSchema,
    entityId: uuidSchema,
    version: versionSchema,
    archivedRelationshipIds: z.array(uuidSchema).max(200),
  })
  .strict();

export type ArchiveResult = z.infer<typeof archiveResultSchema>;

/**
 * Permanent observation deletion preview/result (demo adapters only; the
 * accepted HTTP backend exposes archive only). Counts describe exactly what
 * is removed when an Observation or Self-Observation is permanently deleted.
 */
export const observationDeleteCountsSchema = z
  .object({
    affectedRelationships: z.number().int().nonnegative(),
    deletedResearchEntries: z.number().int().nonnegative(),
    deletedRevisions: z.number().int().nonnegative(),
    removedSourceLinks: z.number().int().nonnegative(),
    removedAttachments: z.number().int().nonnegative(),
    removedNoteLinks: z.number().int().nonnegative(),
    removedChecklistLinks: z.number().int().nonnegative(),
    removedCollectionLinks: z.number().int().nonnegative(),
    removedClusterMemberships: z.number().int().nonnegative(),
    removedLayoutPositions: z.number().int().nonnegative(),
    removedSuggestions: z.number().int().nonnegative(),
    activeGenerationJobs: z.number().int().nonnegative(),
  })
  .strict();
export type ObservationDeleteCounts = z.infer<
  typeof observationDeleteCountsSchema
>;

export const observationDeletePreviewSchema = z
  .object({
    entityType: z.literal("observation"),
    entityId: uuidSchema,
    kind: z.enum(observationKinds),
    title: titleSchema.nullable(),
    version: versionSchema,
    affectedRelationships: z
      .array(archiveRelationshipSummarySchema)
      .max(200),
    counts: observationDeleteCountsSchema,
  })
  .strict();
export type ObservationDeletePreview = z.infer<
  typeof observationDeletePreviewSchema
>;

export const observationDeleteResultSchema = z
  .object({
    entityType: z.literal("observation"),
    entityId: uuidSchema,
    deletedRelationshipIds: z.array(uuidSchema).max(200),
  })
  .strict();
export type ObservationDeleteResult = z.infer<
  typeof observationDeleteResultSchema
>;

export const searchMatchFields = [
  "title",
  "safeSummary",
  "dimension",
  "tag",
  "kind",
] as const;
export type SearchMatchField = (typeof searchMatchFields)[number];

export const knowledgeEntityKinds = [
  ...observationKinds,
  ...relationshipKinds,
] as const;
export type KnowledgeEntityKind = (typeof knowledgeEntityKinds)[number];

export const knowledgeSearchQuerySchema = z
  .object({
    /** Local lexical search text; never stored in a URL or the database. */
    text: z
      .string()
      .trim()
      .min(2, "Enter at least two characters")
      .max(120, "Search text must be at most 120 characters"),
  })
  .strict();

export type KnowledgeSearchQuery = z.infer<typeof knowledgeSearchQuerySchema>;

/**
 * Safe search result: titles, safe summaries, dimensions, tags and kind only.
 * Raw personal context, revisions and Stage 2 content are never searchable.
 */
export const knowledgeSearchResultSchema = z
  .object({
    type: z.enum(["node", "relationship"]),
    id: uuidSchema,
    kind: z.enum(knowledgeEntityKinds),
    title: titleSchema,
    safeSummary: safeSummarySchema,
    dimension: dimensionSchema,
    tags: tagsSchema,
    matchedFields: z.array(z.enum(searchMatchFields)).min(1),
  })
  .strict();

export type KnowledgeSearchResult = z.infer<
  typeof knowledgeSearchResultSchema
>;

export const KNOWLEDGE_SEARCH_LIMIT = 20;

/* ---------------------------------------------------------------------------
   FE-07 graph filters (D06 search/filter scope)
   ------------------------------------------------------------------------- */

/**
 * Safe graph filters. All filters are additive/optional; an absent or empty
 * field does not restrict the projection. Tags and dimensions match any
 * selected value (case-insensitive). Cluster membership uses any membership,
 * not only the primary visual cluster.
 */
export const graphFilterSchema = z
  .object({
    kinds: z.array(z.enum(observationKinds)).max(2).optional(),
    origins: z.array(z.enum(observationOrigins)).max(3).optional(),
    dimensions: z
      .array(z.string().trim().min(1).max(LIMITS.dimension))
      .max(20)
      .optional(),
    tags: z.array(tagSchema).max(LIMITS.tags).optional(),
    statuses: z.array(entityStatusSchema).max(3).optional(),
    relationshipKinds: z.array(z.enum(relationshipKinds)).max(2).optional(),
    clusterIds: z.array(uuidSchema).max(50).optional(),
  })
  .strict();

export type GraphFilters = z.infer<typeof graphFilterSchema>;

export const emptyGraphFilters: GraphFilters = {};

export function graphFilterIsActive(filters: GraphFilters): boolean {
  return Object.values(filters).some(
    (value) => Array.isArray(value) && value.length > 0,
  );
}

export function activeGraphFilterCount(filters: GraphFilters): number {
  return Object.values(filters).reduce(
    (count, value) => count + (Array.isArray(value) ? value.length : 0),
    0,
  );
}

/* ---------------------------------------------------------------------------
   Layout, graph DTOs and safe snapshot
   ------------------------------------------------------------------------- */

const COORDINATE_LIMIT = 1_000_000;

export const graphPositionSchema = z
  .object({
    x: z
      .number()
      .finite()
      .min(-COORDINATE_LIMIT)
      .max(COORDINATE_LIMIT),
    y: z
      .number()
      .finite()
      .min(-COORDINATE_LIMIT)
      .max(COORDINATE_LIMIT),
    pinned: z.boolean().optional(),
  })
  .strict();

export type GraphPosition = z.infer<typeof graphPositionSchema>;

export const graphViewportSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    zoom: z.number().finite().positive().max(8),
  })
  .strict();

export type GraphViewport = z.infer<typeof graphViewportSchema>;

export const graphLayoutSchema = z
  .object({
    id: uuidSchema,
    viewKey: z.enum(graphViewKeys),
    positions: z.record(uuidSchema, graphPositionSchema),
    viewport: graphViewportSchema,
    version: versionSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

export type GraphLayout = z.infer<typeof graphLayoutSchema>;

export const layoutPatchInputSchema = z
  .object({
    expectedVersion: versionSchema,
    positions: z
      .array(
        z
          .object({
            observationId: uuidSchema,
            x: graphPositionSchema.shape.x,
            y: graphPositionSchema.shape.y,
            pinned: z.boolean().optional(),
          })
          .strict(),
      )
      .max(1_000),
    viewport: graphViewportSchema.optional(),
  })
  .strict();

export type LayoutPatchInput = z.infer<typeof layoutPatchInputSchema>;

export const jobStates = [
  "queued",
  "retrieving",
  "generating",
  "validating",
  "publishing",
  "retry_wait",
  "succeeded",
  "failed",
  "cancelled",
] as const;
export type JobState = (typeof jobStates)[number];

export const graphNodeDtoSchema = z
  .object({
    id: uuidSchema,
    kind: z.enum(observationKinds),
    origin: z.enum(observationOrigins),
    title: titleSchema,
    safeSummary: safeSummarySchema,
    dimension: dimensionSchema,
    tags: tagsSchema,
    linkCount: z.number().int().nonnegative(),
    status: entityStatusSchema,
    generationState: z.enum(jobStates).optional(),
  })
  .strict();

export type GraphNodeDTO = z.infer<typeof graphNodeDtoSchema>;

export const graphLinkDtoSchema = z
  .object({
    id: uuidSchema,
    kind: z.enum(relationshipKinds),
    title: titleSchema.nullable(),
    safeSummary: safeSummarySchema,
    memberIds: z.array(uuidSchema).min(2).max(LIMITS.members),
    style: linkStyleSchema.optional(),
    status: entityStatusSchema,
  })
  .strict();

export type GraphLinkDTO = z.infer<typeof graphLinkDtoSchema>;

export const graphCountsSchema = z
  .object({
    nodes: z.number().int().nonnegative(),
    relationships: z.number().int().nonnegative(),
  })
  .strict();

export type GraphCounts = z.infer<typeof graphCountsSchema>;

/**
 * Bounded graph pagination contract (FE-07-R1).
 *
 * Ordering is the approved stable `(updatedAt desc, id desc)` cursor key used
 * by the PostgreSQL snapshot projection. `counts` on the snapshot are the
 * authorized workspace totals; `page.loaded` records how many entities this
 * response materialized. `page` is optional so existing adapter snapshots
 * that only return complete first pages remain schema compatible.
 */
export const GRAPH_PAGE_DEFAULT_LIMIT = LIMITS.pageSizeDefault;
export const GRAPH_PAGE_MAX_LIMIT = LIMITS.pageSizeMax;

export const graphQuerySchema = z
  .object({
    viewKey: z.enum(graphViewKeys).optional(),
    focusId: uuidSchema.nullable().optional(),
    cursor: z.string().max(LIMITS.cursor).nullable().optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(GRAPH_PAGE_MAX_LIMIT)
      .optional(),
  })
  .strict();

export const graphPageInfoSchema = z
  .object({
    limit: z.number().int().min(1).max(GRAPH_PAGE_MAX_LIMIT),
    loaded: graphCountsSchema,
    total: graphCountsSchema,
    hasMore: z.boolean(),
    partial: z.boolean(),
    scope: z.enum(["workspace", "sphere"]),
    consistency: z.literal("read-committed-keyset"),
  })
  .strict();

export type GraphPageInfo = z.infer<typeof graphPageInfoSchema>;

export const graphSnapshotSchema = z
  .object({
    nodes: z.array(graphNodeDtoSchema),
    relationships: z.array(graphLinkDtoSchema),
    layout: graphLayoutSchema,
    counts: graphCountsSchema,
    nextCursor: z.string().nullable(),
    page: graphPageInfoSchema.optional(),
  })
  .strict();

export type GraphSnapshot = z.infer<typeof graphSnapshotSchema>;

/* ---------------------------------------------------------------------------
   Renderer-neutral projection
   ------------------------------------------------------------------------- */

export interface GraphNode {
  readonly id: string;
  readonly entityKind: ObservationKind;
  readonly title: string;
  readonly dimensionLabel: string | null;
  readonly origin: ObservationOrigin;
  readonly summary: string;
  readonly relationshipCount: number;
  readonly status: EntityStatus;
  readonly position: GraphPosition;
  /** Primary cluster label in Cluster view; presentation only. */
  readonly primaryClusterLabel?: string | null;
  /** Number of cluster memberships across all manual clusters. */
  readonly clusterCount?: number;
}

export interface GraphEdge {
  readonly id: string;
  readonly relationshipId: string;
  readonly relationshipKind: RelationshipKind;
  readonly source: string;
  readonly target: string;
  readonly label: string;
  /** Demo/presentation alias such as CN-01; never used as a key. */
  readonly displayAlias: string | null;
  readonly curved: boolean;
  readonly style: LinkStyle | null;
}

export interface GraphProjection {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
}

/* ---------------------------------------------------------------------------
   Selection
   ------------------------------------------------------------------------- */

export type GraphSelection =
  | {
      readonly type: "node";
      readonly entityId: string;
      readonly entityKind: ObservationKind;
    }
  | {
      readonly type: "edge";
      readonly relationshipId: string;
      readonly relationshipKind: RelationshipKind;
    };

/* ---------------------------------------------------------------------------
   Labels and guards
   ------------------------------------------------------------------------- */

export function getDimensionLabel(dimension: string | null): string | null {
  return dimension === null ? null : humanizeToken(dimension);
}

export function getObservationKindLabel(kind: ObservationKind): string {
  return kind === "observation" ? "Observation" : "Self-Observation";
}

export function getRelationshipKindLabel(kind: RelationshipKind): string {
  return kind === "connection" ? "Connection" : "Self-String";
}

export function getOriginLabel(origin: ObservationOrigin): string {
  switch (origin) {
    case "manual":
      return "Manual";
    case "ai_generated":
      return "AI generated";
    case "self_observation":
      return "Self-observation";
  }
}

export function getStatusLabel(status: EntityStatus): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "ready":
      return "Ready";
    case "archived":
      return "Archived";
  }
}

export function relationshipFallbackLabel(kind: RelationshipKind): string {
  return kind === "connection" ? "Untitled connection" : "Untitled self-string";
}
