/**
 * BE-06 server-only credential vault.
 *
 * Architecture: AES-256-GCM with a versioned, environment-managed key ring.
 * Keys are high-entropy 32-byte values supplied only to the server process via
 * `CREDENTIAL_ENCRYPTION_KEYS` (JSON object version -> base64 key) and
 * `CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION`. Every encryption uses a fresh
 * 12-byte CSPRNG nonce and authenticated associated data (AAD) binding the
 * ciphertext to its owner, credential type and provider; the 16-byte GCM tag is
 * stored separately.
 *
 * Key-version and rotation behaviour:
 *   * encryption always uses the active key version;
 *   * decryption selects the key by the stored `keyVersion`, so introducing a
 *     new active version never makes existing ciphertext unreadable;
 *   * `reencrypt` decrypts with the old version and encrypts with the active
 *     version; operational batch rotation is documented in
 *     docs/BE-06-HANDOFF.md and tested, but no automatic scheduler runs in BE-06;
 *   * a missing key version or authentication failure fails safely and is
 *     never treated as success.
 *
 * This module never logs, returns or embeds plaintext or key material in error
 * messages.
 */
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

import type { Provider } from "@/domain/account";
import { SymposiumError } from "@/domain/contracts";
import { assertServerOnly } from "@/server/config";

export const CREDENTIAL_ENCRYPTION_ENV = {
  keys: "CREDENTIAL_ENCRYPTION_KEYS",
  activeVersion: "CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION",
} as const;

export const CREDENTIAL_ALGORITHM = "aes-256-gcm" as const;
export const CREDENTIAL_KEY_BYTES = 32;
export const CREDENTIAL_NONCE_BYTES = 12;
export const CREDENTIAL_TAG_BYTES = 16;
const MAX_KEY_VERSIONS = 20;
const MAX_VERSION = 2_147_483_647;

export class CredentialEncryptionConfigurationError extends Error {
  readonly kind: "missing" | "invalid";

  constructor(kind: "missing" | "invalid", message: string) {
    super(message);
    this.name = "CredentialEncryptionConfigurationError";
    this.kind = kind;
  }
}

export interface CredentialKeyRing {
  readonly activeVersion: number;
  readonly keys: ReadonlyMap<number, Buffer>;
}

export interface CredentialEncryptionEnvironment {
  readonly CREDENTIAL_ENCRYPTION_KEYS?: string;
  readonly CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION?: string;
}

export interface EncryptedCredentialEnvelope {
  readonly ciphertext: Buffer;
  readonly nonce: Buffer;
  readonly authTag: Buffer;
  readonly keyVersion: number;
  readonly algorithm: typeof CREDENTIAL_ALGORITHM;
}

export interface StoredCredentialCiphertext {
  readonly ciphertext: Uint8Array | Buffer;
  readonly nonce: Uint8Array | Buffer;
  readonly authTag: Uint8Array | Buffer;
  readonly keyVersion: number;
  readonly algorithm: string;
}

function missingConfiguration(message: string): CredentialEncryptionConfigurationError {
  return new CredentialEncryptionConfigurationError("missing", message);
}

function invalidConfiguration(message: string): CredentialEncryptionConfigurationError {
  return new CredentialEncryptionConfigurationError("invalid", message);
}

function readOptional(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function parseVersion(raw: unknown, label: string): number {
  if (typeof raw === "string") {
    if (!/^[1-9][0-9]{0,9}$/.test(raw)) {
      throw invalidConfiguration(`${label} must be a positive integer key version.`);
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_VERSION) {
      throw invalidConfiguration(`${label} is outside the supported key-version range.`);
    }
    return parsed;
  }
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= MAX_VERSION) {
    return raw;
  }
  throw invalidConfiguration(`${label} must be a positive integer key version.`);
}

function decodeKeyMaterial(base64Value: unknown, version: number): Buffer {
  if (typeof base64Value !== "string") {
    throw invalidConfiguration(`Encryption key version ${version} must be a base64 string.`);
  }
  // A 32-byte key is exactly 44 base64 characters ending with '='.
  if (!/^[A-Za-z0-9+/]{43}=$/.test(base64Value)) {
    throw invalidConfiguration(
      `Encryption key version ${version} must be a base64-encoded ${CREDENTIAL_KEY_BYTES}-byte key.`,
    );
  }
  const decoded = Buffer.from(base64Value, "base64");
  if (
    decoded.length !== CREDENTIAL_KEY_BYTES ||
    decoded.toString("base64") !== base64Value
  ) {
    throw invalidConfiguration(
      `Encryption key version ${version} must be a base64-encoded ${CREDENTIAL_KEY_BYTES}-byte key.`,
    );
  }
  return decoded;
}

/**
 * Strictly parse the versioned key ring. Missing configuration is reported as
 * `missing`; malformed configuration as `invalid`. Error messages never contain
 * key material or raw environment values.
 */
export function parseCredentialKeyRing(
  env: CredentialEncryptionEnvironment,
): CredentialKeyRing {
  const rawKeys = readOptional(env.CREDENTIAL_ENCRYPTION_KEYS);
  const rawActive = readOptional(env.CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION);
  if (!rawKeys || !rawActive) {
    throw missingConfiguration(
      "Credential encryption configuration is not present.",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawKeys) as unknown;
  } catch {
    throw invalidConfiguration(
      "CREDENTIAL_ENCRYPTION_KEYS must be a valid JSON object.",
    );
  }
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    Array.isArray(parsed)
  ) {
    throw invalidConfiguration(
      "CREDENTIAL_ENCRYPTION_KEYS must be a JSON object keyed by key version.",
    );
  }

  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length === 0 || entries.length > MAX_KEY_VERSIONS) {
    throw invalidConfiguration(
      `CREDENTIAL_ENCRYPTION_KEYS must contain between 1 and ${MAX_KEY_VERSIONS} key versions.`,
    );
  }

  const keys = new Map<number, Buffer>();
  for (const [rawVersion, rawKey] of entries) {
    if (!/^[1-9][0-9]{0,9}$/.test(rawVersion)) {
      throw invalidConfiguration(
        "CREDENTIAL_ENCRYPTION_KEYS keys must be positive integer version strings.",
      );
    }
    const version = parseVersion(rawVersion, "Key version");
    if (keys.has(version)) {
      throw invalidConfiguration("Duplicate encryption key version.");
    }
    keys.set(version, decodeKeyMaterial(rawKey, version));
  }

  const activeVersion = parseVersion(
    rawActive,
    "CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION",
  );
  if (!keys.has(activeVersion)) {
    throw invalidConfiguration(
      "CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION must reference a configured key version.",
    );
  }

  return { activeVersion, keys };
}

export function credentialEncryptionEnvironmentFromProcess(
  env: Record<string, string | undefined>,
): CredentialEncryptionEnvironment {
  return {
    CREDENTIAL_ENCRYPTION_KEYS: env.CREDENTIAL_ENCRYPTION_KEYS,
    CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION:
      env.CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION,
  };
}

export function userCredentialAad(userId: string, provider: Provider): string {
  return `symposium:v1:user_credential:${CREDENTIAL_ALGORITHM}:${userId}:${provider}`;
}

export function providerCredentialAad(provider: Provider): string {
  return `symposium:v1:provider_credential:${CREDENTIAL_ALGORITHM}:${provider}`;
}

function decryptionFailure(): SymposiumError {
  return new SymposiumError(
    "internal",
    "The stored credential could not be decrypted.",
  );
}

export class CredentialVault {
  private readonly ring: CredentialKeyRing;

  constructor(ring: CredentialKeyRing) {
    this.ring = ring;
  }

  static fromEnvironment(env: CredentialEncryptionEnvironment): CredentialVault {
    return new CredentialVault(parseCredentialKeyRing(env));
  }

  static fromProcessEnvironment(): CredentialVault {
    return CredentialVault.fromEnvironment(
      credentialEncryptionEnvironmentFromProcess(process.env),
    );
  }

  get activeVersion(): number {
    return this.ring.activeVersion;
  }

  encrypt(plaintext: string, aad: string): EncryptedCredentialEnvelope {
    assertServerOnly("CredentialVault.encrypt");
    if (typeof plaintext !== "string" || plaintext.length === 0) {
      throw new SymposiumError(
        "validation",
        "A credential value is required.",
      );
    }
    const key = this.ring.keys.get(this.ring.activeVersion);
    if (!key) {
      throw new SymposiumError(
        "internal",
        "Credential encryption configuration is invalid.",
      );
    }
    const nonce = randomBytes(CREDENTIAL_NONCE_BYTES);
    const cipher = createCipheriv(CREDENTIAL_ALGORITHM, key, nonce, {
      authTagLength: CREDENTIAL_TAG_BYTES,
    });
    cipher.setAAD(Buffer.from(aad, "utf8"));
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, "utf8"),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();
    return {
      ciphertext,
      nonce,
      authTag,
      keyVersion: this.ring.activeVersion,
      algorithm: CREDENTIAL_ALGORITHM,
    };
  }

  decrypt(record: StoredCredentialCiphertext, aad: string): string {
    assertServerOnly("CredentialVault.decrypt");
    try {
      if (record.algorithm !== CREDENTIAL_ALGORITHM) throw decryptionFailure();
      const nonce = Buffer.from(record.nonce);
      const authTag = Buffer.from(record.authTag);
      const ciphertext = Buffer.from(record.ciphertext);
      if (
        nonce.length !== CREDENTIAL_NONCE_BYTES ||
        authTag.length !== CREDENTIAL_TAG_BYTES ||
        ciphertext.length === 0
      ) {
        throw decryptionFailure();
      }
      const key = this.ring.keys.get(record.keyVersion);
      if (!key) throw decryptionFailure();
      const decipher = createDecipheriv(CREDENTIAL_ALGORITHM, key, nonce, {
        authTagLength: CREDENTIAL_TAG_BYTES,
      });
      decipher.setAAD(Buffer.from(aad, "utf8"));
      decipher.setAuthTag(authTag);
      const plaintext = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]);
      return plaintext.toString("utf8");
    } catch (error) {
      if (error instanceof SymposiumError) throw error;
      throw decryptionFailure();
    }
  }

  needsRotation(record: StoredCredentialCiphertext): boolean {
    return record.keyVersion !== this.ring.activeVersion;
  }

  reencrypt(
    record: StoredCredentialCiphertext,
    aad: string,
  ): EncryptedCredentialEnvelope {
    const plaintext = this.decrypt(record, aad);
    return this.encrypt(plaintext, aad);
  }
}

/** Map configuration failures to safe typed API errors (no key details). */
export function toCredentialEncryptionError(error: unknown): SymposiumError {
  if (error instanceof CredentialEncryptionConfigurationError) {
    return error.kind === "missing"
      ? new SymposiumError(
          "transient",
          "Credential encryption is not configured for this deployment.",
        )
      : new SymposiumError(
          "internal",
          "Credential encryption configuration is invalid.",
        );
  }
  if (error instanceof SymposiumError) return error;
  return new SymposiumError("internal", "Credential encryption failed safely.");
}
