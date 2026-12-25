import { z } from "zod";

import {
  entityRefSchema,
  idempotencyKeySchema,
  isoDateSchema,
  uuidSchema,
  versionSchema,
} from "@/domain/contracts";
import { jobStates } from "@/domain/graph";

/**
 * FE-06 additive generation contracts.
 *
 * The simulated demo provider implements `observation`, `connection` and
 * `refresh`. The remaining C03 operations stay reserved for future providers
 * and are rejected with a typed validation error until approved fixtures or a
 * real generation service exist.
 */
export const generationOperations = [
  "observation",
  "connection",
  "enrich_self",
  "analyze_string",
  "suggest_links",
  "refresh",
] as const;

export const generationOperationSchema = z.enum(generationOperations);
export type GenerationOperation = z.infer<typeof generationOperationSchema>;

export const simulatedGenerationOperations = [
  "observation",
  "connection",
  "refresh",
] as const;
export type SimulatedGenerationOperation =
  (typeof simulatedGenerationOperations)[number];

export const generationFailureCodes = [
  "fixture_unavailable",
  "invalid_content",
  "cache_unavailable",
  "stale_entity",
  "membership_changed",
  "entity_archived",
  "publication_failed",
  "simulated_transient",
  "cancelled",
  "retry_exhausted",
] as const;

export const generationCacheStatuses = [
  "miss",
  "hit",
  "bypass",
  "invalidated",
  "incompatible",
  "unavailable",
] as const;

export const generationCacheStatusSchema = z.enum(generationCacheStatuses);
export type GenerationCacheStatus = z.infer<
  typeof generationCacheStatusSchema
>;

/**
 * FE-06-R1 deterministic simulated policy/cache version. Bump when simulated
 * fixture content or cache rules change; older entries become incompatible.
 */
export const SIMULATED_GENERATION_CACHE_SCHEMA_VERSION = 1;
export const SIMULATED_GENERATION_POLICY_VERSION = "fe06-r1.1";

/** Browser-safe default model identifier matching the backend AI-01 registry. */
export const DEFAULT_AI_MODEL = "openai/gpt-oss-120b";

export const generationFailureCodeSchema = z.enum(generationFailureCodes);
export type GenerationFailureCode = z.infer<typeof generationFailureCodeSchema>;

export const generationJobStates = jobStates;
export type GenerationJobState = (typeof generationJobStates)[number];

/** Nonterminal states, including a failed attempt awaiting explicit retry. */
export const activeGenerationJobStates: readonly GenerationJobState[] = [
  "queued",
  "retrieving",
  "generating",
  "validating",
  "publishing",
  "retry_wait",
];

/** States that advance automatically on the next due simulation tick. */
export const advancingGenerationJobStates: readonly GenerationJobState[] = [
  "queued",
  "retrieving",
  "generating",
  "validating",
  "publishing",
];

export const terminalGenerationJobStates: readonly GenerationJobState[] = [
  "succeeded",
  "failed",
  "cancelled",
];

export function isGenerationJobActive(state: GenerationJobState): boolean {
  return activeGenerationJobStates.includes(state);
}

export function isGenerationJobAdvancing(state: GenerationJobState): boolean {
  return advancingGenerationJobStates.includes(state);
}

export function isGenerationJobTerminal(state: GenerationJobState): boolean {
  return terminalGenerationJobStates.includes(state);
}

/** Pure deterministic happy-path transition table. */
export function nextGenerationJobState(
  state: GenerationJobState,
): GenerationJobState | null {
  switch (state) {
    case "queued":
      return "retrieving";
    case "retrieving":
      return "generating";
    case "generating":
      return "validating";
    case "validating":
      return "publishing";
    case "publishing":
      return "succeeded";
    default:
      return null;
  }
}

export const generationJobFilterSchema = z
  .object({
    target: entityRefSchema.optional(),
  })
  .strict();

export type GenerationJobFilter = z.infer<typeof generationJobFilterSchema>;

export const createGenerationJobInputSchema = z
  .object({
    operation: generationOperationSchema,
    target: entityRefSchema,
    expectedEntityVersion: versionSchema.optional(),
    // Additive API-mode request context. The simulated demo adapter ignores
    // these fields; the live HTTP adapter sends them to the durable worker.
    prompt: z.string().min(1).max(50_000).optional(),
    model: z.string().min(1).max(100).optional(),
    language: z.string().min(2).max(35).optional(),
    providerMode: z.enum(["byok", "sponsored"]).optional(),
  })
  .strict();

export type CreateGenerationJobInput = z.infer<
  typeof createGenerationJobInputSchema
>;

/* ---------------------------------------------------------------------------
   API-mode AI availability (FE-12B)
   ------------------------------------------------------------------------- */

export const aiGenerationReasonSchema = z.enum([
  "provider_disabled",
  "usage_policy_disabled",
  "sponsored_disabled",
  "sponsorship_not_active",
  "sponsored_credential_unavailable",
  "personal_credential_unavailable",
  "sponsored_generation_unavailable",
]);
export type AiGenerationReason = z.infer<typeof aiGenerationReasonSchema>;

export const aiProviderAvailabilitySchema = z
  .object({
    provider: z.enum(["exa", "groq"]),
    available: z.boolean(),
    source: z.enum(["personal", "sponsored"]).nullable(),
    reason: aiGenerationReasonSchema.nullable(),
    generationAvailable: z.boolean(),
    generationReason: aiGenerationReasonSchema.nullable(),
    personalConfigured: z.boolean(),
  })
  .strict();
export type AiProviderAvailability = z.infer<
  typeof aiProviderAvailabilitySchema
>;

export const aiAvailabilitySchema = z
  .object({
    providers: z.array(aiProviderAvailabilitySchema).max(2),
    defaultProvider: z.literal("groq"),
    defaultModel: z.string().min(1).max(100),
    supportedModels: z.array(z.string().min(1).max(100)).min(1).max(20),
    exaRequired: z.literal(false),
    usage: z
      .object({
        liveUsageAvailable: z.literal(false),
        period: z.literal("utc_day"),
        limits: z
          .array(
            z
              .object({
                provider: z.enum(["exa", "groq"]),
                dailyUnits: z.number().int().nonnegative(),
                monthlyUnits: z.number().int().nonnegative(),
                concurrencyLimit: z.number().int().nonnegative(),
                enabled: z.boolean(),
              })
              .strict(),
          )
          .max(2),
      })
      .strict(),
    worker: z
      .object({
        observable: z.literal(false),
        note: z.string().min(1).max(300),
      })
      .strict(),
  })
  .strict();
export type AiAvailabilityDTO = z.infer<typeof aiAvailabilitySchema>;

/**
 * Additive generation job DTO. The first block mirrors the approved C03 job
 * contract (id, state, operation, target, result, safeErrorCode, retryable,
 * updatedAt). The remaining fields are additive, safe metadata needed for
 * polling/recovery UI; they never contain Stage 2 content or source metadata.
 */
export const generationJobDtoSchema = z
  .object({
    id: uuidSchema,
    state: z.enum(generationJobStates),
    operation: generationOperationSchema,
    target: entityRefSchema.nullable(),
    result: entityRefSchema.nullable(),
    safeErrorCode: z.string().min(1).max(80).nullable(),
    retryable: z.boolean(),
    updatedAt: isoDateSchema,
    createdAt: isoDateSchema,
    revisionId: uuidSchema.nullable(),
    attempt: z.number().int().min(1).max(10),
    maxAttempts: z.number().int().min(1).max(10),
    // FE-06-R1 additive safe cache metadata (no cached payload or Stage 2).
    cacheStatus: generationCacheStatusSchema.nullable().optional(),
  })
  .strict();

export type GenerationJobDTO = z.infer<typeof generationJobDtoSchema>;

export const generationRetryOptionsSchema = z
  .object({
    expectedEntityVersion: versionSchema.optional(),
  })
  .strict();

export interface GenerationJobRecordShape {
  readonly id: string;
  readonly workspaceId: string;
  readonly requestedBy: string;
  readonly operation: GenerationOperation;
  readonly target: z.infer<typeof entityRefSchema>;
  readonly targetVersion: number;
  readonly memberSnapshot: {
    readonly memberIds: readonly string[];
    readonly inputVersions?: Readonly<Record<string, number>>;
  } | null;
  readonly fixtureKey: string | null;
  readonly state: GenerationJobState;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly safeErrorCode: string | null;
  readonly retryable: boolean;
  readonly result: z.infer<typeof entityRefSchema> | null;
  readonly revisionId: string | null;
  readonly cacheStatus?: GenerationCacheStatus | null;
  readonly cacheKey?: string | null;
  readonly quotaUnits?: number;
  readonly quotaState?: "none" | "reserved" | "consumed" | "released";
  readonly quotaPeriodKey?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
}

/** Request envelope accepted by the application service. */
export interface RequestGenerationOptions {
  readonly idempotencyKey?: string;
  readonly signal?: AbortSignal;
}

export const generationJobIdempotencyKeySchema = idempotencyKeySchema;

const simulatedProvenanceMarkers = ["simulated-demo", "synthetic-demo"];

/** Safe UI helper: identifies deterministic demonstration/simulated research. */
export function isSimulatedProvenance(
  provenance: Readonly<Record<string, string>> | null | undefined,
): boolean {
  if (!provenance) return false;
  const source = provenance.source ?? "";
  return simulatedProvenanceMarkers.some((marker) =>
    source.toLowerCase().includes(marker),
  );
}
