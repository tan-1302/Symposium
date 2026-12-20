/**
 * FE-07 deterministic simulated relationship suggestions.
 *
 * Suggestions are local, deterministic lexical candidates derived only from
 * safe graph metadata (title, safe summary, dimension, tags). They never read
 * raw personal context, research revisions, sources or locked Stage 2 content,
 * never mutate the graph automatically, and require an explicit acceptance.
 */
import { z } from "zod";

import {
  isoDateSchema,
  titleSchema,
  uuidSchema,
  versionSchema,
} from "@/domain/contracts";
import {
  linkStyleSchema,
  rationaleSchema,
  type LinkStyle,
} from "@/domain/graph";

export const suggestionStates = ["pending", "accepted", "rejected"] as const;
export type SuggestionState = (typeof suggestionStates)[number];

export const SUGGESTION_TERM_LIMIT = 48;
export const SUGGESTION_TERMS_MAX = 12;
export const SUGGESTION_GENERATE_LIMIT = 5;
export const SUGGESTION_GENERATE_LIMIT_MAX = 10;

export const suggestionEvidenceSchema = z
  .object({
    sharedTerms: z
      .array(
        z
          .string()
          .min(1)
          .max(SUGGESTION_TERM_LIMIT),
      )
      .min(1)
      .max(SUGGESTION_TERMS_MAX),
    summary: z.string().min(1).max(500),
  })
  .strict();

export type SuggestionEvidence = z.infer<typeof suggestionEvidenceSchema>;

export const suggestionProvenanceSchema = z
  .object({
    source: z.literal("simulated-lexical-demo"),
    label: z.string().min(1).max(120),
    safeMetadataOnly: z.literal(true),
  })
  .strict();

export type SuggestionProvenance = z.infer<
  typeof suggestionProvenanceSchema
>;

export const SUGGESTION_PROVENANCE: SuggestionProvenance = {
  source: "simulated-lexical-demo",
  label: "Simulated lexical match · safe metadata only",
  safeMetadataOnly: true,
};

export const suggestionSchema = z
  .object({
    id: uuidSchema,
    sourceObservationId: uuidSchema,
    targetObservationId: uuidSchema,
    proposedKind: z.literal("self-string"),
    proposedTitle: titleSchema.nullable(),
    proposedRationale: rationaleSchema,
    proposedStyle: linkStyleSchema,
    evidence: suggestionEvidenceSchema,
    state: z.enum(suggestionStates),
    fingerprint: z.string().min(1).max(160),
    provenance: suggestionProvenanceSchema,
    acceptedConnectionId: uuidSchema.nullable(),
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.sourceObservationId === value.targetObservationId) {
      ctx.addIssue({
        code: "custom",
        message: "A suggestion must reference two distinct observations.",
        path: ["targetObservationId"],
      });
    }
    if (
      (value.state === "accepted") !== Boolean(value.acceptedConnectionId)
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          "Accepted suggestions must reference the created connection exactly once.",
        path: ["acceptedConnectionId"],
      });
    }
  });

export type Suggestion = z.infer<typeof suggestionSchema>;

export const generateSuggestionsInputSchema = z
  .object({
    sourceObservationId: uuidSchema,
    limit: z
      .number()
      .int()
      .min(1)
      .max(SUGGESTION_GENERATE_LIMIT_MAX)
      .optional(),
  })
  .strict();

export type GenerateSuggestionsInput = z.infer<
  typeof generateSuggestionsInputSchema
>;

export const acceptSuggestionInputSchema = z
  .object({
    expectedVersion: versionSchema,
    /** Optional personal label for the created Self-String. */
    title: titleSchema.nullable().optional(),
    /** Editable user rationale; defaults to the proposed rationale. */
    rationale: rationaleSchema.optional(),
    style: linkStyleSchema.optional(),
  })
  .strict();

export type AcceptSuggestionInput = z.infer<
  typeof acceptSuggestionInputSchema
>;

export const rejectSuggestionInputSchema = z
  .object({
    expectedVersion: versionSchema,
  })
  .strict();

export type RejectSuggestionInput = z.infer<
  typeof rejectSuggestionInputSchema
>;

export interface SuggestionAcceptance {
  readonly suggestion: Suggestion;
  readonly connection: import("@/domain/graph").Connection;
}

export function deterministicSuggestionFingerprint(
  sourceObservationId: string,
  targetObservationId: string,
  terms: readonly string[],
): string {
  const pair = [sourceObservationId, targetObservationId]
    .sort((left, right) => left.localeCompare(right))
    .join(":");
  return `lexical:${pair}:${[...terms].sort().join(",")}`;
}

export function suggestionDefaultRationale(
  sourceTitle: string,
  targetTitle: string,
  terms: readonly string[],
): string {
  const shared = terms.join(", ");
  return `Simulated lexical bridge between “${sourceTitle}” and “${targetTitle}” based on shared safe terms: ${shared}. Review and edit this rationale before relying on it.`;
}

export function suggestionStyle(style?: LinkStyle): LinkStyle {
  return style ?? { tone: "normal", weight: 1, dash: "dashed" };
}
