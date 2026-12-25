/**
 * Symposium browser-safe account domain contracts.
 *
 * FE-10/FE-11 application DTOs (profile, settings, credentials, sponsorship,
 * usage, export, auth state) plus the accepted BE-06 backend contracts
 * (provider policy, usage policy, administration and audit). Credential values
 * are write-only; protected attributes are never part of profile/settings.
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

/* ---------------------------------------------------------------------------
   Providers
   ------------------------------------------------------------------------- */

export const providerSchema = z.enum(["exa", "groq"]);
export type Provider = z.infer<typeof providerSchema>;

export const providerModeSchema = z.enum(["byok", "sponsored"]);
export type ProviderMode = z.infer<typeof providerModeSchema>;

export const PROVIDERS: readonly Provider[] = ["exa", "groq"];

/* ---------------------------------------------------------------------------
   Settings (profiles.preferences)
   ------------------------------------------------------------------------- */

export const themeSchema = z.enum(["obsidian", "pearl", "sand"]);
export type Theme = z.infer<typeof themeSchema>;

export const localeSchema = z
  .string()
  .max(35)
  .regex(
    /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/,
    "Locale must be a lowercase language tag such as en or en-GB.",
  );

export const appearanceSettingsSchema = z
  .object({ theme: themeSchema })
  .strict();
export type AppearanceSettings = z.infer<typeof appearanceSettingsSchema>;

export const generationSettingsSchema = z
  .object({
    defaultProviderMode: providerModeSchema,
    language: z.string().min(2).max(35).nullable(),
  })
  .strict();
export type GenerationSettings = z.infer<typeof generationSettingsSchema>;

export const notificationSettingsSchema = z
  .object({
    productUpdates: z.boolean(),
    researchComplete: z.boolean(),
    weeklyDigest: z.boolean(),
  })
  .strict();
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

export const settingsSchema = z
  .object({
    schemaVersion: z.literal(1),
    appearance: appearanceSettingsSchema,
    locale: localeSchema,
    generation: generationSettingsSchema,
    notifications: notificationSettingsSchema,
  })
  .strict();
export type Settings = z.infer<typeof settingsSchema>;

/** Partial stored preferences: the database default `{"schemaVersion":1}` is valid. */
export const storedPreferencesSchema = z
  .object({
    schemaVersion: z.literal(1),
    appearance: appearanceSettingsSchema.optional(),
    locale: localeSchema.optional(),
    generation: z
      .object({
        defaultProviderMode: providerModeSchema.optional(),
        language: z.string().min(2).max(35).nullable().optional(),
      })
      .strict()
      .optional(),
    notifications: z
      .object({
        productUpdates: z.boolean().optional(),
        researchComplete: z.boolean().optional(),
        weeklyDigest: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type StoredPreferences = z.infer<typeof storedPreferencesSchema>;

export function defaultSettings(): Settings {
  return {
    schemaVersion: 1,
    appearance: { theme: "obsidian" },
    locale: "en",
    generation: { defaultProviderMode: "byok", language: null },
    notifications: {
      productUpdates: false,
      researchComplete: false,
      weeklyDigest: false,
    },
  };
}

export function mergeStoredSettings(stored: unknown): Settings {
  const parsed = storedPreferencesSchema.parse(stored);
  const defaults = defaultSettings();
  return settingsSchema.parse({
    schemaVersion: 1,
    appearance: {
      theme: parsed.appearance?.theme ?? defaults.appearance.theme,
    },
    locale: parsed.locale ?? defaults.locale,
    generation: {
      defaultProviderMode:
        parsed.generation?.defaultProviderMode ??
        defaults.generation.defaultProviderMode,
      language:
        parsed.generation && "language" in parsed.generation
          ? (parsed.generation.language ?? null)
          : defaults.generation.language,
    },
    notifications: {
      productUpdates:
        parsed.notifications?.productUpdates ??
        defaults.notifications.productUpdates,
      researchComplete:
        parsed.notifications?.researchComplete ??
        defaults.notifications.researchComplete,
      weeklyDigest:
        parsed.notifications?.weeklyDigest ?? defaults.notifications.weeklyDigest,
    },
  });
}

export const settingsPatchSchema = z
  .object({
    expectedVersion: versionSchema,
    appearance: z
      .object({ theme: themeSchema.optional() })
      .strict()
      .optional(),
    locale: localeSchema.optional(),
    generation: z
      .object({
        defaultProviderMode: providerModeSchema.optional(),
        language: z.string().min(2).max(35).nullable().optional(),
      })
      .strict()
      .optional(),
    notifications: z
      .object({
        productUpdates: z.boolean().optional(),
        researchComplete: z.boolean().optional(),
        weeklyDigest: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.appearance !== undefined ||
      value.locale !== undefined ||
      value.generation !== undefined ||
      value.notifications !== undefined,
    { message: "At least one settings field is required." },
  );
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export function applySettingsPatch(stored: unknown, patch: SettingsPatch): Settings {
  const current = mergeStoredSettings(stored);
  return settingsSchema.parse({
    schemaVersion: 1,
    appearance: {
      theme: patch.appearance?.theme ?? current.appearance.theme,
    },
    locale: patch.locale ?? current.locale,
    generation: {
      defaultProviderMode:
        patch.generation?.defaultProviderMode ??
        current.generation.defaultProviderMode,
      language:
        patch.generation && "language" in patch.generation
          ? (patch.generation.language ?? null)
          : current.generation.language,
    },
    notifications: {
      productUpdates:
        patch.notifications?.productUpdates ??
        current.notifications.productUpdates,
      researchComplete:
        patch.notifications?.researchComplete ??
        current.notifications.researchComplete,
      weeklyDigest:
        patch.notifications?.weeklyDigest ?? current.notifications.weeklyDigest,
    },
  });
}

export const settingsEnvelopeSchema = z
  .object({
    version: versionSchema,
    settings: settingsSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type SettingsEnvelope = z.infer<typeof settingsEnvelopeSchema>;

/* ---------------------------------------------------------------------------
   Profile statistics
   ------------------------------------------------------------------------- */

const countSchema = z.number().int().nonnegative();

export const profileStatisticsSchema = z
  .object({
    observations: z
      .object({
        total: countSchema,
        active: countSchema,
        archived: countSchema,
        formal: countSchema,
        self: countSchema,
      })
      .strict(),
    connections: z
      .object({
        total: countSchema,
        active: countSchema,
        archived: countSchema,
        structured: countSchema,
        selfStrings: countSchema,
      })
      .strict(),
    researchEntries: z.object({ total: countSchema }).strict(),
    notes: z
      .object({
        total: countSchema,
        active: countSchema,
        archived: countSchema,
      })
      .strict(),
    checklists: z
      .object({
        total: countSchema,
        active: countSchema,
        archived: countSchema,
        itemsTotal: countSchema,
        itemsOpen: countSchema,
        itemsCompleted: countSchema,
      })
      .strict(),
    collections: z
      .object({
        total: countSchema,
        active: countSchema,
        archived: countSchema,
      })
      .strict(),
    sources: z.object({ total: countSchema }).strict(),
    attachments: z.object({ ready: countSchema }).strict(),
    activity: z
      .object({
        total: countSchema,
        lastActivityAt: isoDateSchema.nullable(),
      })
      .strict(),
    generatedAt: isoDateSchema,
  })
  .strict();
export type ProfileStatistics = z.infer<typeof profileStatisticsSchema>;

/* ---------------------------------------------------------------------------
   Personal credentials
   ------------------------------------------------------------------------- */

export const credentialMetadataSchema = z
  .object({
    provider: providerSchema,
    configured: z.boolean(),
    maskedSuffix: z.string().max(8).nullable(),
    updatedAt: isoDateSchema.nullable(),
  })
  .strict();
export type CredentialMetadata = z.infer<typeof credentialMetadataSchema>;

export const providerCredentialListSchema = z
  .object({
    items: z.array(credentialMetadataSchema),
    total: countSchema,
  })
  .strict();
export type ProviderCredentialList = z.infer<typeof providerCredentialListSchema>;

/**
 * Write-only API key input. Keys are trimmed once and must be printable ASCII
 * without whitespace/control characters. Provider-specific bounds are applied
 * by `validateApiKeyForProvider`.
 */
export const providerApiKeySchema = z
  .string()
  .trim()
  .min(8, "API key must be at least 8 characters.")
  .max(512, "API key must be at most 512 characters.")
  .refine(
    (value) => /^[\x21-\x7e]+$/.test(value),
    "API key must contain printable ASCII characters without whitespace.",
  );

export const credentialInputSchema = z
  .object({
    apiKey: providerApiKeySchema,
    expectedVersion: versionSchema.optional(),
  })
  .strict();
export type CredentialInput = z.infer<typeof credentialInputSchema>;

export const credentialTestInputSchema = z
  .object({ apiKey: providerApiKeySchema.optional() })
  .strict();
export type CredentialTestInput = z.infer<typeof credentialTestInputSchema>;

export const providerCredentialTestResultSchema = z
  .object({
    provider: providerSchema,
    formatValid: z.literal(true),
    stored: z.boolean(),
    connectivityTested: z.literal(false),
  })
  .strict();
export type ProviderCredentialTestResult = z.infer<typeof providerCredentialTestResultSchema>;

export const availabilityReasonSchema = z.enum([
  "provider_disabled",
  "usage_policy_disabled",
  "sponsored_disabled",
  "sponsorship_not_active",
  "sponsored_credential_unavailable",
  "personal_credential_unavailable",
]);
export type AvailabilityReason = z.infer<typeof availabilityReasonSchema>;

export const credentialAvailabilitySchema = z
  .object({
    provider: providerSchema,
    available: z.boolean(),
    source: z.enum(["personal", "sponsored"]).nullable(),
    reason: availabilityReasonSchema.nullable(),
  })
  .strict();
export type CredentialAvailability = z.infer<typeof credentialAvailabilitySchema>;

export const credentialAvailabilityListSchema = z
  .object({
    items: z.array(credentialAvailabilitySchema),
    total: countSchema,
  })
  .strict();
export type CredentialAvailabilityList = z.infer<
  typeof credentialAvailabilityListSchema
>;

/* ---------------------------------------------------------------------------
   Sponsorship and usage summaries
   ------------------------------------------------------------------------- */

export const sponsorshipGrantSchema = z
  .object({
    provider: providerSchema,
    active: z.boolean(),
    dailyUnits: countSchema.nullable(),
    monthlyUnits: countSchema.nullable(),
    concurrencyLimit: countSchema.nullable(),
    updatedAt: isoDateSchema,
  })
  .strict();
export type SponsorshipGrant = z.infer<typeof sponsorshipGrantSchema>;

export const sponsorshipProviderSchema = z
  .object({
    provider: providerSchema,
    sponsoredEligible: z.boolean(),
    reason: availabilityReasonSchema.nullable(),
  })
  .strict();
export type SponsorshipProvider = z.infer<typeof sponsorshipProviderSchema>;

export const sponsorshipSchema = z
  .object({
    eligible: z.boolean(),
    grants: z.array(sponsorshipGrantSchema),
    providers: z.array(sponsorshipProviderSchema),
  })
  .strict();
export type Sponsorship = z.infer<typeof sponsorshipSchema>;

export const usageLimitSchema = z
  .object({
    provider: providerSchema,
    dailyUnits: countSchema,
    monthlyUnits: countSchema,
    concurrencyLimit: countSchema,
    enabled: z.boolean(),
  })
  .strict();
export type UsageLimit = z.infer<typeof usageLimitSchema>;

export const usagePersonalCredentialSchema = z
  .object({
    provider: providerSchema,
    configured: z.boolean(),
    updatedAt: isoDateSchema.nullable(),
  })
  .strict();

export const usageSponsoredGrantSchema = z
  .object({
    provider: providerSchema,
    active: z.boolean(),
    dailyUnits: countSchema.nullable(),
    monthlyUnits: countSchema.nullable(),
    concurrencyLimit: countSchema.nullable(),
  })
  .strict();

export const usageSummarySchema = z
  .object({
    liveUsageAvailable: z.literal(false),
    period: z.literal("utc_day"),
    limits: z.array(usageLimitSchema),
    personalCredentials: z.array(usagePersonalCredentialSchema),
    sponsoredGrants: z.array(usageSponsoredGrantSchema),
  })
  .strict();
export type UsageSummary = z.infer<typeof usageSummarySchema>;

/* ---------------------------------------------------------------------------
   Administration
   ------------------------------------------------------------------------- */

export const adminContextSchema = z
  .object({
    userId: uuidSchema,
    role: z.literal("admin"),
  })
  .strict();
export type AdminContext = z.infer<typeof adminContextSchema>;

const pageQuerySchema = z
  .object({
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

export const adminListQuerySchema = pageQuerySchema;
export const adminSponsorListQuerySchema = z
  .object({
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    provider: providerSchema.optional(),
    userId: uuidSchema.optional(),
  })
  .strict();
export const adminAuditQuerySchema = z
  .object({
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    action: z.string().min(1).max(80).optional(),
    targetType: z.string().min(1).max(64).optional(),
  })
  .strict();

export const adminUserSummarySchema = z
  .object({
    userId: uuidSchema,
    username: z.string().min(1).max(64),
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
    isAdmin: z.boolean(),
    activeSponsorships: z.array(providerSchema),
  })
  .strict();
export type AdminUserSummary = z.infer<typeof adminUserSummarySchema>;

export const adminUserListSchema = z
  .object({
    items: z.array(adminUserSummarySchema),
    nextCursor: z.string().nullable(),
  })
  .strict();
export type AdminUserList = z.infer<typeof adminUserListSchema>;

export const adminSponsorGrantSchema = z
  .object({
    userId: uuidSchema,
    username: z.string().min(1).max(64).nullable(),
    provider: providerSchema,
    active: z.boolean(),
    dailyUnits: countSchema.nullable(),
    monthlyUnits: countSchema.nullable(),
    concurrencyLimit: countSchema.nullable(),
    version: versionSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type AdminSponsorGrant = z.infer<typeof adminSponsorGrantSchema>;

export const adminSponsorGrantListSchema = z
  .object({
    items: z.array(adminSponsorGrantSchema),
    nextCursor: z.string().nullable(),
  })
  .strict();
export type AdminSponsorGrantList = z.infer<typeof adminSponsorGrantListSchema>;

export const sponsorGrantInputSchema = z
  .object({
    provider: providerSchema,
    active: z.boolean(),
    dailyUnits: countSchema.nullable().optional(),
    monthlyUnits: countSchema.nullable().optional(),
    concurrencyLimit: countSchema.nullable().optional(),
    expectedVersion: versionSchema.optional(),
  })
  .strict();
export type SponsorGrantInput = z.infer<typeof sponsorGrantInputSchema>;

export const providerPolicyEntrySchema = z
  .object({
    enabled: z.boolean(),
    sponsoredEnabled: z.boolean(),
  })
  .strict();

export const providerPolicySchema = z
  .object({
    schemaVersion: z.literal(1),
    exa: providerPolicyEntrySchema,
    groq: providerPolicyEntrySchema,
  })
  .strict();
export type ProviderPolicy = z.infer<typeof providerPolicySchema>;

export const adminSettingsSchema = z
  .object({
    providers: providerPolicySchema,
    version: versionSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type AdminSettings = z.infer<typeof adminSettingsSchema>;

export const adminSettingsPatchSchema = z
  .object({
    expectedVersion: versionSchema,
    providers: z
      .object({
        exa: z
          .object({
            enabled: z.boolean().optional(),
            sponsoredEnabled: z.boolean().optional(),
          })
          .strict()
          .optional(),
        groq: z
          .object({
            enabled: z.boolean().optional(),
            sponsoredEnabled: z.boolean().optional(),
          })
          .strict()
          .optional(),
      })
      .strict(),
  })
  .strict()
  .refine((value) => {
    const exa = value.providers.exa;
    const groq = value.providers.groq;
    const defined = (entry?: { enabled?: boolean; sponsoredEnabled?: boolean }) =>
      entry !== undefined &&
      (entry.enabled !== undefined || entry.sponsoredEnabled !== undefined);
    return defined(exa) || defined(groq);
  }, { message: "At least one provider policy field is required." });
export type AdminSettingsPatch = z.infer<typeof adminSettingsPatchSchema>;

export function applyProviderPolicyPatch(
  current: ProviderPolicy,
  patch: AdminSettingsPatch,
): ProviderPolicy {
  return providerPolicySchema.parse({
    schemaVersion: 1,
    exa: {
      enabled: patch.providers.exa?.enabled ?? current.exa.enabled,
      sponsoredEnabled:
        patch.providers.exa?.sponsoredEnabled ?? current.exa.sponsoredEnabled,
    },
    groq: {
      enabled: patch.providers.groq?.enabled ?? current.groq.enabled,
      sponsoredEnabled:
        patch.providers.groq?.sponsoredEnabled ?? current.groq.sponsoredEnabled,
    },
  });
}

export const adminProviderStatusSchema = z
  .object({
    provider: providerSchema,
    enabled: z.boolean(),
    sponsoredEnabled: z.boolean(),
    credentialConfigured: z.boolean(),
    maskedSuffix: z.string().max(8).nullable(),
    credentialUpdatedAt: isoDateSchema.nullable(),
    credentialVersion: versionSchema.nullable(),
  })
  .strict();
export type AdminProviderStatus = z.infer<typeof adminProviderStatusSchema>;

export const adminProviderStatusListSchema = z
  .object({
    items: z.array(adminProviderStatusSchema),
    total: countSchema,
  })
  .strict();
export type AdminProviderStatusList = z.infer<
  typeof adminProviderStatusListSchema
>;

export const adminProviderCredentialResultSchema = z
  .object({
    provider: providerSchema,
    configured: z.boolean(),
    maskedSuffix: z.string().max(8).nullable(),
    updatedAt: isoDateSchema.nullable(),
    version: versionSchema.nullable(),
  })
  .strict();
export type AdminProviderCredentialResult = z.infer<
  typeof adminProviderCredentialResultSchema
>;

export const adminProviderPatchSchema = z
  .object({
    expectedVersion: versionSchema,
    enabled: z.boolean().optional(),
    sponsoredEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) => value.enabled !== undefined || value.sponsoredEnabled !== undefined,
    { message: "At least one provider flag is required." },
  );
export type AdminProviderPatch = z.infer<typeof adminProviderPatchSchema>;

export const usagePolicySchema = z
  .object({
    id: uuidSchema,
    userId: uuidSchema.nullable(),
    provider: providerSchema.nullable(),
    dailyUnits: countSchema,
    monthlyUnits: countSchema,
    concurrencyLimit: countSchema,
    enabled: z.boolean(),
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type UsagePolicy = z.infer<typeof usagePolicySchema>;

export const usagePolicyListSchema = z
  .object({
    items: z.array(usagePolicySchema),
    nextCursor: z.string().nullable(),
  })
  .strict();
export type UsagePolicyList = z.infer<typeof usagePolicyListSchema>;

export const usagePolicyInputSchema = z
  .object({
    userId: uuidSchema.nullable().optional(),
    provider: providerSchema.nullable().optional(),
    dailyUnits: countSchema,
    monthlyUnits: countSchema,
    concurrencyLimit: countSchema,
    enabled: z.boolean(),
    expectedVersion: versionSchema.optional(),
  })
  .strict();
export type UsagePolicyInput = z.infer<typeof usagePolicyInputSchema>;

export const auditEventSchema = z
  .object({
    id: uuidSchema,
    actorId: uuidSchema,
    action: z.string().min(1).max(80),
    targetType: z.string().min(1).max(64),
    targetId: uuidSchema.nullable(),
    metadata: z.record(z.string(), z.unknown()),
    createdAt: isoDateSchema,
  })
  .strict();
export type AuditEvent = z.infer<typeof auditEventSchema>;

export const auditEventListSchema = z
  .object({
    items: z.array(auditEventSchema),
    nextCursor: z.string().nullable(),
  })
  .strict();
export type AuditEventList = z.infer<typeof auditEventListSchema>;

export const adminUsageSummarySchema = z
  .object({
    liveUsageAvailable: z.literal(false),
    period: z.literal("utc_day"),
    usageRecords: z.array(z.unknown()).max(0),
    configuredPolicyCount: countSchema,
    activeSponsorGrantCount: countSchema,
    configuredProviderCredentialCount: countSchema,
  })
  .strict();
export type AdminUsageSummary = z.infer<typeof adminUsageSummarySchema>;

export const adminHealthSchema = z
  .object({
    status: z.literal("ok"),
    checkedAt: isoDateSchema,
    liveAiWorker: z.literal("not_configured"),
    usageAccountingEnabled: z.literal(false),
  })
  .strict();
export type AdminHealth = z.infer<typeof adminHealthSchema>;

export const adminJobsSchema = z
  .object({
    available: z.literal(false),
    items: z.array(z.unknown()).max(0),
    nextCursor: z.literal(null),
  })
  .strict();
export type AdminJobs = z.infer<typeof adminJobsSchema>;