import { describe, expect, it } from "vitest";

import { HttpClient } from "@/adapters/http/http-client";
import { HttpAccountRepository } from "@/adapters/http/account-repository";
import { HttpAdminRepository } from "@/adapters/http/admin-repository";
import {
  DEFAULT_USER_PREFERENCES,
  type UserPreferences,
} from "@/domain/account";
import {
  TEST_IDS,
  TEST_NOW,
  createHttpTestBackend,
} from "@/adapters/http/testing/http-test-backend";

function setup(activeUserId: string | null = TEST_IDS.regularUser) {
  const backend = createHttpTestBackend();
  backend.activeUserId = activeUserId;
  const client = new HttpClient({
    baseUrl: backend.baseUrl,
    fetchImpl: backend.fetchImpl,
    retryDelayMs: 0,
    timeoutMs: 1_000,
  });
  const account = new HttpAccountRepository({
    client,
    userId: TEST_IDS.regularUser,
    workspaceId: TEST_IDS.regularWorkspace,
    now: () => TEST_NOW,
  });
  const admin = new HttpAdminRepository({
    client,
    actorId: TEST_IDS.adminUser,
  });
  return { backend, client, account, admin };
}

function preferences(
  patch: Partial<UserPreferences> = {},
): UserPreferences {
  return {
    ...DEFAULT_USER_PREFERENCES,
    ...patch,
    generation: {
      ...DEFAULT_USER_PREFERENCES.generation,
      ...(patch.generation ?? {}),
    },
    notifications: {
      ...DEFAULT_USER_PREFERENCES.notifications,
      ...(patch.notifications ?? {}),
    },
    privacy: {
      ...DEFAULT_USER_PREFERENCES.privacy,
      ...(patch.privacy ?? {}),
    },
  };
}

describe("FE-12A HTTP account, settings, credential and usage adapters", () => {
  it("maps profile reads/updates and rejects writable displayName explicitly", async () => {
    const { backend, account } = setup();

    const profile = await account.getProfile();
    expect(profile).toMatchObject({
      userId: TEST_IDS.regularUser,
      email: "avery@symposium.test",
      username: "avery",
      displayName: "avery",
      bio: "Researcher bio",
      version: 1,
    });

    await expect(
      account.updateProfile({
        expectedVersion: 1,
        displayName: "Avery Display",
      }),
    ).rejects.toMatchObject({ code: "unsupported" });

    const updated = await account.updateProfile({
      expectedVersion: 1,
      displayName: "avery",
      username: "avery-renamed",
      bio: "Updated bio",
      avatarPath: "/avatars/avery.png",
    });
    expect(updated).toMatchObject({
      username: "avery-renamed",
      displayName: "avery-renamed",
      bio: "Updated bio",
      avatarPath: "/avatars/avery.png",
      version: 2,
    });
    await expect(
      account.updateProfile({ expectedVersion: 1, bio: "Stale" }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(
      backend.requests.filter((request) => request.path === "/profile").length,
    ).toBe(6);
  });

  it("maps profile statistics into the accepted active counters", async () => {
    const { account } = setup();
    expect(await account.getStats()).toEqual({
      observations: 2,
      selfObservations: 1,
      connections: 1,
      selfStrings: 1,
      researchEntries: 1,
      notes: 1,
      checklists: 1,
      collections: 1,
    });
  });

  it("maps settings, patches only supported fields, and rejects unsupported preferences without a request", async () => {
    const { backend, account } = setup();

    const settings = await account.getSettings();
    expect(settings).toMatchObject({
      userId: TEST_IDS.regularUser,
      version: 2,
      updatedAt: TEST_NOW,
      preferences: {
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
      },
    });

    const patchCountBefore = backend.requests.filter(
      (request) => request.path === "/settings" && request.method === "PATCH",
    ).length;
    await expect(
      account.updateSettings({
        expectedVersion: 2,
        preferences: preferences({
          generation: { mode: "thorough" } as never,
        }),
      }),
    ).rejects.toMatchObject({
      code: "unsupported",
      fieldErrors: {
        "generation.mode": expect.any(Array),
      },
    });
    expect(
      backend.requests.filter(
        (request) => request.path === "/settings" && request.method === "PATCH",
      ).length,
    ).toBe(patchCountBefore);

    await expect(
      account.updateSettings({
        expectedVersion: 2,
        preferences: preferences({
          generation: {
            ...DEFAULT_USER_PREFERENCES.generation,
            providerMode: "sponsored",
          },
        }),
      }),
    ).resolves.toMatchObject({
      version: 3,
      preferences: {
        generation: { providerMode: "sponsored" },
      },
    });

    const patchRequest = backend.requests.find(
      (request) => request.path === "/settings" && request.method === "PATCH",
    );
    expect(patchRequest?.body).toEqual({
      expectedVersion: 2,
      generation: { defaultProviderMode: "sponsored" },
    });

    const supportedPreferences = preferences({
      language: "hi",
      generation: {
        ...DEFAULT_USER_PREFERENCES.generation,
        providerMode: "sponsored",
      },
      notifications: {
        ...DEFAULT_USER_PREFERENCES.notifications,
        weeklyReview: true,
      },
    });
    await expect(
      account.updateSettings({
        expectedVersion: 3,
        preferences: supportedPreferences,
      }),
    ).resolves.toMatchObject({
      version: 4,
      preferences: {
        language: "hi",
        notifications: { weeklyReview: true },
      },
    });
    const secondPatch = backend.requests.filter(
      (request) => request.path === "/settings" && request.method === "PATCH",
    )[1];
    expect(secondPatch?.body).toEqual({
      expectedVersion: 3,
      locale: "hi",
      notifications: { weeklyDigest: true },
    });

    await expect(
      account.updateSettings({
        expectedVersion: 3,
        preferences: preferences({
          language: "es",
          generation: {
            ...DEFAULT_USER_PREFERENCES.generation,
            providerMode: "sponsored",
          },
        }),
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    await expect(
      account.updateSettings({
        expectedVersion: 4,
        preferences: supportedPreferences,
      }),
    ).resolves.toMatchObject({ version: 4 });
  });

  it("keeps credential submission write-only, maps metadata/availability, and performs stateless validation", async () => {
    const { backend, account } = setup();
    const secret = "exa-super-secret-0001";

    const initial = await account.listCredentials();
    expect(initial.map((item) => [item.provider, item.configured, item.enabled])).toEqual([
      ["exa", false, false],
      ["groq", false, false],
    ]);

    const saved = await account.setCredential({
      provider: "exa",
      apiKey: secret,
    });
    expect(saved).toMatchObject({
      provider: "exa",
      configured: true,
      enabled: true,
      maskedSuffix: "…0001",
      lastTestStatus: "not_tested",
      lastTestedAt: null,
    });

    const list = await account.listCredentials();
    expect(list[0]).toMatchObject({
      provider: "exa",
      configured: true,
      enabled: true,
      maskedSuffix: "…0001",
    });

    const testResult = await account.testCredential({ provider: "exa" });
    expect(testResult).toMatchObject({
      provider: "exa",
      simulated: false,
      formatValid: true,
      stored: true,
      connectivityTested: false,
      status: "format_valid",
      testedAt: TEST_NOW,
    });
    if (testResult.simulated === false) {
      expect(testResult.message).toContain("Connectivity was not tested");
    }

    for (const response of backend.responses) {
      expect(response.bodyText).not.toContain(secret);
    }
    expect(
      JSON.stringify(Array.from(backend.credentials.get(TEST_IDS.regularUser) ?? [])),
    ).not.toContain(secret);

    const removed = await account.removeCredential({ provider: "exa" });
    expect(removed).toMatchObject({ provider: "exa", configured: false, enabled: false });
    expect((await account.listCredentials())[0]).toMatchObject({
      provider: "exa",
      configured: false,
      enabled: false,
      maskedSuffix: null,
    });
  });

  it("maps configured limits and sponsorship without fabricating live usage or export data", async () => {
    const { backend, account } = setup();
    backend.grants.set(`${TEST_IDS.regularUser}:exa`, {
      userId: TEST_IDS.regularUser,
      provider: "exa",
      active: true,
      dailyUnits: 30,
      monthlyUnits: 300,
      concurrencyLimit: 1,
      version: 1,
      updatedAt: TEST_NOW,
    });
    backend.adminCredentials.set("exa", {
      maskedSuffix: "…9999",
      updatedAt: TEST_NOW,
      version: 1,
    });

    const usage = await account.getUsageSummary();
    expect(usage).toMatchObject({
      simulated: false,
      liveUsageAvailable: false,
      period: "utc_day",
    });
    expect("quota" in usage).toBe(false);
    expect("jobs" in usage).toBe(false);
    if (usage.simulated === false) {
      expect(usage.limits).toEqual([
        {
          provider: "exa",
          dailyUnits: 60,
          monthlyUnits: 1500,
          concurrencyLimit: 2,
          enabled: true,
        },
        {
          provider: "groq",
          dailyUnits: 100,
          monthlyUnits: 2000,
          concurrencyLimit: 2,
          enabled: true,
        },
      ]);
      expect(usage.providers.find((item) => item.provider === "exa")).toMatchObject({
        providerEnabled: true,
        providerAvailable: true,
        sponsoredStatus: "active",
        sponsoredEligible: true,
        dailyUnits: 30,
        monthlyUnits: 300,
        concurrencyLimit: 1,
      });
      expect(usage.providers.find((item) => item.provider === "groq")).toMatchObject({
        sponsoredStatus: "not_granted",
        providerAvailable: false,
      });
      expect(usage.note).toMatch(/no usage numbers are fabricated/i);
    }

    await expect(account.getExportPreview()).rejects.toMatchObject({
      code: "unsupported",
    });
  });
});

describe("FE-12A HTTP administration adapters", () => {
  it("keeps administrative calls server-authorized for regular users", async () => {
    const { admin } = setup(TEST_IDS.regularUser);
    await expect(admin.getProviderConfigs()).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(admin.native!.getHealth()).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(admin.setSponsorship({
      userId: TEST_IDS.regularUser,
      provider: "exa",
      active: true,
      expectedVersion: 0,
      dailyUnits: 10,
      monthlyUnits: 100,
      concurrencyLimit: 1,
    })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("maps provider configuration, settings versions and write-only sponsored credentials", async () => {
    const { backend, admin } = setup(TEST_IDS.adminUser);
    const configs = await admin.getProviderConfigs();
    expect(configs).toHaveLength(2);
    expect(configs.find((item) => item.provider === "exa")).toMatchObject({
      provider: "exa",
      enabled: true,
      sponsoredEnabled: true,
      credentialConfigured: false,
      maskedSuffix: null,
      lastTestStatus: "not_tested",
      lastTestedAt: null,
      version: 3,
      settingsVersion: 3,
      credentialVersion: null,
      updatedBy: null,
      updatedAt: TEST_NOW,
    });

    const settings = await admin.native!.getSettings();
    expect(settings.version).toBe(3);
    const updatedSettings = await admin.native!.updateSettings({
      expectedVersion: 3,
      providers: { groq: { enabled: false } },
    });
    expect(updatedSettings.version).toBe(4);
    expect(updatedSettings.providers.groq.enabled).toBe(false);

    const toggled = await admin.setProviderEnabled({
      provider: "exa",
      expectedVersion: 4,
      enabled: false,
    });
    expect(toggled).toMatchObject({
      provider: "exa",
      enabled: false,
      version: 5,
      settingsVersion: 5,
    });
    await expect(
      admin.setProviderEnabled({ provider: "exa", expectedVersion: 4, enabled: true }),
    ).rejects.toMatchObject({ code: "conflict" });

    const secret = "admin-exa-secret-0001";
    const saved = await admin.setSponsoredCredential({
      provider: "exa",
      expectedVersion: 3,
      apiKey: secret,
    });
    expect(saved).toMatchObject({
      provider: "exa",
      credentialConfigured: true,
      maskedSuffix: "…0001",
      credentialVersion: 1,
      settingsVersion: 5,
    });
    const replaced = await admin.setSponsoredCredential({
      provider: "exa",
      expectedVersion: 1,
      apiKey: "admin-exa-secret-0002",
    });
    expect(replaced).toMatchObject({
      credentialConfigured: true,
      maskedSuffix: "…0002",
      credentialVersion: 2,
    });
    await expect(
      admin.setSponsoredCredential({
        provider: "exa",
        expectedVersion: 1,
        apiKey: "admin-exa-stale-0003",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    const removed = await admin.removeSponsoredCredential({
      provider: "exa",
      expectedVersion: 2,
    });
    expect(removed).toMatchObject({
      credentialConfigured: false,
      credentialVersion: null,
      maskedSuffix: null,
    });
    for (const response of backend.responses) {
      expect(response.bodyText).not.toContain(secret);
      expect(response.bodyText).not.toContain("admin-exa-stale");
    }
    expect(backend.adminCredentials.has("exa")).toBe(false);
    await expect(
      admin.testSponsoredCredential({ provider: "exa" }),
    ).rejects.toMatchObject({ code: "unsupported" });
  });

  it("maps sponsorship mutations with optimistic versions and inherited policy defaults", async () => {
    const { backend, admin } = setup(TEST_IDS.adminUser);

    const granted = await admin.setSponsorship({
      userId: TEST_IDS.regularUser,
      provider: "exa",
      active: true,
      expectedVersion: 0,
      dailyUnits: 30,
      monthlyUnits: 300,
      concurrencyLimit: 1,
    });
    expect(granted).toMatchObject({
      userId: TEST_IDS.regularUser,
      provider: "exa",
      active: true,
      dailyUnits: 30,
      monthlyUnits: 300,
      concurrencyLimit: 1,
      version: 1,
      grantedBy: TEST_IDS.adminUser,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    });

    const revoked = await admin.setSponsorship({
      userId: TEST_IDS.regularUser,
      provider: "exa",
      active: false,
      expectedVersion: 1,
    });
    expect(revoked).toMatchObject({ active: false, version: 2, dailyUnits: 30 });
    await expect(
      admin.setSponsorship({
        userId: TEST_IDS.regularUser,
        provider: "exa",
        active: true,
        expectedVersion: 1,
        dailyUnits: 30,
        monthlyUnits: 300,
        concurrencyLimit: 1,
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    // Inherited limits (null) resolve from the documented policy precedence.
    backend.grants.set(`${TEST_IDS.regularUser}:groq`, {
      userId: TEST_IDS.regularUser,
      provider: "groq",
      active: true,
      dailyUnits: null,
      monthlyUnits: null,
      concurrencyLimit: null,
      version: 1,
      updatedAt: TEST_NOW,
    });
    const inheritedRevoke = await admin.setSponsorship({
      userId: TEST_IDS.regularUser,
      provider: "groq",
      active: false,
      expectedVersion: 1,
    });
    expect(inheritedRevoke).toMatchObject({
      active: false,
      dailyUnits: 100,
      monthlyUnits: 2000,
      concurrencyLimit: 2,
      grantedBy: TEST_IDS.adminUser,
    });
  });

  it("exposes native cursor admin endpoints, audit/usage/policy mapping and explicit legacy gaps", async () => {
    const { backend, admin } = setup(TEST_IDS.adminUser);

    const firstUsers = await admin.native!.listUsersCursor({ limit: 1 });
    expect(firstUsers.items).toHaveLength(1);
    expect(firstUsers.nextCursor).toBe("cursor-1");
    const secondUsers = await admin.native!.listUsersCursor({
      limit: 1,
      cursor: firstUsers.nextCursor,
    });
    expect(secondUsers.items).toHaveLength(1);
    expect(secondUsers.nextCursor).toBeNull();
    expect(firstUsers.items[0].userId).not.toBe(secondUsers.items[0].userId);
    await expect(
      admin.native!.listUsersCursor({ q: "aver" }),
    ).rejects.toMatchObject({ code: "unsupported" });
    await expect(
      admin.native!.listUsersCursor({ sponsorship: "sponsored" }),
    ).rejects.toMatchObject({ code: "unsupported" });

    const policies = await admin.native!.listUsagePolicies();
    expect(policies.items).toHaveLength(2);
    expect(policies.nextCursor).toBeNull();
    const updatedPolicy = await admin.native!.upsertUsagePolicy({
      userId: null,
      provider: null,
      dailyUnits: 120,
      monthlyUnits: 2400,
      concurrencyLimit: 3,
      enabled: true,
      expectedVersion: 1,
    });
    expect(updatedPolicy).toMatchObject({
      id: TEST_IDS.policyGlobal,
      dailyUnits: 120,
      monthlyUnits: 2400,
      concurrencyLimit: 3,
      version: 2,
    });

    const audit = await admin.native!.listAuditCursor({ limit: 10 });
    expect(audit.items).toHaveLength(1);
    expect(audit.items[0]).toMatchObject({
      id: TEST_IDS.audit,
      actorId: TEST_IDS.adminUser,
      action: "admin.settings.updated",
      targetType: "admin_settings",
      targetId: null,
      metadata: { providers: '["exa"]' },
      createdAt: TEST_NOW,
    });
    expect(audit.nextCursor).toBeNull();
    await expect(
      admin.native!.listAuditCursor({ actorId: TEST_IDS.adminUser }),
    ).rejects.toMatchObject({ code: "unsupported" });

    await expect(admin.native!.getHealth()).resolves.toEqual({
      status: "ok",
      checkedAt: TEST_NOW,
      liveAiWorker: "not_configured",
      usageAccountingEnabled: false,
    });
    await expect(admin.native!.getUsage()).resolves.toEqual({
      liveUsageAvailable: false,
      period: "utc_day",
      configuredPolicyCount: 2,
      activeSponsorGrantCount: 0,
      configuredProviderCredentialCount: 0,
    });
    await expect(admin.native!.getJobs()).resolves.toEqual({
      available: false,
      items: [],
      nextCursor: null,
    });

    const sponsorPage = await admin.native!.listSponsorGrants({
      userId: TEST_IDS.regularUser,
    });
    expect(sponsorPage.items).toEqual([]);
    expect(sponsorPage.nextCursor).toBeNull();
    expect(await admin.native!.getSponsorGrant(TEST_IDS.regularUser, "exa")).toBeNull();

    const jobsRequestsBefore = backend.requests.filter(
      (request) => request.path === "/admin/jobs",
    ).length;
    for (const call of [
      () => admin.getOverview(),
      () => admin.listUsers(),
      () =>
        admin.setUserStatus({
          userId: TEST_IDS.regularUser,
          status: "disabled",
          expectedVersion: 1,
        }),
      () => admin.getUsagePolicy(),
      () => admin.updateUsagePolicy(),
      () => admin.listAudit(),
      () => admin.listJobs(),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: "unsupported" });
    }
    expect(
      backend.requests.filter((request) => request.path === "/admin/jobs").length,
    ).toBe(jobsRequestsBefore);
  });
});
