import { describe, expect, it } from "vitest";

import { SymposiumError } from "@/domain/contracts";
import {
  databaseErrorCodeMap,
  databaseErrorToSymposiumCode,
  isRetryableDatabaseError,
  toSymposiumError,
} from "@/server/database/errors";

describe("database error translation", () => {
  it("maps every RPC SQLSTATE to the shared error taxonomy", () => {
    expect(databaseErrorCodeMap).toEqual({
      SY001: "unauthenticated",
      SY002: "forbidden",
      SY003: "not_found",
      SY004: "conflict",
      SY005: "validation",
      SY006: "invalid_request",
    });
  });

  it("maps PostgreSQL integrity codes", () => {
    expect(databaseErrorToSymposiumCode("23505")).toBe("conflict");
    expect(databaseErrorToSymposiumCode("23503")).toBe("validation");
    expect(databaseErrorToSymposiumCode("23514")).toBe("validation");
    expect(databaseErrorToSymposiumCode("42501")).toBe("forbidden");
    expect(databaseErrorToSymposiumCode("08006")).toBe("transient");
    expect(databaseErrorToSymposiumCode("40P01")).toBe("transient");
    expect(databaseErrorToSymposiumCode("42P01")).toBe("internal");
    expect(databaseErrorToSymposiumCode(null)).toBe("internal");
    expect(databaseErrorToSymposiumCode("XX000")).toBe("internal");
  });

  it("returns a typed error without leaking SQL text", () => {
    const error = toSymposiumError({
      code: "23505",
      message: 'duplicate key value violates unique constraint "connection_members_ordinal_key"',
      details: 'Key (workspace_id, connection_id, ordinal)=(a, b, 2) already exists.',
      hint: "internal hint",
    });

    expect(error).toBeInstanceOf(SymposiumError);
    expect(error.code).toBe("conflict");
    expect(error.httpStatus).toBe(409);
    expect(error.message).not.toContain("connection_members_ordinal_key");
    expect(error.message).not.toContain("Key (");
    expect(error.message).not.toContain("internal hint");
  });

  it("flags only transient failures as retryable", () => {
    expect(isRetryableDatabaseError({ code: "08006" })).toBe(true);
    expect(isRetryableDatabaseError({ code: "40P01" })).toBe(true);
    expect(isRetryableDatabaseError({ code: "23505" })).toBe(false);
    expect(isRetryableDatabaseError({ code: "SY005" })).toBe(false);
    expect(isRetryableDatabaseError(new Error("boom"))).toBe(false);
    expect(isRetryableDatabaseError({ code: "SY004" })).toBe(false);
  });
});
