import type { IDBPDatabase } from "idb";

import type { UUID } from "@/domain/contracts";
import {
  accountSchema,
  type Account,
  type SponsorGrant,
  type UserProfile,
  type UserSettings,
} from "@/domain/account";
import {
  providerConfigSchema,
  usagePolicySchema,
  type ProviderConfig,
  type UsagePolicy,
} from "@/domain/admin";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import {
  ACCOUNT_SEED_MARKER_KEY,
  accountEmailKey,
  accountKey,
  accountUsernameKey,
  defaultProfile,
  defaultProviderConfig,
  defaultSettings,
  defaultUsagePolicy,
  profileKey,
  providerConfigKey,
  putMetaValue,
  settingsKey,
  sponsorGrantKey,
  usagePolicyKey,
} from "@/adapters/mock/indexeddb/account-meta";
import type { DemoDB, MetaRecord } from "@/adapters/mock/indexeddb/schema";

export const FE10_SEEDED_AT = "2026-12-20T09:00:00.000Z";

export const ADMIN_ACCOUNT = {
  userId: "33333333-3333-4333-8333-333333333333",
  workspaceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  email: "admin@symposium.test",
  username: "morgan.admin",
  displayName: "Morgan Vale",
  workspaceName: "Administration workspace",
} as const;

export const SEED_ACCOUNTS: readonly Account[] = [
  {
    userId: demoIds.userA,
    email: "avery@symposium.test",
    username: "avery.chen",
    displayName: "Avery Chen",
    workspaceId: demoIds.workspaceA,
    workspaceName: "Avery's private workspace",
    platformRole: "user",
    status: "active",
    version: 1,
    createdAt: FE10_SEEDED_AT,
    updatedAt: FE10_SEEDED_AT,
  },
  {
    userId: demoIds.userB,
    email: "rowan@symposium.test",
    username: "rowan.diaz",
    displayName: "Rowan Diaz",
    workspaceId: demoIds.workspaceB,
    workspaceName: "Rowan's private workspace",
    platformRole: "user",
    status: "active",
    version: 1,
    createdAt: FE10_SEEDED_AT,
    updatedAt: FE10_SEEDED_AT,
  },
  {
    userId: ADMIN_ACCOUNT.userId,
    email: ADMIN_ACCOUNT.email,
    username: ADMIN_ACCOUNT.username,
    displayName: ADMIN_ACCOUNT.displayName,
    workspaceId: ADMIN_ACCOUNT.workspaceId,
    workspaceName: ADMIN_ACCOUNT.workspaceName,
    platformRole: "admin",
    status: "active",
    version: 1,
    createdAt: FE10_SEEDED_AT,
    updatedAt: FE10_SEEDED_AT,
  },
];

const SEED_PROFILES: readonly UserProfile[] = [
  {
    userId: demoIds.userA,
    email: "avery@symposium.test",
    username: "avery.chen",
    displayName: "Avery Chen",
    bio: "Curious about the patterns that connect music, signal processing and learning.",
    avatarPath: null,
    version: 1,
    createdAt: FE10_SEEDED_AT,
    updatedAt: FE10_SEEDED_AT,
  },
  {
    userId: demoIds.userB,
    email: "rowan@symposium.test",
    username: "rowan.diaz",
    displayName: "Rowan Diaz",
    bio: "Independent researcher exploring how formal ideas travel between domains.",
    avatarPath: null,
    version: 1,
    createdAt: FE10_SEEDED_AT,
    updatedAt: FE10_SEEDED_AT,
  },
  {
    userId: ADMIN_ACCOUNT.userId,
    email: ADMIN_ACCOUNT.email,
    username: ADMIN_ACCOUNT.username,
    displayName: ADMIN_ACCOUNT.displayName,
    bio: "Maintains provider configuration, sponsorship and usage policy for the demo workspace.",
    avatarPath: null,
    version: 1,
    createdAt: FE10_SEEDED_AT,
    updatedAt: FE10_SEEDED_AT,
  },
];

export const SEEDED_GROQ_GRANT: SponsorGrant = {
  userId: demoIds.userB,
  provider: "groq",
  active: true,
  dailyUnits: 20,
  monthlyUnits: 200,
  concurrencyLimit: 2,
  version: 1,
  grantedBy: ADMIN_ACCOUNT.userId,
  createdAt: FE10_SEEDED_AT,
  updatedAt: FE10_SEEDED_AT,
};

export function seedProviderConfigs(): ProviderConfig[] {
  const exa = providerConfigSchema.parse(
    defaultProviderConfig("exa", ADMIN_ACCOUNT.userId, FE10_SEEDED_AT),
  );
  const groq = providerConfigSchema.parse({
    ...defaultProviderConfig("groq", ADMIN_ACCOUNT.userId, FE10_SEEDED_AT),
    credentialConfigured: true,
    maskedSuffix: "GROQ•7X2M",
  });
  return [exa, groq];
}

export function seedUsagePolicy(): UsagePolicy {
  return usagePolicySchema.parse(
    defaultUsagePolicy(ADMIN_ACCOUNT.userId, FE10_SEEDED_AT),
  );
}

/**
 * Idempotent FE-10/FE-11 base-data initialization. Runs after the original
 * fixture seed (and once on upgraded populated v9 databases) without changing
 * the IndexedDB version or touching existing workspace data.
 */
export async function initializeAccountData(
  db: IDBPDatabase<DemoDB>,
): Promise<boolean> {
  const tx = db.transaction(["meta", "workspaces"], "readwrite");
  const meta = tx.objectStore("meta");
  const marker = await meta.get(ACCOUNT_SEED_MARKER_KEY);
  if (marker) {
    await tx.done;
    return false;
  }

  const metaStore = meta as unknown as {
    get(key: string): Promise<unknown>;
    put(value: MetaRecord): Promise<unknown>;
  };
  const workspaces = tx.objectStore("workspaces");

  for (const rawAccount of SEED_ACCOUNTS) {
    const account = accountSchema.parse(rawAccount);
    await putMetaValue(metaStore, accountKey(account.userId), account);
    await putMetaValue(
      metaStore,
      accountEmailKey(account.email),
      account.userId,
    );
    await putMetaValue(
      metaStore,
      accountUsernameKey(account.username),
      account.userId,
    );
    const existingProfile = await metaStore.get(profileKey(account.userId));
    if (!existingProfile) {
      const profile =
        SEED_PROFILES.find((item) => item.userId === account.userId) ??
        defaultProfile(account, FE10_SEEDED_AT);
      await putMetaValue(metaStore, profileKey(account.userId), profile);
    }
    const existingSettings = await metaStore.get(settingsKey(account.userId));
    if (!existingSettings) {
      const settings: UserSettings = defaultSettings(
        account.userId,
        FE10_SEEDED_AT,
      );
      await putMetaValue(metaStore, settingsKey(account.userId), settings);
    }
    if (!(await workspaces.get(account.workspaceId))) {
      await workspaces.put({
        id: account.workspaceId,
        ownerId: account.userId,
        name: account.workspaceName,
        createdAt: FE10_SEEDED_AT,
      });
    }
  }

  for (const config of seedProviderConfigs()) {
    await putMetaValue(
      metaStore,
      providerConfigKey(config.provider),
      config,
    );
  }

  await putMetaValue(
    metaStore,
    sponsorGrantKey(
      SEEDED_GROQ_GRANT.userId,
      SEEDED_GROQ_GRANT.provider,
    ),
    SEEDED_GROQ_GRANT,
  );

  await putMetaValue(metaStore, usagePolicyKey(), seedUsagePolicy());

  await putMetaValue(metaStore, ACCOUNT_SEED_MARKER_KEY, {
    seededAt: FE10_SEEDED_AT,
    version: 1,
  });

  await tx.done;
  return true;
}

export function seedAccountForUserId(userId: UUID): Account | undefined {
  return SEED_ACCOUNTS.find((account) => account.userId === userId);
}
