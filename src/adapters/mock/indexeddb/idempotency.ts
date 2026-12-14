import { canonicalJson } from "@/domain/contracts";

function fnv1aHex(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * SHA-256 of the canonical request. A deterministic FNV fallback keeps the mock
 * usable in environments without Web Crypto; production HTTP uses server-side
 * canonical hashing, so the fallback is demo-only.
 */
export async function hashMutationRequest(value: unknown): Promise<string> {
  const canonical = canonicalJson(value);
  const subtle = globalThis.crypto?.subtle;

  if (!subtle) return `fnv1a:${fnv1aHex(canonical)}`;

  const digest = await subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
