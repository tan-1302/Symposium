import { describe, expect, it } from "vitest";

import { SymposiumError, uuidSchema, isoDateSchema } from "@/domain/contracts";
import { decodeCursor, encodeCursor } from "@/server/account/pagination";
import { z } from "zod";

const cursorSchema = z
  .object({ createdAt: isoDateSchema, userId: uuidSchema })
  .strict();

describe("administrative list cursors", () => {
  it("round-trips a valid cursor", () => {
    const encoded = encodeCursor({
      createdAt: "2026-01-01T00:00:00.000Z",
      userId: "11111111-1111-4111-8111-111111111111",
    });
    expect(decodeCursor(cursorSchema, encoded)).toEqual({
      createdAt: "2026-01-01T00:00:00.000Z",
      userId: "11111111-1111-4111-8111-111111111111",
    });
  });

  it("treats absent or empty cursors as the first page", () => {
    expect(decodeCursor(cursorSchema, undefined)).toBeNull();
    expect(decodeCursor(cursorSchema, "")).toBeNull();
  });

  it("rejects malformed, tampered, oversize and schema-invalid cursors", () => {
    const valid = encodeCursor({
      createdAt: "2026-01-01T00:00:00.000Z",
      userId: "11111111-1111-4111-8111-111111111111",
    });
    const invalid = [
      "not-base64!!",
      `${valid}A`,
      "A".repeat(513),
      encodeCursor({ createdAt: "not-a-date", userId: "11111111-1111-4111-8111-111111111111" }),
      encodeCursor({ createdAt: "2026-01-01T00:00:00.000Z", userId: "x" }),
    ];
    for (const cursor of invalid) {
      try {
        decodeCursor(cursorSchema, cursor);
        throw new Error("expected invalid cursor");
      } catch (error) {
        expect(error).toBeInstanceOf(SymposiumError);
        expect((error as SymposiumError).code).toBe("invalid_request");
      }
    }
  });
});
