import type { IDBPDatabase } from "idb";

import {
  SymposiumError,
  parseContract,
  type ISODate,
  type UUID,
} from "@/domain/contracts";
import {
  accountSchema,
  credentialProviders,
  sponsorGrantSchema,
  type Account,
  type CredentialProvider,
  type SponsorGrant,
} from "@/domain/account";
import {
  adminAuditEventSchema,
  adminAuditListSchema,
  adminAuditQuerySchema,
  adminJobListSchema,
  adminJobSummarySchema,
  adminJobsQuerySchema,
  adminOverviewSchema,
  adminProviderCredentialInputSchema,
  adminProviderCredentialRemoveInputSchema,
  adminProviderTestInputSchema,
  adminProviderTestResultSchema,
  adminProviderToggleInputSchema,
  adminSetUserStatusInputSchema,
  adminUserListSchema,
  adminUserSummarySchema,
  adminUsersQuerySchema,
  providerConfigSchema,
  sponsorshipChangeInputSchema,
  updateUsagePolicyInputSchema,
  usagePolicySchema,
  type AdminAuditEvent,
  type AdminAuditList,
  type AdminJobList,
  type AdminJobSummary,
  type AdminOverview,
  type AdminProviderCredentialInput,
  type AdminProviderCredentialRemoveInput,
  type AdminProviderTestInput,
  type AdminProviderTestResult,
  type AdminProviderToggleInput,
  type AdminSetUserStatusInput,
  type AdminUserList,
  type AdminUserSummary,
  type ProviderConfig,
  type SponsorshipChangeInput,
  type UpdateUsagePolicyInput,
  type UsagePolicy,
} from "@/domain/admin";
import type { GenerationJobState } from "@/domain/generation";
import type {
  AdminAuditQuery,
  AdminJobsQuery,
  AdminServiceApi,
  AdminUsersQuery,
} from "@/application/services/admin-service";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  DemoDB,
  GenerationJobRecord,
} from "@/adapters/mock/indexeddb/schema";
import {
  accountKey,
  appendAdminAudit,
  assertActiveAdmin,
  auditPrefix,
  bumpAdminRevision,
  defaultProviderConfig,
  defaultUsagePolicy,
  getAllMetaValues,
  getMetaValue,
  normalizeStoredUsagePolicy,
  parseStored,
  providerConfigKey,
  putMetaValue,
  readAdminRevision,
  sponsorGrantAllPrefix,
  sponsorGrantKey,
  sponsorGrantUserPrefix,
  syntheticMaskedSuffix,
  usagePolicyKey,
  type MetaStoreLike,
} from "@/adapters/mock/indexeddb/account-meta";
import {
  abortIfAborted,
  rollbackTransaction,
} from "@/adapters/mock/indexeddb/mock-workspace-support";
import { broadcastAccountStatusChange } from "@/adapters/mock/indexeddb/account-status-sync";

export interface MockAdminRepositoryOptions {
  readonly database: DemoDatabase;
  readonly actorId: UUID;
  readonly now?: () => ISODate;
  readonly createId?: () => UUID;
  readonly beforeRead?: () => void;
  readonly beforeWrite?: () => void;
}

const MAX_ADMIN_JOB_SCAN = 5_000;

function compareDesc(left: string, right: string): number {
  return right.localeCompare(left);
}

function summarizeJobs(
  jobs: readonly GenerationJobRecord[],
): {
  total: number;
  active: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  retryWait: number;
  byState: Record<string, number>;
  byErrorCode: Record<string, number>;
} {
  const byState: Record<string, number> = {};
  const byErrorCode: Record<string, number> = {};
  let active = 0;
  let succeeded = 0;
  let failed = 0;
  let cancelled = 0;
  let retryWait = 0;
  for (const job of jobs) {
    byState[job.state] = (byState[job.state] ?? 0) + 1;
    if (job.safeErrorCode) {
      byErrorCode[job.safeErrorCode] = (byErrorCode[job.safeErrorCode] ?? 0) + 1;
    }
    switch (job.state) {
      case "succeeded":
        succeeded += 1;
        break;
      case "failed":
        failed += 1;
        break;
      case "cancelled":
        cancelled += 1;
        break;
      case "retry_wait":
        retryWait += 1;
        active += 1;
        break;
      case "queued":
      case "retrieving":
      case "generating":
      case "validating":
      case "publishing":
        active += 1;
        break;
    }
  }
  return {
    total: jobs.length,
    active,
    succeeded,
    failed,
    cancelled,
    retryWait,
    byState,
    byErrorCode,
  };
}

/** Deterministic full-dataset fingerprint for jobs (never a head-page hash). */
function jobsRevision(jobs: readonly GenerationJobRecord[]): number {
  const tokens = jobs
    .map((job) =>
      [
        job.id,
        job.state,
        job.attempt,
        job.updatedAt,
        job.safeErrorCode ?? "",
        job.cacheStatus ?? "",
        job.quotaState ?? "",
      ].join("|"),
    )
    .sort();
  let hash = 2166136261;
  for (const token of tokens) {
    for (let index = 0; index < token.length; index += 1) {
      hash ^= token.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    hash ^= 31;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Mock administrative repository/service. Every operation re-reads the
 * persisted actor account inside its transaction and requires
 * `platformRole === "admin"` and `status === "active"`. A regular workspace
 * owner calling these methods directly receives a forbidden error.
 */
export class MockAdminRepository implements AdminServiceApi {
  private readonly now: () => ISODate;
  private readonly createId: () => UUID;

  constructor(private readonly options: MockAdminRepositoryOptions) {
    this.now = options.now ?? (() => new Date().toISOString());
    this.createId = options.createId ?? (() => crypto.randomUUID());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.actorId, requiredPlatformRole: "admin" });
  }

  private meta(tx: { objectStore(name: "meta"): unknown }): MetaStoreLike {
    return tx.objectStore("meta") as MetaStoreLike;
  }

  private async assertAdmin(meta: MetaStoreLike): Promise<Account> {
    return assertActiveAdmin(meta, this.options.actorId);
  }

  private async readAccounts(meta: MetaStoreLike): Promise<Account[]> {
    const records = await getAllMetaValues(meta, "fe10:account:");
    return records.map((record) =>
      parseStored(accountSchema, record.value, "account"),
    );
  }

  private async readGrants(meta: MetaStoreLike): Promise<SponsorGrant[]> {
    const records = await getAllMetaValues(meta, sponsorGrantAllPrefix());
    return records
      .filter(
        (record) =>
          record.value !== null &&
          typeof record.value === "object" &&
          (record.value as { provider?: unknown }).provider === "groq",
      )
      .map((record) =>
        parseStored(sponsorGrantSchema, record.value, "sponsorship grant"),
      );
  }

  private async readProviderConfig(
    meta: MetaStoreLike,
    provider: CredentialProvider,
    fallbackUpdatedBy: UUID | null,
  ): Promise<ProviderConfig> {
    const raw = await getMetaValue<unknown>(meta, providerConfigKey(provider));
    if (raw === undefined) {
      return providerConfigSchema.parse(
        defaultProviderConfig(provider, fallbackUpdatedBy, this.now()),
      );
    }
    return parseStored(providerConfigSchema, raw, "provider configuration");
  }

  private async readProviderConfigs(
    meta: MetaStoreLike,
    fallbackUpdatedBy: UUID | null,
  ): Promise<ProviderConfig[]> {
    const configs: ProviderConfig[] = [];
    for (const provider of credentialProviders) {
      configs.push(
        await this.readProviderConfig(meta, provider, fallbackUpdatedBy),
      );
    }
    return configs;
  }

  private async readUsagePolicy(
    meta: MetaStoreLike,
    adminId: UUID,
  ): Promise<UsagePolicy> {
    const raw = await getMetaValue<unknown>(meta, usagePolicyKey());
    if (raw === undefined) {
      return usagePolicySchema.parse(
        defaultUsagePolicy(adminId, this.now()),
      );
    }
    return parseStored(
      usagePolicySchema,
      normalizeStoredUsagePolicy(raw),
      "usage policy",
    );
  }

  private async readAllAudit(meta: MetaStoreLike): Promise<AdminAuditEvent[]> {
    const records = await getAllMetaValues(meta, auditPrefix());
    return records
      .map((record) => ({
        key: record.key,
        event: parseStored(adminAuditEventSchema, record.value, "audit event"),
      }))
      .sort((a, b) => b.key.localeCompare(a.key))
      .map((item) => item.event);
  }

  private toUserSummary(
    account: Account,
    grants: readonly SponsorGrant[],
  ): AdminUserSummary {
    return adminUserSummarySchema.parse({
      id: account.userId,
      userId: account.userId,
      email: account.email,
      username: account.username,
      displayName: account.displayName,
      workspaceId: account.workspaceId,
      workspaceName: account.workspaceName,
      platformRole: account.platformRole,
      status: account.status,
      version: account.version,
      sponsorships: grants
        .filter((grant) => grant.userId === account.userId)
        .sort((a, b) => a.provider.localeCompare(b.provider)),
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
    });
  }

  async getOverview(signal?: AbortSignal): Promise<AdminOverview> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction(
      ["meta", "generationJobs", "generationQuota"],
      "readonly",
    );
    try {
      const meta = this.meta(tx);
      await this.assertAdmin(meta);
      const accounts = await this.readAccounts(meta);
      const grants = await this.readGrants(meta);
      const providers = await this.readProviderConfigs(meta, null);
      const jobs = await tx.objectStore("generationJobs").getAll();
      if (jobs.length > MAX_ADMIN_JOB_SCAN) {
        throw new SymposiumError(
          "unsupported",
          `Demo monitoring supports up to ${MAX_ADMIN_JOB_SCAN} generation jobs per snapshot.`,
        );
      }
      const quotas = await tx.objectStore("generationQuota").getAll();
      const audits = (await this.readAllAudit(meta)).slice(0, 10);
      await tx.done;

      const activeGrants = grants.filter((grant) => grant.active);
      const sponsoredUsers = new Set(activeGrants.map((grant) => grant.userId));
      const now = this.now();
      return parseContract(
        adminOverviewSchema,
        {
          generatedAt: now,
          users: {
            total: accounts.length,
            active: accounts.filter((account) => account.status === "active")
              .length,
            disabled: accounts.filter((account) => account.status === "disabled")
              .length,
            admins: accounts.filter(
              (account) => account.platformRole === "admin",
            ).length,
          },
          sponsorships: {
            activeGrants: activeGrants.length,
            revokedGrants: grants.filter((grant) => !grant.active).length,
            sponsoredUsers: sponsoredUsers.size,
            byProvider: credentialProviders.map((provider) => {
              const providerActive = activeGrants.filter(
                (grant) => grant.provider === provider,
              );
              return {
                provider,
                activeGrants: providerActive.length,
                sponsoredUsers: new Set(
                  providerActive.map((grant) => grant.userId),
                ).size,
              };
            }),
          },
          providers,
          jobs: summarizeJobs(jobs),
          usage: {
            simulated: true,
            quotaBuckets: quotas.length,
            totalAllowance: quotas.reduce(
              (sum, bucket) => sum + bucket.allowance,
              0,
            ),
            totalUsed: quotas.reduce((sum, bucket) => sum + bucket.used, 0),
            totalReserved: quotas.reduce(
              (sum, bucket) => sum + bucket.reserved,
              0,
            ),
            note: "Aggregates of persisted simulated demo quota buckets only. Live provider usage, cost ledger and billing are unavailable in this build.",
          },
          health: {
            mockRuntime: "operational",
            storage: "indexeddb-local-demo",
            liveProviderHealth: "unavailable",
            liveUsageBilling: "unavailable",
            note: "The mock runtime and local IndexedDB store are operational. Live Groq provider health checks, queue workers, production usage accounting and billing are not connected.",
          },
          recentAudit: audits,
        },
        "admin overview",
      );
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async listUsers(
    query: AdminUsersQuery = {},
    signal?: AbortSignal,
  ): Promise<AdminUserList> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const parsed = parseContract(adminUsersQuerySchema, query, "admin user query");
    const status = parsed.status ?? "all";
    const sponsorship = parsed.sponsorship ?? "all";
    const limit = parsed.limit ?? 25;
    const offset = parsed.offset ?? 0;
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction("meta", "readonly");
    try {
      const meta = this.meta(tx);
      await this.assertAdmin(meta);
      const [accounts, grants, revision] = await Promise.all([
        this.readAccounts(meta),
        this.readGrants(meta),
        readAdminRevision(meta, "accounts"),
      ]);
      await tx.done;
      const needle = (parsed.q ?? "").trim().toLowerCase();
      const activeSponsoredUsers = new Set(
        grants
          .filter((grant) => grant.active)
          .map((grant) => grant.userId),
      );
      const filtered = accounts
        .filter((account) => {
          if (status !== "all" && account.status !== status) return false;
          if (sponsorship === "sponsored" && !activeSponsoredUsers.has(account.userId)) {
            return false;
          }
          if (sponsorship === "unsponsored" && activeSponsoredUsers.has(account.userId)) {
            return false;
          }
          if (!needle) return true;
          return [
            account.displayName,
            account.username,
            account.email,
            account.workspaceName,
          ]
            .join(" ")
            .toLowerCase()
            .includes(needle);
        })
        .sort((a, b) => {
          const byCreated = compareDesc(a.createdAt, b.createdAt);
          return byCreated !== 0 ? byCreated : b.userId.localeCompare(a.userId);
        });
      const items = filtered
        .slice(offset, offset + limit)
        .map((account) => this.toUserSummary(account, grants));
      return parseContract(
        adminUserListSchema,
        { items, total: filtered.length, revision },
        "admin user list",
      );
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async setUserStatus(
    input: AdminSetUserStatusInput,
  ): Promise<AdminUserSummary> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      adminSetUserStatusInputSchema,
      input,
      "user status update",
    );
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      const actor = await this.assertAdmin(meta);
      const raw = await getMetaValue<unknown>(meta, accountKey(parsed.userId));
      if (raw === undefined) {
        throw new SymposiumError("not_found", "User account was not found.");
      }
      const target = parseStored(accountSchema, raw, "account");
      if (target.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The user account changed since it was loaded. Reload before changing its status.",
        );
      }
      if (target.userId === actor.userId) {
        throw new SymposiumError(
          "forbidden",
          "Administrators cannot change their own account status.",
        );
      }
      if (target.platformRole === "admin") {
        throw new SymposiumError(
          "forbidden",
          "Administrator accounts cannot be disabled through this demo interface.",
        );
      }
      const grants = (
        await getAllMetaValues(meta, sponsorGrantUserPrefix(target.userId))
      ).map((record) =>
        parseStored(sponsorGrantSchema, record.value, "sponsorship grant"),
      );
      if (target.status === parsed.status) {
        await tx.done;
        return this.toUserSummary(target, grants);
      }
      const now = this.now();
      const updated = accountSchema.parse({
        ...target,
        status: parsed.status,
        version: target.version + 1,
        updatedAt: now,
      });
      await putMetaValue(meta, accountKey(updated.userId), updated);
      await bumpAdminRevision(meta, "accounts", now);
      await appendAdminAudit(meta, {
        id: this.createId(),
        actorId: actor.userId,
        action: parsed.status === "disabled" ? "user.disabled" : "user.enabled",
        targetType: "user",
        targetId: updated.userId,
        metadata: { previousStatus: target.status, status: updated.status },
        createdAt: now,
      });
      await tx.done;
      broadcastAccountStatusChange(updated.userId, updated.status);
      return this.toUserSummary(updated, grants);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async getProviderConfigs(signal?: AbortSignal): Promise<ProviderConfig[]> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction("meta", "readonly");
    try {
      const meta = this.meta(tx);
      await this.assertAdmin(meta);
      const configs = await this.readProviderConfigs(meta, null);
      await tx.done;
      return configs;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async setProviderEnabled(
    input: AdminProviderToggleInput,
  ): Promise<ProviderConfig> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      adminProviderToggleInputSchema,
      input,
      "provider toggle",
    );
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      const actor = await this.assertAdmin(meta);
      const current = await this.readProviderConfig(meta, parsed.provider, actor.userId);
      if (current.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "Provider configuration changed since it was loaded. Reload before saving.",
        );
      }
      if (current.enabled === parsed.enabled) {
        await tx.done;
        return current;
      }
      const now = this.now();
      const next = providerConfigSchema.parse({
        ...current,
        enabled: parsed.enabled,
        version: current.version + 1,
        updatedBy: actor.userId,
        updatedAt: now,
      });
      await putMetaValue(meta, providerConfigKey(parsed.provider), next);
      await appendAdminAudit(meta, {
        id: this.createId(),
        actorId: actor.userId,
        action: parsed.enabled ? "provider.enabled" : "provider.disabled",
        targetType: "provider",
        targetId: parsed.provider,
        metadata: { provider: parsed.provider, enabled: parsed.enabled },
        createdAt: now,
      });
      await tx.done;
      return next;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async setSponsoredCredential(
    input: AdminProviderCredentialInput,
  ): Promise<ProviderConfig> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      adminProviderCredentialInputSchema,
      input,
      "provider credential",
    );
    // The submitted secret is never persisted, cached, logged or returned.
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      const actor = await this.assertAdmin(meta);
      const current = await this.readProviderConfig(meta, parsed.provider, actor.userId);
      if (current.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "Provider configuration changed since it was loaded. Reload before replacing the credential.",
        );
      }
      const now = this.now();
      const version = current.version + 1;
      const next = providerConfigSchema.parse({
        ...current,
        credentialConfigured: true,
        maskedSuffix: syntheticMaskedSuffix(parsed.provider, version),
        lastTestStatus: "not_tested",
        lastTestedAt: null,
        version,
        updatedBy: actor.userId,
        updatedAt: now,
      });
      await putMetaValue(meta, providerConfigKey(parsed.provider), next);
      await appendAdminAudit(meta, {
        id: this.createId(),
        actorId: actor.userId,
        action: "provider.credential_configured",
        targetType: "provider",
        targetId: parsed.provider,
        metadata: {
          provider: parsed.provider,
          maskedSuffix: next.maskedSuffix,
          simulated: true,
        },
        createdAt: now,
      });
      await tx.done;
      return next;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async removeSponsoredCredential(
    input: AdminProviderCredentialRemoveInput,
  ): Promise<ProviderConfig> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      adminProviderCredentialRemoveInputSchema,
      input,
      "provider credential removal",
    );
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      const actor = await this.assertAdmin(meta);
      const current = await this.readProviderConfig(meta, parsed.provider, actor.userId);
      if (current.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "Provider configuration changed since it was loaded. Reload before removing the credential.",
        );
      }
      const now = this.now();
      const next = providerConfigSchema.parse({
        ...current,
        credentialConfigured: false,
        maskedSuffix: null,
        lastTestStatus: "not_tested",
        lastTestedAt: null,
        version: current.version + 1,
        updatedBy: actor.userId,
        updatedAt: now,
      });
      await putMetaValue(meta, providerConfigKey(parsed.provider), next);
      await appendAdminAudit(meta, {
        id: this.createId(),
        actorId: actor.userId,
        action: "provider.credential_removed",
        targetType: "provider",
        targetId: parsed.provider,
        metadata: { provider: parsed.provider },
        createdAt: now,
      });
      await tx.done;
      return next;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async testSponsoredCredential(
    input: AdminProviderTestInput,
  ): Promise<AdminProviderTestResult> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      adminProviderTestInputSchema,
      input,
      "provider credential test",
    );
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      const actor = await this.assertAdmin(meta);
      const current = await this.readProviderConfig(meta, parsed.provider, actor.userId);
      if (!current.credentialConfigured) {
        throw new SymposiumError(
          "validation",
          "Configure a synthetic provider credential before running the simulated check.",
        );
      }
      const now = this.now();
      const next = providerConfigSchema.parse({
        ...current,
        lastTestStatus: "simulated_pass",
        lastTestedAt: now,
        version: current.version + 1,
        updatedBy: actor.userId,
        updatedAt: now,
      });
      await putMetaValue(meta, providerConfigKey(parsed.provider), next);
      await appendAdminAudit(meta, {
        id: this.createId(),
        actorId: actor.userId,
        action: "provider.credential_tested_simulated",
        targetType: "provider",
        targetId: parsed.provider,
        metadata: { provider: parsed.provider, simulated: true },
        createdAt: now,
      });
      await tx.done;
      return parseContract(
        adminProviderTestResultSchema,
        {
          provider: parsed.provider,
          simulated: true,
          status: "simulated_pass",
          testedAt: now,
          message:
            "Simulated Groq generation provider check only. No external request was sent and live connectivity was not verified.",
        },
        "provider test result",
      );
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async setSponsorship(
    input: SponsorshipChangeInput,
  ): Promise<SponsorGrant> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      sponsorshipChangeInputSchema,
      input,
      "sponsorship change",
    );
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      const actor = await this.assertAdmin(meta);
      const rawTarget = await getMetaValue<unknown>(
        meta,
        accountKey(parsed.userId),
      );
      if (rawTarget === undefined) {
        throw new SymposiumError("not_found", "User account was not found.");
      }
      const target = parseStored(accountSchema, rawTarget, "account");
      if (target.platformRole === "admin") {
        throw new SymposiumError(
          "forbidden",
          "Sponsorship applies to regular accounts and does not grant administrator privileges.",
        );
      }
      const key = sponsorGrantKey(parsed.userId, parsed.provider);
      const rawExisting = await getMetaValue<unknown>(meta, key);
      const existing: SponsorGrant | null =
        rawExisting === undefined
          ? null
          : parseStored(sponsorGrantSchema, rawExisting, "sponsorship grant");
      const currentVersion = existing?.version ?? 0;
      if (parsed.expectedVersion !== currentVersion) {
        throw new SymposiumError(
          "conflict",
          "Sponsorship changed since it was loaded. Reload before saving.",
        );
      }
      const now = this.now();
      let next: SponsorGrant;
      if (!parsed.active) {
        if (!existing) {
          throw new SymposiumError(
            "not_found",
            "No sponsorship grant exists for this user and provider.",
          );
        }
        if (!existing.active) {
          await tx.done;
          return existing;
        }
        next = sponsorGrantSchema.parse({
          ...existing,
          active: false,
          version: existing.version + 1,
          updatedAt: now,
        });
      } else {
        const dailyUnits = parsed.dailyUnits;
        const monthlyUnits = parsed.monthlyUnits;
        const concurrencyLimit = parsed.concurrencyLimit;
        if (
          dailyUnits === undefined ||
          monthlyUnits === undefined ||
          concurrencyLimit === undefined
        ) {
          throw new SymposiumError(
            "validation",
            "Active sponsorship requires daily, monthly and concurrency limits.",
          );
        }
        if (
          existing &&
          existing.active &&
          existing.dailyUnits === dailyUnits &&
          existing.monthlyUnits === monthlyUnits &&
          existing.concurrencyLimit === concurrencyLimit
        ) {
          await tx.done;
          return existing;
        }
        const policy = await this.readUsagePolicy(meta, actor.userId);
        const providerCeiling = policy.providerLimits[parsed.provider];
        const dailyCeiling = Math.min(
          policy.sponsoredDailyUnits,
          providerCeiling.dailyUnits,
        );
        const monthlyCeiling = Math.min(
          policy.sponsoredMonthlyUnits,
          providerCeiling.monthlyUnits,
        );
        const concurrencyCeiling = Math.min(
          policy.defaultConcurrencyLimit,
          providerCeiling.maxConcurrent,
        );
        if (dailyUnits > dailyCeiling) {
          throw new SymposiumError(
            "validation",
            `Daily units cannot exceed the sponsored policy ceiling of ${dailyCeiling}.`,
            { fieldErrors: { dailyUnits: [`Daily units cannot exceed ${dailyCeiling}.`] } },
          );
        }
        if (monthlyUnits > monthlyCeiling) {
          throw new SymposiumError(
            "validation",
            `Monthly units cannot exceed the sponsored policy ceiling of ${monthlyCeiling}.`,
            { fieldErrors: { monthlyUnits: [`Monthly units cannot exceed ${monthlyCeiling}.`] } },
          );
        }
        if (concurrencyLimit > concurrencyCeiling) {
          throw new SymposiumError(
            "validation",
            `Concurrency limit cannot exceed the sponsored policy ceiling of ${concurrencyCeiling}.`,
            { fieldErrors: { concurrencyLimit: [`Concurrency cannot exceed ${concurrencyCeiling}.`] } },
          );
        }
        next = sponsorGrantSchema.parse({
          userId: parsed.userId,
          provider: parsed.provider,
          active: true,
          dailyUnits,
          monthlyUnits,
          concurrencyLimit,
          version: currentVersion + 1,
          grantedBy: actor.userId,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        });
      }
      await putMetaValue(meta, key, next);
      await bumpAdminRevision(meta, "accounts", now);
      await appendAdminAudit(meta, {
        id: this.createId(),
        actorId: actor.userId,
        action: next.active
          ? "sponsorship.granted"
          : "sponsorship.revoked",
        targetType: "sponsor_grant",
        targetId: `${next.userId}:${next.provider}`,
        metadata: {
          provider: next.provider,
          active: next.active,
          dailyUnits: next.dailyUnits,
          monthlyUnits: next.monthlyUnits,
          concurrencyLimit: next.concurrencyLimit,
        },
        createdAt: now,
      });
      await tx.done;
      return next;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async getUsagePolicy(signal?: AbortSignal): Promise<UsagePolicy> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction("meta", "readonly");
    try {
      const meta = this.meta(tx);
      const actor = await this.assertAdmin(meta);
      const policy = await this.readUsagePolicy(meta, actor.userId);
      await tx.done;
      return usagePolicySchema.parse(policy);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async updateUsagePolicy(
    input: UpdateUsagePolicyInput,
  ): Promise<UsagePolicy> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      updateUsagePolicyInputSchema,
      input,
      "usage policy update",
    );
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      const actor = await this.assertAdmin(meta);
      const current = await this.readUsagePolicy(meta, actor.userId);
      if (current.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "Usage policy changed since it was loaded. Reload before saving.",
        );
      }
      const now = this.now();
      const next = usagePolicySchema.parse({
        ...parsed.policy,
        version: current.version + 1,
        updatedAt: now,
        updatedBy: actor.userId,
      });
      await putMetaValue(meta, usagePolicyKey(), next);
      await appendAdminAudit(meta, {
        id: this.createId(),
        actorId: actor.userId,
        action: "usage_policy.updated",
        targetType: "usage_policy",
        targetId: "global",
        metadata: {
          version: next.version,
          globalDailyUnits: next.globalDailyUnits,
          globalMonthlyUnits: next.globalMonthlyUnits,
          perUserDailyUnits: next.perUserDailyUnits,
          perUserMonthlyUnits: next.perUserMonthlyUnits,
          sponsoredDailyUnits: next.sponsoredDailyUnits,
          sponsoredMonthlyUnits: next.sponsoredMonthlyUnits,
          defaultConcurrencyLimit: next.defaultConcurrencyLimit,
          groqDailyUnits: next.providerLimits.groq.dailyUnits,
          groqMonthlyUnits: next.providerLimits.groq.monthlyUnits,
          groqMaxConcurrent: next.providerLimits.groq.maxConcurrent,
        },
        createdAt: now,
      });
      await tx.done;
      return next;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async listAudit(
    query: AdminAuditQuery = {},
    signal?: AbortSignal,
  ): Promise<AdminAuditList> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const parsed = parseContract(adminAuditQuerySchema, query, "audit query");
    const action = parsed.action ?? "all";
    const limit = parsed.limit ?? 50;
    const offset = parsed.offset ?? 0;
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction("meta", "readonly");
    try {
      const meta = this.meta(tx);
      await this.assertAdmin(meta);
      const [all, revision] = await Promise.all([
        this.readAllAudit(meta),
        readAdminRevision(meta, "audit"),
      ]);
      await tx.done;
      const filtered = all.filter((event) => {
        if (action !== "all" && event.action !== action) return false;
        if (parsed.actorId && event.actorId !== parsed.actorId) return false;
        return true;
      });
      return parseContract(
        adminAuditListSchema,
        {
          items: filtered.slice(offset, offset + limit),
          total: filtered.length,
          revision,
        },
        "admin audit list",
      );
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async listJobs(
    query: AdminJobsQuery = {},
    signal?: AbortSignal,
  ): Promise<AdminJobList> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const parsed = parseContract(adminJobsQuerySchema, query, "admin jobs query");
    const state = (parsed.state ?? "all") as "all" | GenerationJobState;
    const operation = parsed.operation ?? "all";
    const limit = parsed.limit ?? 25;
    const offset = parsed.offset ?? 0;
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction(["meta", "generationJobs"], "readonly");
    try {
      const meta = this.meta(tx);
      await this.assertAdmin(meta);
      const jobs = await tx.objectStore("generationJobs").getAll();
      await tx.done;
      if (jobs.length > MAX_ADMIN_JOB_SCAN) {
        throw new SymposiumError(
          "unsupported",
          `Demo monitoring supports up to ${MAX_ADMIN_JOB_SCAN} generation jobs per snapshot.`,
        );
      }
      const revision = jobsRevision(jobs);
      const filtered = jobs.filter((job) => {
        if (state !== "all" && job.state !== state) return false;
        if (operation !== "all" && job.operation !== operation) return false;
        return true;
      });
      const summary = summarizeJobs(filtered);
      const sorted = [...filtered].sort((a, b) => {
        const byCreated = compareDesc(a.createdAt, b.createdAt);
        return byCreated !== 0 ? byCreated : b.id.localeCompare(a.id);
      });
      const items: AdminJobSummary[] = sorted
        .slice(offset, offset + limit)
        .map((job) =>
          adminJobSummarySchema.parse({
            id: job.id,
            operation: job.operation,
            targetType: job.target.type,
            state: job.state,
            attempt: job.attempt,
            maxAttempts: job.maxAttempts,
            retryable: job.retryable,
            safeErrorCode: job.safeErrorCode,
            cacheStatus: job.cacheStatus ?? null,
            quotaUnits: job.quotaUnits ?? null,
            quotaState: job.quotaState ?? null,
            createdAt: job.createdAt,
            updatedAt: job.updatedAt,
            startedAt: job.startedAt,
            completedAt: job.completedAt,
          }),
        );
      return parseContract(
        adminJobListSchema,
        { items, total: filtered.length, revision, summary },
        "admin job list",
      );
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }
}
