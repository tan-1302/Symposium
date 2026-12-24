import { deleteDB, openDB, type IDBPDatabase } from "idb";

import {
  DEFAULT_DEMO_DB_NAME,
  DEMO_DB_VERSION,
  migrateDemoDatabase,
  type DemoDB,
} from "@/adapters/mock/indexeddb/schema";

/**
 * Thin, justified IndexedDB wrapper. One instance owns one connection; closing
 * is explicit so tests and resets do not race the browser's delete-blocked
 * events. No domain logic lives here.
 */
export class DemoDatabase {
  private dbPromise: Promise<IDBPDatabase<DemoDB>> | null = null;
  private deleting: Promise<void> | null = null;

  constructor(
    readonly name: string = DEFAULT_DEMO_DB_NAME,
    readonly version: number = DEMO_DB_VERSION,
  ) {}

  async open(): Promise<IDBPDatabase<DemoDB>> {
    if (this.deleting) {
      // Do not reopen the connection while a destructive reset is deleting the
      // database; wait for the replacement database to be ready.
      await this.deleting;
    }
    if (!this.dbPromise) {
      this.dbPromise = openDB<DemoDB>(this.name, this.version, {
        upgrade: (db, oldVersion, newVersion, tx) =>
          migrateDemoDatabase(
            db,
            oldVersion,
            tx as unknown as { objectStore(name: string): unknown },
            newVersion ?? this.version,
          ),
        blocked: () => {
          // Another tab still holds an old connection. Read/write operations
          // will surface a typed failure rather than silently dropping data.
          throw new Error(
            "The demo database is blocked by another open connection.",
          );
        },
      });
    }

    return this.dbPromise;
  }

  async close(): Promise<void> {
    if (!this.dbPromise) return;
    const db = await this.dbPromise;
    db.close();
    this.dbPromise = null;
  }

  /** Explicit destructive reset used only by the demo reset control/tests. */
  async delete(): Promise<void> {
    if (this.deleting) {
      await this.deleting;
      return;
    }
    const task = (async () => {
      await this.close();
      // Allow any transactions that were in flight on the closing connection
      // to settle before requesting deletion; otherwise Chromium can emit a
      // transient blocked event for the same document's close-pending handle.
      await new Promise((resolve) => setTimeout(resolve, 10));
      await deleteDB(this.name, {
        blocked: () => {
          throw new Error(
            "The demo database could not be deleted because another tab is open.",
          );
        },
      });
    })();
    this.deleting = task;
    try {
      await task;
    } finally {
      if (this.deleting === task) this.deleting = null;
    }
  }
}
