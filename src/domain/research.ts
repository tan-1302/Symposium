/**
 * C03/C04 research, source and reveal contracts.
 *
 * The locked projection is the security-critical shape: it must never contain
 * Stage 2 content or post-reveal sources.
 */
import { z } from "zod";

import {
  LIMITS,
  entityRefSchema,
  isoDateSchema,
  safeSummarySchema,
  titleSchema,
  uuidSchema,
  versionSchema,
} from "@/domain/contracts";
import { richBlocksSchema, richDocSchema } from "@/domain/content";
import {
  connectionSchema,
  graphNodeDtoSchema,
  observationSchema,
} from "@/domain/graph";

/* ---------------------------------------------------------------------------
   Sources
   ------------------------------------------------------------------------- */

export const sourceTypeSchema = z.enum(["web", "manual", "photo"]);
export const sourceVisibilitySchema = z.enum(["pre_reveal", "post_reveal"]);

export const sourceDtoSchema = z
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
    visibility: sourceVisibilitySchema,
    citationKey: z.string().max(80).nullable(),
  })
  .strict();

export type SourceDTO = z.infer<typeof sourceDtoSchema>;

/* ---------------------------------------------------------------------------
   Stage 1
   ------------------------------------------------------------------------- */

const sourceIdsSchema = z.array(uuidSchema).max(100);

export const stage1Schema = z
  .object({
    schemaVersion: z.literal(1),
    originators: z
      .array(
        z
          .object({
            name: z.string().min(1).max(200),
            context: richBlocksSchema,
            sourceIds: sourceIdsSchema,
          })
          .strict(),
      )
      .max(50),
    historicalPeriod: z.string().max(300).nullable(),
    originalContext: richBlocksSchema,
    significance: richBlocksSchema,
    bottleneck: richBlocksSchema,
    problemStatement: richBlocksSchema,
    investigationQuestions: z.array(richBlocksSchema).max(50),
    sourceIds: sourceIdsSchema,
  })
  .strict();

export type Stage1 = z.infer<typeof stage1Schema>;

/* ---------------------------------------------------------------------------
   Stage 2
   ------------------------------------------------------------------------- */

export const evidenceTypeSchema = z.enum([
  "fact",
  "interpretation",
  "hypothesis",
  "analogy",
]);
export const verificationSchema = z.enum([
  "supported",
  "partial",
  "uncertain",
]);

const claimSchema = z
  .object({
    text: richBlocksSchema,
    sourceIds: sourceIdsSchema,
    evidenceType: evidenceTypeSchema,
    verification: verificationSchema,
  })
  .strict();

export const relationshipDetailsSchema = z
  .object({
    sharedPrinciples: z.array(richBlocksSchema).max(50),
    similarities: z.array(richBlocksSchema).max(50),
    differences: z.array(richBlocksSchema).max(50),
    analogyLimits: z.array(richBlocksSchema).max(50),
    evidence: z
      .array(
        z
          .object({
            claim: richBlocksSchema,
            sourceIds: sourceIdsSchema,
            caveat: richBlocksSchema.nullable(),
          })
          .strict(),
      )
      .max(50),
  })
  .strict();

export type RelationshipDetails = z.infer<typeof relationshipDetailsSchema>;

export const stage2Schema = z
  .object({
    schemaVersion: z.literal(1),
    coreSolution: richBlocksSchema,
    mechanism: richBlocksSchema,
    timeline: z
      .array(
        z
          .object({
            period: z.string().min(1).max(200),
            event: richBlocksSchema,
            sourceIds: sourceIdsSchema,
          })
          .strict(),
      )
      .max(100),
    originalBreakthrough: richBlocksSchema.nullable(),
    intermediateWorkarounds: z.array(richBlocksSchema).max(50),
    modernDevelopments: z.array(richBlocksSchema).max(50),
    limitations: z.array(richBlocksSchema).max(50),
    crossDimensionalFraming: z.array(richBlocksSchema).max(50),
    claims: z.array(claimSchema).max(100),
    sourceIds: sourceIdsSchema,
    relationshipDetails: relationshipDetailsSchema.optional(),
  })
  .strict();

export type Stage2 = z.infer<typeof stage2Schema>;

/* ---------------------------------------------------------------------------
   Learning projection and reveal
   ------------------------------------------------------------------------- */

export const stage2ProjectionSchema = z.discriminatedUnion("state", [
  z
    .object({
      state: z.literal("not_generated"),
      revisionId: z.null(),
    })
    .strict(),
  z
    .object({
      state: z.literal("locked"),
      revisionId: uuidSchema,
    })
    .strict(),
  z
    .object({
      state: z.literal("revealed"),
      revisionId: uuidSchema,
      content: stage2Schema,
    })
    .strict(),
]);

export type Stage2Projection = z.infer<typeof stage2ProjectionSchema>;

export const learningSchema = z
  .object({
    revisionId: uuidSchema.nullable(),
    stage1: stage1Schema.nullable(),
    stage2: stage2ProjectionSchema,
    sources: z.array(sourceDtoSchema).max(200),
  })
  .strict();

export type Learning = z.infer<typeof learningSchema>;

export const revealStateSchema = z.enum([
  "not_generated",
  "locked",
  "revealed",
]);

export type RevealState = z.infer<typeof revealStateSchema>;

export function getRevealState(learning: Learning): RevealState {
  return learning.stage2.state;
}

/* ---------------------------------------------------------------------------
   Revision metadata and workspace detail DTOs
   ------------------------------------------------------------------------- */

export const revisionMemberSnapshotSchema = z
  .object({
    memberIds: z.array(uuidSchema).min(2).max(LIMITS.members),
    inputVersions: z.record(z.string(), versionSchema).optional(),
  })
  .strict();

export type RevisionMemberSnapshot = z.infer<
  typeof revisionMemberSnapshotSchema
>;

export const revisionSummarySchema = z
  .object({
    id: uuidSchema,
    revisionNo: z.number().int().positive(),
    schemaVersion: z.number().int().positive(),
    createdAt: isoDateSchema,
    stage1Available: z.boolean(),
    stage2State: z.enum(["none", "locked", "revealed"]),
    // FE-06 additive, safe revision metadata. Existing BE-04 responses omit
    // these optional fields; the mock provider populates them when available.
    provenance: z
      .record(z.string().max(64), z.string().max(300))
      .optional(),
    memberSnapshot: revisionMemberSnapshotSchema.nullable().optional(),
  })
  .strict();

export type RevisionSummary = z.infer<typeof revisionSummarySchema>;

export const observationDetailSchema = z
  .object({
    entity: observationSchema,
    learning: learningSchema,
  })
  .strict();

export type ObservationDetail = z.infer<typeof observationDetailSchema>;

export const connectionDetailSchema = z
  .object({
    entity: connectionSchema,
    learning: learningSchema,
    members: z.array(graphNodeDtoSchema).max(LIMITS.members),
  })
  .strict();

export type ConnectionDetail = z.infer<typeof connectionDetailSchema>;

/* ---------------------------------------------------------------------------
   Personal research entries
   ------------------------------------------------------------------------- */

export const researchEntryTypeSchema = z.enum([
  "hypothesis",
  "raw_thought",
  "investigation",
]);

export const researchEntrySchema = z
  .object({
    id: uuidSchema,
    entityRef: entityRefSchema,
    type: researchEntryTypeSchema,
    content: richDocSchema,
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
    title: titleSchema.optional(),
    safeSummary: safeSummarySchema.optional(),
  })
  .strict();

export type ResearchEntry = z.infer<typeof researchEntrySchema>;

export const createResearchEntryInputSchema = z
  .object({
    entityRef: entityRefSchema,
    type: researchEntryTypeSchema,
    content: richDocSchema,
    title: titleSchema.optional(),
  })
  .strict();

export type CreateResearchEntryInput = z.infer<
  typeof createResearchEntryInputSchema
>;

export const updateResearchEntryInputSchema = z
  .object({
    expectedVersion: versionSchema,
    content: richDocSchema,
    title: titleSchema.optional(),
  })
  .strict();

export type UpdateResearchEntryInput = z.infer<
  typeof updateResearchEntryInputSchema
>;

export const researchEntryUnavailableSchema = z
  .object({
    id: uuidSchema,
    entityRef: entityRefSchema,
    type: researchEntryTypeSchema.nullable(),
    version: versionSchema.nullable(),
    reason: z.enum(["unsupported_document", "invalid_record"]),
    message: z.string().min(1).max(300),
  })
  .strict();

export type ResearchEntryUnavailable = z.infer<
  typeof researchEntryUnavailableSchema
>;

export const researchEntryListSchema = z
  .object({
    entries: z.array(researchEntrySchema).max(500),
    unavailable: z.array(researchEntryUnavailableSchema).max(500),
  })
  .strict();

export type ResearchEntryList = z.infer<typeof researchEntryListSchema>;

/**
 * Additive creation-recovery contract: resolves a persisted creation
 * idempotency key without rotating it. `unused` means creation never committed
 * and the same key may still be used. `created` returns the original committed
 * entry. `missing`/`unavailable` prove the key was consumed, so callers must
 * never create a replacement under the same key or silently resurrect content.
 */
export const researchCreationResolutionSchema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("unused"),
    })
    .strict(),
  z
    .object({
      status: z.literal("created"),
      entry: researchEntrySchema,
    })
    .strict(),
  z
    .object({
      status: z.literal("missing"),
      entryId: uuidSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal("unavailable"),
      entryId: uuidSchema,
    })
    .strict(),
]);

export type ResearchCreationResolution = z.infer<
  typeof researchCreationResolutionSchema
>;
