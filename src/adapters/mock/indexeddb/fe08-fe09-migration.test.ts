import { afterAll, describe, expect, it } from "vitest";
import { deleteDB } from "idb";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockAttachmentRepository } from "@/adapters/mock/indexeddb/mock-attachment-repository";
import { MockGenerationRepository } from "@/adapters/mock/indexeddb/mock-generation-repository";
import { MockNotesRepository } from "@/adapters/mock/indexeddb/mock-notes-repository";
import { MockChecklistRepository } from "@/adapters/mock/indexeddb/mock-checklist-repository";
import {
  MockActivityRepository,
  MockCollectionRepository,
} from "@/adapters/mock/indexeddb/mock-collection-repository";
import type { GenerationJobDTO } from "@/domain/generation";

const databases: DemoDatabase[] = [];
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03,
]);

function normalizeValue(value: unknown): unknown {
  if (value instanceof ArrayBuffer) {
    return { bytes: [...new Uint8Array(value)] };
  }
  if (ArrayBuffer.isView(value)) {
    return {
      bytes: [
        ...new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
      ],
    };
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => normalizeValue(item))
      .sort((left, right) =>
        JSON.stringify(left).localeCompare(JSON.stringify(right)),
      );
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([left], [right]) => left.localeCompare(right),
    );
    return Object.fromEntries(
      entries.map(([key, item]) => [key, normalizeValue(item)]),
    );
  }
  return value;
}

async function snapshotAll(
  db: Awaited<ReturnType<DemoDatabase["open"]>>,
): Promise<Record<string, unknown>> {
  const snapshot: Record<string, unknown> = {};
  for (const store of Array.from(db.objectStoreNames)) {
    snapshot[store] = normalizeValue(await db.getAll(store as "meta"));
  }
  return snapshot;
}

function isActive(job: GenerationJobDTO): boolean {
  return [
    "queued",
    "retrieving",
    "generating",
    "validating",
    "publishing",
    "retry_wait",
  ].includes(job.state);
}

afterAll(async () => {
  for (const database of databases) {
    try {
      await database.close();
    } catch {
      // Already closed.
    }
  }
  for (const name of new Set(databases.map((database) => database.name))) {
    try {
      await deleteDB(name);
    } catch {
      // Best-effort cleanup.
    }
  }
});

describe("FE-08/FE-09 populated v8 -> v9 additive migration", () => {
  it("preserves every v8 record and resumes/publishes a pending generation job through the application repository", async () => {
    const name = `symposium-fe08-v9-migration-${crypto.randomUUID()}`;
    const legacy = new DemoDatabase(name, 8);
    databases.push(legacy);
    const v8 = await legacy.open();
    await initializeDemoData(v8);

    const common = {
      database: legacy,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    } as const;
    const generation = new MockGenerationRepository(common);
    const lightRef = { type: "observation" as const, id: demoIds.observations.light };
    const pendingJob = await generation.createJob(
      { operation: "observation", target: lightRef },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(isActive(pendingJob)).toBe(true);

    const attachments = new MockAttachmentRepository(common);
    const intent = await attachments.createUploadIntent({
      entityRef: lightRef,
      filename: "migration-proof.png",
      mime: "image/png",
      bytes: PNG_BYTES.byteLength,
    });
    const readyAttachment = await attachments.finalizeUpload(
      intent.id,
      lightRef,
      new Blob([PNG_BYTES.slice().buffer as ArrayBuffer], { type: "image/png" }),
    );
    expect(readyAttachment.state).toBe("ready");

    const before = await snapshotAll(v8);
    expect(Object.keys(before).sort()).not.toContain("notes");
    expect((before.generationJobs as unknown[]).length).toBeGreaterThanOrEqual(1);
    await legacy.close();

    const upgradedDatabase = new DemoDatabase(name);
    databases.push(upgradedDatabase);
    const v9 = await upgradedDatabase.open();
    expect(v9.version).toBe(9);
    for (const store of [
      "notes",
      "noteEntities",
      "checklists",
      "checklistItems",
      "checklistItemEntities",
      "collections",
      "collectionMembers",
      "activityEvents",
      "attachmentCleanup",
    ]) {
      expect(v9.objectStoreNames.contains(store as "notes")).toBe(true);
    }
    const after = await snapshotAll(v9);
    for (const [store, rows] of Object.entries(before)) {
      expect(after[store]).toEqual(rows);
    }

    const storedAttachment = await v9.get("attachments", readyAttachment.id);
    expect(storedAttachment?.state).toBe("ready");
    expect(new Uint8Array(storedAttachment?.data as ArrayBuffer)).toEqual(
      PNG_BYTES,
    );

    // Pending work is genuinely resumable and publishable after migration.
    const resumedRepo = new MockGenerationRepository({
      database: upgradedDatabase,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    let job = await resumedRepo.getJob(pendingJob.id);
    for (let attempt = 0; attempt < 20 && isActive(job); attempt += 1) {
      job = await resumedRepo.advanceJob(job.id);
    }
    expect(job.state).toBe("succeeded");
    expect(job.revisionId).toBeTruthy();

    // New v9 repositories operate against the migrated database.
    const notes = new MockNotesRepository({
      database: upgradedDatabase,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const note = await notes.create(
      {
        title: "Migrated note",
        content: {
          schemaVersion: 1,
          doc: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Migrated content" }],
              },
            ],
          },
        },
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect((await notes.get(note.id)).title).toBe("Migrated note");

    const checklists = new MockChecklistRepository({
      database: upgradedDatabase,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const checklist = await checklists.create(
      { title: "Migrated checklist" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const item = await checklists.createItem(
      checklist.id,
      { title: "Migrated item" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(item.sortOrder).toBe(1);

    const collections = new MockCollectionRepository({
      database: upgradedDatabase,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const collection = await collections.create(
      { name: "Migrated collection" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(collection.id).toBeTruthy();

    const activity = new MockActivityRepository({
      database: upgradedDatabase,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const events = await activity.list({ limit: 50 });
    expect(events.items.some((event) => event.entityId === note.id)).toBe(true);
  });
});
