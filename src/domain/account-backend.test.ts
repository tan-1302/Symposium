import { describe, expect, it } from "vitest";

import {
  adminProviderPatchSchema,
  adminSettingsPatchSchema,
  applyProviderPolicyPatch,
  applySettingsPatch,
  credentialInputSchema,
  defaultSettings,
  mergeStoredSettings,
  providerApiKeySchema,
  settingsPatchSchema,
  settingsSchema,
  sponsorGrantInputSchema,
  storedPreferencesSchema,
  themeSchema,
  usagePolicyInputSchema,
} from "@/domain/account";
import {
  maskApiKeySuffix,
  resolveCredentialSource,
  resolveSponsorshipSource,
  validateApiKeyForProvider,
  validateRequestedProviderMode,
} from "@/domain/credential-policy";

const baseState = {
  providerEnabled: true,
  sponsoredEnabled: true,
  personalConfigured: false,
  sponsoredCredentialConfigured: true,
  sponsorGrantActive: true,
  usagePolicyEnabled: true,
};

describe("settings contracts", () => {
  it("supports the three accepted appearance themes", () => {
    expect(themeSchema.options).toEqual(["obsidian", "pearl", "sand"]);
    expect(defaultSettings().appearance.theme).toBe("obsidian");
  });

  it("merges legacy/default stored preferences into complete, valid settings", () => {
    expect(mergeStoredSettings({ schemaVersion: 1 })).toEqual(defaultSettings());
    const merged = mergeStoredSettings({
      schemaVersion: 1,
      appearance: { theme: "sand" },
      notifications: { weeklyDigest: true },
    });
    expect(merged.appearance.theme).toBe("sand");
    expect(merged.notifications.weeklyDigest).toBe(true);
    expect(merged.notifications.productUpdates).toBe(false);
    expect(merged.generation).toEqual({
      defaultProviderMode: "byok",
      language: null,
    });
    expect(settingsSchema.safeParse(merged).success).toBe(true);
  });

  it("rejects arbitrary configuration and protected attributes in settings", () => {
    expect(storedPreferencesSchema.safeParse({ schemaVersion: 1, role: "admin" }).success).toBe(false);
    expect(storedPreferencesSchema.safeParse({ schemaVersion: 1, admin: true }).success).toBe(false);
    expect(storedPreferencesSchema.safeParse({ schemaVersion: 1, quota: 999 }).success).toBe(false);
    expect(storedPreferencesSchema.safeParse({ schemaVersion: 1, sponsor: true }).success).toBe(false);
    expect(
      storedPreferencesSchema.safeParse({
        schemaVersion: 1,
        appearance: { theme: "sand", extra: true },
      }).success,
    ).toBe(false);
    expect(
      storedPreferencesSchema.safeParse({
        schemaVersion: 1,
        appearance: { theme: "neon" },
      }).success,
    ).toBe(false);
    expect(
      storedPreferencesSchema.safeParse({
        schemaVersion: 2,
      }).success,
    ).toBe(false);
  });

  it("applies partial settings patches while preserving unchanged values", () => {
    const updated = applySettingsPatch(defaultSettings(), {
      expectedVersion: 1,
      locale: "en-GB",
      generation: { language: "fr" },
    });
    expect(updated.locale).toBe("en-GB");
    expect(updated.generation).toEqual({
      defaultProviderMode: "byok",
      language: "fr",
    });
    expect(updated.appearance.theme).toBe("obsidian");

    const cleared = applySettingsPatch(updated, {
      expectedVersion: 2,
      generation: { language: null },
    });
    expect(cleared.generation.language).toBeNull();
  });

  it("requires optimistic expectedVersion and at least one patch field", () => {
    expect(settingsPatchSchema.safeParse({ locale: "en" }).success).toBe(false);
    expect(
      settingsPatchSchema.safeParse({ expectedVersion: 1 }).success,
    ).toBe(false);
    expect(
      settingsPatchSchema.safeParse({ expectedVersion: 0, locale: "en" }).success,
    ).toBe(false);
    expect(
      settingsPatchSchema.safeParse({
        expectedVersion: 1,
        locale: "en",
        // protected field through a patch payload
        role: "admin",
      }).success,
    ).toBe(false);
  });

  it("rejects invalid locales and provider modes", () => {
    expect(
      settingsPatchSchema.safeParse({ expectedVersion: 1, locale: "EN_gb" }).success,
    ).toBe(false);
    expect(
      settingsPatchSchema.safeParse({
        expectedVersion: 1,
        generation: { defaultProviderMode: "auto" },
      }).success,
    ).toBe(false);
  });
});

describe("credential input validation", () => {
  it("trims and accepts printable ASCII provider keys", () => {
    const parsed = credentialInputSchema.parse({
      apiKey: "  sk-test-abcdef123456  ",
      expectedVersion: 2,
    });
    expect(parsed.apiKey).toBe("sk-test-abcdef123456");
    expect(parsed.expectedVersion).toBe(2);
    expect(maskApiKeySuffix(parsed.apiKey)).toBe("3456");
  });

  it("rejects short, control-character, whitespace and overlong keys", () => {
    expect(providerApiKeySchema.safeParse("short").success).toBe(false);
    expect(providerApiKeySchema.safeParse("key with spaces 123").success).toBe(false);
    expect(providerApiKeySchema.safeParse("line\nbreak-key-123").success).toBe(false);
    expect(providerApiKeySchema.safeParse("x".repeat(513)).success).toBe(false);
    expect(
      credentialInputSchema.safeParse({ apiKey: "sk-test-abcdef123" }).success,
    ).toBe(true);
    expect(
      credentialInputSchema.safeParse({
        apiKey: "sk-test-abcdef123",
        role: "admin",
      }).success,
    ).toBe(false);
  });

  it("applies provider bounds without paid provider calls", () => {
    expect(validateApiKeyForProvider("groq", "a".repeat(512)).ok).toBe(true);
    expect(validateApiKeyForProvider("groq", "a".repeat(513)).ok).toBe(false);
    expect(validateApiKeyForProvider("groq", "short").ok).toBe(false);
    expect(validateApiKeyForProvider("groq", "bad key whitespace").ok).toBe(false);
  });
});

describe("credential resolution precedence", () => {
  it("prefers a configured personal credential", () => {
    expect(
      resolveCredentialSource({ ...baseState, personalConfigured: true }),
    ).toEqual({ available: true, source: "personal", reason: null });
  });

  it("never silently falls back when a personal credential exists but the provider is disabled", () => {
    expect(
      resolveCredentialSource({
        ...baseState,
        providerEnabled: false,
        personalConfigured: true,
      }),
    ).toEqual({
      available: false,
      source: null,
      reason: "provider_disabled",
    });
  });

  it("blocks all sources when the effective usage policy is disabled", () => {
    expect(
      resolveCredentialSource({
        ...baseState,
        usagePolicyEnabled: false,
        personalConfigured: true,
      }),
    ).toEqual({
      available: false,
      source: null,
      reason: "usage_policy_disabled",
    });
  });

  it("requires every sponsorship gate before sponsored resolution", () => {
    expect(resolveCredentialSource({ ...baseState, sponsoredEnabled: false }))
      .toEqual({ available: false, source: null, reason: "sponsored_disabled" });
    expect(resolveCredentialSource({ ...baseState, sponsorGrantActive: false }))
      .toEqual({
        available: false,
        source: null,
        reason: "sponsorship_not_active",
      });
    expect(
      resolveCredentialSource({
        ...baseState,
        sponsoredCredentialConfigured: false,
      }),
    ).toEqual({
      available: false,
      source: null,
      reason: "sponsored_credential_unavailable",
    });
    expect(resolveCredentialSource(baseState)).toEqual({
      available: true,
      source: "sponsored",
      reason: null,
    });
  });

  it("resolves sponsorship eligibility independently of personal credentials", () => {
    expect(
      resolveSponsorshipSource({ ...baseState, personalConfigured: true }),
    ).toEqual({ eligible: true, reason: null });
    expect(resolveSponsorshipSource({ ...baseState, sponsorGrantActive: false }))
      .toEqual({ eligible: false, reason: "sponsorship_not_active" });
  });

  it("honors explicit requested provider mode without cross-mode substitution", () => {
    expect(
      validateRequestedProviderMode(
        { ...baseState, personalConfigured: false },
        "byok",
      ),
    ).toEqual({
      available: false,
      source: null,
      reason: "personal_credential_unavailable",
    });
    expect(
      validateRequestedProviderMode(
        { ...baseState, personalConfigured: true },
        "sponsored",
      ),
    ).toEqual({ available: true, source: "sponsored", reason: null });
  });
});

describe("administration and usage-policy input validation", () => {
  it("validates sponsor grants and rejects negative/invalid limits", () => {
    expect(
      sponsorGrantInputSchema.safeParse({
        provider: "groq",
        active: true,
        dailyUnits: 0,
        monthlyUnits: null,
        concurrencyLimit: 2,
        expectedVersion: 1,
      }).success,
    ).toBe(true);
    expect(
      sponsorGrantInputSchema.safeParse({
        provider: "groq",
        active: true,
        dailyUnits: -1,
      }).success,
    ).toBe(false);
    expect(
      sponsorGrantInputSchema.safeParse({
        provider: "other",
        active: true,
      }).success,
    ).toBe(false);
    expect(
      sponsorGrantInputSchema.safeParse({
        provider: "exa",
        active: true,
      }).success,
    ).toBe(false);
    expect(
      sponsorGrantInputSchema.safeParse({
        provider: "groq",
        active: "yes",
      }).success,
    ).toBe(false);
    expect(
      sponsorGrantInputSchema.safeParse({
        provider: "groq",
        active: true,
        role: "admin",
      }).success,
    ).toBe(false);
  });

  it("validates usage policy inputs and rejects negative values", () => {
    expect(
      usagePolicyInputSchema.safeParse({
        dailyUnits: 0,
        monthlyUnits: 1,
        concurrencyLimit: 0,
        enabled: true,
      }).success,
    ).toBe(true);
    expect(
      usagePolicyInputSchema.safeParse({
        dailyUnits: -1,
        monthlyUnits: 1,
        concurrencyLimit: 0,
        enabled: true,
      }).success,
    ).toBe(false);
    expect(
      usagePolicyInputSchema.safeParse({
        dailyUnits: 1.5,
        monthlyUnits: 1,
        concurrencyLimit: 0,
        enabled: true,
      }).success,
    ).toBe(false);
    expect(
      usagePolicyInputSchema.safeParse({
        userId: "not-a-uuid",
        dailyUnits: 1,
        monthlyUnits: 1,
        concurrencyLimit: 0,
        enabled: true,
      }).success,
    ).toBe(false);
  });

  it("validates provider policy patches and merges partial changes", () => {
    const current = {
      schemaVersion: 1 as const,
      groq: { enabled: true, sponsoredEnabled: false },
    };
    const patch = adminSettingsPatchSchema.parse({
      expectedVersion: 1,
      providers: { groq: { sponsoredEnabled: true } },
    });
    expect(applyProviderPolicyPatch(current, patch)).toEqual({
      schemaVersion: 1,
      groq: { enabled: true, sponsoredEnabled: true },
    });
    expect(
      adminSettingsPatchSchema.safeParse({
        expectedVersion: 1,
        providers: { groq: {} },
      }).success,
    ).toBe(false);
    expect(
      adminSettingsPatchSchema.safeParse({
        expectedVersion: 1,
        providers: { groq: { enabled: "yes" } },
      }).success,
    ).toBe(false);
    expect(
      adminSettingsPatchSchema.safeParse({
        expectedVersion: 1,
        providers: { exa: { enabled: true } },
      }).success,
    ).toBe(false);
    expect(
      adminProviderPatchSchema.safeParse({ expectedVersion: 1 }).success,
    ).toBe(false);
    expect(
      adminProviderPatchSchema.safeParse({
        expectedVersion: 1,
        enabled: false,
        sponsoredEnabled: true,
      }).success,
    ).toBe(true);
  });
});
