import { afterAll, describe, expect, it } from "vitest";
import { openDB } from "idb";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { createIndexesV1, type DemoDB } from "@/adapters/mock/indexeddb/schema";
import { MockClusterRepository } from "@/adapters/mock/indexeddb/mock-cluster-repository";
import { MockSuggestionRepository } from "@/adapters/mock/indexeddb/mock-suggestion-repository";
import { richDocFromPlainText } from "@/domain/content";

const databases: DemoDatabase[] = [];

afterAll(async () => {
  for (const database of databases) {
    try {
      await database.delete();
    } catch {
      // Best-effort cleanup after a failed assertion.
    }
  }
});

const T = "2026-12-15T09:30:00.000Z";
const ATTACHMENT_BYTES = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);

describe("FE-07-R1 v6 -> v8 populated migration", () => {
  it("preserves byte-for-byte attachments, research, layouts, quota/cache records and pending generation jobs and adds v8 keyset indexes", async () => {
    const name = `symposium-fe07-migration-${crypto.randomUUID()}`;
    const observationId = demoIds.observations.selfLight;

    const legacy = await openDB<DemoDB>(name, 6, {
      upgrade(db) {
        db.createObjectStore("meta", { keyPath: "key" });
        db.createObjectStore("workspaces", { keyPath: "id" });
        createIndexesV1(db);

        const attachments = db.createObjectStore("attachments", { keyPath: "id" });
        attachments.createIndex("by-workspace", "workspaceId");
        attachments.createIndex("by-entity", [
          "workspaceId",
          "entityType",
          "entityId",
        ]);

        const jobs = db.createObjectStore("generationJobs", { keyPath: "id" });
        jobs.createIndex("by-workspace-actor", ["workspaceId", "requestedBy"]);
        jobs.createIndex("by-target", ["workspaceId", "target.type", "target.id"]);
        jobs.createIndex("by-actor-target", [
          "workspaceId",
          "requestedBy",
          "target.type",
          "target.id",
        ]);

        const quota = db.createObjectStore("generationQuota", { keyPath: "key" });
        quota.createIndex("by-user", "userId");
        quota.createIndex("by-user-period", ["userId", "periodKey"]);

        const cache = db.createObjectStore("generationCache", { keyPath: "key" });
        cache.createIndex("by-scope", ["workspaceId", "requestedBy"]);
        cache.createIndex("by-scope-fixture", [
          "workspaceId",
          "requestedBy",
          "fixtureKey",
        ]);
      },
    });

    const observation = {
      id: observationId,
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      kind: "self-observation" as const,
      origin: "self_observation" as const,
      title: "Preserved personal thought",
      safeSummary: "Preserved safe summary about light and optics.",
      dimension: "physics",
      tags: ["optics", "light"],
      status: "draft" as const,
      activeRevisionId: null,
      rawContext: richDocFromPlainText("Exact preserved private thought."),
      version: 2,
      createdAt: T,
      updatedAt: T,
    };
    const connection = {
      id: "30000000-0000-4000-8000-000000000099",
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      kind: "self-string" as const,
      title: "Preserved Self-String",
      safeSummary: "Preserved summary",
      rationale: "Preserved rationale",
      style: { tone: "normal" as const, weight: 2 as const, dash: "dashed" as const },
      memberIds: [observationId, demoIds.observations.light],
      status: "ready" as const,
      activeRevisionId: null,
      version: 1,
      createdAt: T,
      updatedAt: T,
    };
    const layout = {
      id: "40000000-0000-4000-8000-000000000099",
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
      viewKey: "sphere" as const,
      viewport: { x: 42, y: -17, zoom: 0.75 },
      version: 4,
      updatedAt: T,
    };
    const layoutPosition = {
      key: `${layout.id}:${observationId}`,
      workspaceId: demoIds.workspaceA,
      layoutId: layout.id,
      observationId,
      x: 111,
      y: 222,
      pinned: true,
    };
    const researchEntry = {
      id: "70000000-0000-4000-8000-000000000099",
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      entityRef: { type: "observation" as const, id: observationId },
      entityType: "observation" as const,
      entityId: observationId,
      type: "question" as const,
      title: "Preserved research question",
      content: {
        schemaVersion: 1 as const,
        blocks: [
          { type: "paragraph" as const, inlines: [{ type: "text" as const, text: "Nested paragraph one" }] },
          { type: "paragraph" as const, inlines: [{ type: "text" as const, text: "Nested paragraph two" }] },
          { type: "math_block" as const, latex: "\\frac{d}{dx}x^2=2x" },
        ],
      },
      sourceIds: [],
      revisionId: null,
      status: "draft" as const,
      createdAt: T,
      updatedAt: T,
    };
    const attachment = {
      id: "80000000-0000-4000-8000-000000000099",
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      entityType: "observation" as const,
      entityId: observationId,
      entityRef: { type: "observation" as const, id: observationId },
      filename: "preserved-bytes.bin",
      mime: "application/octet-stream" as const,
      bytes: ATTACHMENT_BYTES.byteLength,
      state: "ready" as const,
      createdAt: T,
      updatedAt: T,
      data: ATTACHMENT_BYTES.buffer.slice(0),
    };
    const pendingJob = {
      id: "90000000-0000-4000-8000-000000000099",
      workspaceId: demoIds.workspaceA,
      requestedBy: demoIds.userA,
      operation: "observation" as const,
      target: { type: "observation" as const, id: observationId },
      targetVersion: 2,
      memberSnapshot: null,
      fixtureKey: "light",
      state: "running" as const,
      attempt: 1,
      maxAttempts: 3,
      safeErrorCode: null,
      retryable: true,
      result: null,
      revisionId: null,
      cacheStatus: null,
      cacheKey: null,
      cacheIdentity: null,
      quotaUnits: 1,
      quotaState: "reserved" as const,
      quotaPeriodKey: "2026-12",
      createdAt: T,
      updatedAt: T,
      startedAt: T,
      completedAt: null,
    };
    const quotaRecord = {
      key: `${demoIds.userA}:2026-12`,
      userId: demoIds.userA,
      periodKey: "2026-12",
      allowance: 20,
      used: 3,
      reserved: 1,
      workspaceUsage: {
        [demoIds.workspaceA]: { used: 3, reserved: 1 },
      },
      createdAt: T,
      updatedAt: T,
      resetsAt: "2027-01-01T00:00:00.000Z",
    };
    const cacheRecord = {
      key: `${demoIds.workspaceA}:cache`,
      workspaceId: demoIds.workspaceA,
      requestedBy: demoIds.userA,
      fixtureKey: "light",
      identity: "cache-identity-v1",
      document: {
        stage1: { schemaVersion: 1 },
        stage2: { schemaVersion: 1 },
        sources: [],
        provenance: { fixture: "light" },
      },
      status: "ready" as const,
      createdAt: T,
      updatedAt: T,
    };

    await legacy.put("observations", observation as never);
    await legacy.put("connections", connection as never);
    await legacy.put("connectionMembers", {
      key: `${connection.id}:${observationId}`,
      workspaceId: demoIds.workspaceA,
      connectionId: connection.id,
      observationId,
      ordinal: 0,
    } as never);
    await legacy.put("layouts", layout as never);
    await legacy.put("layoutPositions", layoutPosition as never);
    await legacy.put("researchEntries", researchEntry as never);
    await legacy.put("attachments", attachment as never);
    await legacy.put("generationJobs", pendingJob as never);
    await legacy.put("generationQuota", quotaRecord as never);
    await legacy.put("generationCache", cacheRecord as never);
    legacy.close();

    const database = new DemoDatabase(name);
    databases.push(database);
    const upgraded = await database.open();
    expect(upgraded.version).toBe(9);
    expect(upgraded.objectStoreNames.contains("clusters")).toBe(true);
    expect(upgraded.objectStoreNames.contains("clusterMembers")).toBe(true);
    expect(upgraded.objectStoreNames.contains("suggestions")).toBe(true);
    const observationsTx = upgraded.transaction("observations", "readonly");
    expect(
      observationsTx.store.indexNames.contains("by-workspace-status-updated"),
    ).toBe(true);
    expect(
      observationsTx.store.indexNames.contains(
        "by-workspace-status-kind-updated",
      ),
    ).toBe(true);
    await observationsTx.done;
    const connectionsTx = upgraded.transaction("connections", "readonly");
    expect(
      connectionsTx.store.indexNames.contains("by-workspace-status-updated"),
    ).toBe(true);
    await connectionsTx.done;

    expect(await upgraded.get("observations", observationId)).toEqual(observation);
    expect(await upgraded.get("connections", connection.id)).toEqual(connection);
    expect(await upgraded.get("layouts", layout.id)).toEqual(layout);
    expect(await upgraded.get("layoutPositions", layoutPosition.key)).toEqual(layoutPosition);
    expect(await upgraded.get("researchEntries", researchEntry.id)).toEqual(researchEntry);
    expect(await upgraded.get("generationJobs", pendingJob.id)).toEqual(pendingJob);
    expect(await upgraded.get("generationQuota", quotaRecord.key)).toEqual(quotaRecord);
    expect(await upgraded.get("generationCache", cacheRecord.key)).toEqual(cacheRecord);

    const storedAttachment = await upgraded.get("attachments", attachment.id);
    expect(storedAttachment?.bytes).toBe(ATTACHMENT_BYTES.byteLength);
    expect(storedAttachment?.filename).toBe(attachment.filename);
    expect(
      new Uint8Array(storedAttachment?.data as ArrayBuffer),
    ).toEqual(ATTACHMENT_BYTES);

    // Existing pending job remains recoverable/inspectable after migration.
    const storedJob = await upgraded.get("generationJobs", pendingJob.id);
    expect(storedJob?.state).toBe("running");
    expect(storedJob?.quotaState).toBe("reserved");

    // New v7 repositories work against the preserved observations.
    const clusters = new MockClusterRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const cluster = await clusters.createCluster(
      {
        name: "Post-migration cluster",
        members: [{ observationId, isPrimary: true }],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect((await clusters.listClusters()).some((item) => item.id === cluster.id)).toBe(true);

    const suggestions = new MockSuggestionRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const generated = await suggestions.generateSuggestions(
      { sourceObservationId: observationId, limit: 2 },
      { idempotencyKey: crypto.randomUUID() },
    );
    // Existing self-string already connects the observation to Light; any
    // generated suggestions must still reference distinct active nodes.
    expect(
      generated.every(
        (item) =>
          item.sourceObservationId === observationId &&
          item.targetObservationId !== observationId,
      ),
    ).toBe(true);
  });
});
