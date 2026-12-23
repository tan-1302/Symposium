/**
 * Opaque cursor helpers for bounded administrative lists.
 *
 * Cursors are base64url JSON payloads validated against strict schemas. Any
 * malformed, truncated or tampered cursor is rejected as `invalid_request`
 * (400); the server never trusts cursor fields without parsing them.
 */
import type { z } from "zod";

import { SymposiumError } from "@/domain/contracts";

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

export function encodeCursor(payload: Record<string, string | null>): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor<T>(
  schema: z.ZodType<T>,
  raw: string | undefined,
): T | null {
  if (raw === undefined || raw === "") return null;
  if (raw.length > 512 || !BASE64URL_PATTERN.test(raw)) {
    throw new SymposiumError("invalid_request", "The pagination cursor is invalid.");
  }
  let parsed: unknown;
  try {
    const decoded = Buffer.from(raw, "base64url");
    if (decoded.toString("base64url") !== raw) {
      throw new Error("non-canonical");
    }
    parsed = JSON.parse(decoded.toString("utf8"));
  } catch {
    throw new SymposiumError("invalid_request", "The pagination cursor is invalid.");
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new SymposiumError("invalid_request", "The pagination cursor is invalid.");
  }
  return result.data;
}
