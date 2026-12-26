/**
 * Mapping between actual BE-02 ... BE-06 backend DTOs and the accepted
 * FE-10/FE-11 application DTOs.
 *
 * Every mapping here is intentionally conservative: unknown server fields are
 * rejected by the contract schemas, missing capabilities produce a typed
 * `unsupported` error instead of mock data, and read-only projections derived
 * from server metadata (for example `displayName = username`) are documented
 * in docs/FE-12A-CONTRACT-COMPATIBILITY.md.
 */
import { z } from "zod";

import {
  PROVIDERS,
  accountSchema,
  apiUserUsageSummarySchema,
  credentialListSchema,
  credentialStatusSchema,
  DEFAULT_USER_PREFERENCES,
  profileStatsSchema,
  sponsorGrantSchema,
  userPreferencesSchema,
  userProfileSchema,
  userSettingsSchema,
  type Account,
  type AccountStatus,
  type ApiUserUsageSummary,
  type CredentialList,
  type CredentialProvider,
  type CredentialStatus,
  type CredentialTestResult,
  type PlatformRole,
  type ProfileStats,
  type SponsorGrant,
  type UserProfile,
  type UserSettings,
} from "@/domain/account";
import {
  adminAuditEventSchema,
  adminAuditMetadataSchema,
  providerConfigSchema,
  type AdminAuditEvent,
  type BackendAdminSponsorGrant,
  type BackendAdminUserCursorPage,
  type ProviderConfig,
} from "@/domain/admin";
import {
  backendAdminAuditEventSchema,
  backendAdminProviderSchema,
  backendAdminSettingsSchema,
  backendAvailabilityItemSchema,
  backendCredentialItemSchema,
  backendCredentialSavedSchema,
  backendCredentialTestSchema,
  backendProfileStatisticsSchema,
  backendSettingsEnvelopeSchema,
  backendSponsorshipSchema,
  backendUsageSchema,
  type BackendGenerationJob,
} from "@/adapters/http/contracts";
import {
  generationJobDtoSchema,
  type GenerationJobDTO,
} from "@/domain/generation";
import {
  isoDateSchema,
  parseContract,
  SymposiumError,
  uuidSchema,
  type UUID,
} from "@/domain/contracts";
import type {
  Profile,
  SessionContext,
} from "@/domain/identity";

type BackendAuditEvent = z.infer<typeof backendAdminAuditEventSchema>;
type BackendSettingsEnvelope = z.infer<typeof backendSettingsEnvelopeSchema>;
type BackendProfileStatistics = z.infer<typeof backendProfileStatisticsSchema>;
type BackendCredentialItem = z.infer<typeof backendCredentialItemSchema>;
type BackendCredentialSaved = z.infer<typeof backendCredentialSavedSchema>;
type BackendAvailabilityItem = z.infer<typeof backendAvailabilityItemSchema>;
type BackendUsage = z.infer<typeof backendUsageSchema>;
type BackendSponsorship = z.infer<typeof backendSponsorshipSchema>;
type BackendAdminProvider = z.infer<typeof backendAdminProviderSchema>;
type BackendAdminSettings = z.infer<typeof backendAdminSettingsSchema>;

export function unsupportedOperation(
  operation: string,
  dependency: string,
): SymposiumError {
  return new SymposiumError(
    "unsupported",
    `${operation} is not available from the accepted backend yet. ${dependency}`,
  );
}

export function toUserProfile(profile: Profile): UserProfile {
  return userProfileSchema.parse({
    ...profile,
    // BE-06 profiles have no writable displayName; username is the truthful
    // server-backed fallback shown by the accepted profile UI.
    displayName: profile.username,
  });
}

export function toAccountFromSession(
  context: SessionContext,
  platformRole: PlatformRole,
): Account {
  const profile = context.profile;
  return accountSchema.parse({
    userId: profile.userId,
    email: profile.email,
    username: profile.username,
    displayName: profile.username,
    workspaceId: context.session.workspaceId,
    workspaceName: context.session.workspaceName,
    platformRole,
    // BE-06 has no account-status field in the session/profile DTO; any active
    // session is server-verified. Disabled/revoked sessions surface as 401 and
    // are handled by session expiry, never by trusting a client role flag.
    status: "active" satisfies AccountStatus,
    version: profile.version,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  });
}

function languageFromLocale(locale: string): "en" | "hi" | "es" {
  const base = locale.toLowerCase().split(/[-_]/)[0];
  if (base === "hi") return "hi";
  if (base === "es") return "es";
  return "en";
}

export function toUserSettings(
  userId: UUID,
  envelope: BackendSettingsEnvelope,
): UserSettings {
  const settings = envelope.settings;
  return userSettingsSchema.parse({
    userId,
    version: envelope.version,
    updatedAt: envelope.updatedAt,
    preferences: {
      language: languageFromLocale(settings.locale),
      generation: {
        providerMode: settings.generation.defaultProviderMode,
        mode: DEFAULT_USER_PREFERENCES.generation.mode,
        cacheReuse: DEFAULT_USER_PREFERENCES.generation.cacheReuse,
        privateContextConsent:
          DEFAULT_USER_PREFERENCES.generation.privateContextConsent,
      },
      notifications: {
        generationComplete:
          DEFAULT_USER_PREFERENCES.notifications.generationComplete,
        weeklyReview: settings.notifications.weeklyDigest,
        checklistReminders:
          DEFAULT_USER_PREFERENCES.notifications.checklistReminders,
      },
      privacy: {
        includeActivityInExport:
          DEFAULT_USER_PREFERENCES.privacy.includeActivityInExport,
        includeRevealedStageTwoInExport:
          DEFAULT_USER_PREFERENCES.privacy.includeRevealedStageTwoInExport,
      },
    },
  });
}

export interface BackendSettingsPatch {
  readonly expectedVersion: number;
  readonly locale?: string;
  readonly generation?: { readonly defaultProviderMode?: "byok" | "sponsored" };
  readonly notifications?: { readonly weeklyDigest?: boolean };
}

/**
 * Compare a full FE-10 preferences draft against the current mapped settings
 * and build a partial BE-06 PATCH. Any changed preference the backend cannot
 * store fails explicitly instead of being silently dropped.
 */
export function buildBackendSettingsPatch(
  current: UserSettings,
  expectedVersion: number,
  nextPreferencesInput: unknown,
): BackendSettingsPatch | null {
  const next = userPreferencesSchema.parse(nextPreferencesInput);
  const currentPreferences = current.preferences;
  const unsupportedFields: string[] = [];

  if (next.generation.mode !== currentPreferences.generation.mode) {
    unsupportedFields.push("generation.mode");
  }
  if (next.generation.cacheReuse !== currentPreferences.generation.cacheReuse) {
    unsupportedFields.push("generation.cacheReuse");
  }
  if (
    next.generation.privateContextConsent !==
    currentPreferences.generation.privateContextConsent
  ) {
    unsupportedFields.push("generation.privateContextConsent");
  }
  if (
    next.notifications.generationComplete !==
    currentPreferences.notifications.generationComplete
  ) {
    unsupportedFields.push("notifications.generationComplete");
  }
  if (
    next.notifications.checklistReminders !==
    currentPreferences.notifications.checklistReminders
  ) {
    unsupportedFields.push("notifications.checklistReminders");
  }
  if (
    next.privacy.includeActivityInExport !==
    currentPreferences.privacy.includeActivityInExport
  ) {
    unsupportedFields.push("privacy.includeActivityInExport");
  }
  if (
    next.privacy.includeRevealedStageTwoInExport !==
    currentPreferences.privacy.includeRevealedStageTwoInExport
  ) {
    unsupportedFields.push("privacy.includeRevealedStageTwoInExport");
  }
  if (unsupportedFields.length > 0) {
    const fieldErrors: Record<string, string[]> = {};
    for (const field of unsupportedFields) {
      fieldErrors[field] = [
        "This preference is not persisted by the current backend contract.",
      ];
    }
    throw new SymposiumError(
      "unsupported",
      `The backend cannot persist these preferences yet: ${unsupportedFields.join(", ")}.`,
      { fieldErrors },
    );
  }

  const patch: {
    expectedVersion: number;
    locale?: string;
    generation?: { defaultProviderMode?: "byok" | "sponsored" };
    notifications?: { weeklyDigest?: boolean };
  } = { expectedVersion };

  if (next.language !== currentPreferences.language) {
    // FE-10's language enum is a safe subset of BE-06's lowercase BCP47-like
    // locale tag; the base language tag round-trips exactly for en/hi/es.
    patch.locale = next.language;
  }
  if (next.generation.providerMode !== currentPreferences.generation.providerMode) {
    patch.generation = { defaultProviderMode: next.generation.providerMode };
  }
  if (
    next.notifications.weeklyReview !==
    currentPreferences.notifications.weeklyReview
  ) {
    patch.notifications = { weeklyDigest: next.notifications.weeklyReview };
  }
  if (
    patch.locale === undefined &&
    patch.generation === undefined &&
    patch.notifications === undefined
  ) {
    return null;
  }
  return patch;
}

export function mapCredentialStatus(
  item: BackendCredentialItem,
  availability: BackendAvailabilityItem | undefined,
): CredentialStatus {
  const enabled =
    item.configured &&
    (availability
      ? availability.available === true && availability.source === "personal"
      : true);
  return credentialStatusSchema.parse({
    provider: item.provider,
    configured: item.configured,
    enabled,
    maskedSuffix: item.maskedSuffix,
    // BE-06 does not persist a credential test status; validation is stateless
    // format/decryption checking and no live connectivity test exists.
    lastTestStatus: "not_tested",
    lastTestedAt: null,
    // BE-06 credential metadata omits the per-credential row version. The
    // accepted UI requires a positive version; 1 is a display-only projection.
    version: 1,
    updatedAt: item.updatedAt,
  });
}

function isSupportedProvider(value: string): value is CredentialProvider {
  return (PROVIDERS as readonly string[]).includes(value);
}

export function toCredentialList(
  items: readonly BackendCredentialItem[],
  availabilityItems: readonly BackendAvailabilityItem[],
): CredentialList {
  const byProvider = new Map(
    availabilityItems.map((item) => [item.provider, item]),
  );
  const statuses: CredentialStatus[] = [];
  for (const provider of PROVIDERS) {
    const item = items.find((candidate) => candidate.provider === provider) ?? {
      provider,
      configured: false,
      maskedSuffix: null,
      updatedAt: null,
    };
    statuses.push(mapCredentialStatus(item, byProvider.get(provider)));
  }
  return credentialListSchema.parse(statuses);
}

export function credentialStatusFromSaved(
  saved: BackendCredentialSaved,
): CredentialStatus {
  return credentialStatusSchema.parse({
    provider: saved.provider,
    configured: true,
    enabled: true,
    maskedSuffix: saved.maskedSuffix,
    lastTestStatus: "not_tested",
    lastTestedAt: null,
    version: 1,
    updatedAt: saved.updatedAt,
  });
}

export function credentialStatusFromRemoved(
  removed: { readonly provider: CredentialProvider },
): CredentialStatus {
  return credentialStatusSchema.parse({
    provider: removed.provider,
    configured: false,
    enabled: false,
    maskedSuffix: null,
    lastTestStatus: "not_tested",
    lastTestedAt: null,
    version: 1,
    updatedAt: null,
  });
}

export function toCredentialTestResult(
  provider: CredentialProvider,
  response: z.infer<typeof backendCredentialTestSchema>,
  testedAt: string,
): CredentialTestResult {
  const timestamp = isoDateSchema.parse(testedAt);
  const message = response.formatValid
    ? response.stored
      ? "Stored credential format/decryption validated. Connectivity was not tested and no provider request was made."
      : "Credential format validated without storing it. Connectivity was not tested and no provider request was made."
    : "Credential format validation failed. No provider request was made.";
  return {
    provider,
    simulated: false,
    formatValid: response.formatValid,
    stored: response.stored,
    connectivityTested: false,
    status: response.formatValid ? "format_valid" : "format_invalid",
    message,
    testedAt: timestamp,
  };
}

function findAvailability(
  items: readonly BackendAvailabilityItem[],
  provider: CredentialProvider,
): BackendAvailabilityItem | undefined {
  return items.find((item) => item.provider === provider);
}

export function toApiUsageSummary(input: {
  readonly usage: BackendUsage;
  readonly sponsorship: BackendSponsorship;
  readonly availability: readonly BackendAvailabilityItem[];
}): ApiUserUsageSummary {
  const providers = PROVIDERS.map((provider) => {
    const limit = input.usage.limits.find((item) => item.provider === provider);
    const availability = findAvailability(input.availability, provider);
    const credential = input.usage.personalCredentials.find(
      (item) => item.provider === provider,
    );
    const grant = input.sponsorship.grants.find(
      (item) => item.provider === provider,
    );
    const providerPolicy = input.sponsorship.providers.find(
      (item) => item.provider === provider,
    );
    const sponsoredStatus: "active" | "revoked" | "not_granted" = grant
      ? grant.active
        ? "active"
        : "revoked"
      : "not_granted";
    return {
      provider,
      providerEnabled:
        (limit?.enabled ?? false) &&
        availability?.reason !== "provider_disabled",
      providerAvailable: availability?.available ?? false,
      personalCredentialConfigured: credential?.configured ?? false,
      personalCredentialUpdatedAt: credential?.updatedAt ?? null,
      sponsoredStatus,
      sponsoredEligible:
        providerPolicy?.sponsoredEligible ?? input.sponsorship.eligible,
      dailyUnits: grant?.dailyUnits ?? null,
      monthlyUnits: grant?.monthlyUnits ?? null,
      concurrencyLimit: grant?.concurrencyLimit ?? null,
    };
  });
  return apiUserUsageSummarySchema.parse({
    simulated: false,
    liveUsageAvailable: false,
    period: "utc_day",
    limits: input.usage.limits
      .filter((limit) => isSupportedProvider(limit.provider))
      .map((limit) => ({ ...limit })),
    providers,
    note: "Live provider usage and job accounting are not implemented by the backend yet. Configured limits, credentials and sponsorship status are shown; no usage numbers are fabricated.",
  });
}

function readCount(
  value:
    | number
    | Record<string, unknown>
    | undefined,
  keys: readonly string[],
): number | null {
  if (typeof value === "number") return value;
  if (!value) return null;
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 0) {
      return candidate;
    }
  }
  return null;
}

function requireCount(label: string, value: number | null): number {
  if (value === null) {
    throw new SymposiumError(
      "internal",
      `The server returned an incomplete profile statistics payload (${label}).`,
    );
  }
  return value;
}

/**
 * Project BE-06 ProfileStatistics categories onto the accepted FE-10 stat
 * counters (active observations/connections/notes/checklists/collections).
 */
export function toProfileStats(input: unknown): ProfileStats {
  const stats = backendProfileStatisticsSchema.parse(input) as BackendProfileStatistics;
  const observationsBucket = stats.observations;
  const connectionsBucket = stats.connections;

  const selfObservations =
    readCount(observationsBucket, ["selfObservations", "self"]) ?? 0;
  const rawFormalObservations = readCount(observationsBucket, [
    "formal",
    "activeFormal",
  ]);
  const activeObservations = readCount(observationsBucket, ["active"]);
  const observations =
    rawFormalObservations ??
    (activeObservations !== null
      ? Math.max(activeObservations - selfObservations, 0)
      : null);

  const selfStrings = readCount(connectionsBucket, ["selfStrings", "self"]) ?? 0;
  const structuredConnections = readCount(connectionsBucket, [
    "structured",
    "activeStructured",
  ]);
  const activeConnections = readCount(connectionsBucket, ["active"]);
  const connections =
    structuredConnections ??
    (activeConnections !== null
      ? Math.max(activeConnections - selfStrings, 0)
      : null);

  const researchEntries = readCount(stats.researchEntries, [
    "active",
    "total",
  ]);
  const notes = readCount(stats.notes, ["active", "total"]);
  const checklists = readCount(stats.checklists, ["active", "total"]);
  const collections = readCount(stats.collections, ["active", "total"]);

  return profileStatsSchema.parse({
    observations: requireCount("observations", observations),
    selfObservations,
    connections: requireCount("connections", connections),
    selfStrings,
    researchEntries: requireCount("researchEntries", researchEntries),
    notes: requireCount("notes", notes),
    checklists: requireCount("checklists", checklists),
    collections: requireCount("collections", collections),
  });
}

export function toAdminProviderConfig(
  provider: BackendAdminProvider,
  settings: BackendAdminSettings,
): ProviderConfig {
  return providerConfigSchema.parse({
    provider: provider.provider,
    enabled: provider.enabled,
    sponsoredEnabled: provider.sponsoredEnabled,
    credentialConfigured: provider.credentialConfigured,
    maskedSuffix: provider.maskedSuffix,
    lastTestStatus: "not_tested",
    lastTestedAt: null,
    version: settings.version,
    settingsVersion: settings.version,
    credentialVersion: provider.credentialVersion,
    updatedBy: null,
    updatedAt: provider.credentialUpdatedAt ?? settings.updatedAt,
  });
}

function primitiveAuditValue(value: unknown): string | number | boolean | null {
  if (value === null) return null;
  if (typeof value === "string") return value.slice(0, 240);
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "boolean") return value;
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === "string" ? serialized.slice(0, 240) : null;
  } catch {
    return null;
  }
}

export function toAdminAuditEvent(event: BackendAuditEvent): AdminAuditEvent {
  const metadata: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(event.metadata)) {
    metadata[key.slice(0, 64)] = primitiveAuditValue(value);
  }
  return adminAuditEventSchema.parse({
    id: event.id,
    actorId: event.actorId,
    action: event.action,
    targetType: event.targetType,
    targetId: event.targetId,
    metadata: adminAuditMetadataSchema.parse(metadata),
    createdAt: event.createdAt,
  });
}

export interface PolicyRowLike {
  readonly userId: UUID | null;
  readonly provider: CredentialProvider | null;
  readonly dailyUnits: number;
  readonly monthlyUnits: number;
  readonly concurrencyLimit: number;
  readonly enabled: boolean;
}

/**
 * BE-06 effective policy precedence: (user, provider) > (user, all) >
 * (global, provider) > (global, all). Used only when a sponsorship grant has
 * nullable limits that inherit configured defaults.
 */
export function resolveEffectivePolicyLimits(
  rows: readonly PolicyRowLike[],
  userId: UUID,
  provider: CredentialProvider,
): { dailyUnits: number; monthlyUnits: number; concurrencyLimit: number } | null {
  const candidates: (PolicyRowLike | undefined)[] = [
    rows.find((row) => row.userId === userId && row.provider === provider),
    rows.find((row) => row.userId === userId && row.provider === null),
    rows.find((row) => row.userId === null && row.provider === provider),
    rows.find((row) => row.userId === null && row.provider === null),
  ];
  const match = candidates.find((row): row is PolicyRowLike => row !== undefined);
  if (!match) return null;
  return {
    dailyUnits: match.dailyUnits,
    monthlyUnits: match.monthlyUnits,
    concurrencyLimit: match.concurrencyLimit,
  };
}

export function toSponsorGrant(
  grant: BackendAdminSponsorGrant,
  actorId: UUID,
  defaults: { dailyUnits: number; monthlyUnits: number; concurrencyLimit: number } | null,
): SponsorGrant {
  const dailyUnits = grant.dailyUnits ?? defaults?.dailyUnits ?? null;
  const monthlyUnits = grant.monthlyUnits ?? defaults?.monthlyUnits ?? null;
  const concurrencyLimit =
    grant.concurrencyLimit ?? defaults?.concurrencyLimit ?? null;
  if (
    dailyUnits === null ||
    monthlyUnits === null ||
    concurrencyLimit === null
  ) {
    throw unsupportedOperation(
      "Sponsorship grant mapping",
      "The backend returned inherited limits but no effective usage policy row was available.",
    );
  }
  if (
    dailyUnits < 1 ||
    monthlyUnits < 1 ||
    concurrencyLimit < 1 ||
    monthlyUnits < dailyUnits
  ) {
    throw unsupportedOperation(
      "Sponsorship grant mapping",
      "The effective backend limits are zero or inconsistent with the accepted grant DTO.",
    );
  }
  // BE-06 does not expose grantedBy/createdAt on sponsor grant responses;
  // actorId is the verified admin performing the mutation (never trusted for
  // authorization) and updatedAt is the only server-provided timestamp.
  return sponsorGrantSchema.parse({
    userId: grant.userId,
    provider: grant.provider,
    active: grant.active,
    dailyUnits,
    monthlyUnits,
    concurrencyLimit,
    version: grant.version,
    grantedBy: actorId,
    createdAt: grant.updatedAt,
    updatedAt: grant.updatedAt,
  });
}

export function toNativeAdminUserPage(
  page: {
    readonly items: readonly {
      readonly userId: UUID;
      readonly username: string;
      readonly createdAt: string;
      readonly updatedAt: string;
      readonly isAdmin: boolean;
      readonly activeSponsorships: readonly CredentialProvider[];
    }[];
    readonly nextCursor: string | null;
  },
): BackendAdminUserCursorPage {
  return {
    items: page.items.map((item) => ({
      ...item,
      activeSponsorships: item.activeSponsorships.filter(isSupportedProvider),
    })),
    nextCursor: page.nextCursor,
  };
}

export function ensureUuid(value: string, label = "identifier"): UUID {
  return parseContract(uuidSchema, value, label) as UUID;
}

/**
 * Maps an AI-03 safe backend job projection to the application DTO without
 * inventing a revision id, cache content or progress percentage. Backend
 * lifecycle states are projected verbatim; `attempt`/`createdAt` are additive
 * safe metadata when present on the response.
 */
export function toGenerationJobDto(job: BackendGenerationJob): GenerationJobDTO {
  const attempt =
    job.attempt !== undefined && job.attempt > 0
      ? Math.min(job.attempt, job.maxAttempts ?? job.attempt)
      : 1;
  const maxAttempts = Math.max(job.maxAttempts ?? attempt, attempt);
  const cacheHit = job.cacheHit === true;
  return parseContract(
    generationJobDtoSchema,
    {
      id: job.id,
      state: job.state,
      operation: job.operation,
      target: job.target,
      result: job.result,
      safeErrorCode: job.safeErrorCode,
      retryable: job.retryable,
      updatedAt: job.updatedAt,
      createdAt: job.createdAt ?? job.updatedAt,
      revisionId: null,
      attempt,
      maxAttempts,
      ...(cacheHit ? { cacheStatus: "hit" as const } : {}),
    },
    "generation job",
  );
}
