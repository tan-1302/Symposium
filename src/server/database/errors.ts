/**
 * Server-side database error translation.
 *
 * The migrations raise typed SQLSTATEs (`SY001`–`SY006`) and rely on PostgreSQL
 * integrity codes for the rest. The server adapter translates both into the
 * shared `SymposiumError` taxonomy so UI code can branch on `code` without
 * parsing provider or driver text. Raw SQL, SQLSTATE and any hint stay in the
 * error cause and are never copied into the user-facing message.
 */
import { SymposiumError, type ApiErrorCode } from "@/domain/contracts";

/** SQLSTATEs raised by the BE-01 RPCs (see migration 001, section 1). */
export const databaseErrorCodeMap = {
  SY001: "unauthenticated",
  SY002: "forbidden",
  SY003: "not_found",
  SY004: "conflict",
  SY005: "validation",
  SY006: "invalid_request",
} as const satisfies Record<string, ApiErrorCode>;

/** PostgreSQL integrity / runtime codes the adapter may encounter. */
const postgresCodeMap: Readonly<Record<string, ApiErrorCode>> = {
  "23505": "conflict", // unique violation (stale ordinal, replayed key)
  "23503": "validation", // foreign key violation (cross-tenant reference)
  "23514": "validation", // check constraint (invalid vocabulary or bounds)
  "23502": "validation", // not-null violation
  "22P02": "invalid_request", // invalid text representation
  "42501": "forbidden", // insufficient privilege
  "42P01": "internal", // undefined table (migration drift)
  "40001": "transient", // serialization failure
  "40P01": "transient", // deadlock detected
  "57014": "transient", // query cancelled / statement timeout
  "08003": "transient", // connection does not exist
  "08006": "transient", // connection failure
  "53300": "transient", // too many connections
};

const retryableCodes: ReadonlySet<ApiErrorCode> = new Set<ApiErrorCode>([
  "transient",
  "rate_limited",
]);

const messagesByCode: Readonly<Record<ApiErrorCode, string>> = {
  unauthenticated: "Your session is no longer valid. Sign in again.",
  forbidden: "You are not allowed to perform this action.",
  not_found: "The requested record was not found.",
  conflict: "This record changed since you loaded it. Reload and try again.",
  validation: "The submitted data is not valid.",
  invalid_request: "The request could not be read.",
  rate_limited: "Too many requests. Try again shortly.",
  transient: "The database is temporarily unavailable. Try again.",
  internal: "Something went wrong. Please try again.",
  unsupported: "This content version is not supported.",
};

/** Shape of the error object returned by supabase-js or a pg driver. */
export interface DatabaseErrorLike {
  readonly code?: string | null;
  readonly message?: string | null;
  readonly details?: string | null;
  readonly hint?: string | null;
}

export function databaseErrorToSymposiumCode(code: string | null | undefined): ApiErrorCode {
  if (!code) return "internal";

  if (code in databaseErrorCodeMap) {
    return databaseErrorCodeMap[code as keyof typeof databaseErrorCodeMap];
  }

  return postgresCodeMap[code] ?? "internal";
}

export function toSymposiumError(error: DatabaseErrorLike): SymposiumError {
  const code = databaseErrorToSymposiumCode(error.code);

  return new SymposiumError(code, messagesByCode[code], {
    cause: {
      sqlState: error.code ?? null,
      detail: error.details ?? null,
      hint: error.hint ?? null,
    },
  });
}

export function isRetryableDatabaseError(error: unknown): boolean {
  if (error instanceof SymposiumError) {
    return retryableCodes.has(error.code);
  }

  if (error && typeof error === "object" && "code" in error) {
    return retryableCodes.has(
      databaseErrorToSymposiumCode((error as DatabaseErrorLike).code),
    );
  }

  return false;
}
