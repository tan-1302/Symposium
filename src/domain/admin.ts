/**
 * FE-11 administrative contracts. All DTOs are safe projections: no private
 * research content, raw prompts, credential values, tokens or encryption
 * material. Administrator authorization is verified server-side (mock
 * repository) in addition to the protected route.
 */
import { z } from "zod";

import {
  isoDateSchema,
  uuidSchema,
  versionSchema,
} from "@/domain/contracts";
import {
  accountStatusSchema,
  credentialProviderSchema,
  credentialTestStatusSchema,
  platformRoleSchema,
  sponsorGrantSchema,
} from "@/domain/account";
import {
  generationJobStates,
  generationOperationSchema,
  generationOperations,
} from "@/domain/generation";

export const adminDatasets = ["accounts", "audit"] as const;
export type AdminDataset = (typeof adminDatasets)[number];

export const adminRevisionSchema = z
  .object({
    kind: z.literal("admin-revision"),
    dataset: z.enum(adminDatasets),
    revision: z.number().int().nonnegative(),
    updatedAt: isoDateSchema,
  })
  .strict();
export type AdminRevision = z.infer<typeof adminRevisionSchema>;

export const providerConfigSchema = z
  .object({
    provider: credentialProviderSchema,
    enabled: z.boolean(),
    sponsoredEnabled: z.boolean().optional(),
    credentialConfigured: z.boolean(),
    maskedSuffix: z.string().max(64).nullable(),
    lastTestStatus: credentialTestStatusSchema,
    lastTestedAt: isoDateSchema.nullable(),
    version: versionSchema,
    /** BE-06 provider policy version (PATCH /admin/providers/{provider}). */
    settingsVersion: versionSchema.optional(),
    /** BE-06 sponsored credential row version, null when none exists. */
    credentialVersion: versionSchema.nullable().optional(),
    updatedBy: uuidSchema.nullable(),
    updatedAt: isoDateSchema,
  })
  .strict();
export type ProviderConfig = z.infer<typeof providerConfigSchema>;

export const adminAuditActions = [
  "user.registered",
  "user.disabled",
  "user.enabled",
  "sponsorship.granted",
  "sponsorship.revoked",
  "provider.enabled",
  "provider.disabled",
  "provider.credential_configured",
  "provider.credential_removed",
  "provider.credential_tested_simulated",
  "usage_policy.updated",
] as const;

/** Audit actions implemented by BE-06 (`private.audit_logs`, §1.10). */
export const backendAdminAuditActions = [
  "credential.personal.configured",
  "credential.personal.replaced",
  "credential.personal.removed",
  "provider.credential.configured",
  "provider.credential.replaced",
  "provider.credential.revoked",
  "sponsor.granted",
  "sponsor.updated",
  "sponsor.revoked",
  "admin.settings.updated",
] as const;

export const adminAuditActionSchema = z.union([
  z.enum(adminAuditActions),
  z.enum(backendAdminAuditActions),
]);
export type AdminAuditAction = z.infer<typeof adminAuditActionSchema>;

export const adminAuditTargetTypeSchema = z.enum([
  "user",
  "sponsor_grant",
  "provider",
  "usage_policy",
]);

/**
 * Redacted audit metadata: primitive values only. Credential values, tokens,
 * prompts and private research content must never be placed here.
 */
export const adminAuditMetadataSchema = z.record(
  z.string().max(64),
  z.union([z.string().max(240), z.number().finite(), z.boolean(), z.null()]),
);

export const adminAuditEventSchema = z
  .object({
    id: uuidSchema,
    actorId: uuidSchema,
    action: adminAuditActionSchema,
    targetType: z.union([adminAuditTargetTypeSchema, z.string().min(1).max(64)]),
    targetId: z.string().min(1).max(128).nullable(),
    metadata: adminAuditMetadataSchema,
    createdAt: isoDateSchema,
  })
  .strict();
export type AdminAuditEvent = z.infer<typeof adminAuditEventSchema>;

export const adminUserSummarySchema = z
  .object({
    id: uuidSchema,
    userId: uuidSchema,
    email: z.string().min(3).max(254),
    username: z.string().min(1).max(64),
    displayName: z.string().min(1).max(120),
    workspaceId: uuidSchema,
    workspaceName: z.string().min(1).max(120),
    platformRole: platformRoleSchema,
    status: accountStatusSchema,
    version: versionSchema,
    sponsorships: z.array(sponsorGrantSchema),
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type AdminUserSummary = z.infer<typeof adminUserSummarySchema>;

export const adminUsersQuerySchema = z
  .object({
    q: z.string().trim().max(160).optional(),
    status: z.enum(["all", "active", "disabled"]).optional(),
    sponsorship: z.enum(["all", "sponsored", "unsponsored"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().nonnegative().optional(),
  })
  .strict();

export const adminUserListSchema = z
  .object({
    items: z.array(adminUserSummarySchema),
    total: z.number().int().nonnegative(),
    revision: z.number().int().nonnegative(),
  })
  .strict();
export type AdminUserList = z.infer<typeof adminUserListSchema>;

export const adminSetUserStatusInputSchema = z
  .object({
    userId: uuidSchema,
    expectedVersion: versionSchema,
    status: accountStatusSchema,
  })
  .strict();
export type AdminSetUserStatusInput = z.infer<
  typeof adminSetUserStatusInputSchema
>;

export const adminProviderToggleInputSchema = z
  .object({
    provider: credentialProviderSchema,
    expectedVersion: versionSchema,
    enabled: z.boolean(),
  })
  .strict();
export type AdminProviderToggleInput = z.infer<
  typeof adminProviderToggleInputSchema
>;

/** Write-only administrator credential input. Never persisted or returned. */
export const adminProviderCredentialInputSchema = z
  .object({
    provider: credentialProviderSchema,
    expectedVersion: versionSchema,
    apiKey: z
      .string()
      .min(8, "Enter at least 8 characters for the synthetic test credential.")
      .max(512, "The synthetic test credential is too long."),
  })
  .strict();
export type AdminProviderCredentialInput = z.infer<
  typeof adminProviderCredentialInputSchema
>;

export const adminProviderCredentialRemoveInputSchema = z
  .object({
    provider: credentialProviderSchema,
    expectedVersion: versionSchema,
  })
  .strict();
export type AdminProviderCredentialRemoveInput = z.infer<
  typeof adminProviderCredentialRemoveInputSchema
>;

export const adminProviderTestInputSchema = z
  .object({ provider: credentialProviderSchema })
  .strict();
export type AdminProviderTestInput = z.infer<
  typeof adminProviderTestInputSchema
>;

const limitUnitsSchema = z.number().int().min(1).max(1_000_000);
const limitMonthlySchema = z.number().int().min(1).max(10_000_000);
const limitConcurrencySchema = z.number().int().min(1).max(100);

export const sponsorshipChangeInputSchema = z
  .object({
    userId: uuidSchema,
    provider: credentialProviderSchema,
    active: z.boolean(),
    expectedVersion: z.number().int().nonnegative(),
    dailyUnits: limitUnitsSchema.optional(),
    monthlyUnits: limitMonthlySchema.optional(),
    concurrencyLimit: limitConcurrencySchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.active) {
      if (value.dailyUnits === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["dailyUnits"],
          message: "Daily units are required for an active sponsorship.",
        });
      }
      if (value.monthlyUnits === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["monthlyUnits"],
          message: "Monthly units are required for an active sponsorship.",
        });
      }
      if (value.concurrencyLimit === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["concurrencyLimit"],
          message: "Concurrency limit is required for an active sponsorship.",
        });
      }
    }
    if (
      value.dailyUnits !== undefined &&
      value.monthlyUnits !== undefined &&
      value.monthlyUnits < value.dailyUnits
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["monthlyUnits"],
        message: "Monthly units must be at least daily units.",
      });
    }
  });
export type SponsorshipChangeInput = z.infer<
  typeof sponsorshipChangeInputSchema
>;

export const providerLimitSchema = z
  .object({
    dailyUnits: limitUnitsSchema,
    monthlyUnits: limitMonthlySchema,
    maxConcurrent: limitConcurrencySchema,
  })
  .strict();
export type ProviderLimit = z.infer<typeof providerLimitSchema>;

const usagePolicyValuesBaseSchema = z
  .object({
    globalDailyUnits: limitMonthlySchema,
    globalMonthlyUnits: z.number().int().min(1).max(100_000_000),
    perUserDailyUnits: limitUnitsSchema,
    perUserMonthlyUnits: limitMonthlySchema,
    sponsoredDailyUnits: limitUnitsSchema,
    sponsoredMonthlyUnits: limitMonthlySchema,
    defaultConcurrencyLimit: limitConcurrencySchema,
    providerLimits: z
      .object({
        exa: providerLimitSchema,
        groq: providerLimitSchema,
      })
      .strict(),
  })
  .strict();

function validateUsagePolicy(
  value: z.infer<typeof usagePolicyValuesBaseSchema>,
  ctx: z.RefinementCtx,
): void {
  const issues: [string[], string][] = [];
  if (value.globalMonthlyUnits < value.globalDailyUnits) {
    issues.push(
      [["globalMonthlyUnits"], "Global monthly units must be at least global daily units."],
    );
  }
  if (value.perUserDailyUnits > value.globalDailyUnits) {
    issues.push(
      [["perUserDailyUnits"], "Per-user daily units cannot exceed the global daily limit."],
    );
  }
  if (value.perUserMonthlyUnits > value.globalMonthlyUnits) {
    issues.push(
      [["perUserMonthlyUnits"], "Per-user monthly units cannot exceed the global monthly limit."],
    );
  }
  if (value.perUserMonthlyUnits < value.perUserDailyUnits) {
    issues.push(
      [["perUserMonthlyUnits"], "Per-user monthly units must be at least per-user daily units."],
    );
  }
  if (value.sponsoredDailyUnits > value.globalDailyUnits) {
    issues.push(
      [["sponsoredDailyUnits"], "Sponsored daily units cannot exceed the global daily limit."],
    );
  }
  if (value.sponsoredMonthlyUnits > value.globalMonthlyUnits) {
    issues.push(
      [["sponsoredMonthlyUnits"], "Sponsored monthly units cannot exceed the global monthly limit."],
    );
  }
  if (value.sponsoredMonthlyUnits < value.sponsoredDailyUnits) {
    issues.push(
      [["sponsoredMonthlyUnits"], "Sponsored monthly units must be at least sponsored daily units."],
    );
  }
  for (const provider of ["exa", "groq"] as const) {
    const limit = value.providerLimits[provider];
    if (limit.dailyUnits > value.globalDailyUnits) {
      issues.push(
        [[`providerLimits.${provider}.dailyUnits`], `${provider} daily units cannot exceed the global daily limit.`],
      );
    }
    if (limit.monthlyUnits > value.globalMonthlyUnits) {
      issues.push(
        [[`providerLimits.${provider}.monthlyUnits`], `${provider} monthly units cannot exceed the global monthly limit.`],
      );
    }
    if (limit.monthlyUnits < limit.dailyUnits) {
      issues.push(
        [[`providerLimits.${provider}.monthlyUnits`], `${provider} monthly units must be at least daily units.`],
      );
    }
  }
  for (const [path, message] of issues) {
    ctx.addIssue({ code: "custom", path, message });
  }
}

export const usagePolicyValuesSchema =
  usagePolicyValuesBaseSchema.superRefine(validateUsagePolicy);
export type UsagePolicyValues = z.infer<typeof usagePolicyValuesBaseSchema>;

export const usagePolicySchema = usagePolicyValuesBaseSchema
  .extend({
    version: versionSchema,
    updatedAt: isoDateSchema,
    updatedBy: uuidSchema,
  })
  .strict()
  .superRefine(validateUsagePolicy);
export type UsagePolicy = z.infer<typeof usagePolicySchema>;

export const updateUsagePolicyInputSchema = z
  .object({
    expectedVersion: versionSchema,
    policy: usagePolicyValuesSchema,
  })
  .strict();
export type UpdateUsagePolicyInput = z.infer<
  typeof updateUsagePolicyInputSchema
>;

export const adminJobsQuerySchema = z
  .object({
    state: z
      .union([z.literal("all"), z.enum(generationJobStates)])
      .optional(),
    operation: z
      .union([z.literal("all"), generationOperationSchema])
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().nonnegative().optional(),
  })
  .strict();

export const adminJobSummarySchema = z
  .object({
    id: uuidSchema,
    operation: z.enum(generationOperations),
    targetType: z.enum(["observation", "connection"]),
    state: z.enum(generationJobStates),
    attempt: z.number().int().min(1).max(10),
    maxAttempts: z.number().int().min(1).max(10),
    retryable: z.boolean(),
    safeErrorCode: z.string().max(80).nullable(),
    cacheStatus: z.string().max(40).nullable(),
    quotaUnits: z.number().int().nonnegative().nullable(),
    quotaState: z.string().max(40).nullable(),
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
    startedAt: isoDateSchema.nullable(),
    completedAt: isoDateSchema.nullable(),
  })
  .strict();
export type AdminJobSummary = z.infer<typeof adminJobSummarySchema>;

export const adminJobCollectionSummarySchema = z
  .object({
    total: z.number().int().nonnegative(),
    active: z.number().int().nonnegative(),
    succeeded: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
    retryWait: z.number().int().nonnegative(),
    byState: z.record(z.string(), z.number().int().nonnegative()),
    byErrorCode: z.record(z.string(), z.number().int().nonnegative()),
  })
  .strict();
export type AdminJobCollectionSummary = z.infer<
  typeof adminJobCollectionSummarySchema
>;

export const adminJobListSchema = z
  .object({
    items: z.array(adminJobSummarySchema),
    total: z.number().int().nonnegative(),
    revision: z.number().int().nonnegative(),
    summary: adminJobCollectionSummarySchema,
  })
  .strict();
export type AdminJobList = z.infer<typeof adminJobListSchema>;

export const adminAuditQuerySchema = z
  .object({
    action: z.union([z.literal("all"), adminAuditActionSchema]).optional(),
    actorId: uuidSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().nonnegative().optional(),
  })
  .strict();

export const adminAuditListSchema = z
  .object({
    items: z.array(adminAuditEventSchema),
    total: z.number().int().nonnegative(),
    revision: z.number().int().nonnegative(),
  })
  .strict();
export type AdminAuditList = z.infer<typeof adminAuditListSchema>;

export const adminOverviewSchema = z
  .object({
    generatedAt: isoDateSchema,
    users: z
      .object({
        total: z.number().int().nonnegative(),
        active: z.number().int().nonnegative(),
        disabled: z.number().int().nonnegative(),
        admins: z.number().int().nonnegative(),
      })
      .strict(),
    sponsorships: z
      .object({
        activeGrants: z.number().int().nonnegative(),
        revokedGrants: z.number().int().nonnegative(),
        sponsoredUsers: z.number().int().nonnegative(),
        byProvider: z.array(
          z
            .object({
              provider: credentialProviderSchema,
              activeGrants: z.number().int().nonnegative(),
              sponsoredUsers: z.number().int().nonnegative(),
            })
            .strict(),
        ),
      })
      .strict(),
    providers: z.array(providerConfigSchema),
    jobs: adminJobCollectionSummarySchema,
    usage: z
      .object({
        simulated: z.literal(true),
        quotaBuckets: z.number().int().nonnegative(),
        totalAllowance: z.number().int().nonnegative(),
        totalUsed: z.number().int().nonnegative(),
        totalReserved: z.number().int().nonnegative(),
        note: z.string().min(1).max(400),
      })
      .strict(),
    health: z
      .object({
        mockRuntime: z.literal("operational"),
        storage: z.literal("indexeddb-local-demo"),
        liveProviderHealth: z.literal("unavailable"),
        liveUsageBilling: z.literal("unavailable"),
        note: z.string().min(1).max(400),
      })
      .strict(),
    recentAudit: z.array(adminAuditEventSchema),
  })
  .strict();
export type AdminOverview = z.infer<typeof adminOverviewSchema>;

export const adminProviderTestResultSchema = z
  .object({
    provider: credentialProviderSchema,
    simulated: z.literal(true),
    status: z.literal("simulated_pass"),
    message: z.string().min(1).max(500),
    testedAt: isoDateSchema,
  })
  .strict();
export type AdminProviderTestResult = z.infer<
  typeof adminProviderTestResultSchema
>;

/* ---------------------------------------------------------------------------
   BE-06 backend-native admin DTOs (cursor pagination, actual field names)
   ------------------------------------------------------------------------- */

export interface BackendAdminUserSummary {
  readonly userId: string;
  readonly username: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly isAdmin: boolean;
  readonly activeSponsorships: readonly ("exa" | "groq")[];
}

export interface BackendAdminUserCursorPage {
  readonly items: readonly BackendAdminUserSummary[];
  readonly nextCursor: string | null;
}

export interface BackendAdminUserCursorQuery {
  readonly q?: string;
  readonly status?: "all" | "active" | "disabled";
  readonly sponsorship?: "all" | "sponsored" | "unsponsored";
  readonly limit?: number;
  readonly cursor?: string | null;
}

export interface BackendAdminSponsorGrant {
  readonly userId: string;
  readonly username: string | null;
  readonly provider: "exa" | "groq";
  readonly active: boolean;
  readonly dailyUnits: number | null;
  readonly monthlyUnits: number | null;
  readonly concurrencyLimit: number | null;
  readonly version: number;
  readonly updatedAt: string;
}

export interface BackendAdminSponsorCursorPage {
  readonly items: readonly BackendAdminSponsorGrant[];
  readonly nextCursor: string | null;
}

export interface BackendAdminUsagePolicyRow {
  readonly id: string;
  readonly userId: string | null;
  readonly provider: "exa" | "groq" | null;
  readonly dailyUnits: number;
  readonly monthlyUnits: number;
  readonly concurrencyLimit: number;
  readonly enabled: boolean;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BackendAdminUsagePolicyCursorPage {
  readonly items: readonly BackendAdminUsagePolicyRow[];
  readonly nextCursor: string | null;
}

export interface BackendAdminAuditCursorPage {
  readonly items: readonly AdminAuditEvent[];
  readonly nextCursor: string | null;
}

export interface BackendAdminHealth {
  readonly status: "ok";
  readonly checkedAt: string;
  readonly liveAiWorker: "not_configured";
  readonly usageAccountingEnabled: false;
}

export interface BackendAdminUsage {
  readonly liveUsageAvailable: false;
  readonly period: "utc_day";
  readonly configuredPolicyCount: number;
  readonly activeSponsorGrantCount: number;
  readonly configuredProviderCredentialCount: number;
}

export interface BackendAdminJobs {
  readonly available: false;
  readonly items: readonly never[];
  readonly nextCursor: null;
}

export interface BackendAdminProviderSettings {
  readonly providers: {
    readonly schemaVersion: 1;
    readonly exa: { readonly enabled: boolean; readonly sponsoredEnabled: boolean };
    readonly groq: { readonly enabled: boolean; readonly sponsoredEnabled: boolean };
  };
  readonly version: number;
  readonly updatedAt: string;
}

export type BackendAdminSettingsPatch = {
  readonly expectedVersion: number;
  readonly providers: {
    readonly exa?: { readonly enabled?: boolean; readonly sponsoredEnabled?: boolean };
    readonly groq?: { readonly enabled?: boolean; readonly sponsoredEnabled?: boolean };
  };
};

export interface BackendAdminUsagePolicyUpsert {
  readonly userId?: string | null;
  readonly provider?: "exa" | "groq" | null;
  readonly dailyUnits: number;
  readonly monthlyUnits: number;
  readonly concurrencyLimit: number;
  readonly enabled: boolean;
  readonly expectedVersion?: number;
}
