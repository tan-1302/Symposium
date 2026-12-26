"use client";

import { z } from "zod";

import {
  parseContract,
  SymposiumError,
  uuidSchema,
  versionSchema,
  type UUID,
} from "@/domain/contracts";
import {
  adminProviderCredentialInputSchema,
  adminProviderCredentialRemoveInputSchema,
  adminProviderToggleInputSchema,
  sponsorshipChangeInputSchema,
  type AdminAuditList,
  type AdminJobList,
  type AdminProviderCredentialInput,
  type AdminProviderCredentialRemoveInput,
  type AdminProviderTestResult,
  type AdminProviderToggleInput,
  type BackendAdminAuditCursorPage,
  type BackendAdminHealth,
  type BackendAdminJobs,
  type BackendAdminProviderSettings,
  type BackendAdminSettingsPatch,
  type BackendAdminSponsorCursorPage,
  type BackendAdminSponsorGrant,
  type BackendAdminUsage,
  type BackendAdminUsagePolicyCursorPage,
  type BackendAdminUsagePolicyRow,
  type BackendAdminUsagePolicyUpsert,
  type BackendAdminUserCursorPage,
  type BackendAdminUserCursorQuery,
  type ProviderConfig,
  type SponsorshipChangeInput,
  type UpdateUsagePolicyInput,
  type UsagePolicy,
} from "@/domain/admin";
import { credentialProviderSchema, type SponsorGrant } from "@/domain/account";
import type {
  AdminAuditQuery,
  AdminJobsQuery,
  AdminNativeServiceApi,
  AdminServiceApi,
  AdminUsersQuery,
} from "@/application/services/admin-service";
import type { HttpClient, HttpQueryValue } from "@/adapters/http/http-client";
import {
  backendAdminAuditListSchema,
  backendAdminCredentialRemovedSchema,
  backendAdminCredentialSavedSchema,
  backendAdminHealthSchema,
  backendAdminJobsSchema,
  backendAdminProviderListSchema,
  backendAdminSettingsSchema,
  backendAdminSponsorGrantSchema,
  backendAdminSponsorListSchema,
  backendAdminUsagePolicyListSchema,
  backendAdminUsagePolicySchema,
  backendAdminUsageSchema,
  backendAdminUserListSchema,
} from "@/adapters/http/contracts";
import {
  resolveEffectivePolicyLimits,
  toAdminAuditEvent,
  toAdminProviderConfig,
  toSponsorGrant,
  unsupportedOperation,
} from "@/adapters/http/mappers";

const providerFlagPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    sponsoredEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) => value.enabled !== undefined || value.sponsoredEnabled !== undefined,
    { message: "At least one provider flag is required." },
  );

const adminSettingsPatchBodySchema = z
  .object({
    expectedVersion: versionSchema,
    providers: z
      .object({
        groq: providerFlagPatchSchema.optional(),
      })
      .strict()
      .refine(
        (value) => value.groq !== undefined,
        { message: "At least one provider setting is required." },
      ),
  })
  .strict();

const adminProviderToggleBodySchema = z
  .object({
    expectedVersion: versionSchema,
    enabled: z.boolean().optional(),
    sponsoredEnabled: z.boolean().optional(),
  })
  .strict();
const adminProviderCredentialBodySchema = z
  .object({
    apiKey: z.string().min(8).max(512),
    expectedVersion: versionSchema.optional(),
  })
  .strict();

const adminSponsorPatchBodySchema = z
  .object({
    provider: credentialProviderSchema,
    active: z.boolean(),
    dailyUnits: z.number().int().nonnegative().optional(),
    monthlyUnits: z.number().int().nonnegative().optional(),
    concurrencyLimit: z.number().int().nonnegative().optional(),
    expectedVersion: versionSchema.optional(),
  })
  .strict();

const usagePolicyUpsertBodySchema = z
  .object({
    userId: uuidSchema.nullable().optional(),
    provider: credentialProviderSchema.nullable().optional(),
    dailyUnits: z.number().int().nonnegative(),
    monthlyUnits: z.number().int().nonnegative(),
    concurrencyLimit: z.number().int().nonnegative(),
    enabled: z.boolean(),
    expectedVersion: versionSchema.optional(),
  })
  .strict();

const cursorSchema = z.string().min(1).max(512).nullable().optional();
const limitSchema = z.number().int().min(1).max(100).optional();

function encoded(value: string): string {
  return encodeURIComponent(value);
}

type RawSponsorGrant = z.infer<typeof backendAdminSponsorGrantSchema>;
type RawUsagePolicyRow = z.infer<typeof backendAdminUsagePolicySchema>;
type RawUserSummary = z.infer<typeof backendAdminUserListSchema>["items"][number];

function toSponsorGrantRow(raw: RawSponsorGrant): BackendAdminSponsorGrant | null {
  if (raw.provider !== "groq") return null;
  return { ...raw, provider: "groq" };
}

function toUsagePolicyRow(raw: RawUsagePolicyRow): BackendAdminUsagePolicyRow | null {
  if (raw.provider !== null && raw.provider !== "groq") return null;
  return { ...raw, provider: raw.provider };
}

function toUserSummaryRow(raw: RawUserSummary): BackendAdminUserCursorPage["items"][number] {
  return {
    ...raw,
    activeSponsorships: raw.activeSponsorships.filter(
      (provider): provider is "groq" => provider === "groq",
    ),
  };
}

function compactQuery(
  query: Record<string, unknown>,
): Record<string, HttpQueryValue> {
  const result: Record<string, HttpQueryValue> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      result[key] = value;
    }
  }
  return result;
}

const MAX_POLICY_PAGES = 20;

export interface HttpAdminRepositoryOptions {
  readonly client: HttpClient;
  readonly actorId: UUID;
}

export class HttpAdminRepository implements AdminServiceApi {
  readonly native: AdminNativeServiceApi;
  private readonly client: HttpClient;
  private readonly actorId: UUID;

  constructor(options: HttpAdminRepositoryOptions) {
    this.client = options.client;
    this.actorId = options.actorId;
    this.native = {
      listUsersCursor: (query, signal) => this.listUsersCursor(query, signal),
      listSponsorGrants: (query, signal) =>
        this.listSponsorGrants(query, signal),
      listUsagePolicies: (query, signal) =>
        this.listUsagePolicies(query, signal),
      upsertUsagePolicy: (input) => this.upsertUsagePolicy(input),
      listAuditCursor: (query, signal) => this.listAuditCursor(query, signal),
      getHealth: (signal) => this.getHealth(signal),
      getUsage: (signal) => this.getUsage(signal),
      getJobs: (signal) => this.getJobs(signal),
      getSettings: (signal) => this.getSettings(signal),
      updateSettings: (input) => this.updateSettings(input),
      getSponsorGrant: (userId, provider, signal) =>
        this.getSponsorGrant(userId, provider, signal),
    };
  }

  private async fetchProviderConfigs(signal?: AbortSignal): Promise<ProviderConfig[]> {
    const [settings, providers] = await Promise.all([
      this.client.get("/admin/settings", backendAdminSettingsSchema, {
        signal,
      }),
      this.client.get("/admin/providers", backendAdminProviderListSchema, {
        signal,
      }),
    ]);
    const byProvider = new Map(
      providers.items.map((provider) => [provider.provider, provider]),
    );
    return (["groq"] as const).map((providerKey) => {
      const provider = byProvider.get(providerKey);
      if (!provider) {
        throw new SymposiumError(
          "internal",
          `The admin providers response omitted ${providerKey}.`,
        );
      }
      return toAdminProviderConfig(provider, settings);
    });
  }

  async getOverview(): Promise<never> {
    throw unsupportedOperation(
      "Aggregated administration overview",
      "BE-06 exposes bounded native admin endpoints but no aggregate overview or job/usage counters compatible with the FE-11 overview DTO.",
    );
  }

  async listUsers(
    query?: AdminUsersQuery,
    signal?: AbortSignal,
  ): Promise<never> {
    void query;
    void signal;
    throw unsupportedOperation(
      "Offset-paginated admin user listing",
      "BE-06 GET /admin/users exposes cursor pagination and omits auth email/workspace/status fields; use admin.native.listUsersCursor.",
    );
  }

  async setUserStatus(input: {
    readonly userId: UUID;
    readonly status: "active" | "disabled";
    readonly expectedVersion: number;
  }): Promise<never> {
    void input;
    throw unsupportedOperation(
      "Administrative account disable/enable",
      "BE-06 defines no admin user status mutation endpoint.",
    );
  }

  async getProviderConfigs(signal?: AbortSignal): Promise<ProviderConfig[]> {
    return this.fetchProviderConfigs(signal);
  }

  async setProviderEnabled(
    input: AdminProviderToggleInput,
  ): Promise<ProviderConfig> {
    const parsed = parseContract(
      adminProviderToggleInputSchema,
      input,
      "provider toggle",
    );
    const body = parseContract(
      adminProviderToggleBodySchema,
      {
        expectedVersion: parsed.expectedVersion,
        enabled: parsed.enabled,
      },
      "provider toggle",
    );
    await this.client.request(
      `/admin/providers/${encoded(parsed.provider)}`,
      {
        method: "PATCH",
        body,
        bodySchema: adminProviderToggleBodySchema,
        responseSchema: backendAdminSettingsSchema,
      },
    );
    const configs = await this.fetchProviderConfigs();
    const updated = configs.find((config) => config.provider === parsed.provider);
    if (!updated) {
      throw new SymposiumError(
        "internal",
        "The updated provider configuration was not returned.",
      );
    }
    return updated;
  }

  async setSponsoredCredential(
    input: AdminProviderCredentialInput,
  ): Promise<ProviderConfig> {
    const parsed = parseContract(
      adminProviderCredentialInputSchema,
      input,
      "provider credential",
    );
    const providers = await this.client.get(
      "/admin/providers",
      backendAdminProviderListSchema,
    );
    const current = providers.items.find(
      (provider) => provider.provider === parsed.provider,
    );
    if (!current) {
      throw new SymposiumError(
        "internal",
        `The admin providers response omitted ${parsed.provider}.`,
      );
    }
    const body = parseContract(
      adminProviderCredentialBodySchema,
      {
        apiKey: parsed.apiKey,
        ...(current.credentialVersion !== null
          ? { expectedVersion: parsed.expectedVersion }
          : {}),
      },
      "provider credential",
    );
    const saved = await this.client.request(
      `/admin/providers/${encoded(parsed.provider)}/credential`,
      {
        method: "PUT",
        body,
        bodySchema: adminProviderCredentialBodySchema,
        responseSchema: backendAdminCredentialSavedSchema,
      },
    );
    if (saved.provider !== parsed.provider) {
      throw new SymposiumError(
        "internal",
        "The server returned an unexpected provider credential response.",
      );
    }
    const configs = await this.fetchProviderConfigs();
    const updated = configs.find((config) => config.provider === parsed.provider);
    if (!updated) {
      throw new SymposiumError(
        "internal",
        "The updated provider configuration was not returned.",
      );
    }
    return updated;
  }

  async removeSponsoredCredential(
    input: AdminProviderCredentialRemoveInput,
  ): Promise<ProviderConfig> {
    const parsed = parseContract(
      adminProviderCredentialRemoveInputSchema,
      input,
      "provider credential removal",
    );
    const removed = await this.client.request(
      `/admin/providers/${encoded(parsed.provider)}/credential`,
      {
        method: "DELETE",
        responseSchema: backendAdminCredentialRemovedSchema,
      },
    );
    if (removed.provider !== parsed.provider) {
      throw new SymposiumError(
        "internal",
        "The server returned an unexpected provider credential response.",
      );
    }
    const configs = await this.fetchProviderConfigs();
    const updated = configs.find((config) => config.provider === parsed.provider);
    if (!updated) {
      throw new SymposiumError(
        "internal",
        "The updated provider configuration was not returned.",
      );
    }
    return updated;
  }

  async testSponsoredCredential(input: {
    readonly provider: "groq";
  }): Promise<AdminProviderTestResult> {
    void input;
    throw unsupportedOperation(
      "Administrator sponsored credential testing",
      "BE-06 exposes no admin credential validation/test endpoint; only user format/decryption validation exists.",
    );
  }

  private async listAllUsagePolicies(signal?: AbortSignal) {
    const items: BackendAdminUsagePolicyRow[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MAX_POLICY_PAGES; page += 1) {
      const result: {
        readonly items: readonly RawUsagePolicyRow[];
        readonly nextCursor: string | null;
      } = await this.client.get(
        "/admin/usage-policies",
        backendAdminUsagePolicyListSchema,
        { query: { limit: 100, cursor }, signal },
      );
      for (const raw of result.items) {
        const item = toUsagePolicyRow(raw);
        if (item) items.push(item);
      }
      if (!result.nextCursor) return items;
      cursor = result.nextCursor;
    }
    throw new SymposiumError(
      "internal",
      "The admin usage policy list exceeded the bounded page traversal limit.",
    );
  }

  async setSponsorship(input: SponsorshipChangeInput): Promise<SponsorGrant> {
    const parsed = parseContract(
      sponsorshipChangeInputSchema,
      input,
      "sponsorship change",
    );
    const body = parseContract(
      adminSponsorPatchBodySchema,
      {
        provider: parsed.provider,
        active: parsed.active,
        ...(parsed.dailyUnits !== undefined
          ? { dailyUnits: parsed.dailyUnits }
          : {}),
        ...(parsed.monthlyUnits !== undefined
          ? { monthlyUnits: parsed.monthlyUnits }
          : {}),
        ...(parsed.concurrencyLimit !== undefined
          ? { concurrencyLimit: parsed.concurrencyLimit }
          : {}),
        ...(parsed.expectedVersion > 0
          ? { expectedVersion: parsed.expectedVersion }
          : {}),
      },
      "sponsorship change",
    );
    const rawGrant = await this.client.request(
      `/admin/sponsors/${encoded(parsed.userId)}`,
      {
        method: "PATCH",
        body,
        bodySchema: adminSponsorPatchBodySchema,
        responseSchema: backendAdminSponsorGrantSchema,
      },
    );
    const grant = toSponsorGrantRow(rawGrant);
    if (!grant) {
      throw new SymposiumError(
        "internal",
        "The server returned an unexpected sponsorship provider.",
      );
    }
    let defaults: {
      dailyUnits: number;
      monthlyUnits: number;
      concurrencyLimit: number;
    } | null = null;
    if (
      grant.dailyUnits === null ||
      grant.monthlyUnits === null ||
      grant.concurrencyLimit === null
    ) {
      const policies = await this.listAllUsagePolicies();
      defaults = resolveEffectivePolicyLimits(
        policies,
        parsed.userId as UUID,
        parsed.provider,
      );
    }
    return toSponsorGrant(grant, this.actorId, defaults);
  }

  async getUsagePolicy(): Promise<UsagePolicy> {
    throw unsupportedOperation(
      "Legacy aggregated usage policy",
      "BE-06 stores scoped usage policy rows (global/user/provider) rather than the FE-11 aggregate DTO; use admin.native.listUsagePolicies.",
    );
  }

  async updateUsagePolicy(
    input?: UpdateUsagePolicyInput,
  ): Promise<UsagePolicy> {
    void input;
    throw unsupportedOperation(
      "Legacy aggregated usage policy update",
      "BE-06 updates one scoped policy row per call via PUT /admin/usage-policies; use admin.native.upsertUsagePolicy.",
    );
  }

  async listAudit(
    query?: AdminAuditQuery,
    signal?: AbortSignal,
  ): Promise<AdminAuditList> {
    void query;
    void signal;
    throw unsupportedOperation(
      "Offset-paginated admin audit listing",
      "BE-06 GET /admin/audit exposes cursor pagination without total/revision metadata; use admin.native.listAuditCursor.",
    );
  }

  async listJobs(
    query?: AdminJobsQuery,
    signal?: AbortSignal,
  ): Promise<AdminJobList> {
    void query;
    void signal;
    throw unsupportedOperation(
      "Generation job monitoring",
      "BE-06 GET /admin/jobs reports available:false because no generation-job table or worker exists yet.",
    );
  }

  /* -------------------------------------------------------------------------
     BE-06 native cursor/operation endpoints
     ------------------------------------------------------------------------- */

  async listUsersCursor(
    query: BackendAdminUserCursorQuery = {},
    signal?: AbortSignal,
  ): Promise<BackendAdminUserCursorPage> {
    if (query.q !== undefined && query.q.trim().length > 0) {
      throw unsupportedOperation(
        "Admin user search",
        "BE-06 GET /admin/users accepts only limit and cursor query parameters.",
      );
    }
    if (query.status !== undefined && query.status !== "all") {
      throw unsupportedOperation(
        "Admin user status filtering",
        "BE-06 GET /admin/users exposes no status field or filter yet.",
      );
    }
    if (query.sponsorship !== undefined && query.sponsorship !== "all") {
      throw unsupportedOperation(
        "Admin user sponsorship filtering",
        "BE-06 GET /admin/users accepts only limit and cursor query parameters.",
      );
    }
    const limit = query.limit !== undefined
      ? parseContract(limitSchema, query.limit, "admin user page limit")
      : undefined;
    const cursor = query.cursor !== null && query.cursor !== undefined
      ? parseContract(cursorSchema, query.cursor, "admin user cursor")
      : undefined;
    const page = await this.client.get("/admin/users", backendAdminUserListSchema, {
      query: compactQuery({ limit, cursor }),
      signal,
    });
    return {
      items: page.items.map(toUserSummaryRow),
      nextCursor: page.nextCursor,
    };
  }

  async listSponsorGrants(
    query: {
      readonly userId?: string;
      readonly provider?: "groq";
      readonly limit?: number;
      readonly cursor?: string | null;
    } = {},
    signal?: AbortSignal,
  ): Promise<BackendAdminSponsorCursorPage> {
    const userId = query.userId
      ? parseContract(uuidSchema, query.userId, "sponsor user filter")
      : undefined;
    const provider = query.provider
      ? parseContract(credentialProviderSchema, query.provider, "sponsor provider")
      : undefined;
    const limit = query.limit !== undefined
      ? parseContract(limitSchema, query.limit, "sponsor page limit")
      : undefined;
    const cursor = query.cursor !== null && query.cursor !== undefined
      ? parseContract(cursorSchema, query.cursor, "sponsor cursor")
      : undefined;
    const page = await this.client.get(
      "/admin/sponsors",
      backendAdminSponsorListSchema,
      { query: compactQuery({ userId, provider, limit, cursor }), signal },
    );
    const items = page.items
      .map(toSponsorGrantRow)
      .filter((item): item is BackendAdminSponsorGrant => item !== null);
    return {
      items,
      nextCursor: page.nextCursor,
    };
  }

  async getSponsorGrant(
    userId: string,
    provider: "groq",
    signal?: AbortSignal,
  ): Promise<BackendAdminSponsorGrant | null> {
    const parsedUserId = parseContract(uuidSchema, userId, "sponsor user");
    const parsedProvider = parseContract(
      credentialProviderSchema,
      provider,
      "sponsor provider",
    );
    const page = await this.listSponsorGrants(
      { userId: parsedUserId, provider: parsedProvider, limit: 100 },
      signal,
    );
    const matches = page.items.filter(
      (item) => item.userId === parsedUserId && item.provider === parsedProvider,
    );
    return (
      matches.find((item) => item.active) ??
      matches.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ??
      null
    );
  }

  async listUsagePolicies(
    query: { readonly limit?: number; readonly cursor?: string | null } = {},
    signal?: AbortSignal,
  ): Promise<BackendAdminUsagePolicyCursorPage> {
    const limit = query.limit !== undefined
      ? parseContract(limitSchema, query.limit, "usage policy page limit")
      : undefined;
    const cursor = query.cursor !== null && query.cursor !== undefined
      ? parseContract(cursorSchema, query.cursor, "usage policy cursor")
      : undefined;
    const page = await this.client.get(
      "/admin/usage-policies",
      backendAdminUsagePolicyListSchema,
      { query: compactQuery({ limit, cursor }), signal },
    );
    const items = page.items
      .map(toUsagePolicyRow)
      .filter((item): item is BackendAdminUsagePolicyRow => item !== null);
    return {
      items,
      nextCursor: page.nextCursor,
    };
  }

  async upsertUsagePolicy(
    input: BackendAdminUsagePolicyUpsert,
  ): Promise<BackendAdminUsagePolicyRow> {
    const body = parseContract(
      usagePolicyUpsertBodySchema,
      input,
      "usage policy",
    );
    const raw = await this.client.request("/admin/usage-policies", {
      method: "PUT",
      body,
      bodySchema: usagePolicyUpsertBodySchema,
      responseSchema: backendAdminUsagePolicySchema,
    });
    const normalized = toUsagePolicyRow(raw);
    if (!normalized) {
      throw new SymposiumError(
        "internal",
        "The server returned an unexpected usage policy provider.",
      );
    }
    return normalized;
  }

  async listAuditCursor(
    query: {
      readonly action?: string;
      readonly targetType?: string;
      readonly actorId?: string;
      readonly limit?: number;
      readonly cursor?: string | null;
    } = {},
    signal?: AbortSignal,
  ): Promise<BackendAdminAuditCursorPage> {
    if (query.actorId) {
      throw unsupportedOperation(
        "Admin audit actor filtering",
        "BE-06 GET /admin/audit supports action and targetType filters only.",
      );
    }
    const limit = query.limit !== undefined
      ? parseContract(limitSchema, query.limit, "audit page limit")
      : undefined;
    const cursor = query.cursor !== null && query.cursor !== undefined
      ? parseContract(cursorSchema, query.cursor, "audit cursor")
      : undefined;
    const action =
      query.action && query.action !== "all"
        ? query.action.slice(0, 100)
        : undefined;
    const targetType = query.targetType
      ? query.targetType.slice(0, 64)
      : undefined;
    const page = await this.client.get(
      "/admin/audit",
      backendAdminAuditListSchema,
      {
        query: compactQuery({ limit, cursor, action, targetType }),
        signal,
      },
    );
    return {
      items: page.items.map(toAdminAuditEvent),
      nextCursor: page.nextCursor,
    };
  }

  async getHealth(signal?: AbortSignal): Promise<BackendAdminHealth> {
    const health = await this.client.get(
      "/admin/health",
      backendAdminHealthSchema,
      { signal },
    );
    return {
      status: health.status,
      checkedAt: health.checkedAt,
      liveAiWorker: health.liveAiWorker,
      usageAccountingEnabled: health.usageAccountingEnabled,
    };
  }

  async getUsage(signal?: AbortSignal): Promise<BackendAdminUsage> {
    const usage = await this.client.get("/admin/usage", backendAdminUsageSchema, {
      signal,
    });
    return {
      liveUsageAvailable: usage.liveUsageAvailable,
      period: usage.period,
      configuredPolicyCount: usage.configuredPolicyCount,
      activeSponsorGrantCount: usage.activeSponsorGrantCount,
      configuredProviderCredentialCount:
        usage.configuredProviderCredentialCount,
    };
  }

  async getJobs(signal?: AbortSignal): Promise<BackendAdminJobs> {
    const jobs = await this.client.get("/admin/jobs", backendAdminJobsSchema, {
      signal,
    });
    return {
      available: jobs.available,
      items: [],
      nextCursor: jobs.nextCursor,
    };
  }

  async getSettings(signal?: AbortSignal): Promise<BackendAdminProviderSettings> {
    const settings = await this.client.get(
      "/admin/settings",
      backendAdminSettingsSchema,
      { signal },
    );
    return {
      providers: {
        schemaVersion: settings.providers.schemaVersion,
        groq: settings.providers.groq,
      },
      version: settings.version,
      updatedAt: settings.updatedAt,
    };
  }

  async updateSettings(
    input: BackendAdminSettingsPatch,
  ): Promise<BackendAdminProviderSettings> {
    const body = parseContract(
      adminSettingsPatchBodySchema,
      input,
      "admin settings",
    );
    const updated = await this.client.request("/admin/settings", {
      method: "PATCH",
      body,
      bodySchema: adminSettingsPatchBodySchema,
      responseSchema: backendAdminSettingsSchema,
    });
    return {
      providers: {
        schemaVersion: updated.providers.schemaVersion,
        groq: updated.providers.groq,
      },
      version: updated.version,
      updatedAt: updated.updatedAt,
    };
  }
}
