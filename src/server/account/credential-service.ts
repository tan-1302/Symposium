/**
 * BE-06 personal provider credential service.
 *
 * Plaintext API keys are write-only: they are validated, encrypted with the
 * server-only AES-256-GCM vault and persisted through a service-role-only RPC
 * bound to the verified session actor. Reads return metadata only. No method
 * returns plaintext or ciphertext externally; no method logs key material.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import {
  availabilityReasonSchema,
  credentialAvailabilityListSchema,
  credentialAvailabilitySchema,
  credentialInputSchema,
  providerCredentialListSchema,
  credentialMetadataSchema,
  providerCredentialTestResultSchema,
  PROVIDERS,
  type CredentialAvailability,
  type CredentialAvailabilityList,
  type CredentialInput,
  type ProviderCredentialList,
  type CredentialMetadata,
  type CredentialTestInput,
  type ProviderCredentialTestResult,
  type Provider,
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
  userCredentialAad,
} from "@/server/crypto/credential-vault";

import { callAccountRpc, callAccountRpcNullable } from "./rpc";
import { createServerServiceRoleClient } from "./service-client";

const rawMetadataListSchema = z.array(
  credentialMetadataSchema.extend({
    provider: z.string().min(1).max(64),
  }),
);
const rawSavedCredentialSchema = credentialMetadataSchema.extend({
  provider: z.string().min(1).max(64),
});

const storedCredentialSchema = z
  .object({
    userId: uuidSchema.optional(),
    provider: z.string().min(1).max(64),
    ciphertext: z.string().min(1),
    nonce: z.string().min(1),
    authTag: z.string().min(1),
    keyVersion: z.number().int().positive(),
    algorithm: z.string(),
    maskedSuffix: z.string(),
    version: versionSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

const storedCredentialListSchema = z
  .object({
    items: storedCredentialSchema.array(),
    hasMore: z.boolean(),
  })
  .strict();

const resolutionSchema = z
  .object({
    available: z.boolean(),
    source: z.enum(["personal", "sponsored"]).nullable(),
    reason: availabilityReasonSchema.nullable(),
  })
  .strict();

export function toByteaHex(buffer: Buffer): string {
  return `\\x${buffer.toString("hex")}`;
}

export function parseByteaField(value: string): Buffer {
  if (value.startsWith("\\x") || value.startsWith("0x")) {
    const hex = value.slice(2);
    if (
      hex.length === 0 ||
      hex.length % 2 !== 0 ||
      !/^[0-9a-fA-F]+$/.test(hex)
    ) {
      throw new SymposiumError("internal", "Stored credential metadata is invalid.");
    }
    return Buffer.from(hex, "hex");
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) {
    throw new SymposiumError("internal", "Stored credential metadata is invalid.");
  }
  const buffer = Buffer.from(value, "base64");
  if (buffer.length === 0) {
    throw new SymposiumError("internal", "Stored credential metadata is invalid.");
  }
  return buffer;
}

function toStoredCiphertext(
  record: z.infer<typeof storedCredentialSchema>,
) {
  try {
    return {
      ciphertext: parseByteaField(record.ciphertext),
      nonce: parseByteaField(record.nonce),
      authTag: parseByteaField(record.authTag),
      keyVersion: record.keyVersion,
      algorithm: record.algorithm,
    };
  } catch (error) {
    if (error instanceof SymposiumError) throw error;
    throw new SymposiumError("internal", "Stored credential metadata is invalid.");
  }
}

function metadataFor(
  provider: Provider,
  configured: readonly { provider: string; configured: boolean; maskedSuffix: string | null; updatedAt: string | null }[],
): CredentialMetadata {
  const found = configured.find((item) => item.provider === provider);
  return found
    ? credentialMetadataSchema.parse({ ...found, provider })
    : { provider, configured: false, maskedSuffix: null, updatedAt: null };
}

export interface CredentialServiceOptions {
  readonly supabase: SupabaseClient;
  readonly userId: UUID;
  /** Test seams; production uses the process key ring and service-role client. */
  readonly vault?: CredentialVault;
  readonly serviceClient?: SupabaseClient;
}

export class CredentialService {
  constructor(private readonly options: CredentialServiceOptions) {
    assertServerOnly("CredentialService");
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

  private validateKey(provider: Provider, apiKey: string): string {
    const validation = validateApiKeyForProvider(provider, apiKey);
    if (!validation.ok) {
      const message = validation.message ?? "Invalid API key.";
      throw new SymposiumError("validation", message, {
        fieldErrors: { apiKey: [message] },
      });
    }
    return apiKey.trim();
  }

  async list(): Promise<ProviderCredentialList> {
    const raw = await callAccountRpc(
      this.options.supabase,
      "list_credentials",
      {},
      rawMetadataListSchema,
      "credential metadata",
    );
    const items = PROVIDERS.map((provider) => metadataFor(provider, raw));
    return providerCredentialListSchema.parse({ items, total: items.length });
  }

  async availability(): Promise<CredentialAvailabilityList> {
    const raw = await callAccountRpc(
      this.options.supabase,
      "get_credential_availability",
      {},
      z.array(
        z
          .object({
            provider: z.string().min(1).max(64),
            available: z.boolean(),
            source: z.enum(["personal", "sponsored"]).nullable(),
            reason: availabilityReasonSchema.nullable(),
          })
          .strict(),
      ),
      "credential availability",
    );
    const items = PROVIDERS.map((provider) => {
      const found = raw.find((item) => item.provider === provider);
      if (!found) {
        throw new SymposiumError("internal", "Credential availability is incomplete.");
      }
      return credentialAvailabilitySchema.parse({ ...found, provider });
    });
    return credentialAvailabilityListSchema.parse({
      items,
      total: items.length,
    });
  }

  async put(
    provider: Provider,
    input: CredentialInput,
  ): Promise<CredentialMetadata> {
    const parsed = parseContract(credentialInputSchema, input, "credential");
    const apiKey = this.validateKey(provider, parsed.apiKey);
    const vault = this.getVault();
    const envelope = vault.encrypt(
      apiKey,
      userCredentialAad(this.options.userId, provider),
    );
    const maskedSuffix = maskApiKeySuffix(apiKey);
    const metadata = await callAccountRpc(
      this.getServiceClient(),
      "save_credential",
      {
        p_actor_id: this.options.userId,
        p_provider: provider,
        p_ciphertext: toByteaHex(envelope.ciphertext),
        p_nonce: toByteaHex(envelope.nonce),
        p_auth_tag: toByteaHex(envelope.authTag),
        p_key_version: envelope.keyVersion,
        p_algorithm: envelope.algorithm,
        p_masked_suffix: maskedSuffix,
        p_expected_version: parsed.expectedVersion ?? null,
      },
      credentialMetadataSchema,
      "credential metadata",
    );
    return metadata;
  }

  async remove(
    provider: Provider,
    expectedVersion?: number,
  ): Promise<CredentialMetadata> {
    const metadata = await callAccountRpc(
      this.getServiceClient(),
      "delete_credential",
      {
        p_actor_id: this.options.userId,
        p_provider: provider,
        p_expected_version: expectedVersion ?? null,
      },
      credentialMetadataSchema,
      "credential metadata",
    );
    return metadata;
  }

  async test(
    provider: Provider,
    input: CredentialTestInput,
  ): Promise<ProviderCredentialTestResult> {
    if (input.apiKey !== undefined) {
      this.validateKey(provider, input.apiKey);
      return providerCredentialTestResultSchema.parse({
        provider,
        formatValid: true,
        stored: false,
        connectivityTested: false,
      });
    }

    const record = await callAccountRpcNullable(
      this.getServiceClient(),
      "load_credential_ciphertext",
      { p_actor_id: this.options.userId, p_provider: provider },
      storedCredentialSchema,
      "stored credential",
    );
    if (!record) {
      throw new SymposiumError(
        "validation",
        "No credential is configured for this provider.",
        { fieldErrors: { apiKey: ["not_configured"] } },
      );
    }
    const vault = this.getVault();
    const plaintext = vault.decrypt(
      toStoredCiphertext(record),
      userCredentialAad(this.options.userId, provider),
    );
    this.validateKey(provider, plaintext);
    return providerCredentialTestResultSchema.parse({
      provider,
      formatValid: true,
      stored: true,
      connectivityTested: false,
    });
  }

  /**
   * Authoritative source resolution for the verified actor (server-only).
   * Returns safe availability metadata; never returns a credential value.
   */
  async resolveSource(provider: Provider): Promise<CredentialAvailability> {
    const resolution = await callAccountRpc(
      this.getServiceClient(),
      "resolve_credential_source",
      { p_actor_id: this.options.userId, p_provider: provider },
      resolutionSchema,
      "credential resolution",
    );
    return credentialAvailabilitySchema.parse({
      provider,
      ...resolution,
    });
  }

  /**
   * AI-01: Resolve and decrypt the personal provider credential for server-side
   * provider calls. Personal credentials are preferred and are never silently
   * replaced by sponsored fallback. Never logs or externally returns the key
   * beyond the immediate provider call site.
   */
  async resolveCredentialKey(provider: Provider): Promise<string> {
    const availability = await this.resolveSource(provider);
    if (!availability.available || availability.source !== "personal") {
      throw new SymposiumError(
        "forbidden",
        "No personal credential is configured for this provider.",
        {
          fieldErrors: {
            provider: [`${provider}_personal_credential_unavailable`],
          },
        },
      );
    }

    const record = await callAccountRpcNullable(
      this.getServiceClient(),
      "load_credential_ciphertext",
      { p_actor_id: this.options.userId, p_provider: provider },
      storedCredentialSchema,
      "stored credential",
    );
    if (!record) {
      throw new SymposiumError(
        "validation",
        "No credential is configured for this provider.",
        { fieldErrors: { apiKey: ["not_configured"] } },
      );
    }
    const vault = this.getVault();
    return vault.decrypt(
      toStoredCiphertext(record),
      userCredentialAad(this.options.userId, provider),
    );
  }

  /**
   * Operational key-version rotation for personal credentials: decrypts with
   * the stored key version and re-encrypts with the active version. Each update
   * uses optimistic version checking. No scheduler invokes this automatically.
   */
  async rotateStoredCredentials(): Promise<{
    readonly inspected: number;
    readonly rotated: number;
    readonly skipped: number;
  }> {
    const vault = this.getVault();
    const service = this.getServiceClient();
    let inspected = 0;
    let rotated = 0;
    let skipped = 0;
    let cursor: { userId: string; provider: string } | null = null;
    let hasMore = true;

    while (hasMore) {
      const page: {
        items: Array<z.infer<typeof storedCredentialSchema>>;
        hasMore: boolean;
      } = await callAccountRpc(
        service,
        "list_credential_ciphertexts",
        {
          p_limit: 100,
          p_after_user_id: cursor?.userId ?? null,
          p_after_provider: cursor?.provider ?? null,
        },
        storedCredentialListSchema,
        "credential ciphertext page",
      );
      for (const item of page.items) {
        inspected += 1;
        if (!item.userId) {
          throw new SymposiumError("internal", "Stored credential metadata is invalid.");
        }
        if (item.keyVersion === vault.activeVersion) {
          skipped += 1;
          continue;
        }
        const reencrypted = vault.reencrypt(
          toStoredCiphertext(item),
          userCredentialAad(item.userId, item.provider),
        );
        await callAccountRpc(
          service,
          "save_credential",
          {
            p_actor_id: item.userId,
            p_provider: item.provider,
            p_ciphertext: toByteaHex(reencrypted.ciphertext),
            p_nonce: toByteaHex(reencrypted.nonce),
            p_auth_tag: toByteaHex(reencrypted.authTag),
            p_key_version: reencrypted.keyVersion,
            p_algorithm: reencrypted.algorithm,
            p_masked_suffix: item.maskedSuffix,
            p_expected_version: item.version,
          },
          rawSavedCredentialSchema,
          "credential metadata",
        );
        rotated += 1;
      }
      if (page.items.length > 0) {
        const last = page.items[page.items.length - 1]!;
        if (!last.userId) {
          throw new SymposiumError("internal", "Stored credential metadata is invalid.");
        }
        cursor = { userId: last.userId, provider: last.provider };
      }
      hasMore = page.hasMore && page.items.length > 0;
    }

    return { inspected, rotated, skipped };
  }
}

export { providerCredentialAad };
