import { describe, expect, it } from "vitest";

import {
  accountSchema,
  credentialStatusSchema,
  setCredentialInputSchema,
  sponsorGrantSchema,
  updateUserProfileInputSchema,
  updateUserSettingsInputSchema,
  userPreferencesSchema,
} from "@/domain/account";
import {
  adminAuditMetadataSchema,
  sponsorshipChangeInputSchema,
  updateUsagePolicyInputSchema,
  usagePolicyValuesSchema,
} from "@/domain/admin";

const validPolicy = {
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
};

describe("FE-10 contract validation", () => {
  it("accepts valid profile updates and rejects empty, malformed or privileged fields", () => {
    expect(
      updateUserProfileInputSchema.safeParse({
        expectedVersion: 1,
        displayName: "Avery",
      }).success,
    ).toBe(true);
    expect(
      updateUserProfileInputSchema.safeParse({ expectedVersion: 1 }).success,
    ).toBe(false);
    expect(
      updateUserProfileInputSchema.safeParse({
        expectedVersion: 1,
        displayName: "Avery",
        platformRole: "admin",
      }).success,
    ).toBe(false);
    expect(
      updateUserProfileInputSchema.safeParse({
        expectedVersion: 1,
        username: "Bad Username!",
      }).success,
    ).toBe(false);
    expect(
      updateUserProfileInputSchema.safeParse({
        expectedVersion: 0,
        bio: "x",
      }).success,
    ).toBe(false);
  });

  it("validates account status, role, preferences and credential status shapes", () => {
    const account = accountSchema.safeParse({
      userId: "11111111-1111-4111-8111-111111111111",
      email: "avery@symposium.test",
      username: "avery.chen",
      displayName: "Avery Chen",
      workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      workspaceName: "Private workspace",
      platformRole: "user",
      status: "active",
      version: 1,
      createdAt: "2026-12-20T09:00:00.000Z",
      updatedAt: "2026-12-20T09:00:00.000Z",
    });
    expect(account.success).toBe(true);
    expect(
      accountSchema.safeParse({
        ...(account.success ? account.data : {}),
        platformRole: "superadmin",
      }).success,
    ).toBe(false);
    expect(
      userPreferencesSchema.safeParse({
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
      }).success,
    ).toBe(true);
    expect(
      updateUserSettingsInputSchema.safeParse({
        expectedVersion: 1,
        preferences: { language: "xx" },
      }).success,
    ).toBe(false);
    expect(
      credentialStatusSchema.safeParse({
        provider: "groq",
        configured: true,
        enabled: true,
        maskedSuffix: "GROQ•4K7Q",
        lastTestStatus: "simulated_pass",
        lastTestedAt: null,
        version: 1,
        updatedAt: null,
        apiKey: "must-not-be-accepted",
      }).success,
    ).toBe(false);
  });

  it("validates write-only credential inputs and sponsorship grant limits", () => {
    expect(
      setCredentialInputSchema.safeParse({ provider: "groq", apiKey: "demo-groq-test-0001" })
        .success,
    ).toBe(true);
    expect(
      setCredentialInputSchema.safeParse({ provider: "groq", apiKey: "short" }).success,
    ).toBe(false);
    expect(
      setCredentialInputSchema.safeParse({
        provider: "groq",
        apiKey: "demo-groq-test-0001",
        persist: true,
      }).success,
    ).toBe(false);
    expect(
      setCredentialInputSchema.safeParse({
        provider: "exa",
        apiKey: "demo-retired-provider-0001",
      }).success,
    ).toBe(false);
    const grant = {
      userId: "11111111-1111-4111-8111-111111111111",
      provider: "groq",
      active: true,
      dailyUnits: 20,
      monthlyUnits: 200,
      concurrencyLimit: 2,
      version: 1,
      grantedBy: "33333333-3333-4333-8333-333333333333",
      createdAt: "2026-12-20T09:00:00.000Z",
      updatedAt: "2026-12-20T09:00:00.000Z",
    };
    expect(sponsorGrantSchema.safeParse(grant).success).toBe(true);
    expect(
      sponsorGrantSchema.safeParse({ ...grant, dailyUnits: -1 }).success,
    ).toBe(false);
    expect(
      sponsorGrantSchema.safeParse({ ...grant, monthlyUnits: 10 }).success,
    ).toBe(false);
  });
});

describe("FE-11 admin contract validation", () => {
  it("accepts the seeded policy and rejects negative, unsupported or inconsistent limits", () => {
    expect(usagePolicyValuesSchema.safeParse(validPolicy).success).toBe(true);
    const invalid: unknown[] = [
      { ...validPolicy, globalDailyUnits: -10 },
      { ...validPolicy, globalDailyUnits: 0 },
      { ...validPolicy, globalDailyUnits: 1.5 },
      { ...validPolicy, globalDailyUnits: "1000" },
      { ...validPolicy, globalMonthlyUnits: 500 },
      { ...validPolicy, perUserDailyUnits: 2000 },
      { ...validPolicy, perUserMonthlyUnits: 50000 },
      { ...validPolicy, sponsoredDailyUnits: 2000 },
      { ...validPolicy, defaultConcurrencyLimit: 101 },
      {
        ...validPolicy,
        providerLimits: {
          groq: { dailyUnits: -1, monthlyUnits: 100, maxConcurrent: 2 },
        },
      },
      {
        ...validPolicy,
        providerLimits: {
          groq: { dailyUnits: 600, monthlyUnits: 500, maxConcurrent: 2 },
        },
      },
      {
        ...validPolicy,
        providerLimits: {
          exa: { dailyUnits: 500, monthlyUnits: 10000, maxConcurrent: 2 },
          groq: validPolicy.providerLimits.groq,
        },
      },
    ];
    for (const value of invalid) {
      expect(usagePolicyValuesSchema.safeParse(value).success).toBe(false);
    }
    expect(
      updateUsagePolicyInputSchema.safeParse({
        expectedVersion: 1,
        policy: validPolicy,
      }).success,
    ).toBe(true);
    expect(
      updateUsagePolicyInputSchema.safeParse({
        expectedVersion: 0,
        policy: validPolicy,
      }).success,
    ).toBe(false);
  });

  it("validates sponsorship change limits, periods and primitive-only audit metadata", () => {
    const base = {
      userId: "11111111-1111-4111-8111-111111111111",
      provider: "groq",
      active: true,
      expectedVersion: 0,
      dailyUnits: 20,
      monthlyUnits: 200,
      concurrencyLimit: 2,
    };
    expect(sponsorshipChangeInputSchema.safeParse(base).success).toBe(true);
    expect(
      sponsorshipChangeInputSchema.safeParse({ ...base, provider: "exa" }).success,
    ).toBe(false);
    expect(
      sponsorshipChangeInputSchema.safeParse({ ...base, dailyUnits: -1 }).success,
    ).toBe(false);
    expect(
      sponsorshipChangeInputSchema.safeParse({ ...base, dailyUnits: 1.5 }).success,
    ).toBe(false);
    expect(
      sponsorshipChangeInputSchema.safeParse({ ...base, monthlyUnits: 10 }).success,
    ).toBe(false);
    expect(
      sponsorshipChangeInputSchema.safeParse({
        ...base,
        dailyUnits: undefined,
      }).success,
    ).toBe(false);
    expect(
      sponsorshipChangeInputSchema.safeParse({
        userId: base.userId,
        provider: "groq",
        active: false,
        expectedVersion: 1,
      }).success,
    ).toBe(true);

    expect(
      adminAuditMetadataSchema.safeParse({
        provider: "groq",
        active: true,
        dailyUnits: 20,
        maskedSuffix: "GROQ•4K7Q",
      }).success,
    ).toBe(true);
    expect(
      adminAuditMetadataSchema.safeParse({ nested: { apiKey: "secret" } }).success,
    ).toBe(false);
  });
});
