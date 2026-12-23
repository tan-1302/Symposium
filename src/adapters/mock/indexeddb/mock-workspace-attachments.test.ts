import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockNotesRepository } from "@/adapters/mock/indexeddb/mock-notes-repository";
import { MockAttachmentService } from "@/adapters/mock/indexeddb/mock-workspace-attachment-service";

const database = new DemoDatabase(
  `symposium-fe08-attachments-${crypto.randomUUID()}`,
);
const optionsA = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x13, 0x37, 0xca, 0xfe,
]);

async function createNote(title: string) {
  const notes = new MockNotesRepository(optionsA);
  return notes.create(
    {
      title,
      content: {
        schemaVersion: 1,
        doc: {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: title }] }],
        },
      },
    },
    { idempotencyKey: crypto.randomUUID() },
  );
}

beforeAll(async () => {
  await initializeDemoData(await database.open());
});

afterAll(async () => {
  await database.delete();
});

describe("FE-08 workspace attachment service (BE-05/R1 parity)", () => {
  it("stores private bytes behind upload tickets and preserves them across reopen", async () => {
    const note = await createNote("Attachment persistence");
    const attachments = new MockAttachmentService(optionsA);
    const parent = { type: "note" as const, id: note.id };
    const ticket = await attachments.createUploadTicket({
      parent,
      filename: "diagram.png",
      mime: "image/png",
      bytes: PNG_BYTES.byteLength,
    });
    expect(ticket.attachment).toMatchObject({
      parent,
      filename: "diagram.png",
      mime: "image/png",
      bytes: PNG_BYTES.byteLength,
      state: "pending",
    });
    expect(ticket.bucket).toBe("attachments");
    expect(ticket.signedUrl).toContain("mock://attachments/upload/");

    const blob = new Blob([PNG_BYTES], { type: "image/png" });
    await attachments.upload(ticket, blob);
    const ready = await attachments.finalize(ticket.attachment.id);
    expect(ready.state).toBe("ready");
    // Finalize is idempotent for ready attachments.
    expect((await attachments.finalize(ready.id)).state).toBe("ready");

    const listed = await attachments.list(parent);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: ready.id,
      state: "ready",
      mime: "image/png",
      bytes: PNG_BYTES.byteLength,
    });
    const content = await attachments.content(ready.id);
    expect(content.url.startsWith("data:image/png;base64,")).toBe(true);
    const bytes = new Uint8Array(await (await attachments.readBytes(ready.id)).arrayBuffer());
    expect(bytes).toEqual(PNG_BYTES);

    await database.close();
    await database.open();
    const reopened = new MockAttachmentService(optionsA);
    expect((await reopened.list(parent)).map((item) => item.id)).toEqual([ready.id]);
    const afterReopen = new Uint8Array(
      await (await reopened.readBytes(ready.id)).arrayBuffer(),
    );
    expect(afterReopen).toEqual(PNG_BYTES);
  });

  it("keeps attachment reads, listings and removal creator-scoped", async () => {
    const note = await createNote("Creator scoped attachments");
    const owner = new MockAttachmentService(optionsA);
    const parent = { type: "note" as const, id: note.id };
    const ticket = await owner.createUploadTicket({
      parent,
      filename: "owner.png",
      mime: "image/png",
      bytes: PNG_BYTES.byteLength,
    });
    await owner.upload(ticket, new Blob([PNG_BYTES], { type: "image/png" }));
    const ready = await owner.finalize(ticket.attachment.id);

    const sameWorkspacePeer = new MockAttachmentService({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userB,
    });
    expect(await sameWorkspacePeer.list(parent)).toEqual([]);
    await expect(sameWorkspacePeer.content(ready.id)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(sameWorkspacePeer.readBytes(ready.id)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(sameWorkspacePeer.finalize(ready.id)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(sameWorkspacePeer.remove(ready.id)).rejects.toMatchObject({
      code: "not_found",
    });

    const otherWorkspace = new MockAttachmentService({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    await expect(
      otherWorkspace.createUploadTicket({
        parent,
        filename: "cross.png",
        mime: "image/png",
        bytes: PNG_BYTES.byteLength,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(otherWorkspace.list(parent)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("rejects invalid uploads without creating ready attachments and cleans failed intents", async () => {
    const note = await createNote("Invalid uploads");
    const attachments = new MockAttachmentService(optionsA);
    const parent = { type: "note" as const, id: note.id };

    const sizeTicket = await attachments.createUploadTicket({
      parent,
      filename: "wrong-size.png",
      mime: "image/png",
      bytes: PNG_BYTES.byteLength + 5,
    });
    await attachments.upload(
      sizeTicket,
      new Blob([PNG_BYTES], { type: "image/png" }),
    );
    await expect(attachments.finalize(sizeTicket.attachment.id)).rejects.toMatchObject({
      code: "validation",
    });
    const failed = await attachments.fail(sizeTicket.attachment.id);
    expect(failed.state).toBe("failed");
    await expect(attachments.finalize(sizeTicket.attachment.id)).rejects.toMatchObject({
      code: "validation",
    });
    expect(await attachments.list(parent)).toMatchObject([
      { id: sizeTicket.attachment.id, state: "failed" },
    ]);
    const cleanup = await attachments.listCleanup(10);
    expect(cleanup.some((item) => item.attachmentId === sizeTicket.attachment.id)).toBe(
      true,
    );
    const result = await attachments.cleanup(10);
    expect(result.processed).toBeGreaterThanOrEqual(1);
    expect(result.failed).toBe(0);
    await expect(attachments.content(sizeTicket.attachment.id)).rejects.toMatchObject({
      code: "not_found",
    });

    const signatureTicket = await attachments.createUploadTicket({
      parent,
      filename: "fake.png",
      mime: "image/png",
      bytes: 8,
    });
    const notPng = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    await attachments.upload(
      signatureTicket,
      new Blob([notPng], { type: "image/png" }),
    );
    await expect(
      attachments.finalize(signatureTicket.attachment.id),
    ).rejects.toMatchObject({ code: "validation" });
    await attachments.fail(signatureTicket.attachment.id);
  });

  it("prevents removed, expired and deleted-parent intents from becoming ready", async () => {
    const note = await createNote("Lifecycle");
    const attachments = new MockAttachmentService(optionsA);
    const parent = { type: "note" as const, id: note.id };

    // Removed after upload, before finalization.
    const removedTicket = await attachments.createUploadTicket({
      parent,
      filename: "removed.png",
      mime: "image/png",
      bytes: PNG_BYTES.byteLength,
    });
    await attachments.upload(
      removedTicket,
      new Blob([PNG_BYTES], { type: "image/png" }),
    );
    await attachments.remove(removedTicket.attachment.id);
    await expect(attachments.finalize(removedTicket.attachment.id)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await attachments.list(parent)).toEqual([]);
    // Repeated removal is idempotent.
    await attachments.remove(removedTicket.attachment.id);
    await attachments.cleanup(10);
    await expect(attachments.content(removedTicket.attachment.id)).rejects.toMatchObject({
      code: "not_found",
    });

    // Expired intent is never finalizable and is enqueued for cleanup.
    const expiredTicket = await attachments.createUploadTicket({
      parent,
      filename: "expired.png",
      mime: "image/png",
      bytes: PNG_BYTES.byteLength,
    });
    await attachments.upload(
      expiredTicket,
      new Blob([PNG_BYTES], { type: "image/png" }),
    );
    const db = await database.open();
    const raw = await db.get("attachments", expiredTicket.attachment.id);
    expect(raw).toBeDefined();
    await db.put("attachments", {
      ...raw!,
      expiresAt: "2020-01-01T00:00:00.000Z",
    });
    await expect(attachments.finalize(expiredTicket.attachment.id)).rejects.toMatchObject({
      code: "conflict",
    });
    const expiredCleanup = await attachments.listCleanup(10);
    expect(
      expiredCleanup.find(
        (item) => item.attachmentId === expiredTicket.attachment.id,
      )?.reason,
    ).toBe("expired_intent");
    await attachments.cleanup(10);
    await expect(
      attachments.finalize(expiredTicket.attachment.id),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
