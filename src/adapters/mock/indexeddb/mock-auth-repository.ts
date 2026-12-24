import type { IDBPDatabase } from "idb";

import {
  SymposiumError,
  parseContract,
  type ISODate,
  type UUID,
} from "@/domain/contracts";
import {
  accountSchema,
  userProfileSchema,
  userSettingsSchema,
  type Account,
  type PasswordResetResult,
  type UserProfile,
  type UserSettings,
} from "@/domain/account";
import {
  loginInputSchema,
  passwordResetInputSchema,
  registerInputSchema,
  type LoginInput,
  type RegisterInput,
} from "@/domain/identity";
import type { AuthResult } from "@/application/services/auth-service";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import {
  ACCOUNT_META_PREFIX,
  accountEmailKey,
  accountKey,
  accountUsernameKey,
  appendAdminAudit,
  bumpAdminRevision,
  defaultProfile,
  defaultSettings,
  getAllMetaValues,
  getMetaValue,
  parseStored,
  profileKey,
  putMetaValue,
  settingsKey,
  type MetaStoreLike,
} from "@/adapters/mock/indexeddb/account-meta";
import { initializeAccountData } from "@/adapters/mock/indexeddb/account-seed";
import {
  abortIfAborted,
  rollbackTransaction,
} from "@/adapters/mock/indexeddb/mock-workspace-support";
import type { DemoDB } from "@/adapters/mock/indexeddb/schema";

export interface MockAuthRepositoryOptions {
  readonly database: DemoDatabase;
  readonly now?: () => ISODate;
  readonly createId?: () => UUID;
}

/**
 * Mock authentication repository. Fake identities only: passwords are parsed
 * for contract validation, never stored, compared, hashed or logged. Password
 * reset explicitly reports that no email was delivered.
 */
export class MockAuthRepository {
  private readonly now: () => ISODate;
  private readonly createId: () => UUID;
  private initialized: Promise<void> | null = null;

  constructor(private readonly options: MockAuthRepositoryOptions) {
    this.now = options.now ?? (() => new Date().toISOString());
    this.createId = options.createId ?? (() => crypto.randomUUID());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    const db = await this.options.database.open();
    if (!this.initialized) {
      this.initialized = initializeAccountData(db).then(() => undefined);
    }
    await this.initialized;
    return db;
  }

  private metaStore(tx: {
    objectStore(name: "meta"): unknown;
  }): MetaStoreLike {
    return tx.objectStore("meta") as MetaStoreLike;
  }

  async listAccounts(signal?: AbortSignal): Promise<Account[]> {
    abortIfAborted(signal);
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction("meta", "readonly");
    const meta = this.metaStore(tx);
    const records = await getAllMetaValues(meta, `${ACCOUNT_META_PREFIX}account:`);
    await tx.done;
    return records
      .map((record) => parseStored(accountSchema, record.value, "account"))
      .sort((a, b) => {
        const byCreated = a.createdAt.localeCompare(b.createdAt);
        return byCreated !== 0 ? byCreated : a.displayName.localeCompare(b.displayName);
      });
  }

  async findAccountByEmail(
    email: string,
    signal?: AbortSignal,
  ): Promise<Account | null> {
    abortIfAborted(signal);
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction("meta", "readonly");
    const meta = this.metaStore(tx);
    const userId = await getMetaValue<UUID>(meta, accountEmailKey(email));
    if (!userId) {
      await tx.done;
      return null;
    }
    const raw = await getMetaValue<unknown>(meta, accountKey(userId));
    await tx.done;
    if (raw === undefined) return null;
    return parseStored(accountSchema, raw, "account");
  }

  async authenticate(input: LoginInput): Promise<AuthResult> {
    const parsed = parseContract(loginInputSchema, input, "login");
    const db = await this.open();
    const tx = db.transaction("meta", "readonly");
    const meta = this.metaStore(tx);
    const userId = await getMetaValue<UUID>(
      meta,
      accountEmailKey(parsed.email),
    );
    if (!userId) {
      await tx.done;
      throw new SymposiumError(
        "unauthenticated",
        "No demo account matches that email address.",
      );
    }
    const rawAccount = await getMetaValue<unknown>(meta, accountKey(userId));
    if (rawAccount === undefined) {
      await tx.done;
      throw new SymposiumError(
        "unauthenticated",
        "No demo account matches that email address.",
      );
    }
    const account = parseStored(accountSchema, rawAccount, "account");
    if (account.status !== "active") {
      await tx.done;
      throw new SymposiumError(
        "forbidden",
        "This demo account is disabled. An administrator must re-enable it before sign-in.",
      );
    }
    const rawProfile = await getMetaValue<unknown>(
      meta,
      profileKey(account.userId),
    );
    await tx.done;
    const profile =
      rawProfile === undefined
        ? defaultProfile(account, account.createdAt)
        : parseStored(userProfileSchema, rawProfile, "profile");
    return {
      session: {
        userId: account.userId,
        workspaceId: account.workspaceId,
        role: "owner",
        displayName: profile.displayName,
        workspaceName: account.workspaceName,
      },
      account,
      profile,
    };
  }

  async register(input: RegisterInput): Promise<AuthResult> {
    const parsed = parseContract(registerInputSchema, input, "registration");
    const db = await this.open();
    const tx = db.transaction(["meta", "workspaces"], "readwrite");
    try {
      const meta = this.metaStore(tx);
      const [existingEmail, existingUsername] = await Promise.all([
        getMetaValue<UUID>(meta, accountEmailKey(parsed.email)),
        getMetaValue<UUID>(meta, accountUsernameKey(parsed.username)),
      ]);
      if (existingEmail) {
        throw new SymposiumError("conflict", "That email address is already registered.", {
          fieldErrors: { email: ["That email address is already registered."] },
        });
      }
      if (existingUsername) {
        throw new SymposiumError("conflict", "That username is already taken.", {
          fieldErrors: { username: ["That username is already taken."] },
        });
      }
      const now = this.now();
      const userId = this.createId();
      const workspaceId = this.createId();
      const workspaceName =
        parsed.workspaceName?.trim() || `${parsed.username}'s private workspace`;
      const account: Account = accountSchema.parse({
        userId,
        email: parsed.email,
        username: parsed.username,
        displayName: parsed.username,
        workspaceId,
        workspaceName,
        platformRole: "user",
        status: "active",
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      const profile: UserProfile = userProfileSchema.parse(
        defaultProfile(account, now),
      );
      const settings: UserSettings = userSettingsSchema.parse(
        defaultSettings(userId, now),
      );
      await putMetaValue(meta, accountKey(userId), account);
      await putMetaValue(meta, accountEmailKey(account.email), userId);
      await putMetaValue(meta, accountUsernameKey(account.username), userId);
      await putMetaValue(meta, profileKey(userId), profile);
      await putMetaValue(meta, settingsKey(userId), settings);
      await tx.objectStore("workspaces").put({
        id: workspaceId,
        ownerId: userId,
        name: workspaceName,
        createdAt: now,
      });
      await bumpAdminRevision(meta, "accounts", now);
      await appendAdminAudit(meta, {
        id: this.createId(),
        actorId: userId,
        action: "user.registered",
        targetType: "user",
        targetId: userId,
        metadata: { source: "mock" },
        createdAt: now,
      });
      await tx.done;
      return {
        session: {
          userId: account.userId,
          workspaceId: account.workspaceId,
          role: "owner",
          displayName: profile.displayName,
          workspaceName: account.workspaceName,
        },
        account,
        profile,
      };
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async getAccountWithProfile(
    userId: UUID,
    signal?: AbortSignal,
  ): Promise<{ account: Account; profile: UserProfile }> {
    abortIfAborted(signal);
    const db = await this.open();
    abortIfAborted(signal);
    const tx = db.transaction("meta", "readonly");
    const meta = this.metaStore(tx);
    const rawAccount = await getMetaValue<unknown>(meta, accountKey(userId));
    const rawProfile = await getMetaValue<unknown>(meta, profileKey(userId));
    await tx.done;
    if (rawAccount === undefined) {
      throw new SymposiumError("not_found", "Account was not found.");
    }
    const account = parseStored(accountSchema, rawAccount, "account");
    const profile =
      rawProfile === undefined
        ? defaultProfile(account, account.createdAt)
        : parseStored(userProfileSchema, rawProfile, "profile");
    return { account, profile };
  }

  requestPasswordReset(input: { email: string }): PasswordResetResult {
    parseContract(passwordResetInputSchema, input, "password reset");
    return {
      simulated: true,
      delivered: false,
      message:
        "If a Supabase-backed account exists for that address, the auth provider would send a recovery link. This demo sends no email, stores no password and changes no credentials.",
    };
  }
}
