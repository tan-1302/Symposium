/**
 * Actual accepted backend HTTP contracts (BE-02 ... BE-06 / C11).
 *
 * These schemas validate raw response payloads from the backend endpoints. They
 * are intentionally separate from the FE-10/FE-11 mock-shaped DTOs; mappers in
 * this directory reconcile the two shapes without fabricating missing server
 * data. Browser-safe only: no server modules, secrets or private DB rows.
 */
import { z } from "zod";

import {
  isoDateSchema,
  uuidSchema,
  versionSchema,
} from "@/domain/contracts";
import {
  appSessionSchema,
  profileSchema,
} from "@/domain/identity";
import { credentialProviderSchema } from "@/domain/account";
import {
  aiAvailabilitySchema,
  generationJobStates,
  generationOperations,
} from "@/domain/generation";

/**
 * Legacy stored provider identifier accepted from BE-06 reads so rows created
 * before the Groq-only scope remain readable without deleting user data. Such
 * rows are filtered out by mappers and are never accepted as request input.
 */
const legacyStoredProviderSchema = z.enum(["exa", "groq"]);

/* ---------------------------------------------------------------------------
   Envelopes and shared fragments
   ------------------------------------------------------------------------- */

export const apiSuccessEnvelopeSchema = z
  .object({ data: z.unknown() })
  .strict();

export const apiErrorBodySchema = z
  .object({
    error: z
      .object({
        code: z.enum([
          "invalid_request",
          "unauthenticated",
          "not_found",
          "forbidden",
          "conflict",
          "validation",
          "rate_limited",
          "transient",
          "internal",
          "unsupported",
        ]),
        message: z.string().min(1),
        requestId: z.string().min(1).optional(),
        fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
      })
      .strict(),
  })
  .strict();

const nonNegativeInt = z.number().int().nonnegative();
const nonNegativeOrNullInt = nonNegativeInt.nullable();
const nullableIso = isoDateSchema.nullable();

/* ---------------------------------------------------------------------------
   BE-02 authentication
   ------------------------------------------------------------------------- */

export const backendSessionContextSchema = z
  .object({
    session: appSessionSchema,
    profile: profileSchema,
  })
  .strict();

export const backendRegisterAcceptedSchema = z
  .object({ status: z.literal("verification_required") })
  .strict();

export const backendLogoutSchema = z
  .object({ signedOut: z.literal(true) })
  .strict();

export const backendAcceptedSchema = z
  .object({ status: z.literal("accepted") })
  .strict();

export const backendPasswordUpdatedSchema = z
  .object({ updated: z.literal(true) })
  .strict();

export const backendProfileSchema = profileSchema;

/* ---------------------------------------------------------------------------
   BE-06 profile statistics, settings and personal credentials
   ------------------------------------------------------------------------- */

const statsNumberOrBucketSchema = <
  T extends z.ZodRawShape,
>(bucket: T) =>
  z.union([
    nonNegativeInt,
    z.object(bucket).loose(),
  ]);

/**
 * Exact field spelling for `ProfileStatistics` is not enumerated in the
 * supplied handoff beyond the documented semantic categories (§1.2). The
 * mapper accepts only non-negative integers for every value it consumes and
 * fails closed if a documented category is missing.
 */
export const backendProfileStatisticsSchema = z
  .object({
    observations: statsNumberOrBucketSchema({
      total: nonNegativeInt.optional(),
      active: nonNegativeInt.optional(),
      archived: nonNegativeInt.optional(),
      formal: nonNegativeInt.optional(),
      selfObservations: nonNegativeInt.optional(),
      self: nonNegativeInt.optional(),
    }).optional(),
    connections: statsNumberOrBucketSchema({
      total: nonNegativeInt.optional(),
      active: nonNegativeInt.optional(),
      archived: nonNegativeInt.optional(),
      structured: nonNegativeInt.optional(),
      selfStrings: nonNegativeInt.optional(),
      self: nonNegativeInt.optional(),
    }).optional(),
    researchEntries: statsNumberOrBucketSchema({
      total: nonNegativeInt.optional(),
      active: nonNegativeInt.optional(),
    }).optional(),
    notes: statsNumberOrBucketSchema({
      total: nonNegativeInt.optional(),
      active: nonNegativeInt.optional(),
      archived: nonNegativeInt.optional(),
    }).optional(),
    checklists: statsNumberOrBucketSchema({
      total: nonNegativeInt.optional(),
      active: nonNegativeInt.optional(),
      archived: nonNegativeInt.optional(),
      itemTotals: nonNegativeInt.optional(),
      itemsTotal: nonNegativeInt.optional(),
      itemsOpen: nonNegativeInt.optional(),
      itemsCompleted: nonNegativeInt.optional(),
    }).optional(),
    collections: statsNumberOrBucketSchema({
      total: nonNegativeInt.optional(),
      active: nonNegativeInt.optional(),
      archived: nonNegativeInt.optional(),
    }).optional(),
    sources: statsNumberOrBucketSchema({ total: nonNegativeInt.optional() })
      .optional(),
    attachments: statsNumberOrBucketSchema({ total: nonNegativeInt.optional() })
      .optional(),
    activity: z
      .object({
        total: nonNegativeInt.optional(),
        lastActivityAt: nullableIso.optional(),
      })
      .loose()
      .optional(),
    generatedAt: isoDateSchema.optional(),
  })
  .loose();

export const backendThemeSchema = z.enum(["obsidian", "pearl", "sand"]);

export const backendSettingsDocumentSchema = z
  .object({
    schemaVersion: z.literal(1),
    appearance: z.object({ theme: backendThemeSchema }).strict(),
    locale: z.string().min(2).max(35),
    generation: z
      .object({
        defaultProviderMode: z.enum(["byok", "sponsored"]),
        language: z.string().max(35).nullable(),
      })
      .strict(),
    notifications: z
      .object({
        productUpdates: z.boolean(),
        researchComplete: z.boolean(),
        weeklyDigest: z.boolean(),
      })
      .strict(),
  })
  .strict();

export const backendSettingsEnvelopeSchema = z
  .object({
    version: versionSchema,
    settings: backendSettingsDocumentSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

export const backendCredentialItemSchema = z
  .object({
    provider: legacyStoredProviderSchema,
    configured: z.boolean(),
    maskedSuffix: z.string().max(64).nullable(),
    updatedAt: nullableIso,
  })
  .strict();

export const backendCredentialListSchema = z
  .object({
    items: z.array(backendCredentialItemSchema).max(2),
    total: z.number().int().min(0).max(2),
  })
  .strict();

export const backendCredentialSavedSchema = z
  .object({
    provider: credentialProviderSchema,
    configured: z.literal(true),
    maskedSuffix: z.string().max(64),
    updatedAt: isoDateSchema,
  })
  .strict();

export const backendCredentialRemovedSchema = z
  .object({
    provider: credentialProviderSchema,
    configured: z.literal(false),
    maskedSuffix: z.null(),
    updatedAt: z.null(),
  })
  .strict();

export const backendCredentialTestSchema = z
  .object({
    provider: credentialProviderSchema,
    formatValid: z.boolean(),
    stored: z.boolean(),
    connectivityTested: z.literal(false),
  })
  .strict();

export const availabilityReasons = [
  "provider_disabled",
  "usage_policy_disabled",
  "sponsored_disabled",
  "sponsorship_not_active",
  "sponsored_credential_unavailable",
  "personal_credential_unavailable",
] as const;

export const backendAvailabilityReasonSchema = z.enum(availabilityReasons);

export const backendAvailabilityItemSchema = z
  .object({
    provider: legacyStoredProviderSchema,
    available: z.boolean(),
    source: z.enum(["personal", "sponsored"]).nullable(),
    reason: backendAvailabilityReasonSchema.nullable(),
  })
  .strict();

export const backendAvailabilityListSchema = z
  .object({
    items: z.array(backendAvailabilityItemSchema).max(2),
    total: z.number().int().min(0).max(2),
  })
  .strict();

export const backendSponsorshipGrantSchema = z
  .object({
    provider: legacyStoredProviderSchema,
    active: z.boolean(),
    dailyUnits: nonNegativeOrNullInt,
    monthlyUnits: nonNegativeOrNullInt,
    concurrencyLimit: nonNegativeOrNullInt,
    updatedAt: isoDateSchema,
  })
  .strict();

export const backendSponsorshipProviderSchema = z
  .object({
    provider: legacyStoredProviderSchema,
    sponsoredEligible: z.boolean(),
    reason: z.string().max(120).nullable(),
  })
  .strict();

export const backendSponsorshipSchema = z
  .object({
    eligible: z.boolean(),
    grants: z.array(backendSponsorshipGrantSchema).max(2),
    providers: z.array(backendSponsorshipProviderSchema).max(2),
  })
  .strict();

export const backendUsageLimitSchema = z
  .object({
    provider: legacyStoredProviderSchema,
    dailyUnits: nonNegativeInt,
    monthlyUnits: nonNegativeInt,
    concurrencyLimit: nonNegativeInt,
    enabled: z.boolean(),
  })
  .strict();

export const backendUsagePersonalCredentialSchema = z
  .object({
    provider: legacyStoredProviderSchema,
    configured: z.boolean(),
    updatedAt: nullableIso,
  })
  .strict();

export const backendUsageSponsoredGrantSchema = z
  .object({
    provider: legacyStoredProviderSchema,
    active: z.boolean(),
    dailyUnits: nonNegativeOrNullInt,
    monthlyUnits: nonNegativeOrNullInt,
    concurrencyLimit: nonNegativeOrNullInt,
  })
  .strict();

export const backendUsageSchema = z
  .object({
    liveUsageAvailable: z.literal(false),
    period: z.literal("utc_day"),
    limits: z.array(backendUsageLimitSchema).max(2),
    personalCredentials: z
      .array(backendUsagePersonalCredentialSchema)
      .max(2),
    sponsoredGrants: z.array(backendUsageSponsoredGrantSchema).max(2),
  })
  .strict();

/* ---------------------------------------------------------------------------
   BE-06 administration
   ------------------------------------------------------------------------- */

export const backendAdminUserSummarySchema = z
  .object({
    userId: uuidSchema,
    username: z.string().min(1).max(64),
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
    isAdmin: z.boolean(),
    activeSponsorships: z.array(legacyStoredProviderSchema).max(2),
  })
  .strict();

export const backendAdminUserListSchema = z
  .object({
    items: z.array(backendAdminUserSummarySchema).max(100),
    nextCursor: z.string().min(1).max(512).nullable(),
  })
  .strict();

export const backendAdminSponsorGrantSchema = z
  .object({
    userId: uuidSchema,
    username: z.string().min(1).max(64).nullable(),
    provider: legacyStoredProviderSchema,
    active: z.boolean(),
    dailyUnits: nonNegativeOrNullInt,
    monthlyUnits: nonNegativeOrNullInt,
    concurrencyLimit: nonNegativeOrNullInt,
    version: versionSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

export const backendAdminSponsorListSchema = z
  .object({
    items: z.array(backendAdminSponsorGrantSchema).max(100),
    nextCursor: z.string().min(1).max(512).nullable(),
  })
  .strict();

const providerPolicySchema = z
  .object({
    enabled: z.boolean(),
    sponsoredEnabled: z.boolean(),
  })
  .strict();

export const backendAdminSettingsSchema = z
  .object({
    providers: z
      .object({
        schemaVersion: z.literal(1),
        groq: providerPolicySchema,
      })
      .loose(),
    version: versionSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

export const backendAdminProviderSchema = z
  .object({
    provider: legacyStoredProviderSchema,
    enabled: z.boolean(),
    sponsoredEnabled: z.boolean(),
    credentialConfigured: z.boolean(),
    maskedSuffix: z.string().max(64).nullable(),
    credentialUpdatedAt: nullableIso,
    credentialVersion: z.number().int().positive().nullable(),
  })
  .strict();

export const backendAdminProviderListSchema = z
  .object({
    items: z.array(backendAdminProviderSchema).max(2),
    total: z.number().int().min(0).max(2),
  })
  .strict();

export const backendAdminCredentialSavedSchema = z
  .object({
    provider: credentialProviderSchema,
    configured: z.literal(true),
    maskedSuffix: z.string().max(64),
    updatedAt: isoDateSchema,
    version: versionSchema,
  })
  .strict();

export const backendAdminCredentialRemovedSchema = z
  .object({
    provider: credentialProviderSchema,
    configured: z.literal(false),
    maskedSuffix: z.null(),
    updatedAt: z.null(),
    version: z.null(),
  })
  .strict();

export const backendAdminUsagePolicySchema = z
  .object({
    id: uuidSchema,
    userId: uuidSchema.nullable(),
    provider: legacyStoredProviderSchema.nullable(),
    dailyUnits: nonNegativeInt,
    monthlyUnits: nonNegativeInt,
    concurrencyLimit: nonNegativeInt,
    enabled: z.boolean(),
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

export const backendAdminUsagePolicyListSchema = z
  .object({
    items: z.array(backendAdminUsagePolicySchema).max(100),
    nextCursor: z.string().min(1).max(512).nullable(),
  })
  .strict();

export const backendAdminUsageSchema = z
  .object({
    liveUsageAvailable: z.literal(false),
    period: z.literal("utc_day"),
    usageRecords: z.array(z.unknown()).max(0),
    configuredPolicyCount: nonNegativeInt,
    activeSponsorGrantCount: nonNegativeInt,
    configuredProviderCredentialCount: nonNegativeInt,
  })
  .strict();

export const backendAdminHealthSchema = z
  .object({
    status: z.literal("ok"),
    checkedAt: isoDateSchema,
    liveAiWorker: z.literal("not_configured"),
    usageAccountingEnabled: z.literal(false),
  })
  .strict();

export const backendAdminJobsSchema = z
  .object({
    available: z.literal(false),
    items: z.array(z.unknown()).max(0),
    nextCursor: z.null(),
  })
  .strict();

export const backendAdminAuditEventSchema = z
  .object({
    id: uuidSchema,
    actorId: uuidSchema,
    action: z.string().min(1).max(100),
    targetType: z.string().min(1).max(64),
    targetId: z.string().min(1).max(128).nullable(),
    metadata: z.record(z.string(), z.unknown()),
    createdAt: isoDateSchema,
  })
  .strict();

export const backendAdminAuditListSchema = z
  .object({
    items: z.array(backendAdminAuditEventSchema).max(100),
    nextCursor: z.string().min(1).max(512).nullable(),
  })
  .strict();

/* ---------------------------------------------------------------------------
   BE-04 research/source returns (re-exported shapes used by mappers)
   ------------------------------------------------------------------------- */

export const backendUnlinkResultSchema = z
  .object({ id: uuidSchema, deleted: z.literal(true) })
  .strict();

export const backendDeleteResultSchema = z
  .object({ id: uuidSchema, deleted: z.literal(true) })
  .strict();

export const backendCleanupResultSchema = z
  .object({
    processed: nonNegativeInt,
    completed: nonNegativeInt,
    failed: nonNegativeInt,
  })
  .strict();

/* ---------------------------------------------------------------------------
   AI-03 durable generation jobs + FE-12B availability
   ------------------------------------------------------------------------- */

const backendGenerationTargetSchema = z
  .object({
    type: z.enum(["observation", "connection"]),
    id: uuidSchema,
  })
  .strict();

export const backendGenerationJobSchema = z
  .object({
    id: uuidSchema,
    state: z.enum(generationJobStates),
    operation: z.enum(generationOperations),
    target: backendGenerationTargetSchema.nullable(),
    result: backendGenerationTargetSchema.nullable(),
    safeErrorCode: z.string().min(1).max(80).nullable(),
    retryable: z.boolean(),
    updatedAt: isoDateSchema,
    createdAt: isoDateSchema.optional(),
    attempt: z.number().int().min(0).max(10).optional(),
    maxAttempts: z.number().int().min(1).max(10).optional(),
    cacheHit: z.boolean(),
  })
  .strict();
export type BackendGenerationJob = z.infer<typeof backendGenerationJobSchema>;

export const backendGenerationJobListSchema = z
  .array(backendGenerationJobSchema)
  .max(100);

export const backendCreateGenerationJobBodySchema = z
  .object({
    operation: z.enum(generationOperations),
    model: z.string().min(1).max(100),
    prompt: z.string().min(1).max(50_000),
    targetEntityType: z.enum(["observation", "connection"]),
    targetEntityId: uuidSchema,
    expectedEntityVersion: versionSchema.optional(),
    language: z.string().min(2).max(35).optional(),
    providerMode: z.enum(["byok", "sponsored"]).optional(),
    maxAttempts: z.number().int().min(1).max(5).optional(),
  })
  .strict();

export const backendAiAvailabilitySchema = aiAvailabilitySchema;
