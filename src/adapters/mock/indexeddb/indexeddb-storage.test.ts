import { afterAll, describe, expect, it } from "vitest";
import { openDB } from "idb";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { idempotencyScopeKey } from "@/domain/contracts";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockGenerationRepository } from "@/adapters/mock/indexeddb/mock-generation-repository";
import type {
  DemoDB,
  LayoutPositionRecord,
  LayoutRecord,
} from "@/adapters/mock/indexeddb/schema";
import { richDocFromPlainText } from "@/domain/content";

const databases: DemoDatabase[] = [];

afterAll(async () => {
  for (const database of databases) {
    try {
      await database.delete();
    } catch {
      // Another connection may still be open after a failed assertion.
    }
  }
});

describe("IndexedDB implementation specifics", () => {
  it("migrates v1 layouts to per-user uniqueness without losing data", async () => {
    const name = `symposium-migration-${crypto.randomUUID()}`;
    const legacyLayout: LayoutRecord = {
      id: "40000000-0000-4000-8000-000000000099",
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
      viewKey: "canvas",
      viewport: { x: 0, y: 0, zoom: 1 },
      version: 1,
      updatedAt: "2026-12-12T09:00:00.000Z",
    };
    const legacyPosition: LayoutPositionRecord = {
      key: `${legacyLayout.id}:${demoIds.observations.light}`,
      workspaceId: demoIds.workspaceA,
      layoutId: legacyLayout.id,
      observationId: demoIds.observations.light,
      x: 12,
      y: 34,
      pinned: false,
    };

    const legacy = await openDB<DemoDB>(name, 1, {
      upgrade(db) {
        const layouts = db.createObjectStore("layouts", { keyPath: "id" });
        layouts.createIndex("by-workspace-view" as never, ["workspaceId", "viewKey"], {
          unique: true,
        });
        db.createObjectStore("layoutPositions", { keyPath: "key" }).createIndex(
          "by-layout",
          ["workspaceId", "layoutId"],
        );
      },
    });
    await legacy.put("layouts", legacyLayout);
    await legacy.put("layoutPositions", legacyPosition);
    legacy.close();

    const database = new DemoDatabase(name);
    const upgraded = await database.open();
    expect(await upgraded.get("layouts", legacyLayout.id)).toEqual(legacyLayout);
    expect(
      await upgraded.get("layoutPositions", legacyPosition.key),
    ).toEqual(legacyPosition);

    const tx = upgraded.transaction("layouts");
    expect(tx.store.indexNames.contains("by-workspace-user-view")).toBe(true);
    expect(
      (tx.store.indexNames as DOMStringList).contains("by-workspace-view"),
    ).toBe(false);
    await tx.done;

    const otherUser = new MockGraphRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userB,
    });
    const otherLayout = await otherUser.getLayout("canvas");
    expect(otherLayout.id).not.toBe(legacyLayout.id);
    await database.close();
    await database.delete();
  });

  it("persists idempotency records and never records failed writes", async () => {
    const name = `symposium-idempotency-${crypto.randomUUID()}`;
    const database = new DemoDatabase(name);
    databases.push(database);
    await initializeDemoData(await database.open());

    const repository = new MockGraphRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const key = crypto.randomUUID();
    const input = {
      kind: "observation" as const,
      title: "Idempotency survives reload",
    };
    const created = await repository.createObservation(input, {
      idempotencyKey: key,
    });

    const failedKey = crypto.randomUUID();
    await expect(
      repository.createConnection(
        {
          kind: "connection",
          title: "Invalid members",
          memberIds: [
            demoIds.observations.light,
            "99999999-9999-4999-8999-999999999999",
          ],
        },
        { idempotencyKey: failedKey },
      ),
    ).rejects.toMatchObject({ code: "validation" });

    const raw = await database.open();
    expect(
      await raw.get(
        "idempotency",
        idempotencyScopeKey(
          demoIds.workspaceA,
          demoIds.userA,
          "create:observation",
          key,
        ),
      ),
    ).toMatchObject({ resultId: created.id });
    expect(
      await raw.get(
        "idempotency",
        idempotencyScopeKey(
          demoIds.workspaceA,
          demoIds.userA,
          "create:connection",
          failedKey,
        ),
      ),
    ).toBeUndefined();

    await database.close();

    const reopened = new DemoDatabase(name);
    databases.push(reopened);
    const replay = await new MockGraphRepository({
      database: reopened,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    }).createObservation(input, { idempotencyKey: key });
    expect(replay.id).toBe(created.id);
    await reopened.close();
  });

  it("upgrades a populated v5 FE-06 database to v6 additively without losing data", async () => {
    const name = `symposium-v5-v6-${crypto.randomUUID()}`;
    const legacyRecords: Record<string, Record<string, unknown>> = {
      observations: {
        id: "70000000-0000-4000-8000-000000000001",
        workspaceId: demoIds.workspaceA,
        title: "Preserved v5 observation",
      },
      layouts: {
        id: "40000000-0000-4000-8000-000000000088",
        workspaceId: demoIds.workspaceA,
        userId: demoIds.userA,
        viewKey: "canvas",
        version: 3,
      },
      researchEntries: {
        id: "71000000-0000-4000-8000-000000000001",
        workspaceId: demoIds.workspaceA,
        title: "Preserved v5 personal research",
      },
      revisions: {
        id: "72000000-0000-4000-8000-000000000001",
        workspaceId: demoIds.workspaceA,
        revisionNo: 1,
      },
      reveals: {
        key: "reveal:v5",
        workspaceId: demoIds.workspaceA,
        revisionId: "72000000-0000-4000-8000-000000000001",
      },
      sources: {
        id: "73000000-0000-4000-8000-000000000001",
        workspaceId: demoIds.workspaceA,
        title: "Preserved v5 source",
      },
      sourceLinks: {
        key: "link:v5",
        workspaceId: demoIds.workspaceA,
      },
      attachments: {
        id: "74000000-0000-4000-8000-000000000001",
        workspaceId: demoIds.workspaceA,
        name: "preserved.txt",
      },
      idempotency: {
        scopeKey: "v5:scope:key",
        workspaceId: demoIds.workspaceA,
        resultId: "75000000-0000-4000-8000-000000000001",
      },
      generationJobs: {
        id: "75000000-0000-4000-8000-000000000001",
        workspaceId: demoIds.workspaceA,
        requestedBy: demoIds.userA,
        state: "succeeded",
        target: { type: "observation", id: "70000000-0000-4000-8000-000000000001" },
      },
    };

    const legacy = await openDB(name, 5, {
      upgrade(db) {
        db.createObjectStore("meta", { keyPath: "key" });
        db.createObjectStore("workspaces", { keyPath: "id" });
        db.createObjectStore("observations", { keyPath: "id" });
        db.createObjectStore("connections", { keyPath: "id" });
        db.createObjectStore("connectionMembers", { keyPath: "key" });
        db.createObjectStore("layouts", { keyPath: "id" }).createIndex(
          "by-workspace-user-view",
          ["workspaceId", "userId", "viewKey"],
          { unique: true },
        );
        db.createObjectStore("layoutPositions", { keyPath: "key" });
        db.createObjectStore("revisions", { keyPath: "id" });
        db.createObjectStore("reveals", { keyPath: "key" });
        db.createObjectStore("sources", { keyPath: "id" });
        db.createObjectStore("sourceLinks", { keyPath: "key" });
        db.createObjectStore("researchEntries", { keyPath: "id" });
        db.createObjectStore("idempotency", { keyPath: "scopeKey" });
        db.createObjectStore("attachments", { keyPath: "id" });
        db.createObjectStore("generationJobs", { keyPath: "id" });
      },
    });
    for (const [store, record] of Object.entries(legacyRecords)) {
      await legacy.put(store as never, record as never);
    }
    legacy.close();

    const database = new DemoDatabase(name);
    databases.push(database);
    const upgraded = await database.open();
    expect(upgraded.version).toBe(6);
    expect(upgraded.objectStoreNames.contains("generationQuota")).toBe(true);
    expect(upgraded.objectStoreNames.contains("generationCache")).toBe(true);
    for (const [store, record] of Object.entries(legacyRecords)) {
      const key = store === "idempotency"
        ? record.scopeKey
        : store === "reveals" || store === "sourceLinks"
          ? record.key
          : record.id;
      expect(await upgraded.get(store as never, key as never)).toEqual(record);
    }
    const quotaTx = upgraded.transaction("generationQuota");
    expect(quotaTx.store.indexNames.contains("by-user-period")).toBe(true);
    await quotaTx.done;
    const cacheTx = upgraded.transaction("generationCache");
    expect(cacheTx.store.indexNames.contains("by-scope")).toBe(true);
    await cacheTx.done;

    // The new v6 quota/cache stores work on the upgraded database while the
    // preserved job/entity/revision records remain untouched.
    const repo = new MockGenerationRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const quota = await repo.getQuota();
    expect(quota).toMatchObject({ period: "utc-day", canGenerate: true });
    expect(
      await upgraded.get("generationJobs", "75000000-0000-4000-8000-000000000001"),
    ).toEqual(legacyRecords.generationJobs);
    await database.close();
    await database.delete();
  });

  it("persists user-created data across a database reopen without reseeding", async () => {

    const name = `symposium-persist-${crypto.randomUUID()}`;
    const first = new DemoDatabase(name);
    databases.push(first);
    await initializeDemoData(await first.open());

    const repository = new MockGraphRepository({
      database: first,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const created = await repository.createObservation(
      {
        kind: "self-observation",
        rawContext: richDocFromPlainText("Persisted personal note"),
      },
      { idempotencyKey: crypto.randomUUID() },
    );

    await first.close();

    const reopened = new DemoDatabase(name);
    databases.push(reopened);
    await initializeDemoData(await reopened.open());
    const snapshot = await new MockGraphRepository({
      database: reopened,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    }).getGraph();

    expect(snapshot.nodes.some((node) => node.id === created.id)).toBe(true);
    expect(snapshot.nodes).toHaveLength(15);
    await reopened.close();
  });
});
