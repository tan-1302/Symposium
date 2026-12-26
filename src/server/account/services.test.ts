import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SymposiumError } from "@/domain/contracts";
import { AdminService } from "@/server/account/admin-service";
import { CredentialService, parseByteaField, toByteaHex } from "@/server/account/credential-service";
import { encodeCursor } from "@/server/account/pagination";
import { ProfileService } from "@/server/account/profile-service";
import {
  CREDENTIAL_ENCRYPTION_ENV,
  CredentialVault,
  providerCredentialAad,
  userCredentialAad,
} from "@/server/crypto/credential-vault";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const ADMIN = "99999999-9999-4999-8999-999999999991";
const KEY_1 = Buffer.alloc(32, 11).toString("base64");
const KEY_2 = Buffer.alloc(32, 22).toString("base64");

interface RpcCall {
  readonly schema: string;
  readonly name: string;
  readonly args: Record<string, unknown>;
}

type RpcHandler = (
  schema: string,
  name: string,
  args: Record<string, unknown>,
) => { data: unknown; error: null | { code: string } };

function fakeSupabase(handler: RpcHandler): {
  client: SupabaseClient;
  calls: RpcCall[];
} {
  const calls: RpcCall[] = [];
  const client = {
    schema(schema: string) {
      return {
        rpc: async (name: string, args: Record<string, unknown> = {}) => {
          calls.push({ schema, name, args });
          return handler(schema, name, args);
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

function vaultWith(keys: Record<string, string>, active: number): CredentialVault {
  return CredentialVault.fromEnvironment({
    CREDENTIAL_ENCRYPTION_KEYS: JSON.stringify(keys),
    CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION: String(active),
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("ProfileService", () => {
  it("maps partial stored preferences into merged defaults", async () => {
    const { client } = fakeSupabase(() => ({
      data: {
        version: 3,
        preferences: {
          schemaVersion: 1,
          appearance: { theme: "sand" },
          notifications: { researchComplete: true },
        },
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      error: null,
    }));
    const service = new ProfileService({ supabase: client });
    const envelope = await service.getSettings();
    expect(envelope.version).toBe(3);
    expect(envelope.settings.appearance.theme).toBe("sand");
    expect(envelope.settings.locale).toBe("en");
    expect(envelope.settings.notifications.researchComplete).toBe(true);
    expect(envelope.settings.notifications.weeklyDigest).toBe(false);
  });

  it("merges a settings patch and sends the complete validated document with expectedVersion", async () => {
    const { client, calls } = fakeSupabase((_schema, name, args) => {
      if (name === "get_settings") {
        return {
          data: {
            version: 4,
            preferences: { schemaVersion: 1, appearance: { theme: "pearl" } },
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      return {
        data: {
          version: 5,
          preferences: args.p_preferences,
          updatedAt: "2026-01-01T00:00:01.000Z",
        },
        error: null,
      };
    });
    const service = new ProfileService({ supabase: client });
    const result = await service.updateSettings({
      expectedVersion: 4,
      locale: "en-GB",
      appearance: { theme: "obsidian" },
      generation: { defaultProviderMode: "sponsored" },
    });
    expect(result.version).toBe(5);
    expect(result.settings.appearance.theme).toBe("obsidian");
    expect(result.settings.locale).toBe("en-GB");
    expect(result.settings.generation.defaultProviderMode).toBe("sponsored");
    const updateCall = calls.find((call) => call.name === "update_settings");
    expect(updateCall?.schema).toBe("account_api");
    expect(updateCall?.args.p_expected_version).toBe(4);
    expect(updateCall?.args.p_preferences).toMatchObject({
      schemaVersion: 1,
      appearance: { theme: "obsidian" },
      locale: "en-GB",
      generation: { defaultProviderMode: "sponsored", language: null },
      notifications: {
        productUpdates: false,
        researchComplete: false,
        weeklyDigest: false,
      },
    });
  });

  it("maps stale settings conflicts to the shared conflict taxonomy", async () => {
    const { client } = fakeSupabase((_schema, name) =>
      name === "get_settings"
        ? {
            data: {
              version: 1,
              preferences: { schemaVersion: 1 },
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
            error: null,
          }
        : { data: null, error: { code: "SY004" } },
    );
    const service = new ProfileService({ supabase: client });
    await expect(
      service.updateSettings({ expectedVersion: 1, locale: "en" }),
    ).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("CredentialService", () => {
  it("lists metadata for the supported provider, filtering retired stored rows", async () => {
    const { client } = fakeSupabase(() => ({
      data: [
        {
          provider: "exa",
          configured: true,
          maskedSuffix: "retired",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        {
          provider: "groq",
          configured: true,
          maskedSuffix: "wxyz",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      error: null,
    }));
    const service = new CredentialService({ supabase: client, userId: USER_A });
    const list = await service.list();
    expect(list.total).toBe(1);
    expect(list.items[0]).toEqual({
      provider: "groq",
      configured: true,
      maskedSuffix: "wxyz",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("encrypts a personal credential before persistence and never returns plaintext", async () => {
    const vault = vaultWith({ "1": KEY_1 }, 1);
    const serviceClient = fakeSupabase(() => ({
      data: {
        provider: "groq",
        configured: true,
        maskedSuffix: "4567",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      error: null,
    }));
    const service = new CredentialService({
      supabase: serviceClient.client,
      userId: USER_A,
      vault,
      serviceClient: serviceClient.client,
    });
    const secret = "groq-super-secret-key-4567";
    const metadata = await service.put("groq", { apiKey: secret });
    expect(metadata.configured).toBe(true);
    expect(metadata.maskedSuffix).toBe("4567");
    expect(JSON.stringify(metadata)).not.toContain(secret);

    const call = serviceClient.calls.find((item) => item.name === "save_credential");
    expect(call?.schema).toBe("account_api");
    expect(call?.args.p_actor_id).toBe(USER_A);
    expect(call?.args.p_provider).toBe("groq");
    expect(call?.args.p_masked_suffix).toBe("4567");
    expect(JSON.stringify(call?.args)).not.toContain(secret);

    const ciphertext = parseByteaField(String(call?.args.p_ciphertext));
    const nonce = parseByteaField(String(call?.args.p_nonce));
    const authTag = parseByteaField(String(call?.args.p_auth_tag));
    expect(ciphertext.toString("utf8")).not.toContain(secret);
    expect(vault.decrypt(
      {
        ciphertext,
        nonce,
        authTag,
        keyVersion: Number(call?.args.p_key_version),
        algorithm: String(call?.args.p_algorithm),
      },
      userCredentialAad(USER_A, "groq"),
    )).toBe(secret);
  });

  it("rejects invalid provider key input before encrypting or calling storage", async () => {
    const serviceClient = fakeSupabase(() => ({ data: null, error: null }));
    const service = new CredentialService({
      supabase: serviceClient.client,
      userId: USER_A,
      vault: vaultWith({ "1": KEY_1 }, 1),
      serviceClient: serviceClient.client,
    });
    await expect(
      service.put("groq", { apiKey: "a".repeat(513) }),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      service.put("groq", { apiKey: "short" }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(serviceClient.calls).toHaveLength(0);
  });

  it("fails closed with a safe error when encryption configuration is missing", async () => {
    vi.stubEnv(CREDENTIAL_ENCRYPTION_ENV.keys, "");
    vi.stubEnv(CREDENTIAL_ENCRYPTION_ENV.activeVersion, "");
    const serviceClient = fakeSupabase(() => ({
      data: {
        provider: "groq",
        configured: true,
        maskedSuffix: "1234",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      error: null,
    }));
    const service = new CredentialService({
      supabase: serviceClient.client,
      userId: USER_A,
      serviceClient: serviceClient.client,
    });
    await expect(
      service.put("groq", { apiKey: "groq-secret-12345678" }),
    ).rejects.toMatchObject({ code: "transient" });
    expect(serviceClient.calls).toHaveLength(0);
  });

  it("tests a stored credential by decrypting with owner/provider AAD and rejects tampering", async () => {
    const vault = vaultWith({ "1": KEY_1 }, 1);
    const secret = "groq-stored-secret-9876";
    const envelope = vault.encrypt(secret, userCredentialAad(USER_A, "groq"));
    const tampered = {
      provider: "groq",
      ciphertext: toByteaHex(Buffer.from(envelope.ciphertext)),
      nonce: toByteaHex(envelope.nonce),
      authTag: toByteaHex(envelope.authTag),
      keyVersion: 1,
      algorithm: "aes-256-gcm",
      maskedSuffix: "9876",
      version: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const serviceClient = fakeSupabase(() => ({
      data: tampered,
      error: null,
    }));
    const service = new CredentialService({
      supabase: serviceClient.client,
      userId: USER_A,
      vault,
      serviceClient: serviceClient.client,
    });
    await expect(service.test("groq", {})).resolves.toEqual({
      provider: "groq",
      formatValid: true,
      stored: true,
      connectivityTested: false,
    });

    const tamperedService = new CredentialService({
      supabase: serviceClient.client,
      userId: USER_B,
      vault,
      serviceClient: fakeSupabase(() => ({ data: tampered, error: null })).client,
    });
    await expect(tamperedService.test("groq", {})).rejects.toMatchObject({
      code: "internal",
    });
  });

  it("tests a supplied key format only and never performs a provider call", async () => {
    const serviceClient = fakeSupabase(() => ({ data: null, error: null }));
    const service = new CredentialService({
      supabase: serviceClient.client,
      userId: USER_A,
      vault: vaultWith({ "1": KEY_1 }, 1),
      serviceClient: serviceClient.client,
    });
    await expect(
      service.test("groq", { apiKey: "gsk-test-key-123456" }),
    ).resolves.toEqual({
      provider: "groq",
      formatValid: true,
      stored: false,
      connectivityTested: false,
    });
    expect(serviceClient.calls).toHaveLength(0);
  });

  it("rotates old-key ciphertext to the active key version using optimistic version checks", async () => {
    const vaultOld = vaultWith({ "1": KEY_1 }, 1);
    const secret = "rotation-secret-key";
    const legacy = vaultOld.encrypt(secret, userCredentialAad(USER_A, "groq"));
    const row = {
      userId: USER_A,
      provider: "groq",
      ciphertext: toByteaHex(Buffer.from(legacy.ciphertext)),
      nonce: toByteaHex(legacy.nonce),
      authTag: toByteaHex(legacy.authTag),
      keyVersion: 1,
      algorithm: "aes-256-gcm",
      maskedSuffix: "key1",
      version: 3,
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const savedArgs: Array<Record<string, unknown>> = [];
    const serviceClient = fakeSupabase((_schema, name, args) => {
      if (name === "list_credential_ciphertexts") {
        return { data: { items: [row], hasMore: false }, error: null };
      }
      savedArgs.push(args);
      return {
        data: {
          provider: "groq",
          configured: true,
          maskedSuffix: "key1",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        error: null,
      };
    });
    const rotating = new CredentialService({
      supabase: serviceClient.client,
      userId: USER_A,
      vault: vaultWith({ "1": KEY_1, "2": KEY_2 }, 2),
      serviceClient: serviceClient.client,
    });
    await expect(rotating.rotateStoredCredentials()).resolves.toEqual({
      inspected: 1,
      rotated: 1,
      skipped: 0,
    });
    expect(savedArgs[0]?.p_expected_version).toBe(3);
    expect(savedArgs[0]?.p_key_version).toBe(2);
    const decrypted = vaultWith({ "1": KEY_1, "2": KEY_2 }, 2).decrypt(
      {
        ciphertext: parseByteaField(String(savedArgs[0]?.p_ciphertext)),
        nonce: parseByteaField(String(savedArgs[0]?.p_nonce)),
        authTag: parseByteaField(String(savedArgs[0]?.p_auth_tag)),
        keyVersion: 2,
        algorithm: "aes-256-gcm",
      },
      userCredentialAad(USER_A, "groq"),
    );
    expect(decrypted).toBe(secret);
  });
});

describe("AdminService", () => {
  it("paginates admin users with opaque validated cursors", async () => {
    const firstItem = {
      userId: USER_A,
      username: "avery",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      isAdmin: false,
      activeSponsorships: [],
    };
    const { client, calls } = fakeSupabase((_schema, name) => {
      if (name === "list_users") {
        return { data: { items: [firstItem], hasMore: true }, error: null };
      }
      return { data: null, error: null };
    });
    const admin = new AdminService({ supabase: client, userId: ADMIN });
    const page = await admin.listUsers({ limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeTruthy();
    expect(calls[0]?.args).toMatchObject({
      p_limit: 1,
      p_after_created_at: null,
      p_after_user_id: null,
    });

    const decoded = JSON.parse(
      Buffer.from(page.nextCursor ?? "", "base64url").toString("utf8"),
    ) as { createdAt: string; userId: string };
    await admin.listUsers({ limit: 1, cursor: page.nextCursor ?? undefined });
    expect(calls[1]?.args).toMatchObject({
      p_after_created_at: decoded.createdAt,
      p_after_user_id: decoded.userId,
    });

    await expect(admin.listUsers({ cursor: "tampered!!" })).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("forwards only supplied sponsor grant fields and parses the result", async () => {
    const { client, calls } = fakeSupabase(() => ({
      data: {
        userId: USER_B,
        username: "rowan",
        provider: "groq",
        active: true,
        dailyUnits: 3,
        monthlyUnits: null,
        concurrencyLimit: null,
        version: 1,
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      error: null,
    }));
    const admin = new AdminService({ supabase: client, userId: ADMIN });
    const result = await admin.upsertSponsorGrant(USER_B, {
      provider: "groq",
      active: true,
      dailyUnits: 3,
    });
    expect(result.active).toBe(true);
    expect(calls[0]?.schema).toBe("admin_api");
    expect(calls[0]?.args.p_input).toEqual({
      provider: "groq",
      active: true,
      dailyUnits: 3,
    });
  });

  it("reads and patches provider policy with optimistic expectedVersion while preserving legacy DB config", async () => {
    const currentConfig = {
      schemaVersion: 1,
      exa: { enabled: true, sponsoredEnabled: false },
      groq: { enabled: true, sponsoredEnabled: false },
    };
    const { client, calls } = fakeSupabase((_schema, name, args) => {
      if (name === "get_admin_settings") {
        return {
          data: {
            items: [
              {
                key: "providers",
                config: currentConfig,
                version: 2,
                updatedAt: "2026-01-01T00:00:00.000Z",
              },
            ],
          },
          error: null,
        };
      }
      return {
        data: {
          key: "providers",
          config: args.p_config,
          version: 3,
          updatedAt: "2026-01-01T00:00:01.000Z",
        },
        error: null,
      };
    });
    const admin = new AdminService({ supabase: client, userId: ADMIN });
    const settings = await admin.getSettings();
    expect(settings.providers).toEqual({
      schemaVersion: 1,
      groq: { enabled: true, sponsoredEnabled: false },
    });
    expect(settings.providers).not.toHaveProperty("exa");

    const updated = await admin.updateSettings({
      expectedVersion: 2,
      providers: { groq: { sponsoredEnabled: true } },
    });
    expect(updated.providers.groq).toEqual({
      enabled: true,
      sponsoredEnabled: true,
    });
    expect(updated.providers).not.toHaveProperty("exa");
    const updateCall = calls.find((call) => call.name === "update_admin_settings");
    expect(updateCall?.args).toMatchObject({
      p_key: "providers",
      p_expected_version: 2,
    });
    expect(updateCall?.args.p_config).toEqual({
      schemaVersion: 1,
      exa: { enabled: true, sponsoredEnabled: false },
      groq: { enabled: true, sponsoredEnabled: true },
    });
  });

  it("encrypts sponsored provider credentials with provider AAD and never returns secrets", async () => {
    const vault = vaultWith({ "1": KEY_1 }, 1);
    const serviceClient = fakeSupabase(() => ({
      data: {
        provider: "groq",
        configured: true,
        maskedSuffix: "4321",
        updatedAt: "2026-01-01T00:00:00.000Z",
        version: 1,
      },
      error: null,
    }));
    const admin = new AdminService({
      supabase: serviceClient.client,
      userId: ADMIN,
      vault,
      serviceClient: serviceClient.client,
    });
    const secret = "gsk-sponsored-secret-key-4321";
    const result = await admin.putProviderCredential("groq", { apiKey: secret });
    expect(result.configured).toBe(true);
    expect(JSON.stringify(result)).not.toContain(secret);
    const call = serviceClient.calls.find(
      (item) => item.name === "save_provider_credential",
    );
    expect(call?.schema).toBe("admin_api");
    expect(call?.args.p_actor_id).toBe(ADMIN);
    expect(JSON.stringify(call?.args)).not.toContain(secret);
    const decrypted = vault.decrypt(
      {
        ciphertext: parseBytef(String(call?.args.p_ciphertext)),
        nonce: parseBytef(String(call?.args.p_nonce)),
        authTag: parseBytef(String(call?.args.p_auth_tag)),
        keyVersion: 1,
        algorithm: "aes-256-gcm",
      },
      providerCredentialAad("groq"),
    );
    expect(decrypted).toBe(secret);
  });

  it("reports honest empty/unavailable administrative states", () => {
    const { client } = fakeSupabase(() => ({ data: null, error: null }));
    const admin = new AdminService({ supabase: client, userId: ADMIN });
    expect(admin.listJobs()).toEqual({
      available: false,
      items: [],
      nextCursor: null,
    });
  });

  it("rejects a malformed cursor before calling the database", async () => {
    const { client, calls } = fakeSupabase(() => ({ data: null, error: null }));
    const admin = new AdminService({ supabase: client, userId: ADMIN });
    await expect(
      admin.listAudit({ cursor: encodeCursor({ createdAt: "bad", id: USER_A }) }),
    ).rejects.toBeInstanceOf(SymposiumError);
    expect(calls).toHaveLength(0);
  });
});

function parseBytef(value: string): Buffer {
  return parseByteaField(value);
}
