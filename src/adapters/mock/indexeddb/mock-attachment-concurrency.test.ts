import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockAttachmentRepository } from "@/adapters/mock/indexeddb/mock-attachment-repository";

const database = new DemoDatabase(
  `symposium-r2-attachments-${crypto.randomUUID()}`,
);
const options = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;
const musicRef = {
  type: "observation" as const,
  id: demoIds.observations.music,
};
const lightRef = {
  type: "observation" as const,
  id: demoIds.observations.light,
};

const pngBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52,
]);

function pngBlob(bytes: Uint8Array = pngBytes): Blob {
  return new Blob([bytes.slice().buffer as ArrayBuffer], {
    type: "image/png",
  });
}

function attachmentIntent(filename: string, bytes = pngBytes.length) {
  return {
    entityRef: musicRef,
    filename,
    mime: "image/png" as const,
    bytes,
  };
}

beforeAll(async () => {
  const db = await database.open();
  await initializeDemoData(db);
});

afterAll(async () => {
  await database.delete();
});

describe("FE-04-R2 attachment lifecycle concurrency", () => {
  it("fails finalization after removal before finalization begins", async () => {
    const attachments = new MockAttachmentRepository(options);
    const intent = await attachments.createUploadIntent(
      attachmentIntent("before-begin.png"),
    );
    await attachments.removeAttachment(intent.id, musicRef);

    await expect(
      attachments.finalizeUpload(intent.id, musicRef, pngBlob()),
    ).rejects.toMatchObject({ code: "not_found" });
    const db = await database.open();
    expect(await db.get("attachments", intent.id)).toBeUndefined();
  });

  it("does not resurrect an attachment removed while Blob.arrayBuffer is paused", async () => {
    const attachments = new MockAttachmentRepository(options);
    const intent = await attachments.createUploadIntent(
      attachmentIntent("barrier.png"),
    );
    const originalArrayBuffer = Blob.prototype.arrayBuffer;
    let markReached!: () => void;
    const reached = new Promise<void>((resolve) => {
      markReached = resolve;
    });
    let releaseBarrier!: () => void;
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });
    Blob.prototype.arrayBuffer = function patchedArrayBuffer(this: Blob) {
      markReached();
      return barrier.then(() => originalArrayBuffer.call(this));
    };
    try {
      const finalizePromise = attachments.finalizeUpload(
        intent.id,
        musicRef,
        pngBlob(),
      );
      await reached;
      const db = await database.open();
      const pending = await db.get("attachments", intent.id);
      expect(pending?.state).toBe("pending");
      expect(pending?.data).toBeUndefined();

      await attachments.removeAttachment(intent.id, musicRef);
      expect(await db.get("attachments", intent.id)).toBeUndefined();

      releaseBarrier();
      await expect(finalizePromise).rejects.toMatchObject({
        code: "not_found",
      });
      expect(await db.get("attachments", intent.id)).toBeUndefined();

      // A late failure notification from an interrupted client must not create
      // a replacement record either.
      await attachments.failUpload(intent.id, musicRef);
      expect(await db.get("attachments", intent.id)).toBeUndefined();
    } finally {
      Blob.prototype.arrayBuffer = originalArrayBuffer;
    }
  });

  it("removes finalized attachments permanently and refuses repeated removal", async () => {
    const attachments = new MockAttachmentRepository(options);
    const intent = await attachments.createUploadIntent(
      attachmentIntent("ready-remove.png"),
    );
    const finalized = await attachments.finalizeUpload(
      intent.id,
      musicRef,
      pngBlob(),
    );
    expect(finalized.state).toBe("ready");

    await attachments.removeAttachment(intent.id, musicRef);
    const db = await database.open();
    expect(await db.get("attachments", intent.id)).toBeUndefined();

    await expect(
      attachments.finalizeUpload(intent.id, musicRef, pngBlob()),
    ).rejects.toMatchObject({ code: "not_found" });
    await attachments.failUpload(intent.id, musicRef);
    expect(await db.get("attachments", intent.id)).toBeUndefined();
    await expect(
      attachments.removeAttachment(intent.id, musicRef),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("serializes two simultaneous finalization requests into one ready record", async () => {
    const attachments = new MockAttachmentRepository(options);
    const intent = await attachments.createUploadIntent(
      attachmentIntent("simultaneous.png"),
    );
    const [first, second] = await Promise.all([
      attachments.finalizeUpload(intent.id, musicRef, pngBlob()),
      attachments.finalizeUpload(intent.id, musicRef, pngBlob()),
    ]);
    expect(first).toMatchObject({ id: intent.id, state: "ready" });
    expect(second).toMatchObject({ id: intent.id, state: "ready" });

    const db = await database.open();
    const record = await db.get("attachments", intent.id);
    expect(record?.state).toBe("ready");
    expect(record?.data?.byteLength).toBe(pngBytes.length);
    expect(new Uint8Array(record?.data ?? new ArrayBuffer(0))).toEqual(pngBytes);
    await attachments.removeAttachment(intent.id, musicRef);
  });

  it("preserves documented repeated-finalization behaviour without rewriting", async () => {
    const attachments = new MockAttachmentRepository(options);
    const intent = await attachments.createUploadIntent(
      attachmentIntent("repeat.png"),
    );
    const first = await attachments.finalizeUpload(
      intent.id,
      musicRef,
      pngBlob(),
    );
    const db = await database.open();
    const before = await db.get("attachments", intent.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const repeated = await attachments.finalizeUpload(
      intent.id,
      musicRef,
      pngBlob(),
    );
    const after = await db.get("attachments", intent.id);
    expect(repeated).toEqual(first);
    expect(after?.updatedAt).toBe(before?.updatedAt);
    expect(after?.state).toBe("ready");
    expect(after?.data?.byteLength).toBe(pngBytes.length);
    await attachments.removeAttachment(intent.id, musicRef);
  });

  it("leaves pending storage consistent after failed finalization and cannot downgrade ready", async () => {
    const attachments = new MockAttachmentRepository(options);
    const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    const spoofed = await attachments.createUploadIntent(
      attachmentIntent("spoofed.png", html.length),
    );
    await expect(
      attachments.finalizeUpload(
        spoofed.id,
        musicRef,
        new Blob([html], { type: "image/png" }),
      ),
    ).rejects.toMatchObject({ code: "validation" });
    const db = await database.open();
    const pending = await db.get("attachments", spoofed.id);
    expect(pending?.state).toBe("pending");
    expect(pending?.data).toBeUndefined();
    await attachments.failUpload(spoofed.id, musicRef);
    expect((await db.get("attachments", spoofed.id))?.state).toBe("failed");
    await expect(
      attachments.finalizeUpload(spoofed.id, musicRef, pngBlob()),
    ).rejects.toMatchObject({ code: "validation" });
    await attachments.removeAttachment(spoofed.id, musicRef);

    const sizeMismatch = await attachments.createUploadIntent(
      attachmentIntent("size-mismatch.png", pngBytes.length + 10),
    );
    await expect(
      attachments.finalizeUpload(sizeMismatch.id, musicRef, pngBlob()),
    ).rejects.toMatchObject({ code: "validation" });
    expect((await db.get("attachments", sizeMismatch.id))?.state).toBe("pending");
    expect((await db.get("attachments", sizeMismatch.id))?.data).toBeUndefined();
    await attachments.failUpload(sizeMismatch.id, musicRef);
    await attachments.removeAttachment(sizeMismatch.id, musicRef);

    const ready = await attachments.createUploadIntent(
      attachmentIntent("do-not-downgrade.png"),
    );
    await attachments.finalizeUpload(ready.id, musicRef, pngBlob());
    await attachments.failUpload(ready.id, musicRef);
    expect((await db.get("attachments", ready.id))?.state).toBe("ready");
    await attachments.removeAttachment(ready.id, musicRef);
  });

  it("removes pending uploads and enforces workspace, actor and entity isolation", async () => {
    const attachments = new MockAttachmentRepository(options);
    const pendingIntent = await attachments.createUploadIntent(
      attachmentIntent("pending-remove.png"),
    );
    await attachments.removeAttachment(pendingIntent.id, musicRef);
    await expect(
      attachments.finalizeUpload(pendingIntent.id, musicRef, pngBlob()),
    ).rejects.toMatchObject({ code: "not_found" });

    const intent = await attachments.createUploadIntent(
      attachmentIntent("isolation.png"),
    );
    const db = await database.open();

    const otherWorkspace = new MockAttachmentRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    await expect(
      otherWorkspace.finalizeUpload(intent.id, musicRef, pngBlob()),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      otherWorkspace.removeAttachment(intent.id, musicRef),
    ).rejects.toMatchObject({ code: "not_found" });

    const otherActor = new MockAttachmentRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userB,
    });
    await expect(
      otherActor.finalizeUpload(intent.id, musicRef, pngBlob()),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      otherActor.removeAttachment(intent.id, musicRef),
    ).rejects.toMatchObject({ code: "not_found" });

    await expect(
      attachments.finalizeUpload(intent.id, lightRef, pngBlob()),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      attachments.removeAttachment(intent.id, lightRef),
    ).rejects.toMatchObject({ code: "not_found" });

    const unchanged = await db.get("attachments", intent.id);
    expect(unchanged?.state).toBe("pending");
    expect(unchanged?.data).toBeUndefined();

    await attachments.finalizeUpload(intent.id, musicRef, pngBlob());
    await expect(
      otherActor.removeAttachment(intent.id, musicRef),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(otherWorkspace.removeAttachment(intent.id, musicRef)).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await db.get("attachments", intent.id))?.state).toBe("ready");
    await attachments.removeAttachment(intent.id, musicRef);
    expect(await db.get("attachments", intent.id)).toBeUndefined();
  });
});
