import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockAttachmentService } from "@/adapters/mock/indexeddb/mock-workspace-attachment-service";
import { MockChecklistRepository } from "@/adapters/mock/indexeddb/mock-checklist-repository";
import { MockNotesRepository } from "@/adapters/mock/indexeddb/mock-notes-repository";

const database = new DemoDatabase(
  `symposium-permanent-deletion-${crypto.randomUUID()}`,
);
const optionsA = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;
const optionsB = {
  database,
  workspaceId: demoIds.workspaceB,
  userId: demoIds.userB,
} as const;

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x13, 0x37, 0xca, 0xfe,
]);

function textDoc(text: string) {
  return {
    schemaVersion: 1 as const,
    doc: {
      type: "doc" as const,
      content: [
        {
          type: "paragraph" as const,
          content: [{ type: "text" as const, text }],
        },
      ],
    },
  };
}

beforeAll(async () => {
  await initializeDemoData(await database.open());
});

afterAll(async () => {
  await database.delete();
});

describe("permanent demo deletion — Notes", () => {
  it("deletes a note with its associations, attachments, drafts metadata and activity while preserving related research", async () => {
    const notes = new MockNotesRepository(optionsA);
    const note = await notes.create(
      {
        title: "Deletion target note",
        content: textDoc("Content that will be permanently removed."),
        tags: ["delete-me"],
        entities: [
          { type: "observation", id: demoIds.observations.fourier },
          { type: "connection", id: demoIds.relationships.waveFourier },
        ],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    const survivor = await notes.create(
      {
        title: "Surviving note",
        content: textDoc("This note must remain."),
      },
      { idempotencyKey: crypto.randomUUID() },
    );

    const attachments = new MockAttachmentService(optionsA);
    const parent = { type: "note" as const, id: note.id };
    const ticket = await attachments.createUploadTicket({
      parent,
      filename: "private.png",
      mime: "image/png",
      bytes: PNG_BYTES.byteLength,
    });
    await attachments.upload(ticket, new Blob([PNG_BYTES], { type: "image/png" }));
    const ready = await attachments.finalize(ticket.attachment.id);

    await expect(
      notes.delete(note.id, { expectedVersion: note.version + 1 }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      new MockNotesRepository(optionsB).delete(note.id, {
        expectedVersion: note.version,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(notes.get(note.id)).resolves.toMatchObject({ id: note.id });

    await notes.delete(note.id, { expectedVersion: note.version });

    await expect(notes.get(note.id)).rejects.toMatchObject({ code: "not_found" });
    expect((await notes.list()).items.map((item) => item.id)).toContain(survivor.id);
    expect((await notes.list({ tag: "delete-me" })).items).toHaveLength(0);
    expect(
      (
        await notes.list({
          entityType: "observation",
          entityId: demoIds.observations.fourier,
        })
      ).items.some((item) => item.id === note.id),
    ).toBe(false);

    const db = await database.open();
    expect(
      await db.getAllFromIndex("noteEntities", "by-note", [
        optionsA.workspaceId,
        note.id,
      ]),
    ).toEqual([]);
    expect(
      await db.getAllFromIndex("attachments", "by-entity", [
        optionsA.workspaceId,
        "note",
        note.id,
      ]),
    ).toEqual([]);
    expect(await db.get("attachments", ready.id)).toBeUndefined();
    expect(
      await db.getAllFromIndex("noteEntities", "by-note", [
        optionsA.workspaceId,
        survivor.id,
      ]),
    ).toEqual([]);

    // Linked research and its canonical rows are untouched.
    expect(await db.get("observations", demoIds.observations.fourier)).toBeDefined();
    expect(await db.get("connections", demoIds.relationships.waveFourier)).toBeDefined();

    // Activity events for the deleted note are removed (no stale links).
    const activity = await db.getAllFromIndex("activityEvents", "by-workspace", optionsA.workspaceId);
    expect(
      activity.some(
        (event) => event.entityType === "note" && event.entityId === note.id,
      ),
    ).toBe(false);

    await expect(
      notes.delete(note.id, { expectedVersion: note.version }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("permanent demo deletion — Checklists", () => {
  it("deletes the checklist, all active and archived tasks, links and activity without touching research or other checklists", async () => {
    const repo = new MockChecklistRepository(optionsA);
    const checklist = await repo.create(
      { title: "Deletion target checklist" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const survivor = await repo.create(
      { title: "Surviving checklist" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const activeItem = await repo.createItem(
      checklist.id,
      {
        title: "Linked active task",
        entities: [{ type: "observation", id: demoIds.observations.light }],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    const archivedItem = await repo.createItem(
      checklist.id,
      {
        title: "Linked archived task",
        entities: [{ type: "connection", id: demoIds.relationships.lightMusic }],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    await repo.archiveItem(archivedItem.id, archivedItem.version);
    const survivorItem = await repo.createItem(
      survivor.id,
      { title: "Survivor task" },
      { idempotencyKey: crypto.randomUUID() },
    );

    const current = await repo.get(checklist.id);
    await expect(
      repo.delete(checklist.id, current.version + 1),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      new MockChecklistRepository(optionsB).delete(
        checklist.id,
        current.version,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await repo.get(checklist.id)).items.map((item) => item.id)).toContain(
      activeItem.id,
    );

    await repo.delete(checklist.id, current.version);

    await expect(repo.get(checklist.id)).rejects.toMatchObject({
      code: "not_found",
    });
    const listed = await repo.list();
    expect(listed.items.map((item) => item.id)).toContain(survivor.id);
    expect(listed.items.map((item) => item.id)).not.toContain(checklist.id);
    expect(
      await repo.listItemBacklinks({
        type: "observation",
        id: demoIds.observations.light,
      }),
    ).toEqual([]);
    expect(
      await repo.listItemBacklinks({
        type: "connection",
        id: demoIds.relationships.lightMusic,
      }),
    ).toEqual([]);
    expect((await repo.get(survivor.id)).items.map((item) => item.id)).toEqual([
      survivorItem.id,
    ]);

    const db = await database.open();
    expect(
      await db.getAllFromIndex("checklistItems", "by-checklist", [
        optionsA.workspaceId,
        checklist.id,
      ]),
    ).toEqual([]);
    expect(
      await db.getAllFromIndex("checklistItemEntities", "by-item", [
        optionsA.workspaceId,
        activeItem.id,
      ]),
    ).toEqual([]);
    expect(
      await db.getAllFromIndex("checklistItemEntities", "by-item", [
        optionsA.workspaceId,
        archivedItem.id,
      ]),
    ).toEqual([]);

    // Research entities and the surviving checklist's task links remain.
    expect(await db.get("observations", demoIds.observations.light)).toBeDefined();
    expect(
      await db.get("connections", demoIds.relationships.lightMusic),
    ).toBeDefined();
    expect(
      await db.getAllFromIndex("checklistItems", "by-checklist", [
        optionsA.workspaceId,
        survivor.id,
      ]),
    ).toHaveLength(1);

    const activity = await db.getAllFromIndex("activityEvents", "by-workspace", optionsA.workspaceId);
    expect(
      activity.some(
        (event) =>
          (event.entityType === "checklist" &&
            event.entityId === checklist.id) ||
          (event.entityType === "checklist_item" &&
            (event.entityId === activeItem.id ||
              event.entityId === archivedItem.id ||
              event.metadata.checklistId === checklist.id)),
      ),
    ).toBe(false);
    expect(
      activity.some(
        (event) => event.entityType === "checklist" && event.entityId === survivor.id,
      ),
    ).toBe(true);

    await expect(repo.delete(checklist.id, current.version)).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
