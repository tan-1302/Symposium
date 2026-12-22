import { afterAll, describe, expect, it } from "vitest";
import { openDB } from "idb";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { createDemoSeed } from "@/adapters/mock/fixtures/demo-seed";
import { idempotencyScopeKey } from "@/domain/contracts";
import { parseRichDoc } from "@/domain/content";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockGenerationRepository } from "@/adapters/mock/indexeddb/mock-generation-repository";
import { MockAttachmentRepository } from "@/adapters/mock/indexeddb/mock-attachment-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import { createIndexesV1 } from "@/adapters/mock/indexeddb/schema";
import type {
  AttachmentRecord,
  DemoDB,
  GenerationJobRecord,
  LayoutPositionRecord,
  LayoutRecord,
  ResearchEntryRecord,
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
    expect(upgraded.version).toBe(8);
    expect(upgraded.objectStoreNames.contains("generationQuota")).toBe(true);
    expect(upgraded.objectStoreNames.contains("generationCache")).toBe(true);
    expect(upgraded.objectStoreNames.contains("clusters")).toBe(true);
    expect(upgraded.objectStoreNames.contains("clusterMembers")).toBe(true);
    expect(upgraded.objectStoreNames.contains("suggestions")).toBe(true);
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

  it("upgrades a populated v5 database with attachment bytes, research references and a pending legacy job", async () => {
    const name = `symposium-v5-v6-attachments-${crypto.randomUUID()}`;
    const seed = createDemoSeed();
    const targetId = demoIds.observations.music;
    const targetRef = { type: "observation" as const, id: targetId };
    const targetObservation = seed.observations.find(
      (observation) => observation.id === targetId,
    );
    expect(targetObservation).toBeDefined();

    const attachmentId = "74000000-0000-4000-8000-0000000000aa";
    const researchId = "71000000-0000-4000-8000-0000000000aa";
    const jobId = "75000000-0000-4000-8000-0000000000aa";
    const timestamp = "2026-12-18T09:30:00.000Z";
    const bytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x13, 0x37, 0xca, 0xfe,
      0x00, 0x7f, 0xff, 0x42,
    ]);
    const attachmentRecord: AttachmentRecord = {
      id: attachmentId,
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      entityType: "observation",
      entityId: targetId,
      entityRef: targetRef,
      filename: "legacy-migration.png",
      mime: "image/png",
      bytes: bytes.byteLength,
      state: "ready",
      createdAt: timestamp,
      updatedAt: timestamp,
      data: new Uint8Array(bytes).buffer,
    };
    const researchContent = {
      schemaVersion: 1 as const,
      doc: {
        type: "doc" as const,
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Research referencing legacy attachment." }],
          },
          {
            type: "image",
            attrs: { attachmentId, alt: "Legacy migration attachment" },
          },
        ],
      },
    };
    expect(() => parseRichDoc(researchContent)).not.toThrow();
    const researchRecord: ResearchEntryRecord = {
      id: researchId,
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      entityType: "observation",
      entityId: targetId,
      entityRef: targetRef,
      type: "investigation",
      title: "Legacy research with attachment",
      content: researchContent as unknown as ResearchEntryRecord["content"],
      version: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    // Legacy v5 job from FE-06: no R1 cache/quota fields.
    const legacyJob: GenerationJobRecord = {
      id: jobId,
      workspaceId: demoIds.workspaceA,
      requestedBy: demoIds.userA,
      operation: "observation",
      target: targetRef,
      targetVersion: targetObservation!.version,
      memberSnapshot: null,
      fixtureKey: "obs:music",
      state: "publishing",
      attempt: 1,
      maxAttempts: 3,
      safeErrorCode: null,
      retryable: false,
      result: null,
      revisionId: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      startedAt: timestamp,
      completedAt: null,
    };
    expect(legacyJob.cacheStatus).toBeUndefined();
    expect(legacyJob.quotaState).toBeUndefined();

    const legacy = await openDB<DemoDB>(name, 5, {
      upgrade(db) {
        db.createObjectStore("meta", { keyPath: "key" });
        db.createObjectStore("workspaces", { keyPath: "id" });
        createIndexesV1(db);
        const attachments = db.createObjectStore("attachments", {
          keyPath: "id",
        });
        attachments.createIndex("by-workspace", "workspaceId");
        attachments.createIndex("by-entity", [
          "workspaceId",
          "entityType",
          "entityId",
        ]);
        const jobs = db.createObjectStore("generationJobs", { keyPath: "id" });
        jobs.createIndex("by-workspace-actor", ["workspaceId", "requestedBy"]);
        jobs.createIndex("by-target", [
          "workspaceId",
          "target.type",
          "target.id",
        ]);
        jobs.createIndex("by-actor-target", [
          "workspaceId",
          "requestedBy",
          "target.type",
          "target.id",
        ]);
      },
    });
    for (const workspace of seed.workspaces) {
      await legacy.put("workspaces", workspace);
    }
    await legacy.put("meta", seed.meta);
    for (const observation of seed.observations) {
      await legacy.put("observations", observation);
    }
    for (const connection of seed.connections) {
      await legacy.put("connections", connection);
    }
    for (const member of seed.members) {
      await legacy.put("connectionMembers", member);
    }
    for (const layout of seed.layouts) {
      await legacy.put("layouts", layout);
    }
    for (const position of seed.layoutPositions) {
      await legacy.put("layoutPositions", position);
    }
    for (const revision of seed.revisions) {
      await legacy.put("revisions", revision);
    }
    for (const reveal of seed.reveals) {
      await legacy.put("reveals", reveal);
    }
    for (const source of seed.sources) {
      await legacy.put("sources", source);
    }
    for (const link of seed.sourceLinks) {
      await legacy.put("sourceLinks", link);
    }
    for (const entry of seed.researchEntries) {
      await legacy.put("researchEntries", entry);
    }
    await legacy.put("researchEntries", researchRecord);
    await legacy.put("attachments", attachmentRecord);
    await legacy.put("generationJobs", legacyJob);
    legacy.close();

    const database = new DemoDatabase(name);
    databases.push(database);
    const upgraded = await database.open();
    expect(upgraded.version).toBe(8);
    expect(upgraded.objectStoreNames.contains("generationQuota")).toBe(true);
    expect(upgraded.objectStoreNames.contains("generationCache")).toBe(true);
    expect(upgraded.objectStoreNames.contains("clusters")).toBe(true);
    expect(upgraded.objectStoreNames.contains("clusterMembers")).toBe(true);
    expect(upgraded.objectStoreNames.contains("suggestions")).toBe(true);

    // All populated stores survive the additive migration.
    expect((await upgraded.getAll("observations")).length).toBe(
      seed.observations.length,
    );
    expect((await upgraded.getAll("connections")).length).toBe(
      seed.connections.length,
    );
    expect((await upgraded.getAll("connectionMembers")).length).toBe(
      seed.members.length,
    );
    expect((await upgraded.getAll("layouts")).length).toBe(seed.layouts.length);
    expect((await upgraded.getAll("layoutPositions")).length).toBe(
      seed.layoutPositions.length,
    );
    expect((await upgraded.getAll("revisions")).length).toBe(
      seed.revisions.length,
    );
    expect((await upgraded.getAll("reveals")).length).toBe(seed.reveals.length);
    expect((await upgraded.getAll("sources")).length).toBe(seed.sources.length);
    expect((await upgraded.getAll("sourceLinks")).length).toBe(
      seed.sourceLinks.length,
    );
    expect((await upgraded.getAll("researchEntries")).length).toBe(
      seed.researchEntries.length + 1,
    );
    expect(await upgraded.getAll("generationQuota")).toHaveLength(0);
    expect(await upgraded.getAll("generationCache")).toHaveLength(0);

    // Attachment metadata, parent association and exact binary bytes persist.
    const rawAttachment = await upgraded.get("attachments", attachmentId);
    expect(rawAttachment).toMatchObject({
      id: attachmentId,
      workspaceId: demoIds.workspaceA,
      entityType: "observation",
      entityId: targetId,
      entityRef: targetRef,
      filename: "legacy-migration.png",
      mime: "image/png",
      bytes: bytes.byteLength,
      state: "ready",
    });
    expect(rawAttachment?.data).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(rawAttachment!.data!)).toEqual(bytes);

    const attachmentRepository = new MockAttachmentRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const listed = await attachmentRepository.listAttachments(targetRef);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: attachmentId,
      entityRef: targetRef,
      filename: "legacy-migration.png",
      mime: "image/png",
      bytes: bytes.byteLength,
      state: "ready",
    });
    const read = await attachmentRepository.readAttachment(
      attachmentId,
      targetRef,
    );
    expect(read.blob.type).toBe("image/png");
    expect(new Uint8Array(await read.blob.arrayBuffer())).toEqual(bytes);

    // Personal research referencing the attachment remains readable/valid.
    const researchRepository = new MockResearchRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const researchList = await researchRepository.listEntriesWithStatus(targetRef);
    expect(researchList.unavailable).toHaveLength(0);
    const entry = researchList.entries.find((item) => item.id === researchId);
    expect(entry).toBeDefined();
    expect(entry?.title).toBe("Legacy research with attachment");
    expect(JSON.stringify(entry?.content)).toContain(attachmentId);
    expect(
      researchList.entries.some(
        (item) => item.id === demoIds.research.lightHypothesis,
      ),
    ).toBe(false);

    // Pending legacy job completes safely without corrupting quota/cache or
    // losing attachments/research/revisions.
    const generationRepository = new MockGenerationRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
      now: () => "2026-12-19T10:00:00.000Z",
    });
    expect(await upgraded.get("generationJobs", jobId)).toEqual(legacyJob);
    const done = await generationRepository.advanceJob(jobId);
    expect(done).toMatchObject({
      id: jobId,
      state: "succeeded",
      result: targetRef,
      cacheStatus: null,
    });
    expect(done.revisionId).toBeTruthy();
    const storedJob = await upgraded.get("generationJobs", jobId);
    expect(storedJob).toMatchObject({
      id: jobId,
      state: "succeeded",
      revisionId: done.revisionId,
      quotaState: "none",
    });
    expect(storedJob?.cacheStatus).toBeUndefined();
    const revision = await upgraded.get("revisions", done.revisionId!);
    expect(revision).toMatchObject({
      entityType: "observation",
      entityId: targetId,
      revisionNo: 1,
      memberSnapshot: null,
    });
    expect(revision?.provenance.source).toBe("simulated-demo");
    expect(revision?.provenance.cacheStatus).toBeUndefined();
    const updatedObservation = await upgraded.get("observations", targetId);
    expect(updatedObservation).toMatchObject({
      activeRevisionId: done.revisionId,
      status: "ready",
      version: targetObservation!.version + 1,
    });
    const generatedLinks = (
      await upgraded.getAll("sourceLinks")
    ).filter((link) => link.revisionId === done.revisionId);
    expect(generatedLinks.length).toBeGreaterThanOrEqual(2);
    expect(await upgraded.getAll("generationQuota")).toHaveLength(0);
    expect(await upgraded.getAll("generationCache")).toHaveLength(0);

    // Attachment bytes and research content remain intact after legacy publish.
    const rawAttachmentAfter = await upgraded.get("attachments", attachmentId);
    expect(new Uint8Array(rawAttachmentAfter!.data!)).toEqual(bytes);
    const readAfter = await attachmentRepository.readAttachment(
      attachmentId,
      targetRef,
    );
    expect(new Uint8Array(await readAfter.blob.arrayBuffer())).toEqual(bytes);
    const researchAfter = await researchRepository.listEntriesWithStatus(targetRef);
    expect(JSON.stringify(researchAfter.entries)).toContain(attachmentId);
    expect(researchAfter.unavailable).toHaveLength(0);
    expect((await upgraded.getAll("revisions")).length).toBe(
      seed.revisions.length + 1,
    );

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
