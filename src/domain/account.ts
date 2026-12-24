/**
 * FE-10 account, profile, settings, credential metadata, sponsorship and
 * export contracts. Browser-safe DTOs only: no credential values, no
 * administrator secrets and no database rows.
 */
import { z } from "zod";

import {
  isoDateSchema,
  uuidSchema,
  versionSchema,
} from "@/domain/contracts";
import {
  avatarPathSchema,
  bioSchema,
  emailSchema,
  usernameSchema,
} from "@/domain/identity";
import { generationQuotaDtoSchema } from "@/domain/quota";

export const accountStatusSchema = z.enum(["active", "disabled"]);
export type AccountStatus = z.infer<typeof accountStatusSchema>;

export const platformRoleSchema = z.enum(["user", "admin"]);
export type PlatformRole = z.infer<typeof platformRoleSchema>;

/**
 * Safe account identity. Never includes a password, token or hash. Platform
 * administration is a separate role from workspace ownership.
 */
export const accountSchema = z
  .object({
    userId: uuidSchema,
    email: emailSchema,
    username: usernameSchema,
    displayName: z.string().trim().min(1).max(120),
    workspaceId: uuidSchema,
    workspaceName: z.string().trim().min(1).max(120),
    platformRole: platformRoleSchema,
    status: accountStatusSchema,
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type Account = z.infer<typeof accountSchema>;

export const credentialProviderSchema = z.enum(["exa", "groq"]);
export type CredentialProvider = z.infer<typeof credentialProviderSchema>;
export const credentialProviders = credentialProviderSchema.options;

export const userProfileSchema = z
  .object({
    userId: uuidSchema,
    email: emailSchema,
    username: usernameSchema,
    displayName: z.string().trim().min(1).max(120),
    bio: bioSchema,
    avatarPath: avatarPathSchema,
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type UserProfile = z.infer<typeof userProfileSchema>;

export const updateUserProfileInputSchema = z
  .object({
    expectedVersion: versionSchema,
    username: usernameSchema.optional(),
    displayName: z.string().trim().min(1).max(120).optional(),
    bio: bioSchema.optional(),
    avatarPath: avatarPathSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.username !== undefined ||
      value.displayName !== undefined ||
      value.bio !== undefined ||
      value.avatarPath !== undefined,
    { message: "At least one editable profile field is required." },
  );
export type UpdateUserProfileInput = z.infer<
  typeof updateUserProfileInputSchema
>;

export const profileStatsSchema = z
  .object({
    observations: z.number().int().nonnegative(),
    selfObservations: z.number().int().nonnegative(),
    connections: z.number().int().nonnegative(),
    selfStrings: z.number().int().nonnegative(),
    researchEntries: z.number().int().nonnegative(),
    notes: z.number().int().nonnegative(),
    checklists: z.number().int().nonnegative(),
    collections: z.number().int().nonnegative(),
  })
  .strict();
export type ProfileStats = z.infer<typeof profileStatsSchema>;

/* ---------------------------------------------------------------------------
   Preferences (profiles.preferences equivalent)
   ------------------------------------------------------------------------- */

export const languageSchema = z.enum(["en", "hi", "es"]);
export type LanguagePreference = z.infer<typeof languageSchema>;

export const userPreferencesSchema = z
  .object({
    language: languageSchema,
    generation: z
      .object({
        providerMode: z.enum(["byok", "sponsored"]),
        mode: z.enum(["standard", "thorough"]),
        cacheReuse: z.boolean(),
        /** Default preference only; per-request consent remains mandatory. */
        privateContextConsent: z.boolean(),
      })
      .strict(),
    notifications: z
      .object({
        generationComplete: z.boolean(),
        weeklyReview: z.boolean(),
        checklistReminders: z.boolean(),
      })
      .strict(),
    privacy: z
      .object({
        includeActivityInExport: z.boolean(),
        includeRevealedStageTwoInExport: z.boolean(),
      })
      .strict(),
  })
  .strict();
export type UserPreferences = z.infer<typeof userPreferencesSchema>;

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  language: "en",
  generation: {
    providerMode: "byok",
    mode: "standard",
    cacheReuse: true,
    privateContextConsent: false,
  },
  notifications: {
    generationComplete: false,
    weeklyReview: false,
    checklistReminders: false,
  },
  privacy: {
    includeActivityInExport: false,
    includeRevealedStageTwoInExport: true,
  },
};

export const userSettingsSchema = z
  .object({
    userId: uuidSchema,
    version: versionSchema,
    preferences: userPreferencesSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type UserSettings = z.infer<typeof userSettingsSchema>;

export const updateUserSettingsInputSchema = z
  .object({
    expectedVersion: versionSchema,
    preferences: userPreferencesSchema,
  })
  .strict();
export type UpdateUserSettingsInput = z.infer<
  typeof updateUserSettingsInputSchema
>;

export const credentialTestStatusSchema = z.enum([
  "not_tested",
  "simulated_pass",
  "simulated_fail",
]);
export type CredentialTestStatus = z.infer<typeof credentialTestStatusSchema>;

/**
 * Safe credential metadata. There is deliberately no field that can carry a
 * raw key or ciphertext; the mock adapter never stores the submitted value.
 */
export const credentialStatusSchema = z
  .object({
    provider: credentialProviderSchema,
    configured: z.boolean(),
    enabled: z.boolean(),
    maskedSuffix: z.string().max(64).nullable(),
    lastTestStatus: credentialTestStatusSchema,
    lastTestedAt: isoDateSchema.nullable(),
    version: versionSchema,
    updatedAt: isoDateSchema.nullable(),
  })
  .strict();
export type CredentialStatus = z.infer<typeof credentialStatusSchema>;

export const credentialListSchema = z.array(credentialStatusSchema);
export type CredentialList = z.infer<typeof credentialListSchema>;

/** Write-only submission payload. Never persisted, cached or returned. */
export const setCredentialInputSchema = z
  .object({
    provider: credentialProviderSchema,
    apiKey: z
      .string()
      .min(8, "Enter at least 8 characters for the synthetic test credential.")
      .max(512, "The synthetic test credential is too long."),
  })
  .strict();
export type SetCredentialInput = z.infer<typeof setCredentialInputSchema>;

export const credentialProviderInputSchema = z
  .object({ provider: credentialProviderSchema })
  .strict();
export type CredentialProviderInput = z.infer<
  typeof credentialProviderInputSchema
>;

export const credentialTestResultSchema = z.union([
  z
    .object({
      provider: credentialProviderSchema,
      simulated: z.literal(true),
      status: z.literal("simulated_pass"),
      message: z.string().min(1).max(500),
      testedAt: isoDateSchema,
    })
    .strict(),
  z
    .object({
      provider: credentialProviderSchema,
      simulated: z.literal(false),
      formatValid: z.boolean(),
      stored: z.boolean(),
      connectivityTested: z.literal(false),
      status: z.enum(["format_valid", "format_invalid"]),
      message: z.string().min(1).max(500),
      testedAt: isoDateSchema,
    })
    .strict(),
]);
export type CredentialTestResult = z.infer<typeof credentialTestResultSchema>;

/* ---------------------------------------------------------------------------
   Sponsorship and usage (user-facing safe projections)
   ------------------------------------------------------------------------- */

const unitsSchema = z.number().int().min(1).max(1_000_000);
const monthlyUnitsSchema = z.number().int().min(1).max(10_000_000);
const concurrencySchema = z.number().int().min(1).max(100);

export const sponsorGrantSchema = z
  .object({
    userId: uuidSchema,
    provider: credentialProviderSchema,
    active: z.boolean(),
    dailyUnits: unitsSchema,
    monthlyUnits: monthlyUnitsSchema,
    concurrencyLimit: concurrencySchema,
    version: versionSchema,
    grantedBy: uuidSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict()
  .refine((value) => value.monthlyUnits >= value.dailyUnits, {
    message: "Monthly units must be at least daily units.",
    path: ["monthlyUnits"],
  });
export type SponsorGrant = z.infer<typeof sponsorGrantSchema>;

export const sponsorshipProviderStatusSchema = z
  .object({
    provider: credentialProviderSchema,
    providerEnabled: z.boolean(),
    providerAvailable: z.boolean(),
    personalCredentialConfigured: z.boolean(),
    personalCredentialEnabled: z.boolean(),
    sponsoredStatus: z.enum(["active", "revoked", "not_granted"]),
    grant: sponsorGrantSchema.nullable(),
  })
  .strict();
export type SponsorshipProviderStatus = z.infer<
  typeof sponsorshipProviderStatusSchema
>;

export const usageJobSummarySchema = z
  .object({
    total: z.number().int().nonnegative(),
    active: z.number().int().nonnegative(),
    succeeded: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
  })
  .strict();
export type UsageJobSummary = z.infer<typeof usageJobSummarySchema>;

export const userUsageSummarySchema = z
  .object({
    simulated: z.literal(true),
    quota: generationQuotaDtoSchema,
    jobs: usageJobSummarySchema,
    sponsorship: z.array(sponsorshipProviderStatusSchema),
    note: z.string().min(1).max(500),
  })
  .strict();
export type UserUsageSummary = z.infer<typeof userUsageSummarySchema>;

/**
 * BE-06 production-shaped usage projection. Live usage/job accounting is not
 * implemented by the backend yet; the adapter exposes configured limits and
 * credential/sponsorship status explicitly and marks live usage unavailable
 * instead of fabricating zero usage or a demo quota.
 */
export const apiUsageLimitSchema = z
  .object({
    provider: credentialProviderSchema,
    dailyUnits: z.number().int().nonnegative(),
    monthlyUnits: z.number().int().nonnegative(),
    concurrencyLimit: z.number().int().nonnegative(),
    enabled: z.boolean(),
  })
  .strict();
export type ApiUsageLimit = z.infer<typeof apiUsageLimitSchema>;

export const apiUsageProviderStatusSchema = z
  .object({
    provider: credentialProviderSchema,
    providerEnabled: z.boolean(),
    providerAvailable: z.boolean(),
    personalCredentialConfigured: z.boolean(),
    personalCredentialUpdatedAt: isoDateSchema.nullable(),
    sponsoredStatus: z.enum(["active", "revoked", "not_granted"]),
    sponsoredEligible: z.boolean(),
    dailyUnits: z.number().int().nullable(),
    monthlyUnits: z.number().int().nullable(),
    concurrencyLimit: z.number().int().nullable(),
  })
  .strict();
export type ApiUsageProviderStatus = z.infer<
  typeof apiUsageProviderStatusSchema
>;

export const apiUserUsageSummarySchema = z
  .object({
    simulated: z.literal(false),
    liveUsageAvailable: z.literal(false),
    period: z.literal("utc_day"),
    limits: z.array(apiUsageLimitSchema).max(2),
    providers: z.array(apiUsageProviderStatusSchema).max(2),
    note: z.string().min(1).max(500),
  })
  .strict();
export type ApiUserUsageSummary = z.infer<typeof apiUserUsageSummarySchema>;

export type AccountUsageSummary = UserUsageSummary | ApiUserUsageSummary;

/* ---------------------------------------------------------------------------
   Export preview (safe, versioned, no keys, locked Stage 2 omitted)
   ------------------------------------------------------------------------- */

export const EXPORT_SCHEMA_VERSION = "symposium.export.v1" as const;

export const accountExportPreviewSchema = z
  .object({
    schemaVersion: z.literal(EXPORT_SCHEMA_VERSION),
    exportedAt: isoDateSchema,
    counts: z
      .object({
        observations: z.number().int().nonnegative(),
        connections: z.number().int().nonnegative(),
        revisions: z.number().int().nonnegative(),
        revealedRevisions: z.number().int().nonnegative(),
        researchEntries: z.number().int().nonnegative(),
        notes: z.number().int().nonnegative(),
        checklists: z.number().int().nonnegative(),
        collections: z.number().int().nonnegative(),
        activityEvents: z.number().int().nonnegative(),
      })
      .strict(),
    excluded: z.array(z.string().max(160)).max(20),
    data: z.record(z.string(), z.unknown()),
  })
  .strict();
export type AccountExportPreview = z.infer<typeof accountExportPreviewSchema>;

/* ---------------------------------------------------------------------------
   Authentication state (mock adapter exposes safe context only)
   ------------------------------------------------------------------------- */

export const authStateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("loading"), account: z.null() }).strict(),
  z.object({ status: z.literal("anonymous"), account: z.null() }).strict(),
  z.object({ status: z.literal("expired"), account: accountSchema.nullable() }).strict(),
  z
    .object({ status: z.literal("authenticated"), account: accountSchema })
    .strict(),
]);
export type AuthState = z.infer<typeof authStateSchema>;

export const passwordResetResultSchema = z.union([
  z
    .object({
      simulated: z.literal(true),
      delivered: z.literal(false),
      message: z.string().min(1).max(500),
    })
    .strict(),
  z
    .object({
      simulated: z.literal(false),
      delivered: z.literal(false),
      accepted: z.literal(true),
      message: z.string().min(1).max(500),
    })
    .strict(),
]);
export type PasswordResetResult = z.infer<typeof passwordResetResultSchema>;
