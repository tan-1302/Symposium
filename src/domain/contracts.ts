/**
 * Shared primitives for the Symposium browser contracts.
 *
 * `docs/SYMPOSIUM_INTEGRATION_CONTRACT.md` is the authority for these shapes.
 * These schemas are the canonical runtime validation layer; TypeScript types
 * are inferred from them so a DTO cannot drift from its validator.
 */
import { z } from "zod";

/* ---------------------------------------------------------------------------
   Identifiers and time
   ------------------------------------------------------------------------- */

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ISO_UTC_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

export const uuidSchema = z
  .string()
  .regex(UUID_PATTERN, "Expected a UUID string");

export type UUID = z.infer<typeof uuidSchema>;

export const isoDateSchema = z
  .string()
  .regex(ISO_UTC_PATTERN, "Expected an ISO-8601 UTC timestamp");

export type ISODate = z.infer<typeof isoDateSchema>;

export const versionSchema = z.number().int().positive();
export type Version = z.infer<typeof versionSchema>;

/**
 * Additive dataset revision token carried by workspace list DTOs. Mock
 * repositories always return it; legacy BE-05 PostgreSQL responses may omit it
 * until the additive backend extension in BE-05-R3 is approved and implemented.
 */
export const datasetRevisionSchema = z.number().int().nonnegative();
export type DatasetRevision = z.infer<typeof datasetRevisionSchema>;

/* ---------------------------------------------------------------------------
   Mutation options and idempotency (C05)
   ------------------------------------------------------------------------- */

export const idempotencyKeySchema = z
  .string()
  .min(8, "Idempotency keys must be at least 8 characters")
  .max(128, "Idempotency keys must be at most 128 characters")
  .regex(
    /^[A-Za-z0-9._:-]+$/,
    "Idempotency keys may contain letters, digits, dot, underscore, colon or hyphen",
  );

export type IdempotencyKey = z.infer<typeof idempotencyKeySchema>;

export const idempotencyOperations = [
  "create:observation",
  "create:connection",
  "create:research",
  // FE-06 additive generation/idempotency operations.
  "generate:observation",
  "generate:connection",
  "generate:refresh",
  // FE-07 additive cluster creation operation.
  "create:cluster",
  // BE-05 workspace creation operations (shared with Notes/Checklist/Collections).
  "create:note",
  "create:checklist",
  "create:checklist-item",
  "create:collection",
] as const;

export type IdempotencyOperation = (typeof idempotencyOperations)[number];

export const mutationOptionsSchema = z
  .object({ idempotencyKey: idempotencyKeySchema })
  .strict();

/** Application-level options for retry-safe creates. `signal` is not stored. */
export interface MutationOptions {
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export const versionedDeleteInputSchema = z
  .object({
    expectedVersion: versionSchema,
    idempotencyKey: idempotencyKeySchema.optional(),
  })
  .strict();

export type VersionedDeleteInput = z.infer<
  typeof versionedDeleteInputSchema
>;

export interface VersionedDeleteOptions extends VersionedDeleteInput {
  readonly signal?: AbortSignal;
}

export interface IdempotencyRecord {
  /** `${workspaceId}:${userId}:${operation}:${key}` — the IndexedDB key. */
  readonly scopeKey: string;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly operation: IdempotencyOperation;
  readonly key: string;
  readonly requestHash: string;
  readonly resultId: UUID;
  readonly createdAt: ISODate;
}

export function idempotencyScopeKey(
  workspaceId: string,
  userId: string,
  operation: IdempotencyOperation,
  key: string,
): string {
  return `${workspaceId}:${userId}:${operation}:${key}`;
}

/**
 * Deterministic JSON for request fingerprints: object keys sorted, array order
 * preserved, undefined omitted. Same request semantics -> same hash input.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${entries.join(",")}}`;
}

/* ---------------------------------------------------------------------------
   Shared field constraints
   ------------------------------------------------------------------------- */

export const LIMITS = {
  title: 160,
  safeSummary: 2_000,
  description: 10_000,
  tag: 48,
  tags: 24,
  dimension: 64,
  latex: 4_000,
  inlineText: 8_000,
  blockText: 20_000,
  blocks: 200,
  docNodes: 2_000,
  docDepth: 64,
  docSerialized: 512_000,
  nodeAttributePayload: 4_000,
  /**
   * Math node attrs contain raw LaTeX plus JSON quoting/escaping. At the 4,000
   * character LaTeX limit, worst-case JSON escaping can approach six output
   * characters per source character; this separate bounded allowance prevents
   * valid boundary LaTeX from failing the generic attr-size check.
   */
  mathNodeAttributePayload: 24_128,
  markAttributePayload: 1_000,
  linkHref: 2_000,
  members: 12,
  cursor: 256,
  pageSizeDefault: 50,
  pageSizeMax: 100,
} as const;

export const titleSchema = z
  .string()
  .refine((value) => value.trim().length > 0, "Title is required")
  .refine(
    (value) => value.length <= LIMITS.title,
    `Title must be at most ${LIMITS.title} characters`,
  );

export const safeSummarySchema = z
  .string()
  .max(
    LIMITS.safeSummary,
    `Summary must be at most ${LIMITS.safeSummary} characters`,
  );

export const tagSchema = z
  .string()
  .refine((value) => value.trim().length > 0, "Tags cannot be empty")
  .refine(
    (value) => value.trim().length <= LIMITS.tag,
    `Tags must be at most ${LIMITS.tag} characters`,
  );

export const tagsSchema = z
  .array(tagSchema)
  .max(LIMITS.tags, `At most ${LIMITS.tags} tags are allowed`);

/** Open-ended taxonomy per C03; the five FE-02 values are suggestions only. */
export const dimensionSchema = z
  .string()
  .refine(
    (value) => value.trim().length > 0,
    "Dimension cannot be blank when provided",
  )
  .refine(
    (value) => value.trim().length <= LIMITS.dimension,
    `Dimension must be at most ${LIMITS.dimension} characters`,
  )
  .nullable();

export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const tag of tags) {
    const value = tag.trim();
    if (!value) continue;

    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(value);
  }

  return normalized;
}

/* ---------------------------------------------------------------------------
   Entity families and status
   ------------------------------------------------------------------------- */

export const entityStatusSchema = z.enum(["draft", "ready", "archived"]);
export type EntityStatus = z.infer<typeof entityStatusSchema>;

export const entityRefSchema = z
  .object({
    /** Database family, not the UI kind. */
    type: z.enum(["observation", "connection"]),
    id: uuidSchema,
  })
  .strict();

export type EntityRef = z.infer<typeof entityRefSchema>;

export function entityRef(type: EntityRef["type"], id: UUID): EntityRef {
  return { type, id };
}

/* ---------------------------------------------------------------------------
   Pagination and error envelopes (C05)
   ------------------------------------------------------------------------- */

export const paginationQuerySchema = z
  .object({
    cursor: z.string().max(LIMITS.cursor).nullable().optional(),
    limit: z.number().int().min(1).max(LIMITS.pageSizeMax).optional(),
  })
  .strict();

export interface PageMeta {
  readonly nextCursor: string | null;
  readonly total?: number;
}

export const apiErrorCodeSchema = z.enum([
  "invalid_request",
  "unauthenticated",
  "not_found",
  "forbidden",
  "conflict",
  "validation",
  "rate_limited",
  "transient",
  "internal",
  "unsupported",
]);

export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;

export const apiErrorSchema = z
  .object({
    error: z
      .object({
        code: apiErrorCodeSchema,
        message: z.string().min(1),
        requestId: z.string().min(1),
        fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
      })
      .strict(),
  })
  .strict();

export type ApiErrorBody = z.infer<typeof apiErrorSchema>;

export const httpStatusByErrorCode: Record<ApiErrorCode, number> = {
  invalid_request: 400,
  unauthenticated: 401,
  not_found: 404,
  forbidden: 403,
  conflict: 409,
  validation: 422,
  rate_limited: 429,
  transient: 503,
  internal: 500,
  unsupported: 501,
};

/**
 * Typed application/repository failure. UI code branches on `code`, never on
 * provider or adapter-specific error strings.
 */
export class SymposiumError extends Error {
  readonly code: ApiErrorCode;
  readonly httpStatus: number;
  readonly fieldErrors?: Readonly<Record<string, readonly string[]>>;

  constructor(
    code: ApiErrorCode,
    message: string,
    options?: {
      fieldErrors?: Readonly<Record<string, readonly string[]>>;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options?.cause });
    this.name = "SymposiumError";
    this.code = code;
    this.httpStatus = httpStatusByErrorCode[code];
    this.fieldErrors = options?.fieldErrors;
  }
}

export function isSymposiumError(value: unknown): value is SymposiumError {
  return value instanceof SymposiumError;
}

/** Typed conflict helper shared by account/settings/admin recovery UIs. */
export function isConflictError(value: unknown): boolean {
  return isSymposiumError(value) && value.code === "conflict";
}

function fieldErrorsFromZod(error: z.ZodError): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};

  for (const issue of error.issues) {
    const path = issue.path.length > 0 ? issue.path.join(".") : "_root";
    (fieldErrors[path] ??= []).push(issue.message);
  }

  return fieldErrors;
}

export function parseContract<T>(
  schema: z.ZodType<T>,
  value: unknown,
  label = "input",
): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new SymposiumError("validation", `Invalid ${label}.`, {
      fieldErrors: fieldErrorsFromZod(result.error),
      cause: result.error,
    });
  }

  return result.data;
}

export function toUserMessage(error: unknown): string {
  if (isSymposiumError(error)) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Please try again.";
}

/** Stable presentation helper for open-ended taxonomy values. */
export function humanizeToken(value: string): string {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
