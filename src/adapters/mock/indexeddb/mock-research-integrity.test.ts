import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SymposiumError } from "@/domain/contracts";
import { parseRichDoc } from "@/domain/content";
import { STAGE2_CANARY } from "@/adapters/mock/fixtures/demo-seed";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockAttachmentRepository } from "@/adapters/mock/indexeddb/mock-attachment-repository";
import { MockLearningRepository } from "@/adapters/mock/indexeddb/mock-learning-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import { MockSourceRepository } from "@/adapters/mock/indexeddb/mock-source-repository";
import type { ResearchEntryRecord } from "@/adapters/mock/indexeddb/schema";

const dbName = `symposium-r1-${crypto.randomUUID()}`;
const database = new DemoDatabase(dbName);
const options = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;
const lightRef = {
  type: "observation" as const,
  id: demoIds.observations.light,
};
const musicRef = {
  type: "observation" as const,
  id: demoIds.observations.music,
};

const RAW_CANARY = "RAW_PRIVATE_CONTENT_CANARY_DO_NOT_LEAK";

beforeAll(async () => {
  const db = await database.open();
  await initializeDemoData(db);
});

afterAll(async () => {
  await database.delete();
});

describe("FE-04-R1 unsupported research isolation", () => {
  it("keeps valid entries visible while isolating unsupported documents without leaking raw content", async () => {
    const research = new MockResearchRepository(options);
    const valid = await research.createEntry(
      {
        entityRef: lightRef,
        type: "investigation",
        content: parseRichDoc({
          schemaVersion: 1,
          doc: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Valid entry" }] }],
          },
        }),
        title: "Valid research",
      },
      { idempotencyKey: crypto.randomUUID() },
    );

    const unsupportedId = crypto.randomUUID();
    const now = "2026-12-17T12:00:00.000Z";
    const unsupportedRecord = {
      id: unsupportedId,
      workspaceId: options.workspaceId,
      createdBy: options.userId,
      entityType: "observation",
      entityId: lightRef.id,
      entityRef: lightRef,
      type: "hypothesis",
      content: {
        schemaVersion: 99,
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: RAW_CANARY }],
            },
          ],
        },
      },
      title: "Private unsupported title",
      version: 1,
      createdAt: now,
      updatedAt: "2026-12-17T12:01:00.000Z",
    } as unknown as ResearchEntryRecord;
    const db = await database.open();
    await db.put("researchEntries", unsupportedRecord);

    const result = await research.listEntriesWithStatus(lightRef);
    expect(result.entries.some((entry) => entry.id === valid.id)).toBe(true);
    expect(result.unavailable).toHaveLength(1);
    expect(result.unavailable[0]).toMatchObject({
      id: unsupportedId,
      entityRef: lightRef,
      type: "hypothesis",
      reason: "unsupported_document",
    });
    const safeJson = JSON.stringify(result.unavailable);
    expect(safeJson).not.toContain(RAW_CANARY);
    expect(safeJson).not.toContain("Private unsupported title");

    const listOnly = await research.listEntries(lightRef);
    expect(listOnly.some((entry) => entry.id === valid.id)).toBe(true);
    expect(listOnly.some((entry) => entry.id === unsupportedId)).toBe(false);

    await expect(
      research.updateEntry(unsupportedId, {
        expectedVersion: 1,
        content: parseRichDoc({
          schemaVersion: 1,
          doc: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Overwrite" }] }],
          },
        }),
      }),
    ).rejects.toMatchObject({ code: "unsupported" });
    await expect(
      research.deleteEntry(unsupportedId, { expectedVersion: 1 }),
    ).rejects.toMatchObject({ code: "unsupported" });

    const preserved = await db.get("researchEntries", unsupportedId);
    expect(preserved).toEqual(unsupportedRecord);

    const otherWorkspace = new MockResearchRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    await expect(otherWorkspace.listEntriesWithStatus(lightRef)).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("FE-04-R1 manual sources", () => {
  it("creates, updates and unlinks validated manual sources without touching generated revisions", async () => {
    const sources = new MockSourceRepository(options);
    const invalidUrl = await expect(
      sources.createManualSource(lightRef, {
        title: "Unsafe",
        url: "javascript:alert(1)",
        authors: [],
        publisher: null,
        publishedAt: null,
        retrievedAt: null,
        sourceType: "manual",
        snippet: null,
        citationKey: null,
      }),
    ).rejects.toMatchObject({ code: "validation" });
    void invalidUrl;

    const created = await sources.createManualSource(lightRef, {
      title: "Manual wave notes",
      url: "https://example.org/waves",
      authors: ["Test Author"],
      publisher: "Demo Press",
      publishedAt: "2026-01-02T00:00:00.000Z",
      retrievedAt: "2026-01-03T00:00:00.000Z",
      sourceType: "web",
      snippet: "A safe manual preview.",
      citationKey: "manual-waves",
    });
    expect(created).toMatchObject({
      title: "Manual wave notes",
      url: "https://example.org/waves",
      visibility: "pre_reveal",
      revisionId: null,
      manual: true,
    });
    expect(created.linkKey).toBeTruthy();

    const listed = await sources.listManualSources(lightRef);
    expect(listed.map((item) => item.id)).toContain(created.id);

    const updated = await sources.updateManualSource(created.linkKey, {
      title: "Manual wave notes revised",
      url: "https://example.org/waves-revised",
      authors: ["Test Author", "Second Author"],
      publisher: null,
      publishedAt: null,
      retrievedAt: null,
      sourceType: "manual",
      snippet: "Updated preview.",
      citationKey: "manual-revised",
    });
    expect(updated.title).toBe("Manual wave notes revised");
    expect(updated.url).toBe("https://example.org/waves-revised");

    const learning = new MockLearningRepository(options);
    const beforeReveal = await learning.getLearning(lightRef);
    const manualBefore = beforeReveal.sources.find(
      (source) => source.id === created.id,
    );
    expect(manualBefore?.visibility).toBe("pre_reveal");
    expect(JSON.stringify(beforeReveal.sources)).not.toContain(STAGE2_CANARY);

    const authored = beforeReveal.revisionId
      ? await learning.reveal(lightRef, beforeReveal.revisionId)
      : beforeReveal;
    expect(authored.sources.some((source) => source.id === created.id)).toBe(true);

    const db = await database.open();
    const links = await db.getAll("sourceLinks");
    const generatedLink = links.find(
      (link) =>
        link.workspaceId === options.workspaceId && link.revisionId !== null,
    );
    expect(generatedLink).toBeTruthy();
    if (generatedLink) {
      await expect(
        sources.unlinkManualSource(generatedLink.key),
      ).rejects.toMatchObject({ code: "forbidden" });
      const stillThere = await db.get("sourceLinks", generatedLink.key);
      expect(stillThere).toEqual(generatedLink);
    }

    await sources.unlinkManualSource(created.linkKey);
    const afterUnlink = await sources.listManualSources(lightRef);
    expect(afterUnlink.some((item) => item.id === created.id)).toBe(false);

    const otherWorkspace = new MockSourceRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    await expect(otherWorkspace.listManualSources(lightRef)).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("FE-04-R1 local attachments", () => {
  const pngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52,
  ]);

  it("validates, finalizes, reads and removes local attachment content with workspace isolation", async () => {
    const attachments = new MockAttachmentRepository(options);

    await expect(
      attachments.createUploadIntent({
        entityRef: musicRef,
        filename: "active.svg",
        mime: "image/svg+xml" as never,
        bytes: pngBytes.length,
      }),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      attachments.createUploadIntent({
        entityRef: musicRef,
        filename: "too-big.png",
        mime: "image/png",
        bytes: 6 * 1024 * 1024,
      }),
    ).rejects.toMatchObject({ code: "validation" });

    const intent = await attachments.createUploadIntent({
      entityRef: musicRef,
      filename: "dot.png",
      mime: "image/png",
      bytes: pngBytes.length,
    });
    expect(intent.state).toBe("pending");
    const listedPending = await attachments.listAttachments(musicRef);
    expect(listedPending.find((item) => item.id === intent.id)?.state).toBe("pending");

    const finalized = await attachments.finalizeUpload(
      intent.id,
      musicRef,
      new Blob([pngBytes], { type: "image/png" }),
    );
    expect(finalized.state).toBe("ready");
    const read = await attachments.readAttachment(intent.id, musicRef);
    expect(read.blob.type).toBe("image/png");
    expect(new Uint8Array(await read.blob.arrayBuffer())).toEqual(pngBytes);

    await expect(
      attachments.readAttachment(intent.id, lightRef),
    ).rejects.toMatchObject({ code: "not_found" });

    const otherWorkspace = new MockAttachmentRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    await expect(otherWorkspace.listAttachments(musicRef)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      otherWorkspace.readAttachment(intent.id, musicRef),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      otherWorkspace.removeAttachment(intent.id, musicRef),
    ).rejects.toMatchObject({ code: "not_found" });

    await attachments.removeAttachment(intent.id, musicRef);
    expect((await attachments.listAttachments(musicRef)).some((item) => item.id === intent.id)).toBe(false);
    await expect(
      attachments.readAttachment(intent.id, musicRef),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("rejects spoofed active content and marks failed uploads for removal", async () => {
    const attachments = new MockAttachmentRepository(options);
    const htmlBytes = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    const intent = await attachments.createUploadIntent({
      entityRef: musicRef,
      filename: "spoofed.png",
      mime: "image/png",
      bytes: htmlBytes.length,
    });
    await expect(
      attachments.finalizeUpload(
        intent.id,
        musicRef,
        new Blob([htmlBytes], { type: "image/png" }),
      ),
    ).rejects.toMatchObject({ code: "validation" });
    await attachments.failUpload(intent.id, musicRef);
    const listed = await attachments.listAttachments(musicRef);
    expect(listed.find((item) => item.id === intent.id)?.state).toBe("failed");
    await attachments.removeAttachment(intent.id, musicRef);
  });

  it("surfaces a typed not_found for missing attachments", async () => {
    const attachments = new MockAttachmentRepository(options);
    await expect(
      attachments.readAttachment(crypto.randomUUID(), musicRef),
    ).rejects.toBeInstanceOf(SymposiumError);
  });
});
