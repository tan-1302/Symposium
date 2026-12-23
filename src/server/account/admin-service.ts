/**
 * BE-06 administrative service.
 *
 * Every method calls a narrow `admin_api` RPC using the authenticated user's own
 * JWT; the database independently verifies `private.is_admin(auth.uid())` on
 * every call. Provider-secret writes use the service-role client only after the
 * admin context has been verified, and the database re-verifies the explicit
 * admin actor. No method exposes plaintext or ciphertext credentials.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import {
  adminContextSchema,
  adminHealthSchema,
  adminJobsSchema,
  adminProviderCredentialResultSchema,
  adminProviderStatusListSchema,
  adminProviderStatusSchema,
  adminSettingsSchema,
  adminSponsorGrantListSchema,
  adminSponsorGrantSchema,
  adminUsageSummarySchema,
  adminUserListSchema,
  adminUserSummarySchema,
  applyProviderPolicyPatch,
  auditEventListSchema,
  auditEventSchema,
  credentialInputSchema,
  providerPolicySchema,
  usagePolicyListSchema,
  usagePolicySchema,
  type AdminContext,
  type AdminHealth,
  type AdminJobs,
  type AdminProviderCredentialResult,
  type AdminProviderStatusList,
  type AdminSettings,
  type AdminSettingsPatch,
  type AdminSponsorGrant,
  type AdminSponsorGrantList,
  type AdminUsageSummary,
  type AdminUserList,
  type AdminProviderPatch,
  type AuditEventList,
  type CredentialInput,
  type Provider,
  type SponsorGrantInput,
  type UsagePolicy,
  type UsagePolicyInput,
  type UsagePolicyList,
} from "@/domain/account";
import {
  maskApiKeySuffix,
  validateApiKeyForProvider,
} from "@/domain/credential-policy";
import {
  isoDateSchema,
  parseContract,
  SymposiumError,
  uuidSchema,
  versionSchema,
  type UUID,
} from "@/domain/contracts";
import { assertServerOnly } from "@/server/config";
import {
  CredentialVault,
  providerCredentialAad,
  toCredentialEncryptionError,
} from "@/server/crypto/credential-vault";

import { parseByteaField, toByteaHex } from "./credential-service";
import { decodeCursor, encodeCursor } from "./pagination";
import { callAdminRpc, callAdminRpcNullable } from "./rpc";
import { createServerServiceRoleClient } from "./service-client";

const hasMoreListSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), hasMore: z.boolean() }).strict();

const userListRawSchema = hasMoreListSchema(adminUserSummarySchema);
const sponsorListRawSchema = hasMoreListSchema(adminSponsorGrantSchema);
const usagePolicyListRawSchema = hasMoreListSchema(usagePolicySchema);
const auditListRawSchema = hasMoreListSchema(auditEventSchema);

const adminSettingRowSchema = z
  .object({
    key: z.string().min(1).max(64),
    config: z.unknown(),
    version: versionSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
const adminSettingsListRawSchema = z
  .object({ items: adminSettingRowSchema.array() })
  .strict();

const providerStatusRawSchema = z
  .object({ items: adminProviderStatusSchema.array() })
  .strict();

const providerCiphertextSchema = z
  .object({
    provider: z.enum(["exa", "groq"]),
    ciphertext: z.string().min(1),
    nonce: z.string().min(1),
    authTag: z.string().min(1),
    keyVersion: z.number().int().positive(),
    algorithm: z.string(),
    maskedSuffix: z.string().max(8),
    version: versionSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

const userCursorSchema = z
  .object({ createdAt: isoDateSchema, userId: uuidSchema })
  .strict();
const sponsorCursorSchema = z
  .object({ userId: uuidSchema, provider: z.enum(["exa", "groq"]) })
  .strict();
const auditCursorSchema = z
  .object({ createdAt: isoDateSchema, id: uuidSchema })
  .strict();

export interface AdminServiceOptions {
  readonly supabase: SupabaseClient;
  /** Verified global admin actor id (from the authenticated session + DB check). */
  readonly userId: UUID;
  readonly vault?: CredentialVault;
  readonly serviceClient?: SupabaseClient;
}

export class AdminService {
  constructor(private readonly options: AdminServiceOptions) {
    assertServerOnly("AdminService");
  }

  private getVault(): CredentialVault {
    if (this.options.vault) return this.options.vault;
    try {
      return CredentialVault.fromProcessEnvironment();
    } catch (error) {
      throw toCredentialEncryptionError(error);
    }
  }

  private getServiceClient(): SupabaseClient {
    return this.options.serviceClient ?? createServerServiceRoleClient();
  }

  async getContext(): Promise<AdminContext> {
    return callAdminRpc(
      this.options.supabase,
      "get_admin_context",
      {},
      adminContextSchema,
      "admin context",
    );
  }

  async listUsers(query: {
    cursor?: string;
    limit?: number;
  }): Promise<AdminUserList> {
    const decoded = decodeCursor(userCursorSchema, query.cursor);
    const raw = await callAdminRpc(
      this.options.supabase,
      "list_users",
      {
        p_limit: query.limit ?? 50,
        p_after_created_at: decoded?.createdAt ?? null,
        p_after_user_id: decoded?.userId ?? null,
      },
      userListRawSchema,
      "admin users",
    );
    const last = raw.items[raw.items.length - 1];
    const nextCursor =
      raw.hasMore && last
        ? encodeCursor({ createdAt: last.createdAt, userId: last.userId })
        : null;
    return adminUserListSchema.parse({ items: raw.items, nextCursor });
  }

  async listSponsors(query: {
    cursor?: string;
    limit?: number;
    provider?: Provider;
    userId?: UUID;
  }): Promise<AdminSponsorGrantList> {
    const decoded = decodeCursor(sponsorCursorSchema, query.cursor);
    const raw = await callAdminRpc(
      this.options.supabase,
      "list_sponsor_grants",
      {
        p_limit: query.limit ?? 50,
        p_after_user_id: decoded?.userId ?? null,
        p_after_provider: decoded?.provider ?? null,
        p_user_id: query.userId ?? null,
      },
      sponsorListRawSchema,
      "sponsorship grants",
    );
    const filtered = query.provider
      ? raw.items.filter((item) => item.provider === query.provider)
      : raw.items;
    const last = filtered[filtered.length - 1];
    const nextCursor =
      raw.hasMore && last
        ? encodeCursor({ userId: last.userId, provider: last.provider })
        : null;
    return adminSponsorGrantListSchema.parse({
      items: filtered,
      nextCursor,
    });
  }

  async upsertSponsorGrant(
    targetUserId: UUID,
    input: SponsorGrantInput,
  ): Promise<AdminSponsorGrant> {
    const payload: Record<string, unknown> = {
      provider: input.provider,
      active: input.active,
    };
    if (input.dailyUnits !== undefined) payload.dailyUnits = input.dailyUnits;
    if (input.monthlyUnits !== undefined) payload.monthlyUnits = input.monthlyUnits;
    if (input.concurrencyLimit !== undefined) {
      payload.concurrencyLimit = input.concurrencyLimit;
    }
    if (input.expectedVersion !== undefined) {
      payload.expectedVersion = input.expectedVersion;
    }
    return callAdminRpc(
      this.options.supabase,
      "upsert_sponsor_grant",
      { p_user_id: targetUserId, p_input: payload },
      adminSponsorGrantSchema,
      "sponsorship grant",
    );
  }

  private async currentProviderPolicy(): Promise<{
    readonly policy: z.infer<typeof providerPolicySchema>;
    readonly version: number;
    readonly updatedAt: string;
  }> {
    const raw = await callAdminRpc(
      this.options.supabase,
      "get_admin_settings",
      {},
      adminSettingsListRawSchema,
      "admin settings",
    );
    const row = raw.items.find((item) => item.key === "providers");
    if (!row) {
      throw new SymposiumError("internal", "Administrative settings are missing.");
    }
    const policy = parseContract(providerPolicySchema, row.config, "provider policy");
    return { policy, version: row.version, updatedAt: row.updatedAt };
  }

  async getSettings(): Promise<AdminSettings> {
    const current = await this.currentProviderPolicy();
    return adminSettingsSchema.parse({
      providers: current.policy,
      version: current.version,
      updatedAt: current.updatedAt,
    });
  }

  private async writeProviderPolicy(
    expectedVersion: number,
    policy: z.infer<typeof providerPolicySchema>,
  ): Promise<AdminSettings> {
    const row = await callAdminRpc(
      this.options.supabase,
      "update_admin_settings",
      {
        p_key: "providers",
        p_expected_version: expectedVersion,
        p_config: policy,
      },
      adminSettingRowSchema,
      "admin settings",
    );
    return adminSettingsSchema.parse({
      providers: parseContract(providerPolicySchema, row.config, "provider policy"),
      version: row.version,
      updatedAt: row.updatedAt,
    });
  }

  async updateSettings(patch: AdminSettingsPatch): Promise<AdminSettings> {
    const current = await this.currentProviderPolicy();
    const merged = applyProviderPolicyPatch(current.policy, patch);
    return this.writeProviderPolicy(patch.expectedVersion, merged);
  }

  async patchProvider(
    provider: Provider,
    patch: AdminProviderPatch,
  ): Promise<AdminSettings> {
    const current = await this.currentProviderPolicy();
    const merged = providerPolicySchema.parse({
      schemaVersion: 1,
      exa: current.policy.exa,
      groq: current.policy.groq,
      [provider]: {
        enabled: patch.enabled ?? current.policy[provider].enabled,
        sponsoredEnabled:
          patch.sponsoredEnabled ?? current.policy[provider].sponsoredEnabled,
      },
    });
    return this.writeProviderPolicy(patch.expectedVersion, merged);
  }

  async listProviders(): Promise<AdminProviderStatusList> {
    const raw = await callAdminRpc(
      this.options.supabase,
      "list_provider_status",
      {},
      providerStatusRawSchema,
      "provider status",
    );
    return adminProviderStatusListSchema.parse({
      items: raw.items,
      total: raw.items.length,
    });
  }

  async putProviderCredential(
    provider: Provider,
    input: CredentialInput,
  ): Promise<AdminProviderCredentialResult> {
    const parsed = parseContract(credentialInputSchema, input, "credential");
    const validation = validateApiKeyForProvider(provider, parsed.apiKey);
    if (!validation.ok) {
      const message = validation.message ?? "Invalid API key.";
      throw new SymposiumError("validation", message, {
        fieldErrors: { apiKey: [message] },
      });
    }
    const apiKey = parsed.apiKey.trim();
    const vault = this.getVault();
    const envelope = vault.encrypt(apiKey, providerCredentialAad(provider));
    return callAdminRpc(
      this.getServiceClient(),
      "save_provider_credential",
      {
        p_actor_id: this.options.userId,
        p_provider: provider,
        p_ciphertext: toByteaHex(envelope.ciphertext),
        p_nonce: toByteaHex(envelope.nonce),
        p_auth_tag: toByteaHex(envelope.authTag),
        p_key_version: envelope.keyVersion,
        p_algorithm: envelope.algorithm,
        p_masked_suffix: maskApiKeySuffix(apiKey),
        p_expected_version: parsed.expectedVersion ?? null,
      },
      adminProviderCredentialResultSchema,
      "provider credential",
    );
  }

  async deleteProviderCredential(
    provider: Provider,
    expectedVersion?: number,
  ): Promise<AdminProviderCredentialResult> {
    return callAdminRpc(
      this.getServiceClient(),
      "delete_provider_credential",
      {
        p_actor_id: this.options.userId,
        p_provider: provider,
        p_expected_version: expectedVersion ?? null,
      },
      adminProviderCredentialResultSchema,
      "provider credential",
    );
  }

  async listUsagePolicies(query: {
    cursor?: string;
    limit?: number;
  }): Promise<UsagePolicyList> {
    const decoded = decodeCursor(auditCursorSchema, query.cursor);
    const raw = await callAdminRpc(
      this.options.supabase,
      "list_usage_policies",
      {
        p_limit: query.limit ?? 50,
        p_after_created_at: decoded?.createdAt ?? null,
        p_after_id: decoded?.id ?? null,
      },
      usagePolicyListRawSchema,
      "usage policies",
    );
    const last = raw.items[raw.items.length - 1];
    const nextCursor =
      raw.hasMore && last
        ? encodeCursor({ createdAt: last.createdAt, id: last.id })
        : null;
    return usagePolicyListSchema.parse({
      items: raw.items,
      nextCursor,
    });
  }

  async upsertUsagePolicy(input: UsagePolicyInput): Promise<UsagePolicy> {
    const payload: Record<string, unknown> = {
      userId: input.userId ?? null,
      provider: input.provider ?? null,
      dailyUnits: input.dailyUnits,
      monthlyUnits: input.monthlyUnits,
      concurrencyLimit: input.concurrencyLimit,
      enabled: input.enabled,
    };
    if (input.expectedVersion !== undefined) {
      payload.expectedVersion = input.expectedVersion;
    }
    return callAdminRpc(
      this.options.supabase,
      "upsert_usage_policy",
      { p_input: payload },
      usagePolicySchema,
      "usage policy",
    );
  }

  async getUsage(): Promise<AdminUsageSummary> {
    return callAdminRpc(
      this.options.supabase,
      "get_admin_usage",
      {},
      adminUsageSummarySchema,
      "admin usage",
    );
  }

  async getHealth(): Promise<AdminHealth> {
    return callAdminRpc(
      this.options.supabase,
      "get_admin_health",
      {},
      adminHealthSchema,
      "admin health",
    );
  }

  listJobs(): AdminJobs {
    return adminJobsSchema.parse({ available: false, items: [], nextCursor: null });
  }

  async listAudit(query: {
    cursor?: string;
    limit?: number;
    action?: string;
    targetType?: string;
  }): Promise<AuditEventList> {
    const decoded = decodeCursor(auditCursorSchema, query.cursor);
    const raw = await callAdminRpc(
      this.options.supabase,
      "list_audit_events",
      {
        p_limit: query.limit ?? 50,
        p_after_created_at: decoded?.createdAt ?? null,
        p_after_id: decoded?.id ?? null,
        p_action: query.action ?? null,
        p_target_type: query.targetType ?? null,
      },
      auditListRawSchema,
      "audit events",
    );
    const last = raw.items[raw.items.length - 1];
    const nextCursor =
      raw.hasMore && last
        ? encodeCursor({ createdAt: last.createdAt, id: last.id })
        : null;
    return auditEventListSchema.parse({
      items: raw.items,
      nextCursor,
    });
  }

  /**
   * Operational rotation for sponsored provider credentials. Requires the
   * verified admin actor because the database re-verifies `p_actor_id`.
   */
  async rotateProviderCredentials(): Promise<{
    readonly inspected: number;
    readonly rotated: number;
    readonly skipped: number;
  }> {
    const vault = this.getVault();
    const service = this.getServiceClient();
    const items = await callAdminRpc(
      service,
      "list_provider_credential_ciphertexts",
      { p_actor_id: this.options.userId },
      z.array(providerCiphertextSchema),
      "provider credential ciphertexts",
    );
    let inspected = 0;
    let rotated = 0;
    let skipped = 0;
    for (const item of items) {
      inspected += 1;
      if (item.keyVersion === vault.activeVersion) {
        skipped += 1;
        continue;
      }
      const record = {
        ciphertext: parseByteaField(item.ciphertext),
        nonce: parseByteaField(item.nonce),
        authTag: parseByteaField(item.authTag),
        keyVersion: item.keyVersion,
        algorithm: item.algorithm,
      };
      const reencrypted = vault.reencrypt(
        record,
        providerCredentialAad(item.provider),
      );
      await callAdminRpc(
        service,
        "save_provider_credential",
        {
          p_actor_id: this.options.userId,
          p_provider: item.provider,
          p_ciphertext: toByteaHex(reencrypted.ciphertext),
          p_nonce: toByteaHex(reencrypted.nonce),
          p_auth_tag: toByteaHex(reencrypted.authTag),
          p_key_version: reencrypted.keyVersion,
          p_algorithm: reencrypted.algorithm,
          p_masked_suffix: item.maskedSuffix,
          p_expected_version: item.version,
        },
        adminProviderCredentialResultSchema,
        "provider credential",
      );
      rotated += 1;
    }
    return { inspected, rotated, skipped };
  }

  async loadProviderCredentialForServer(
    provider: Provider,
  ): Promise<z.infer<typeof providerCiphertextSchema> | null> {
    return callAdminRpcNullable(
      this.getServiceClient(),
      "load_provider_credential_ciphertext",
      { p_actor_id: this.options.userId, p_provider: provider },
      providerCiphertextSchema,
      "provider credential ciphertext",
    );
  }
}

export { providerCredentialAad, adminContextSchema };
