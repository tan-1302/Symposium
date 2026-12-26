/**
 * FE-10/FE-11 metadata helpers. These records reuse the existing transactional
 * `meta` key-value store so the accepted IndexedDB v9 schema (FE-08/FE-09 R3
 * dataset revisions included) does not require a migration. Every logical
 * mutation still runs in a single readwrite transaction with its revision bump
 * and audit record, and every list read runs in a single readonly transaction.
 */
import type { z } from "zod";

import { SymposiumError, type ISODate, type UUID } from "@/domain/contracts";
import {
  DEFAULT_USER_PREFERENCES,
  accountSchema,
  credentialProviders,
  type Account,
  type CredentialProvider,
  type CredentialStatus,
  type UserProfile,
  type UserSettings,
} from "@/domain/account";
import {
  adminRevisionSchema,
  type AdminAuditEvent,
  type AdminDataset,
  type AdminRevision,
  type ProviderConfig,
  type UsagePolicy,
} from "@/domain/admin";
import type { MetaRecord } from "@/adapters/mock/indexeddb/schema";

export interface MetaStoreLike {
  get(key: string): Promise<unknown>;
  put(value: MetaRecord): Promise<unknown>;
  delete?(key: string): Promise<unknown>;
  getAll?(query?: IDBKeyRange): Promise<unknown[]>;
}

export const ACCOUNT_META_PREFIX = "fe10:";
export const ACCOUNT_SEED_MARKER_KEY = "fe10:seed:v1";

export function accountKey(userId: UUID): string {
  return `${ACCOUNT_META_PREFIX}account:${userId}`;
}

export function accountEmailKey(email: string): string {
  return `${ACCOUNT_META_PREFIX}account-email:${email.trim().toLowerCase()}`;
}

export function accountUsernameKey(username: string): string {
  return `${ACCOUNT_META_PREFIX}account-username:${username.trim().toLowerCase()}`;
}

export function profileKey(userId: UUID): string {
  return `${ACCOUNT_META_PREFIX}profile:${userId}`;
}

export function settingsKey(userId: UUID): string {
  return `${ACCOUNT_META_PREFIX}settings:${userId}`;
}

export function credentialKey(
  userId: UUID,
  provider: CredentialProvider,
): string {
  return `${ACCOUNT_META_PREFIX}credential:${userId}:${provider}`;
}

export function providerConfigKey(provider: CredentialProvider): string {
  return `${ACCOUNT_META_PREFIX}provider-config:${provider}`;
}

export function sponsorGrantKey(
  userId: UUID,
  provider: CredentialProvider,
): string {
  return `${ACCOUNT_META_PREFIX}sponsor-grant:${userId}:${provider}`;
}

export function sponsorGrantUserPrefix(userId: UUID): string {
  return `${ACCOUNT_META_PREFIX}sponsor-grant:${userId}:`;
}

export function sponsorGrantAllPrefix(): string {
  return `${ACCOUNT_META_PREFIX}sponsor-grant:`;
}

export function usagePolicyKey(): string {
  return `${ACCOUNT_META_PREFIX}usage-policy`;
}

export function auditKey(
  createdAt: ISODate,
  sequence: number,
  id: UUID,
): string {
  return `${ACCOUNT_META_PREFIX}audit:${createdAt}:${String(sequence).padStart(12, "0")}:${id}`;
}

export function auditPrefix(): string {
  return `${ACCOUNT_META_PREFIX}audit:`;
}

export function adminRevisionKey(dataset: AdminDataset): string {
  return `${ACCOUNT_META_PREFIX}admin-revision:${dataset}`;
}

export async function getMetaValue<T>(
  store: MetaStoreLike,
  key: string,
): Promise<T | undefined> {
  const record = (await store.get(key)) as MetaRecord | undefined;
  if (!record || typeof record !== "object" || !("value" in record)) {
    return undefined;
  }
  return record.value as T;
}

export async function putMetaValue(
  store: MetaStoreLike,
  key: string,
  value: unknown,
): Promise<void> {
  await store.put({ key, value });
}

export async function deleteMetaValue(
  store: MetaStoreLike,
  key: string,
): Promise<void> {
  if (store.delete) {
    await store.delete(key);
    return;
  }
  throw new SymposiumError(
    "internal",
    "The metadata store does not support deleting records.",
  );
}

export async function getAllMetaValues(
  store: MetaStoreLike,
  prefix: string,
): Promise<{ key: string; value: unknown }[]> {
  if (!store.getAll) {
    throw new SymposiumError(
      "internal",
      "The metadata store does not support range retrieval.",
    );
  }
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
  const records = (await store.getAll(range)) as MetaRecord[];
  return records.map((record) => ({
    key: record.key,
    value: record.value,
  }));
}

export function parseStored<T>(
  schema: z.ZodType<T>,
  value: unknown,
  label: string,
): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new SymposiumError("internal", `Stored ${label} is invalid.`);
  }
  return result.data;
}

export async function readAccountRecord(
  store: MetaStoreLike,
  userId: UUID,
): Promise<Account | null> {
  const value = await getMetaValue<unknown>(store, accountKey(userId));
  if (value === undefined) return null;
  return parseStored(accountSchema, value, "account");
}

/**
 * Every actor-scoped account operation verifies the persisted account and
 * workspace. A disabled account, unknown user or mismatched workspace fails
 * closed even if a caller constructs a repository directly.
 */
export async function assertActiveAccount(
  store: MetaStoreLike,
  userId: UUID,
  workspaceId?: UUID,
): Promise<Account> {
  const account = await readAccountRecord(store, userId);
  if (!account || account.status !== "active") {
    throw new SymposiumError(
      "forbidden",
      "An active account is required for this operation.",
    );
  }
  if (workspaceId !== undefined && account.workspaceId !== workspaceId) {
    throw new SymposiumError(
      "forbidden",
      "This operation is outside the active workspace.",
    );
  }
  return account;
}

export async function assertActiveAdmin(
  store: MetaStoreLike,
  actorId: UUID,
): Promise<Account> {
  const account = await readAccountRecord(store, actorId);
  if (
    !account ||
    account.status !== "active" ||
    account.platformRole !== "admin"
  ) {
    throw new SymposiumError(
      "forbidden",
      "Administrator access is required for this operation.",
    );
  }
  return account;
}

export async function readAdminRevision(
  store: MetaStoreLike,
  dataset: AdminDataset,
): Promise<number> {
  const value = await getMetaValue<unknown>(
    store,
    adminRevisionKey(dataset),
  );
  if (value === undefined) return 0;
  const record = parseStored(
    adminRevisionSchema,
    value,
    "admin dataset revision",
  ) as AdminRevision;
  if (record.dataset !== dataset) {
    throw new SymposiumError(
      "internal",
      "Administrator dataset revision metadata does not match the dataset.",
    );
  }
  return record.revision;
}

export async function bumpAdminRevision(
  store: MetaStoreLike,
  dataset: AdminDataset,
  updatedAt: ISODate,
): Promise<number> {
  const next = (await readAdminRevision(store, dataset)) + 1;
  const record: AdminRevision = {
    kind: "admin-revision",
    dataset,
    revision: next,
    updatedAt,
  };
  await putMetaValue(store, adminRevisionKey(dataset), record);
  return next;
}

export async function appendAdminAudit(
  store: MetaStoreLike,
  event: AdminAuditEvent,
): Promise<void> {
  const sequence = await bumpAdminRevision(store, "audit", event.createdAt);
  await putMetaValue(
    store,
    auditKey(event.createdAt, sequence, event.id),
    event,
  );
}

/** Synthetic masked suffixes: never derived from a submitted credential. */
const SYNTHETIC_MASKED_SUFFIXES: Record<CredentialProvider, readonly string[]> = {
  groq: ["GROQ•7X2M", "GROQ•3F8R"],
};

export function syntheticMaskedSuffix(
  provider: CredentialProvider,
  version: number,
): string {
  const options = SYNTHETIC_MASKED_SUFFIXES[provider];
  return options[(Math.max(1, version) - 1) % options.length];
}

export function defaultCredentialStatus(
  provider: CredentialProvider,
): CredentialStatus {
  return {
    provider,
    configured: false,
    enabled: false,
    maskedSuffix: null,
    lastTestStatus: "not_tested",
    lastTestedAt: null,
    version: 1,
    updatedAt: null,
  };
}

export function allDefaultCredentialStatuses(): CredentialStatus[] {
  return credentialProviders.map(defaultCredentialStatus);
}

export function defaultProviderConfig(
  provider: CredentialProvider,
  updatedBy: UUID | null,
  updatedAt: ISODate,
): ProviderConfig {
  return {
    provider,
    enabled: true,
    credentialConfigured: false,
    maskedSuffix: null,
    lastTestStatus: "not_tested",
    lastTestedAt: null,
    version: 1,
    updatedBy,
    updatedAt,
  };
}

export function defaultUsagePolicy(
  updatedBy: UUID,
  updatedAt: ISODate,
): UsagePolicy {
  return {
    globalDailyUnits: 1000,
    globalMonthlyUnits: 20000,
    perUserDailyUnits: 5,
    perUserMonthlyUnits: 100,
    sponsoredDailyUnits: 25,
    sponsoredMonthlyUnits: 300,
    defaultConcurrencyLimit: 2,
    providerLimits: {
      groq: { dailyUnits: 500, monthlyUnits: 10000, maxConcurrent: 2 },
    },
    version: 1,
    updatedAt,
    updatedBy,
  };
}

/**
 * Legacy IndexedDB usage policies may contain retired provider limit entries.
 * Drop only unsupported provider keys for the in-memory projection; the stored
 * record is left untouched until an authorized admin saves a new version.
 */
export function normalizeStoredUsagePolicy(value: unknown): unknown {
  if (
    value === null ||
    typeof value !== "object" ||
    !("providerLimits" in value)
  ) {
    return value;
  }
  const limits = (value as { providerLimits: unknown }).providerLimits;
  if (limits === null || typeof limits !== "object") return value;
  const groq = (limits as { groq?: unknown }).groq;
  if (groq === undefined) return value;
  return { ...(value as Record<string, unknown>), providerLimits: { groq } };
}

export function defaultProfile(
  account: Account,
  createdAt: ISODate,
): UserProfile {
  return {
    userId: account.userId,
    email: account.email,
    username: account.username,
    displayName: account.displayName,
    bio: "",
    avatarPath: null,
    version: 1,
    createdAt,
    updatedAt: createdAt,
  };
}

export function defaultSettings(
  userId: UUID,
  updatedAt: ISODate,
): UserSettings {
  return {
    userId,
    version: 1,
    preferences: {
      language: DEFAULT_USER_PREFERENCES.language,
      generation: { ...DEFAULT_USER_PREFERENCES.generation },
      notifications: { ...DEFAULT_USER_PREFERENCES.notifications },
      privacy: { ...DEFAULT_USER_PREFERENCES.privacy },
    },
    updatedAt,
  };
}
