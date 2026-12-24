import type { IDBPDatabase } from "idb";

import { accountSchema, type Account } from "@/domain/account";
import { SymposiumError, type UUID } from "@/domain/contracts";

import {
  ACCOUNT_SEED_MARKER_KEY,
  accountKey,
} from "@/adapters/mock/indexeddb/account-meta";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import type { DemoDB, MetaRecord } from "@/adapters/mock/indexeddb/schema";

export interface AuthorizedActorScope {
  readonly userId: UUID;
  /** When provided, the persisted account workspace must match. */
  readonly workspaceId?: UUID;
  /** Optional platform-role requirement (used by the admin repository). */
  readonly requiredPlatformRole?: "admin";
}

const AUTHORIZATION_MESSAGE =
  "This account is disabled or not authorized for protected operations.";

function forbiddenError(message = AUTHORIZATION_MESSAGE): SymposiumError {
  return new SymposiumError("forbidden", message);
}

interface RawRequestCapable {
  get(key: string): Promise<unknown>;
}

/**
 * Authoritative active-account authorization read inside the caller's own
 * IndexedDB transaction. Reading the account record from `meta` in the same
 * transaction as protected data makes the check and the protected read/write
 * participate in one transactional boundary: a concurrent admin disable
 * transaction (which writes `meta`) serializes against it.
 *
 * Databases created before the account/auth seed existed (no
 * `fe10:seed:v1` marker) are legacy fixture/test databases and keep their
 * pre-FE-10 behavior. Every runtime/account-enabled database has the marker,
 * so a missing/invalid/disabled actor fails closed.
 */
async function verifyAccountInTransaction(
  metaStore: RawRequestCapable,
  scope: AuthorizedActorScope,
): Promise<void> {
  const record = (await metaStore.get(accountKey(scope.userId))) as
    | MetaRecord
    | undefined;
  if (!record) {
    const marker = await metaStore.get(ACCOUNT_SEED_MARKER_KEY);
    if (!marker) return;
    throw forbiddenError("This account session is not authorized.");
  }
  const parsed = accountSchema.safeParse(record.value);
  if (!parsed.success) {
    throw forbiddenError("The persisted account record could not be verified.");
  }
  const account: Account = parsed.data;
  if (account.userId !== scope.userId || account.status !== "active") {
    throw forbiddenError(
      "This account is disabled or inactive. Protected operations are unavailable.",
    );
  }
  if (scope.workspaceId !== undefined && account.workspaceId !== scope.workspaceId) {
    throw forbiddenError("This operation is outside the active workspace.");
  }
  if (
    scope.requiredPlatformRole !== undefined &&
    account.platformRole !== scope.requiredPlatformRole
  ) {
    throw forbiddenError("Administrator access is required for this operation.");
  }
}

async function verifyAccountFresh(
  rawDb: IDBPDatabase<DemoDB>,
  scope: AuthorizedActorScope,
): Promise<void> {
  const tx = rawDb.transaction("meta", "readonly");
  try {
    const metaStore = tx.objectStore("meta") as unknown as RawRequestCapable;
    await verifyAccountInTransaction(metaStore, scope);
    await tx.done;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // Already completed/aborted.
    }
    try {
      await tx.done;
    } catch {
      // Expected abort rejection.
    }
    throw error;
  }
}

const STORE_REQUEST_METHODS = new Set<PropertyKey>([
  "get",
  "getKey",
  "getAll",
  "getAllKeys",
  "count",
  "put",
  "add",
  "delete",
  "clear",
  "openCursor",
  "openKeyCursor",
]);

function wrapRequestTarget(
  target: {
    [key: string]: unknown;
  },
  authPromise: Promise<void>,
): unknown {
  return new Proxy(target, {
    get(object, property) {
      if (property === "index") {
        return (name: string) => {
          const rawIndex = (object as unknown as { index(n: string): object }).index(name);
          return wrapRequestTarget(rawIndex as { [key: string]: unknown }, authPromise);
        };
      }
      const value = Reflect.get(object, property, object);
      if (
        typeof value === "function" &&
        STORE_REQUEST_METHODS.has(property)
      ) {
        return async (...args: unknown[]) => {
          await authPromise;
          return (value as (...params: unknown[]) => unknown).apply(object, args);
        };
      }
      if (typeof value === "function") {
        return (value as (...params: unknown[]) => unknown).bind(object);
      }
      return value;
    },
  });
}

function wrapTransaction(
  rawTx: {
    objectStore(name: string): { [key: string]: unknown };
    abort(): void;
    done: Promise<unknown>;
    objectStoreNames?: DOMStringList;
    mode?: IDBTransactionMode;
  },
  scope: AuthorizedActorScope,
  rawDb: IDBPDatabase<DemoDB>,
  mode: IDBTransactionMode,
): unknown {
  const rawMeta = rawTx.objectStore("meta") as unknown as RawRequestCapable;
  const authPromise = verifyAccountInTransaction(rawMeta, scope);
  // Mark handled so an early repository error cannot produce an unhandled
  // rejection; awaiting authPromise still surfaces the typed authorization error.
  void authPromise.catch(() => undefined);

  const donePromise = (async () => {
    try {
      await authPromise;
    } catch (error) {
      try {
        await rawTx.done;
      } catch {
        // Cancelled/aborted transaction; the authorization error is primary.
      }
      throw error;
    }
    await rawTx.done;
    if (mode === "readonly") {
      // Post-read revalidation closes the window where a read transaction
      // committed just before disablement but its result is delivered after
      // the disable transaction committed. If disablement raced ahead, the
      // read fails closed instead of repopulating protected caches.
      await verifyAccountFresh(rawDb, scope);
    }
  })();
  void donePromise.catch(() => undefined);

  const storeCache = new Map<string, unknown>();
  const wrappedTx = new Proxy(rawTx, {
    get(target, property) {
      if (property === "objectStore") {
        return (name: string) => {
          let store = storeCache.get(name);
          if (!store) {
            store = wrapRequestTarget(
              target.objectStore(name) as unknown as { [key: string]: unknown },
              authPromise,
            );
            storeCache.set(name, store);
          }
          return store;
        };
      }
      if (property === "done") return donePromise;
      if (property === "abort") {
        return () => target.abort();
      }
      const value = Reflect.get(target, property, target);
      if (typeof value === "function") {
        return (value as (...params: unknown[]) => unknown).bind(target);
      }
      return value;
    },
  });
  return wrappedTx;
}

function toStoreArray(
  storeNames: string | readonly string[],
): string[] {
  const names = typeof storeNames === "string" ? [storeNames] : [...storeNames];
  if (!names.includes("meta")) names.push("meta");
  return names;
}

/**
 * Returns an IDBPDatabase-compatible view whose every transaction (including
 * the convenience single-operation methods used by repositories) verifies the
 * persisted active account/workspace inside the same transaction scope.
 */
export function createAuthorizedDatabase(
  rawDb: IDBPDatabase<DemoDB>,
  scope: AuthorizedActorScope,
): IDBPDatabase<DemoDB> {
  // Very old/partial fixture databases (e.g. synthetic v1 migration fixtures)
  // may not have the meta/account store at all; there is no account system to
  // authorize there, so preserve raw legacy behavior.
  if (!rawDb.objectStoreNames.contains("meta")) {
    return rawDb;
  }
  const openTransaction = (
    storeNames: string | readonly string[],
    mode: IDBTransactionMode = "readonly",
  ): IDBPDatabase<DemoDB>["transaction"] extends never
    ? never
    : unknown => {
    const names = toStoreArray(storeNames);
    const rawTx = rawDb.transaction(
      names as never,
      mode as never,
    ) as unknown as {
      objectStore(name: string): { [key: string]: unknown };
      abort(): void;
      done: Promise<unknown>;
      objectStoreNames?: DOMStringList;
      mode?: IDBTransactionMode;
    };
    return wrapTransaction(rawTx, scope, rawDb, mode);
  };

  async function runRead<T>(
    storeNames: string | readonly string[],
    // The proxy wraps heterogeneous idb object stores; callers below only use
    // the standard request methods.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    operation: (tx: any) => Promise<T> | T,
  ): Promise<T> {
    const tx = openTransaction(storeNames, "readonly") as {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      objectStore(name: string): any;
      abort(): void;
      done: Promise<unknown>;
    };
    try {
      const result = await operation(tx);
      await tx.done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed/aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected abort rejection.
      }
      throw error;
    }
  }

  async function runWrite<T>(
    storeNames: string | readonly string[],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    operation: (tx: any) => Promise<T> | T,
  ): Promise<T> {
    const tx = openTransaction(storeNames, "readwrite") as {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      objectStore(name: string): any;
      abort(): void;
      done: Promise<unknown>;
    };
    try {
      const result = await operation(tx);
      await tx.done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed/aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected abort rejection.
      }
      throw error;
    }
  }

  const view = {
    transaction: openTransaction,
    get: (store: string, key: unknown) =>
      runRead(store, (tx) => tx.objectStore(store).get(key)),
    getFromIndex: (store: string, index: string, key: unknown) =>
      runRead(store, (tx) => tx.objectStore(store).index(index).get(key)),
    getAll: (store: string, query?: unknown, count?: number) =>
      runRead(store, (tx) =>
        count === undefined
          ? tx.objectStore(store).getAll(query)
          : tx.objectStore(store).getAll(query, count),
      ),
    getAllFromIndex: (
      store: string,
      index: string,
      query?: unknown,
      count?: number,
    ) =>
      runRead(store, (tx) =>
        count === undefined
          ? tx.objectStore(store).index(index).getAll(query)
          : tx.objectStore(store).index(index).getAll(query, count),
      ),
    getAllKeys: (store: string, query?: unknown, count?: number) =>
      runRead(store, (tx) =>
        count === undefined
          ? tx.objectStore(store).getAllKeys(query)
          : tx.objectStore(store).getAllKeys(query, count),
      ),
    getAllKeysFromIndex: (
      store: string,
      index: string,
      query?: unknown,
      count?: number,
    ) =>
      runRead(store, (tx) =>
        count === undefined
          ? tx.objectStore(store).index(index).getAllKeys(query)
          : tx.objectStore(store).index(index).getAllKeys(query, count),
      ),
    count: (store: string, query?: unknown) =>
      runRead(store, (tx) => tx.objectStore(store).count(query)),
    countFromIndex: (store: string, index: string, query?: unknown) =>
      runRead(store, (tx) => tx.objectStore(store).index(index).count(query)),
    add: (store: string, value: unknown, key?: unknown) =>
      runWrite(store, (tx) =>
        key === undefined
          ? tx.objectStore(store).add(value)
          : tx.objectStore(store).add(value, key),
      ),
    put: (store: string, value: unknown, key?: unknown) =>
      runWrite(store, (tx) =>
        key === undefined
          ? tx.objectStore(store).put(value)
          : tx.objectStore(store).put(value, key),
      ),
    delete: (store: string, key: unknown) =>
      runWrite(store, (tx) => tx.objectStore(store).delete(key)),
    clear: (store: string) =>
      runWrite(store, (tx) => tx.objectStore(store).clear()),
  };

  return view as unknown as IDBPDatabase<DemoDB>;
}

export async function openAuthorizedDemoDatabase(
  database: DemoDatabase,
  scope: AuthorizedActorScope,
): Promise<IDBPDatabase<DemoDB>> {
  const rawDb = await database.open();
  return createAuthorizedDatabase(rawDb, scope);
}

export { verifyAccountFresh as verifyActiveAccountFresh };
export type { IDBPDatabase };
