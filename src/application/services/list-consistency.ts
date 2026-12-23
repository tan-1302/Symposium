import { SymposiumError } from "@/domain/contracts";

/**
 * Raised when a continuation page cannot be associated with the authoritative
 * dataset revision captured on page 1. Callers must restart from page 1 or
 * surface an explicit recoverable state; they must never merge the page or
 * report completion.
 */
export class ListConsistencyError extends SymposiumError {
  constructor(
    message = "The list changed while more records were loading. Reload to continue from a consistent view.",
  ) {
    super("conflict", message);
    this.name = "ListConsistencyError";
  }
}

/**
 * Raised when an adapter's list DTO omits the additive `revision` token and
 * the list requires more than one page. Pagination must not proceed using an
 * unreliable heuristic or silently claim completion.
 */
export class ListConsistencyUnavailableError extends SymposiumError {
  constructor(
    message = "This data source does not provide dataset revisions required for consistent pagination. Apply the additive dataset revision contract before loading further pages.",
  ) {
    super("unsupported", message);
    this.name = "ListConsistencyUnavailableError";
  }
}

export function isListConsistencyError(
  error: unknown,
): error is ListConsistencyError {
  return (
    error instanceof ListConsistencyError ||
    (error instanceof SymposiumError &&
      error.code === "conflict" &&
      error.name === "ListConsistencyError")
  );
}

export function isListConsistencyUnavailableError(
  error: unknown,
): error is ListConsistencyUnavailableError {
  return (
    error instanceof ListConsistencyUnavailableError ||
    (error instanceof SymposiumError &&
      error.code === "unsupported" &&
      error.name === "ListConsistencyUnavailableError")
  );
}

export interface PageShape<TItem> {
  readonly items: readonly TItem[];
  readonly total: number;
  readonly revision?: number;
}

export interface GuardedPageParam {
  readonly offset: number;
  readonly revision: number | null;
  readonly total: number | null;
}

export type ConsistentListPage<TPage extends object> = TPage & {
  /** Authoritative dataset revision this page was read at, or null for a complete single page from a legacy adapter. */
  readonly consistencyRevision: number | null;
};

function stableSerializeValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) {
    return `[${value.map(stableSerializeValue).join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableSerializeValue(record[key])}`,
      )
      .join(",")}}`;
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value) ?? "null";
}

/** Canonical, order-independent serialization used for detail fingerprints. */
export function stableSerialize(value: unknown): string {
  return stableSerializeValue(value);
}

function assertUniqueWithinPage<TItem extends { readonly id: string }>(
  items: readonly TItem[],
): void {
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) throw new ListConsistencyError();
    ids.add(item.id);
  }
}

function validRevision(value: number | undefined): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }
  return null;
}

function assertPageShape<
  TItem extends { readonly id: string },
  TPage extends PageShape<TItem>,
>(
  page: TPage,
  offset: number,
  pageSize: number,
  expectedTotal: number | null,
): void {
  if (expectedTotal !== null && page.total !== expectedTotal) {
    throw new ListConsistencyError();
  }
  assertUniqueWithinPage(page.items);
  if (
    offset < page.total &&
    (page.items.length === 0 ||
      page.items.length > pageSize ||
      (page.items.length < pageSize && offset + page.items.length < page.total))
  ) {
    throw new ListConsistencyError();
  }
}

/**
 * Fetches one offset page together with the authoritative workspace-dataset
 * revision. Page 1 captures the revision/total; every continuation must be
 * returned at the exact same revision. Because the revision is bumped
 * atomically with every relevant mutation (regardless of which row/page or
 * filter is affected), any intervening mutation invalidates the continuation.
 * Single-page legacy results without a revision are complete and safe; a
 * multi-page legacy result without revisions fails explicitly rather than
 * using a heuristic.
 */
export async function fetchConsistentListPage<
  TItem extends { readonly id: string },
  TPage extends PageShape<TItem>,
>(options: {
  readonly pageSize: number;
  readonly offset: number;
  readonly expectedRevision: number | null;
  readonly expectedTotal: number | null;
  readonly fetchPage: (
    offset: number,
    limit: number,
    signal?: AbortSignal,
  ) => Promise<TPage>;
  readonly signal?: AbortSignal;
}): Promise<ConsistentListPage<TPage>> {
  const {
    pageSize,
    offset,
    expectedRevision,
    expectedTotal,
    fetchPage,
    signal,
  } = options;
  if (offset === 0) {
    if (expectedRevision !== null || expectedTotal !== null) {
      throw new ListConsistencyError();
    }
    const first = await fetchPage(0, pageSize, signal);
    assertPageShape(first, 0, pageSize, null);
    const revision = validRevision(first.revision);
    if (revision === null && first.total > first.items.length) {
      throw new ListConsistencyUnavailableError();
    }
    return { ...first, consistencyRevision: revision };
  }
  if (expectedRevision === null) {
    throw new ListConsistencyUnavailableError();
  }
  const page = await fetchPage(offset, pageSize, signal);
  if (validRevision(page.revision) !== expectedRevision) {
    throw new ListConsistencyError();
  }
  assertPageShape(page, offset, pageSize, expectedTotal);
  return { ...page, consistencyRevision: expectedRevision };
}

export interface ConsistentTraversalOptions<
  TItem extends { readonly id: string },
  TPage extends PageShape<TItem>,
  TResult,
> {
  readonly pageSize: number;
  readonly signal?: AbortSignal;
  readonly maxAttempts?: number;
  readonly fetchPage: (
    offset: number,
    limit: number,
    signal?: AbortSignal,
  ) => Promise<TPage>;
  readonly createResult: () => TResult;
  readonly visitPage: (
    result: TResult,
    items: readonly TItem[],
    signal?: AbortSignal,
  ) => void | Promise<void>;
}

export interface ConsistentTraversalResult<TResult> {
  readonly value: TResult;
  /** Authoritative revision of the traversed pages; null only for a complete single-page legacy result. */
  readonly revision: number | null;
}

async function runConsistentTraversalAttempt<
  TItem extends { readonly id: string },
  TPage extends PageShape<TItem>,
  TResult,
>(
  options: ConsistentTraversalOptions<TItem, TPage, TResult>,
): Promise<ConsistentTraversalResult<TResult>> {
  const result = options.createResult();
  const first = await options.fetchPage(0, options.pageSize, options.signal);
  assertPageShape(first, 0, options.pageSize, null);
  const revision = validRevision(first.revision);
  if (revision === null && first.total > first.items.length) {
    throw new ListConsistencyUnavailableError();
  }
  const total = first.total;
  const seenIds = new Set<string>(first.items.map((item) => item.id));
  await options.visitPage(result, first.items, options.signal);
  let offset = first.items.length;
  while (offset < total) {
    if (revision === null) throw new ListConsistencyError();
    const page = await options.fetchPage(
      offset,
      options.pageSize,
      options.signal,
    );
    if (validRevision(page.revision) !== revision) {
      throw new ListConsistencyError();
    }
    assertPageShape(page, offset, options.pageSize, total);
    for (const item of page.items) {
      if (seenIds.has(item.id)) throw new ListConsistencyError();
      seenIds.add(item.id);
    }
    await options.visitPage(result, page.items, options.signal);
    offset += page.items.length;
  }
  if (offset < total) throw new ListConsistencyError();
  return { value: result, revision };
}

/**
 * Walks every offset page using authoritative revision validation. Revision
 * changes restart from a fresh snapshot up to `maxAttempts`; repository errors
 * propagate immediately and continuous mutation surfaces ListConsistencyError
 * after the bounded attempts instead of returning a partial result.
 */
export async function traverseConsistentList<
  TItem extends { readonly id: string },
  TPage extends PageShape<TItem>,
  TResult,
>(
  options: ConsistentTraversalOptions<TItem, TPage, TResult>,
): Promise<ConsistentTraversalResult<TResult>> {
  const attempts = Math.max(1, options.maxAttempts ?? 1);
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await runConsistentTraversalAttempt(options);
    } catch (error) {
      if (isListConsistencyUnavailableError(error)) throw error;
      if (!isListConsistencyError(error) || options.signal?.aborted) {
        throw error;
      }
      if (attempt === attempts - 1) throw error;
    }
  }
  throw new ListConsistencyError();
}
