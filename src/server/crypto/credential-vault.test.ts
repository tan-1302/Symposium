import { describe, expect, it } from "vitest";

import { SymposiumError } from "@/domain/contracts";
import {
  CREDENTIAL_ENCRYPTION_ENV,
  CredentialEncryptionConfigurationError,
  CredentialVault,
  parseCredentialKeyRing,
  providerCredentialAad,
  toCredentialEncryptionError,
  userCredentialAad,
  type StoredCredentialCiphertext,
} from "@/server/crypto/credential-vault";

const KEY_1 = Buffer.alloc(32, 1).toString("base64");
const KEY_2 = Buffer.alloc(32, 2).toString("base64");
const KEY_3 = Buffer.alloc(32, 3).toString("base64");

function env(keys: Record<string, string>, active = "1") {
  return {
    [CREDENTIAL_ENCRYPTION_ENV.keys]: JSON.stringify(keys),
    [CREDENTIAL_ENCRYPTION_ENV.activeVersion]: active,
  };
}

describe("credential vault configuration", () => {
  it("parses a valid versioned key ring and selects the active version", () => {
    const ring = parseCredentialKeyRing(env({ "1": KEY_1, "2": KEY_2 }, "2"));
    expect(ring.activeVersion).toBe(2);
    expect(ring.keys.size).toBe(2);
    expect(ring.keys.get(1)?.equals(Buffer.alloc(32, 1))).toBe(true);
    expect(ring.keys.get(2)?.equals(Buffer.alloc(32, 2))).toBe(true);
  });

  it("reports missing configuration distinctly without inventing keys", () => {
    for (const candidate of [
      {},
      { CREDENTIAL_ENCRYPTION_KEYS: "" },
      { CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION: "1" },
      { CREDENTIAL_ENCRYPTION_KEYS: JSON.stringify({ "1": KEY_1 }) },
    ]) {
      expect(() => parseCredentialKeyRing(candidate)).toThrowError(
        CredentialEncryptionConfigurationError,
      );
      try {
        parseCredentialKeyRing(candidate);
      } catch (error) {
        expect(error).toBeInstanceOf(CredentialEncryptionConfigurationError);
        expect((error as CredentialEncryptionConfigurationError).kind).toBe("missing");
      }
    }
  });

  it("rejects malformed configuration safely and never echoes key material", () => {
    const cases = [
      env({ "1": KEY_1 }, "1").CREDENTIAL_ENCRYPTION_KEYS!.replace("{", ""),
      JSON.stringify([KEY_1]),
      JSON.stringify({ "0": KEY_1 }),
      JSON.stringify({ "01": KEY_1 }),
      JSON.stringify({ "abc": KEY_1 }),
      JSON.stringify({ "1": "not-base64" }),
      JSON.stringify({ "1": Buffer.alloc(31, 1).toString("base64") }),
      JSON.stringify({ "1": Buffer.alloc(33, 1).toString("base64") }),
      JSON.stringify({ "1": KEY_1, "2": KEY_2 }),
    ];
    for (let index = 0; index < cases.length; index += 1) {
      const candidate = index === cases.length - 1
        ? env({ "1": KEY_1, "2": KEY_2 }, "9")
        : {
            CREDENTIAL_ENCRYPTION_KEYS: cases[index],
            CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION: "1",
          };
      try {
        parseCredentialKeyRing(candidate);
        throw new Error("expected invalid configuration");
      } catch (error) {
        expect(error).toBeInstanceOf(CredentialEncryptionConfigurationError);
        const configError = error as CredentialEncryptionConfigurationError;
        expect(configError.kind).toBe("invalid");
        expect(configError.message).not.toContain(KEY_1);
        expect(configError.message).not.toContain(KEY_2);
        expect(configError.message).not.toContain("not-base64");
      }
    }
  });

  it("rejects an active version missing from the key ring", () => {
    expect(() => parseCredentialKeyRing(env({ "1": KEY_1 }, "2"))).toThrowError(
      /must reference a configured key version/,
    );
  });

  it("maps configuration failures to safe typed errors", () => {
    const missing = new CredentialEncryptionConfigurationError(
      "missing",
      "missing",
    );
    const missingError = toCredentialEncryptionError(missing);
    expect(missingError).toBeInstanceOf(SymposiumError);
    expect(missingError.code).toBe("transient");
    expect(missingError.message).toBe(
      "Credential encryption is not configured for this deployment.",
    );

    const invalid = new CredentialEncryptionConfigurationError(
      "invalid",
      "bad key material",
    );
    const invalidError = toCredentialEncryptionError(invalid);
    expect(invalidError.code).toBe("internal");
    expect(invalidError.message).toBe(
      "Credential encryption configuration is invalid.",
    );
  });
});

describe("CredentialVault AES-256-GCM behaviour", () => {
  const vault = CredentialVault.fromEnvironment(env({ "1": KEY_1 }, "1"));

  it("round-trips a credential with AAD and key-version metadata", () => {
    const aad = userCredentialAad("11111111-1111-4111-8111-111111111111", "groq");
    const envelope = vault.encrypt("groq-secret-key-123456", aad);
    expect(envelope.algorithm).toBe("aes-256-gcm");
    expect(envelope.keyVersion).toBe(1);
    expect(envelope.nonce).toHaveLength(12);
    expect(envelope.authTag).toHaveLength(16);
    expect(envelope.ciphertext.toString("utf8")).not.toContain("groq-secret-key");
    expect(vault.decrypt(envelope, aad)).toBe("groq-secret-key-123456");
  });

  it("uses a unique cryptographically random nonce for every encryption", () => {
    const aad = userCredentialAad("11111111-1111-4111-8111-111111111111", "groq");
    const nonces = new Set<string>();
    const ciphertexts = new Set<string>();
    for (let index = 0; index < 32; index += 1) {
      const envelope = vault.encrypt("same-plaintext-secret", aad);
      nonces.add(envelope.nonce.toString("hex"));
      ciphertexts.add(envelope.ciphertext.toString("hex"));
    }
    expect(nonces.size).toBe(32);
    expect(ciphertexts.size).toBeGreaterThan(1);
  });

  it("rejects ciphertext substitution between users and providers via AAD", () => {
    const aadA = userCredentialAad("11111111-1111-4111-8111-111111111111", "groq");
    const aadB = userCredentialAad("22222222-2222-4222-8222-222222222222", "groq");
    const storedProviderAad = userCredentialAad(
      "11111111-1111-4111-8111-111111111111",
      "legacy-provider",
    );
    const aadSponsored = providerCredentialAad("groq");
    const envelope = vault.encrypt("secret-value-0001", aadA);
    expect(() => vault.decrypt(envelope, aadB)).toThrowError(SymposiumError);
    expect(() => vault.decrypt(envelope, storedProviderAad)).toThrowError(SymposiumError);
    expect(() => vault.decrypt(envelope, aadSponsored)).toThrowError(SymposiumError);
  });

  it("rejects tampered ciphertext, tag, nonce, algorithm and truncated envelopes", () => {
    const aad = userCredentialAad("11111111-1111-4111-8111-111111111111", "groq");
    const envelope = vault.encrypt("tamper-me-secret", aad);

    const tamperedCiphertext = Buffer.from(envelope.ciphertext);
    tamperedCiphertext[0] ^= 0xff;
    const tamperedTag = Buffer.from(envelope.authTag);
    tamperedTag[0] ^= 0xff;
    const tamperedNonce = Buffer.from(envelope.nonce);
    tamperedNonce[0] ^= 0xff;

    const variants: StoredCredentialCiphertext[] = [
      { ...envelope, ciphertext: tamperedCiphertext },
      { ...envelope, authTag: tamperedTag },
      { ...envelope, nonce: tamperedNonce },
      { ...envelope, algorithm: "aes-128-gcm" },
      { ...envelope, nonce: Buffer.alloc(11) },
      { ...envelope, authTag: Buffer.alloc(15) },
      { ...envelope, ciphertext: Buffer.alloc(0) },
    ];
    for (const variant of variants) {
      try {
        vault.decrypt(variant, aad);
        throw new Error("expected decryption failure");
      } catch (error) {
        expect(error).toBeInstanceOf(SymposiumError);
        const failure = error as SymposiumError;
        expect(failure.code).toBe("internal");
        expect(failure.message).toBe("The stored credential could not be decrypted.");
        expect(failure.message).not.toContain("tamper-me-secret");
      }
    }
  });

  it("supports versioned rotation: old ciphertext stays readable after a new active key", () => {
    const aad = userCredentialAad("11111111-1111-4111-8111-111111111111", "groq");
    const vaultV1 = CredentialVault.fromEnvironment(env({ "1": KEY_1 }, "1"));
    const legacy = vaultV1.encrypt("rotate-me-secret", aad);
    expect(legacy.keyVersion).toBe(1);

    const rotating = CredentialVault.fromEnvironment(
      env({ "1": KEY_1, "2": KEY_2 }, "2"),
    );
    expect(rotating.needsRotation(legacy)).toBe(true);
    expect(rotating.decrypt(legacy, aad)).toBe("rotate-me-secret");

    const rotated = rotating.reencrypt(legacy, aad);
    expect(rotated.keyVersion).toBe(2);
    expect(rotating.needsRotation(rotated)).toBe(false);
    expect(rotating.decrypt(rotated, aad)).toBe("rotate-me-secret");

    const nextKeyOnly = CredentialVault.fromEnvironment(env({ "2": KEY_2 }, "2"));
    expect(nextKeyOnly.decrypt(rotated, aad)).toBe("rotate-me-secret");
    expect(() => nextKeyOnly.decrypt(legacy, aad)).toThrowError(
      /could not be decrypted/,
    );

    const third = CredentialVault.fromEnvironment(
      env({ "1": KEY_1, "2": KEY_2, "3": KEY_3 }, "3"),
    );
    expect(third.decrypt(legacy, aad)).toBe("rotate-me-secret");
    expect(third.decrypt(rotated, aad)).toBe("rotate-me-secret");
  });

  it("binds sponsored provider credentials to the provider context", () => {
    const aadGroq = providerCredentialAad("groq");
    const aadOtherProvider = providerCredentialAad("legacy-provider");
    const envelope = vault.encrypt("sponsored-secret", aadGroq);
    expect(vault.decrypt(envelope, aadGroq)).toBe("sponsored-secret");
    expect(() => vault.decrypt(envelope, aadOtherProvider)).toThrowError(SymposiumError);
  });

  it("refuses empty plaintext and never leaks the plaintext in errors", () => {
    const aad = userCredentialAad("11111111-1111-4111-8111-111111111111", "groq");
    expect(() => vault.encrypt("", aad)).toThrowError(SymposiumError);
  });
});
