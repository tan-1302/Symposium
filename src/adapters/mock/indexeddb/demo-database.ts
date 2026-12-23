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

  constructor(
    readonly name: string = DEFAULT_DEMO_DB_NAME,
    readonly version: number = DEMO_DB_VERSION,
  ) {}

  async open(): Promise<IDBPDatabase<DemoDB>> {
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
    await this.close();
    await deleteDB(this.name, {
      blocked: () => {
        throw new Error(
          "The demo database could not be deleted because another tab is open.",
        );
      },
    });
  }
}
