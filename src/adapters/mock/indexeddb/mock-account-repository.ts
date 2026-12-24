import type { IDBPDatabase } from "idb";
import { z } from "zod";

import {
  SymposiumError,
  parseContract,
  uuidSchema,
  type UUID,
} from "@/domain/contracts";
import {
  EXPORT_SCHEMA_VERSION,
  accountExportPreviewSchema,
  credentialListSchema,
  credentialProviderInputSchema,
  credentialStatusSchema,
  credentialTestResultSchema,
  profileStatsSchema,
  setCredentialInputSchema,
  credentialProviders,
  sponsorGrantSchema,
  updateUserProfileInputSchema,
  updateUserSettingsInputSchema,
  userPreferencesSchema,
  userProfileSchema,
  userSettingsSchema,
  userUsageSummarySchema,
  type Account,
  type AccountExportPreview,
  type CredentialList,
  type CredentialProvider,
  type CredentialProviderInput,
  type CredentialStatus,
  type CredentialTestResult,
  type ProfileStats,
  type SetCredentialInput,
  type SponsorGrant,
  type SponsorshipProviderStatus,
  type UpdateUserProfileInput,
  type UpdateUserSettingsInput,
  type UserProfile,
  type UserSettings,
  type UserUsageSummary,
} from "@/domain/account";
import {
  DEFAULT_SIMULATED_QUOTA_ALLOWANCE,
  generationQuotaDtoSchema,
  simulatedQuotaPeriodFor,
  simulatedQuotaStateFor,
  type GenerationQuotaDTO,
} from "@/domain/quota";
import { isGenerationJobActive } from "@/domain/generation";
import type { AccountServiceApi } from "@/application/services/account-service";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  DemoDB,
  GenerationQuotaRecord,
  RevisionRecord,
  SourceRecord,
  SourceLinkRecord,
} from "@/adapters/mock/indexeddb/schema";
import {
  accountKey,
  accountUsernameKey,
  assertActiveAccount,
  bumpAdminRevision,
  credentialKey,
  defaultCredentialStatus,
  defaultProfile,
  defaultProviderConfig,
  defaultSettings,
  deleteMetaValue,
  getMetaValue,
  parseStored,
  profileKey,
  providerConfigKey,
  putMetaValue,
  settingsKey,
  sponsorGrantKey,
  syntheticMaskedSuffix,
  type MetaStoreLike,
} from "@/adapters/mock/indexeddb/account-meta";
import {
  normalizeAuthorizedSourceLink,
  parseSourceRecordForWorkspace,
  projectAuthorizedRevision,
  revisionKey,
  toExportableSource,
  type ResearchProjectionReader,
} from "@/adapters/mock/indexeddb/research-projection";
import { providerConfigSchema } from "@/domain/admin";
import {
  abortIfAborted,
  rollbackTransaction,
} from "@/adapters/mock/indexeddb/mock-workspace-support";

export interface MockAccountRepositoryOptions {
  readonly database: DemoDatabase;
  readonly userId: UUID;
  readonly workspaceId: UUID;
  readonly now?: () => string;
  readonly createId?: () => UUID;
  readonly beforeRead?: () => void;
  readonly beforeWrite?: () => void;
  /** Demo-only deterministic barrier used to verify export snapshot isolation. */
  readonly beforeExportSnapshotWait?: () => Promise<void>;
}

const storedCredentialSchema = z
  .object({
    userId: uuidSchema,
    status: credentialStatusSchema,
  })
  .strict();

export class MockAccountRepository implements AccountServiceApi {
  readonly scope: { readonly userId: UUID; readonly workspaceId: UUID };
  private readonly now: () => string;
  private readonly createId: () => UUID;

  constructor(private readonly options: MockAccountRepositoryOptions) {
    this.now = options.now ?? (() => new Date().toISOString());
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.scope = {
      userId: options.userId,
      workspaceId: options.workspaceId,
    };
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
  }

  private meta(store: { objectStore(name: "meta"): unknown }): MetaStoreLike {
    return store.objectStore("meta") as MetaStoreLike;
  }

  private async assertActor(meta: MetaStoreLike) {
    return assertActiveAccount(
      meta,
      this.options.userId,
      this.options.workspaceId,
    );
  }

  private async readProfile(
    meta: MetaStoreLike,
    account: Account,
  ): Promise<UserProfile> {
    const raw = await getMetaValue<unknown>(meta, profileKey(account.userId));
    if (raw === undefined) {
      return defaultProfile(account, account.createdAt);
    }
    return parseStored(userProfileSchema, raw, "profile");
  }

  private async readSettingsRecord(
    meta: MetaStoreLike,
  ): Promise<UserSettings> {
    const raw = await getMetaValue<unknown>(
      meta,
      settingsKey(this.options.userId),
    );
    if (raw === undefined) {
      return defaultSettings(this.options.userId, this.now());
    }
    return parseStored(userSettingsSchema, raw, "settings");
  }

  private async readCredentialStatus(
    meta: MetaStoreLike,
    provider: CredentialProvider,
  ): Promise<CredentialStatus> {
    const raw = await getMetaValue<unknown>(
      meta,
      credentialKey(this.options.userId, provider),
    );
    if (raw === undefined) return defaultCredentialStatus(provider);
    const stored = parseStored(storedCredentialSchema, raw, "credential metadata");
    if (stored.userId !== this.options.userId) {
      throw new SymposiumError("internal", "Credential metadata scope mismatch.");
    }
    return stored.status;
  }

  async getProfile(signal?: AbortSignal): Promise<UserProfile> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction("meta", "readonly");
    const meta = this.meta(tx);
    const account = await this.assertActor(meta);
    const profile = await this.readProfile(meta, account);
    await tx.done;
    return userProfileSchema.parse(profile);
  }

  async updateProfile(input: UpdateUserProfileInput): Promise<UserProfile> {
    this.options.beforeWrite?.();
    const patch = parseContract(
      updateUserProfileInputSchema,
      input,
      "profile update",
    );
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      const account = await this.assertActor(meta);
      const current = await this.readProfile(meta, account);
      if (current.version !== patch.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The profile changed since it was loaded. Reload the latest version before saving.",
        );
      }
      const nextUsername = patch.username ?? current.username;
      if (nextUsername !== current.username) {
        const takenBy = await getMetaValue<UUID>(
          meta,
          accountUsernameKey(nextUsername),
        );
        if (takenBy && takenBy !== this.options.userId) {
          throw new SymposiumError("conflict", "That username is already taken.", {
            fieldErrors: { username: ["That username is already taken."] },
          });
        }
        if (meta.delete) {
          await deleteMetaValue(meta, accountUsernameKey(current.username));
        }
        await putMetaValue(meta, accountUsernameKey(nextUsername), this.options.userId);
      }
      const now = this.now();
      const next: UserProfile = userProfileSchema.parse({
        ...current,
        username: nextUsername,
        displayName: patch.displayName ?? current.displayName,
        bio: patch.bio ?? current.bio,
        avatarPath:
          patch.avatarPath === undefined ? current.avatarPath : patch.avatarPath,
        version: current.version + 1,
        updatedAt: now,
      });
      await putMetaValue(meta, profileKey(this.options.userId), next);
      const nextAccount = {
        ...account,
        username: next.username,
        displayName: next.displayName,
        version: account.version + 1,
        updatedAt: now,
      };
      await putMetaValue(meta, accountKey(this.options.userId), nextAccount);
      await bumpAdminRevision(meta, "accounts", now);
      await tx.done;
      return next;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async getStats(signal?: AbortSignal): Promise<ProfileStats> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction(
      [
        "meta",
        "observations",
        "connections",
        "researchEntries",
        "notes",
        "checklists",
        "collections",
      ],
      "readonly",
    );
    try {
      const meta = this.meta(tx);
      await this.assertActor(meta);
      const workspaceId = this.options.workspaceId;
      const observations = await tx
        .objectStore("observations")
        .index("by-workspace")
        .getAll(workspaceId);
      const connections = await tx
        .objectStore("connections")
        .index("by-workspace")
        .getAll(workspaceId);
      const researchEntries = await tx
        .objectStore("researchEntries")
        .index("by-workspace-updated")
        .getAll(IDBKeyRange.bound([workspaceId, ""], [workspaceId, "\uffff"]));
      const notes = await tx
        .objectStore("notes")
        .index("by-workspace")
        .getAll(workspaceId);
      const checklists = await tx
        .objectStore("checklists")
        .index("by-workspace")
        .getAll(workspaceId);
      const collections = await tx
        .objectStore("collections")
        .index("by-workspace")
        .getAll(workspaceId);
      await tx.done;

      const activeObservations = observations.filter(
        (record) =>
          record.workspaceId === workspaceId && record.status !== "archived",
      );
      const activeConnections = connections.filter(
        (record) =>
          record.workspaceId === workspaceId && record.status !== "archived",
      );
      const activeObservationIds = new Set(
        activeObservations.map((record) => record.id),
      );
      const activeConnectionIds = new Set(
        activeConnections.map((record) => record.id),
      );
      const stats: ProfileStats = {
        observations: activeObservations.filter(
          (record) => record.kind === "observation",
        ).length,
        selfObservations: activeObservations.filter(
          (record) => record.kind === "self-observation",
        ).length,
        connections: activeConnections.filter(
          (record) => record.kind === "connection",
        ).length,
        selfStrings: activeConnections.filter(
          (record) => record.kind === "self-string",
        ).length,
        researchEntries: researchEntries.filter(
          (record) =>
            record.workspaceId === workspaceId &&
            ((record.entityType === "observation" &&
              activeObservationIds.has(record.entityId)) ||
              (record.entityType === "connection" &&
                activeConnectionIds.has(record.entityId))),
        ).length,
        notes: notes.filter(
          (record) =>
            record.workspaceId === workspaceId && record.status !== "archived",
        ).length,
        checklists: checklists.filter(
          (record) =>
            record.workspaceId === workspaceId && record.status !== "archived",
        ).length,
        collections: collections.filter(
          (record) =>
            record.workspaceId === workspaceId && record.status !== "archived",
        ).length,
      };
      return parseContract(profileStatsSchema, stats, "profile statistics");
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async getSettings(signal?: AbortSignal): Promise<UserSettings> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction("meta", "readonly");
    const meta = this.meta(tx);
    await this.assertActor(meta);
    const settings = await this.readSettingsRecord(meta);
    await tx.done;
    return userSettingsSchema.parse(settings);
  }

  async updateSettings(input: UpdateUserSettingsInput): Promise<UserSettings> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      updateUserSettingsInputSchema,
      input,
      "settings update",
    );
    const preferences = userPreferencesSchema.parse(parsed.preferences);
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      await this.assertActor(meta);
      const current = await this.readSettingsRecord(meta);
      if (current.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "Settings changed since they were loaded. Reload the latest version before saving.",
        );
      }
      const now = this.now();
      const next = userSettingsSchema.parse({
        userId: this.options.userId,
        version: current.version + 1,
        preferences,
        updatedAt: now,
      });
      await putMetaValue(meta, settingsKey(this.options.userId), next);
      await tx.done;
      return next;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async listCredentials(signal?: AbortSignal): Promise<CredentialList> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction("meta", "readonly");
    const meta = this.meta(tx);
    await this.assertActor(meta);
    const statuses: CredentialStatus[] = [];
    for (const provider of credentialProviders) {
      statuses.push(await this.readCredentialStatus(meta, provider));
    }
    await tx.done;
    return parseContract(credentialListSchema, statuses, "credential list");
  }

  async setCredential(input: SetCredentialInput): Promise<CredentialStatus> {
    this.options.beforeWrite?.();
    const parsed = parseContract(setCredentialInputSchema, input, "credential");
    // The submitted value is intentionally never persisted, cached, logged or
    // returned. Only a synthetic status record is stored.
    const provider = parsed.provider;
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      await this.assertActor(meta);
      const existing = await getMetaValue<unknown>(
        meta,
        credentialKey(this.options.userId, provider),
      );
      const currentVersion =
        existing === undefined
          ? 0
          : parseStored(storedCredentialSchema, existing, "credential metadata")
              .status.version;
      const version = currentVersion + 1;
      const now = this.now();
      const status: CredentialStatus = credentialStatusSchema.parse({
        provider,
        configured: true,
        enabled: true,
        maskedSuffix: syntheticMaskedSuffix(provider, version),
        lastTestStatus: "not_tested",
        lastTestedAt: null,
        version,
        updatedAt: now,
      });
      await putMetaValue(meta, credentialKey(this.options.userId, provider), {
        userId: this.options.userId,
        status,
      });
      await tx.done;
      return status;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async removeCredential(
    input: CredentialProviderInput,
  ): Promise<CredentialStatus> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      credentialProviderInputSchema,
      input,
      "credential provider",
    );
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      await this.assertActor(meta);
      const existing = await getMetaValue<unknown>(
        meta,
        credentialKey(this.options.userId, parsed.provider),
      );
      const currentVersion =
        existing === undefined
          ? 0
          : parseStored(storedCredentialSchema, existing, "credential metadata")
              .status.version;
      const status: CredentialStatus = credentialStatusSchema.parse({
        provider: parsed.provider,
        configured: false,
        enabled: false,
        maskedSuffix: null,
        lastTestStatus: "not_tested",
        lastTestedAt: null,
        version: currentVersion + 1,
        updatedAt: this.now(),
      });
      await putMetaValue(
        meta,
        credentialKey(this.options.userId, parsed.provider),
        { userId: this.options.userId, status },
      );
      await tx.done;
      return status;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async testCredential(
    input: CredentialProviderInput,
  ): Promise<CredentialTestResult> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      credentialProviderInputSchema,
      input,
      "credential provider",
    );
    const db = await this.open();
    const tx = db.transaction("meta", "readwrite");
    try {
      const meta = this.meta(tx);
      await this.assertActor(meta);
      const existing = await this.readCredentialStatus(meta, parsed.provider);
      if (!existing.configured) {
        throw new SymposiumError(
          "validation",
          "Configure a synthetic credential before running the simulated check.",
        );
      }
      const now = this.now();
      const status: CredentialStatus = credentialStatusSchema.parse({
        ...existing,
        enabled: existing.enabled,
        lastTestStatus: "simulated_pass",
        lastTestedAt: now,
        version: existing.version + 1,
        updatedAt: now,
      });
      await putMetaValue(
        meta,
        credentialKey(this.options.userId, parsed.provider),
        { userId: this.options.userId, status },
      );
      await tx.done;
      return parseContract(
        credentialTestResultSchema,
        {
          provider: parsed.provider,
          simulated: true,
          status: "simulated_pass",
          testedAt: now,
          message: `Simulated ${parsed.provider === "exa" ? "Exa retrieval" : "Groq generation"} credential check only. No provider request was sent and real connectivity was not verified.`,
        },
        "credential test result",
      );
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async getUsageSummary(signal?: AbortSignal): Promise<UserUsageSummary> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction(
      ["meta", "generationQuota", "generationJobs"],
      "readonly",
    );
    try {
      const meta = this.meta(tx);
      await this.assertActor(meta);
      const now = this.now();
      const period = simulatedQuotaPeriodFor(now);
      const bucket = await tx
        .objectStore("generationQuota")
        .get(`${this.options.userId}:${period.periodKey}`);
      const quota = this.quotaDto(bucket, period, now);
      const jobs = await tx
        .objectStore("generationJobs")
        .index("by-workspace-actor")
        .getAll([this.options.workspaceId, this.options.userId]);
      const scopedJobs = jobs.filter(
        (job) =>
          job.workspaceId === this.options.workspaceId &&
          job.requestedBy === this.options.userId,
      );
      const jobSummary = {
        total: scopedJobs.length,
        active: scopedJobs.filter((job) => isGenerationJobActive(job.state))
          .length,
        succeeded: scopedJobs.filter((job) => job.state === "succeeded").length,
        failed: scopedJobs.filter((job) => job.state === "failed").length,
        cancelled: scopedJobs.filter((job) => job.state === "cancelled").length,
      };
      const sponsorship: SponsorshipProviderStatus[] = [];
      for (const provider of credentialProviders) {
        const granted = await getMetaValue<unknown>(
          meta,
          sponsorGrantKey(this.options.userId, provider),
        );
        const grant: SponsorGrant | null =
          granted === undefined
            ? null
            : parseStored(sponsorGrantSchema, granted, "sponsorship grant");
        const rawConfig = await getMetaValue<unknown>(
          meta,
          providerConfigKey(provider),
        );
        const config =
          rawConfig === undefined
            ? defaultProviderConfig(provider, null, now)
            : parseStored(providerConfigSchema, rawConfig, "provider configuration");
        const credential = await this.readCredentialStatus(meta, provider);
        sponsorship.push({
          provider,
          providerEnabled: config.enabled,
          providerAvailable: config.enabled && config.credentialConfigured,
          personalCredentialConfigured: credential.configured,
          personalCredentialEnabled: credential.enabled,
          sponsoredStatus: grant
            ? grant.active
              ? "active"
              : "revoked"
            : "not_granted",
          grant,
        });
      }
      await tx.done;
      return parseContract(
        userUsageSummarySchema,
        {
          simulated: true,
          quota,
          jobs: jobSummary,
          sponsorship,
          note: "Simulated demo generation allowance and local job counts only. Production provider usage, live sponsor accounting and billing are not connected in this build.",
        },
        "usage summary",
      );
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  private quotaDto(
    bucket: GenerationQuotaRecord | undefined,
    period: { periodKey: string; resetsAt: string },
    now: string,
  ): GenerationQuotaDTO {
    const allowance =
      bucket && bucket.periodKey === period.periodKey
        ? bucket.allowance
        : DEFAULT_SIMULATED_QUOTA_ALLOWANCE;
    const used =
      bucket && bucket.periodKey === period.periodKey ? bucket.used : 0;
    const reserved =
      bucket && bucket.periodKey === period.periodKey ? bucket.reserved : 0;
    const workspace =
      bucket && bucket.periodKey === period.periodKey
        ? (bucket.workspaceUsage[this.options.workspaceId] ?? {
            used: 0,
            reserved: 0,
          })
        : { used: 0, reserved: 0 };
    const remaining = Math.max(0, allowance - used - reserved);
    return parseContract(
      generationQuotaDtoSchema,
      {
        scope: "simulated-actor-period",
        simulated: true,
        period: "utc-day",
        periodKey: period.periodKey,
        allowance,
        used,
        reserved,
        remaining,
        workspaceUsed: workspace.used,
        workspaceReserved: workspace.reserved,
        canGenerate: remaining > 0,
        state: simulatedQuotaStateFor(remaining, allowance),
        resetsAt: period.resetsAt,
        updatedAt:
          bucket && bucket.periodKey === period.periodKey
            ? bucket.updatedAt
            : now,
      },
      "generation quota",
    );
  }

  async getExportPreview(signal?: AbortSignal): Promise<AccountExportPreview> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction(
      [
        "meta",
        "workspaces",
        "observations",
        "connections",
        "revisions",
        "reveals",
        "sources",
        "sourceLinks",
        "researchEntries",
        "notes",
        "noteEntities",
        "checklists",
        "checklistItems",
        "checklistItemEntities",
        "collections",
        "collectionMembers",
        "activityEvents",
      ],
      "readonly",
    );
    try {
      const meta = this.meta(tx);
      const account = await this.assertActor(meta);
      const profile = await this.readProfile(meta, account);
      const settings = await this.readSettingsRecord(meta);
      const workspaceId = this.options.workspaceId;
      const userId = this.options.userId;
      const workspace = await tx.objectStore("workspaces").get(workspaceId);
      const observations = await tx
        .objectStore("observations")
        .index("by-workspace")
        .getAll(workspaceId);
      const connections = await tx
        .objectStore("connections")
        .index("by-workspace")
        .getAll(workspaceId);
      const allRevisions = await tx.objectStore("revisions").getAll();
      const rawReveals = await tx
        .objectStore("reveals")
        .index("by-entity")
        .getAll(
          IDBKeyRange.bound(
            [workspaceId, userId],
            [workspaceId, userId, "\uffff"],
          ),
        );
      const rawSources = await tx
        .objectStore("sources")
        .index("by-workspace")
        .getAll(workspaceId);
      const allSourceLinks = await tx.objectStore("sourceLinks").getAll();
      const researchEntries = await tx
        .objectStore("researchEntries")
        .index("by-workspace-updated")
        .getAll(IDBKeyRange.bound([workspaceId, ""], [workspaceId, "\uffff"]));
      const notes = await tx
        .objectStore("notes")
        .index("by-workspace")
        .getAll(workspaceId);
      const noteEntities = await tx
        .objectStore("noteEntities")
        .index("by-workspace")
        .getAll(workspaceId);
      const checklists = await tx
        .objectStore("checklists")
        .index("by-workspace")
        .getAll(workspaceId);
      const checklistItems = await tx
        .objectStore("checklistItems")
        .index("by-workspace")
        .getAll(workspaceId);
      const checklistItemEntities = await tx
        .objectStore("checklistItemEntities")
        .index("by-workspace")
        .getAll(workspaceId);
      const collections = await tx
        .objectStore("collections")
        .index("by-workspace")
        .getAll(workspaceId);
      const collectionMembers = await tx
        .objectStore("collectionMembers")
        .index("by-workspace")
        .getAll(workspaceId);
      const activityEvents = await tx
        .objectStore("activityEvents")
        .index("by-workspace")
        .getAll(workspaceId);
      await this.options.beforeExportSnapshotWait?.();
      await tx.done;

      const scopedObservations = observations.filter(
        (record) => record.workspaceId === workspaceId,
      );
      const scopedConnections = connections.filter(
        (record) => record.workspaceId === workspaceId,
      );
      const observationMap = new Map(
        scopedObservations.map((record) => [record.id, record]),
      );
      const connectionMap = new Map(
        scopedConnections.map((record) => [record.id, record]),
      );
      const entityRefs = new Map<
        string,
        { readonly type: "observation" | "connection"; readonly id: UUID }
      >();
      for (const record of scopedObservations) {
        entityRefs.set(`observation:${record.id}`, {
          type: "observation",
          id: record.id,
        });
      }
      for (const record of scopedConnections) {
        entityRefs.set(`connection:${record.id}`, {
          type: "connection",
          id: record.id,
        });
      }

      const workspaceRevisions = allRevisions.filter(
        (record) => record.workspaceId === workspaceId,
      );
      const revisionMap = new Map<UUID, RevisionRecord>(
        workspaceRevisions.map((record) => [record.id, record]),
      );

      const validSources = new Map<UUID, SourceRecord>();
      for (const rawSource of rawSources) {
        const parsed = parseSourceRecordForWorkspace(rawSource, workspaceId);
        if (parsed) validSources.set(parsed.id, parsed);
      }

      const revealsByKey = new Map<string, unknown>();
      for (const rawReveal of rawReveals) {
        if (
          rawReveal &&
          typeof rawReveal === "object" &&
          typeof (rawReveal as { key?: unknown }).key === "string"
        ) {
          const key = (rawReveal as { key: string }).key;
          if (
            !key.includes(`:${userId}:`) ||
            !key.startsWith(`${workspaceId}:`)
          ) {
            continue;
          }
          revealsByKey.set(key, rawReveal);
        }
      }

      const linksByEntity = new Map<string, unknown[]>();
      for (const rawLink of allSourceLinks) {
        if (
          !rawLink ||
          typeof rawLink !== "object" ||
          (rawLink as Partial<SourceLinkRecord>).workspaceId !== workspaceId
        ) {
          continue;
        }
        const candidate = rawLink as Partial<SourceLinkRecord>;
        if (typeof candidate.entityId !== "string") continue;
        const key = `${String(candidate.entityType)}:${candidate.entityId}`;
        const list = linksByEntity.get(key) ?? [];
        list.push(rawLink);
        linksByEntity.set(key, list);
      }

      // Snapshot reader over the transaction's consistent view. Unknown stores
      // and indexes fail closed with empty/undefined results.
      const snapshotReader: ResearchProjectionReader = {
        get: async <T>(store: string, key: unknown) => {
          if (store === "observations") {
            return observationMap.get(key as UUID) as T | undefined;
          }
          if (store === "connections") {
            return connectionMap.get(key as UUID) as T | undefined;
          }
          if (store === "revisions") {
            return revisionMap.get(key as UUID) as T | undefined;
          }
          if (store === "sources") {
            return validSources.get(key as UUID) as T | undefined;
          }
          if (store === "reveals") {
            return revealsByKey.get(key as string) as T | undefined;
          }
          return undefined;
        },
        getAllFromIndex: async <T>(
          store: string,
          index: string,
          query: unknown,
        ) => {
          if (store === "sourceLinks" && index === "by-entity") {
            const [ws, entityType, entityId] = query as [
              string,
              string,
              string,
            ];
            if (ws !== workspaceId) return [] as T[];
            return (linksByEntity.get(`${entityType}:${entityId}`) ??
              []) as T[];
          }
          return [] as T[];
        },
      };

      const includeRevealed =
        settings.preferences.privacy.includeRevealedStageTwoInExport;
      const projectionScope = {
        workspaceId,
        userId,
        allowRevealedStageTwo: includeRevealed,
      };

      interface RevisionProjectionInfo {
        readonly revision: RevisionRecord;
        readonly actualRevealed: boolean;
        readonly effectiveRevealed: boolean;
      }
      const revisionProjectionMap = new Map<string, RevisionProjectionInfo>();
      const exportRevisions = [];

      for (const revision of workspaceRevisions) {
        const entityRef =
          revision.entityType === "observation"
            ? entityRefs.get(`observation:${revision.entityId}`)
            : entityRefs.get(`connection:${revision.entityId}`);
        if (!entityRef || entityRef.type !== revision.entityType) continue;

        // Shared authoritative projection: stage2 content, reveal state and
        // sources all come from the same centralized authorization logic used
        // by LearningRepository.
        const projection = await projectAuthorizedRevision(
          snapshotReader,
          projectionScope,
          entityRef,
          revision,
        );
        revisionProjectionMap.set(
          revisionKey(revision.entityType, revision.entityId, revision.id),
          {
            revision,
            actualRevealed: projection.actualRevealed,
            effectiveRevealed: projection.effectiveRevealed,
          },
        );
        const revealedContent =
          projection.learning.stage2.state === "revealed"
            ? projection.learning.stage2.content
            : null;
        exportRevisions.push({
          id: revision.id,
          entityType: revision.entityType,
          entityId: revision.entityId,
          revisionNo: revision.revisionNo,
          schemaVersion: revision.schemaVersion,
          provenance: revision.provenance,
          createdAt: revision.createdAt,
          stage1: projection.learning.stage1,
          stage2: revealedContent,
          stage2Included:
            revision.stage2 !== null &&
            projection.learning.stage2.state === "revealed",
        });
      }

      // Authorize each source link independently through the shared reveal /
      // visibility rules. Only links referencing existing workspace entities,
      // existing revisions (when scoped) and valid sources are exported.
      const exportLinks: {
        sourceId: UUID;
        entityType: string;
        entityId: UUID;
        revisionId: UUID | null;
        citationKey: string | null;
        visibility: "pre_reveal" | "post_reveal";
      }[] = [];
      const referencedSourceIds = new Set<UUID>();
      const seenLinkKeys = new Set<string>();
      const allLinks = [...linksByEntity.values()].flat();

      for (const rawLink of allLinks) {
        if (!rawLink || typeof rawLink !== "object") continue;
        const candidate = rawLink as Partial<SourceLinkRecord>;
        if (candidate.workspaceId !== workspaceId) continue;
        if (
          candidate.entityType !== "observation" &&
          candidate.entityType !== "connection"
        ) {
          continue;
        }
        if (typeof candidate.entityId !== "string") continue;
        const entityRef = entityRefs.get(
          `${candidate.entityType}:${candidate.entityId}`,
        );
        if (!entityRef) continue;

        let authRevisionId: UUID | null = null;
        let effectiveRevealed = false;
        if (candidate.revisionId === null) {
          authRevisionId = null;
        } else if (typeof candidate.revisionId === "string") {
          const info = revisionProjectionMap.get(
            revisionKey(
              candidate.entityType,
              candidate.entityId,
              candidate.revisionId,
            ),
          );
          if (!info) continue;
          authRevisionId = candidate.revisionId;
          effectiveRevealed = info.effectiveRevealed;
        } else {
          continue;
        }

        const link = normalizeAuthorizedSourceLink(rawLink, {
          workspaceId,
          entityRef,
          revisionId: authRevisionId,
          effectiveRevealed,
        });
        if (!link) continue;
        const source = validSources.get(link.sourceId);
        if (!source) continue;
        const linkDedupeKey = [
          link.sourceId,
          link.entityType,
          link.entityId,
          link.revisionId ?? "manual",
          link.visibility,
          link.citationKey ?? "",
        ].join(":");
        if (seenLinkKeys.has(linkDedupeKey)) continue;
        seenLinkKeys.add(linkDedupeKey);
        exportLinks.push({
          sourceId: link.sourceId,
          entityType: link.entityType,
          entityId: link.entityId,
          revisionId: link.revisionId,
          citationKey: link.citationKey,
          visibility: link.visibility,
        });
        referencedSourceIds.add(link.sourceId);
      }

      const exportSources = [...validSources.values()]
        .filter((source) => referencedSourceIds.has(source.id))
        .map((source) => toExportableSource(source))
        .filter((source): source is NonNullable<typeof source> => Boolean(source));

      const exportReveals = includeRevealed
        ? workspaceRevisions.flatMap((revision) => {
            const info = revisionProjectionMap.get(
              revisionKey(revision.entityType, revision.entityId, revision.id),
            );
            if (!info?.actualRevealed) return [];
            const reveal = revealsByKey.get(
              `${workspaceId}:${userId}:${revision.entityType}:${revision.entityId}:${revision.id}`,
            ) as { revealedAt?: unknown } | undefined;
            if (!reveal || typeof reveal.revealedAt !== "string") return [];
            return [
              {
                entityType: revision.entityType,
                entityId: revision.entityId,
                revisionId: revision.id,
                revealedAt: reveal.revealedAt,
              },
            ];
          })
        : [];

      const noteEntityMap = new Map<string, { type: string; id: string }[]>();
      for (const link of noteEntities) {
        if (link.workspaceId !== workspaceId) continue;
        const list = noteEntityMap.get(link.noteId) ?? [];
        list.push({ type: link.entityType, id: link.entityId });
        noteEntityMap.set(link.noteId, list);
      }
      const itemEntityMap = new Map<string, { type: string; id: string }[]>();
      for (const link of checklistItemEntities) {
        if (link.workspaceId !== workspaceId) continue;
        const list = itemEntityMap.get(link.itemId) ?? [];
        list.push({ type: link.entityType, id: link.entityId });
        itemEntityMap.set(link.itemId, list);
      }
      const includedActivity = settings.preferences.privacy.includeActivityInExport
        ? activityEvents.filter((record) => record.workspaceId === workspaceId)
        : [];
      const data: Record<string, unknown> = {
        account: {
          userId: account.userId,
          email: account.email,
          username: account.username,
          displayName: account.displayName,
          workspaceId: account.workspaceId,
          workspaceName: account.workspaceName,
        },
        profile,
        preferences: settings.preferences,
        workspace: workspace
          ? { id: workspace.id, name: workspace.name }
          : { id: workspaceId, name: account.workspaceName },
        observations: scopedObservations.map(
          ({ workspaceId: _workspace, createdBy: _createdBy, ...record }) => {
            void _workspace;
            void _createdBy;
            return record;
          },
        ),
        connections: scopedConnections.map(
          ({ workspaceId: _workspace, createdBy: _createdBy, ...record }) => {
            void _workspace;
            void _createdBy;
            return record;
          },
        ),
        revisions: exportRevisions,
        reveals: exportReveals,
        sources: exportSources,
        sourceLinks: exportLinks,
        researchEntries: researchEntries
          .filter((record) => record.workspaceId === workspaceId)
          .map(({ workspaceId: _workspace, createdBy: _createdBy, ...record }) => {
            void _workspace;
            void _createdBy;
            return record;
          }),
        notes: notes
          .filter((record) => record.workspaceId === workspaceId)
          .map(
            ({
              workspaceId: _workspace,
              createdBy: _createdBy,
              plainText: _plain,
              ...record
            }) => {
              void _workspace;
              void _createdBy;
              void _plain;
              return {
                ...record,
                entities: noteEntityMap.get(record.id) ?? [],
              };
            },
          ),
        checklists: checklists
          .filter((record) => record.workspaceId === workspaceId)
          .map(({ workspaceId: _workspace, createdBy: _createdBy, ...record }) => {
            void _workspace;
            void _createdBy;
            return {
              ...record,
              items: checklistItems
                .filter(
                  (item) =>
                    item.workspaceId === workspaceId &&
                    item.checklistId === record.id,
                )
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map(
                  ({
                    workspaceId: _itemWorkspace,
                    createdBy: _itemCreatedBy,
                    ...item
                  }) => {
                    void _itemWorkspace;
                    void _itemCreatedBy;
                    return {
                      ...item,
                      entities: itemEntityMap.get(item.id) ?? [],
                    };
                  },
                ),
            };
          }),
        collections: collections
          .filter((record) => record.workspaceId === workspaceId)
          .map(({ workspaceId: _workspace, createdBy: _createdBy, ...record }) => {
            void _workspace;
            void _createdBy;
            return {
              ...record,
              members: collectionMembers
                .filter(
                  (member) =>
                    member.workspaceId === workspaceId &&
                    member.collectionId === record.id,
                )
                .sort((a, b) => a.ordinal - b.ordinal)
                .map((member) => ({
                  type: member.entityType,
                  id: member.entityId,
                  ordinal: member.ordinal,
                })),
            };
          }),
        activity: includedActivity.map((record) => ({
          id: record.id,
          actorId: record.actorId,
          entityType: record.entityType,
          entityId: record.entityId,
          event: record.event,
          metadata: record.metadata,
          createdAt: record.createdAt,
        })),
      };
      const counts = {
        observations: scopedObservations.length,
        connections: scopedConnections.length,
        revisions: exportRevisions.length,
        revealedRevisions: exportRevisions.filter(
          (item) => item.stage2Included,
        ).length,
        researchEntries: researchEntries.filter(
          (record) => record.workspaceId === workspaceId,
        ).length,
        notes: notes.filter((record) => record.workspaceId === workspaceId).length,
        checklists: checklists.filter(
          (record) => record.workspaceId === workspaceId,
        ).length,
        collections: collections.filter(
          (record) => record.workspaceId === workspaceId,
        ).length,
        activityEvents: includedActivity.length,
      };
      const now = this.now();
      return parseContract(
        accountExportPreviewSchema,
        {
          schemaVersion: EXPORT_SCHEMA_VERSION,
          exportedAt: now,
          counts,
          excluded: [
            "Locked Stage 2 content and post-reveal sources for revisions you have not revealed",
            "Post-reveal sources when revealed Stage 2 export is disabled in privacy preferences",
            "Malformed or unverifiable source visibility/source metadata (failed closed)",
            "Provider credentials and credential metadata",
            "Administrator configuration, sponsorship grants and audit records",
            "Private attachment binary content",
          ],
          data,
        },
        "export preview",
      );
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

}
