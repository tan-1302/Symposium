import { SymposiumError } from "@/domain/contracts";

/**
 * Raised when a paginated list can no longer be reconciled with the snapshot
 * captured for its first page. Callers must restart from page 1 or surface an
 * explicit recoverable state; they must never merge the page or report
 * completion.
 */
export class ListConsistencyError extends SymposiumError {
  constructor(
    message = "The list changed while more records were loading. Reload to continue from a consistent view.",
  ) {
    super("conflict", message);
    this.name = "ListConsistencyError";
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

export interface PageShape<TItem> {
  readonly items: readonly TItem[];
  readonly total: number;
}

export interface GuardedPageParam {
  readonly offset: number;
  readonly snapshot: string | null;
}

export type ConsistentListPage<TPage extends object> = TPage & {
  readonly consistencySnapshot: string;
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

/** Canonical, order-independent serialization used for snapshot fingerprints. */
export function stableSerialize(value: unknown): string {
  return stableSerializeValue(value);
}

/**
 * Fingerprint of the ordered first page plus total. Under BE-05/R1 ordering
 * (`updatedAt desc, id`) every create/update/archive/restore bumps
 * `updatedAt` and either changes `total` (membership change for the active
 * filter) or moves the record into the ordered head page. A stable head +
 * total therefore proves the continuation page belongs to the same ordered
 * snapshot as page 1.
 */
export function listSnapshotFingerprint<TItem>(
  page: PageShape<TItem>,
): string {
  return stableSerialize({ total: page.total, head: page.items });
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

export function assertConsistentListPage<
  TItem extends { readonly id: string },
  TPage extends PageShape<TItem>,
>(
  expectedSnapshot: string,
  head: TPage,
  page: TPage,
  offset: number,
  pageSize: number,
): void {
  if (listSnapshotFingerprint(head) !== expectedSnapshot) {
    throw new ListConsistencyError();
  }
  if (page.total !== head.total) throw new ListConsistencyError();
  assertUniqueWithinPage(page.items);
  if (offset >= head.items.length) {
    const headIds = new Set(head.items.map((item) => item.id));
    if (page.items.some((item) => headIds.has(item.id))) {
      throw new ListConsistencyError();
    }
  }
  if (
    offset < head.total &&
    (page.items.length === 0 ||
      page.items.length > pageSize ||
      (page.items.length < pageSize && offset + page.items.length < head.total))
  ) {
    throw new ListConsistencyError();
  }
}

/**
 * Fetches one offset page and, for continuations, re-reads the ordered head
 * page to verify the dataset snapshot captured on page 1 is still stable.
 */
export async function fetchConsistentListPage<
  TItem extends { readonly id: string },
  TPage extends PageShape<TItem>,
>(options: {
  readonly pageSize: number;
  readonly offset: number;
  readonly expectedSnapshot: string | null;
  readonly fetchPage: (
    offset: number,
    limit: number,
    signal?: AbortSignal,
  ) => Promise<TPage>;
  readonly signal?: AbortSignal;
}): Promise<ConsistentListPage<TPage>> {
  const { pageSize, offset, expectedSnapshot, fetchPage, signal } = options;
  if (offset === 0) {
    if (expectedSnapshot !== null) throw new ListConsistencyError();
    const first = await fetchPage(0, pageSize, signal);
    assertUniqueWithinPage(first.items);
    if (first.items.length < pageSize && first.items.length < first.total) {
      throw new ListConsistencyError();
    }
    return {
      ...first,
      consistencySnapshot: listSnapshotFingerprint(first),
    };
  }
  if (expectedSnapshot === null) throw new ListConsistencyError();
  const page = await fetchPage(offset, pageSize, signal);
  const head = await fetchPage(0, pageSize, signal);
  assertConsistentListPage(expectedSnapshot, head, page, offset, pageSize);
  return { ...page, consistencySnapshot: expectedSnapshot };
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
  readonly snapshot: string;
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
  assertUniqueWithinPage(first.items);
  if (first.items.length < options.pageSize && first.items.length < first.total) {
    throw new ListConsistencyError();
  }
  const snapshot = listSnapshotFingerprint(first);
  const seenIds = new Set<string>(first.items.map((item) => item.id));
  await options.visitPage(result, first.items, options.signal);
  const total = first.total;
  let offset = first.items.length;
  while (offset < total) {
    const page = await options.fetchPage(
      offset,
      options.pageSize,
      options.signal,
    );
    const head = await options.fetchPage(0, options.pageSize, options.signal);
    assertConsistentListPage(snapshot, head, page, offset, options.pageSize);
    for (const item of page.items) {
      if (seenIds.has(item.id)) throw new ListConsistencyError();
      seenIds.add(item.id);
    }
    await options.visitPage(result, page.items, options.signal);
    offset += page.items.length;
  }
  if (offset < total) throw new ListConsistencyError();
  return { value: result, snapshot };
}

/**
 * Walks every offset page with head/total snapshot validation. Conflicts
 * restart from a fresh snapshot up to `maxAttempts`; repository errors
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
      if (!isListConsistencyError(error) || options.signal?.aborted) {
        throw error;
      }
      if (attempt === attempts - 1) throw error;
    }
  }
  throw new ListConsistencyError();
}
