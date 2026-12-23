import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockNotesRepository } from "@/adapters/mock/indexeddb/mock-notes-repository";
import type { RichDoc } from "@/domain/content";

const database = new DemoDatabase(`symposium-fe08-notes-${crypto.randomUUID()}`);
const optionsA = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;

function docWithMath(text: string, latex: string): RichDoc {
  return {
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text },
            {
              type: "inlineMath",
              attrs: { latex: "E = mc^2" },
            },
          ],
        },
        {
          type: "blockMath",
          attrs: { latex },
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

describe("FE-08 mock Notes repository", () => {
  it("persists rich content, exact LaTeX, tags and associations across reopen", async () => {
    const notes = new MockNotesRepository(optionsA);
    const created = await notes.create(
      {
        title: "Fourier study notes",
        content: docWithMath("Derivative check", "\\frac{d}{dx}x^2 = 2x"),
        tags: [" Analysis ", "analysis", "Math"],
        entities: [
          { type: "observation", id: demoIds.observations.fourier },
          {
            type: "connection",
            id: demoIds.relationships.waveFourier,
          },
        ],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(created.version).toBe(1);
    expect(created.tags).toEqual(["Analysis", "Math"]);
    expect(created.entities).toHaveLength(2);
    expect(created.content).toEqual(
      docWithMath("Derivative check", "\\frac{d}{dx}x^2 = 2x"),
    );

    await database.close();
    await database.open();
    const reopened = new MockNotesRepository(optionsA);
    const loaded = await reopened.get(created.id);
    expect(loaded.title).toBe("Fourier study notes");
    expect(loaded.content).toEqual(created.content);
    const math = loaded.content.doc.content?.[1]?.attrs?.latex;
    expect(math).toBe("\\frac{d}{dx}x^2 = 2x");
  });

  it("supports derived plain-text search, tags, associations and archive/restore", async () => {
    const notes = new MockNotesRepository(optionsA);
    const created = await notes.create(
      {
        title: "Wave primer",
        content: docWithMath("Unique searchable phrase zeta", "e^{i\\pi}+1=0"),
        tags: ["waves"],
        entities: [
          { type: "observation", id: demoIds.observations.wavePhenomena },
        ],
      },
      { idempotencyKey: crypto.randomUUID() },
    );

    const byText = await notes.list({ q: "zeta" });
    expect(byText.items.map((item) => item.id)).toEqual([created.id]);
    expect(byText.items[0]?.plainTextPreview).toContain("Unique searchable");

    const byTag = await notes.list({ tag: "WAVES" });
    expect(byTag.items.map((item) => item.id)).toEqual([created.id]);

    const byEntity = await notes.list({
      entityType: "observation",
      entityId: demoIds.observations.wavePhenomena,
    });
    expect(byEntity.items.map((item) => item.id)).toEqual([created.id]);

    const archived = await notes.archive(created.id, {
      expectedVersion: created.version,
    });
    expect(archived.status).toBe("archived");
    expect(archived.version).toBe(created.version + 1);
    expect((await notes.list()).items.some((item) => item.id === created.id)).toBe(
      false,
    );
    expect(
      (await notes.list({ status: "archived" })).items.some(
        (item) => item.id === created.id,
      ),
    ).toBe(true);

    // Archiving again at the current version is idempotent.
    const archivedAgain = await notes.archive(created.id, {
      expectedVersion: archived.version,
    });
    expect(archivedAgain.version).toBe(archived.version);

    const restored = await notes.update(created.id, {
      expectedVersion: archived.version,
      status: "active",
    });
    expect(restored.status).toBe("active");
    expect(restored.version).toBe(archived.version + 1);
  });

  it("enforces stale-version conflicts, idempotent creates and valid associations", async () => {
    const notes = new MockNotesRepository(optionsA);
    const key = crypto.randomUUID();
    const input = {
      title: "Idempotent note",
      content: docWithMath("Body", "a^2+b^2=c^2"),
      entities: [{ type: "observation" as const, id: demoIds.observations.light }],
    };
    const first = await notes.create(input, { idempotencyKey: key });
    const second = await notes.create(input, { idempotencyKey: key });
    expect(second.id).toBe(first.id);
    await expect(
      notes.create(
        { ...input, title: "Different request" },
        { idempotencyKey: key },
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    await expect(
      notes.update(first.id, {
        expectedVersion: first.version + 5,
        title: "Stale overwrite",
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    await expect(
      notes.create(
        {
          title: "Dangling association",
          content: docWithMath("Body", "x"),
          entities: [
            { type: "observation", id: "99999999-9999-4999-8999-999999999999" },
          ],
        },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    const notesB = new MockNotesRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    await expect(
      notesB.create(
        {
          title: "Foreign workspace entity",
          content: docWithMath("Body", "x"),
          entities: [
            {
              type: "observation",
              id: demoIds.observations.light,
            },
          ],
        },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      notes.create(
        {
          title: "Connection association",
          content: docWithMath("Connected", "x"),
          entities: [
            { type: "connection", id: demoIds.relationships.lightMusic },
          ],
        },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).resolves.toMatchObject({ title: "Connection association" });

    const updated = await notes.update(first.id, {
      expectedVersion: first.version,
      title: "Updated note",
      content: docWithMath("New body", "\\sum_{n=1}^\\infty 1/n^2"),
      entities: [
        { type: "connection", id: demoIds.relationships.lightMusic },
      ],
    });
    expect(updated.version).toBe(2);
    expect(updated.title).toBe("Updated note");
    expect(updated.entities).toEqual([
      { type: "connection", id: demoIds.relationships.lightMusic },
    ]);
  });

  it("isolates workspaces across list, get, update and archive", async () => {
    const notesA = new MockNotesRepository(optionsA);
    const notesB = new MockNotesRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    const created = await notesA.create(
      {
        title: "Private workspace A note",
        content: docWithMath("Workspace A only", "x=1"),
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    const listedB = await notesB.list({ status: "all" });
    expect(listedB.items.some((item) => item.id === created.id)).toBe(false);
    expect(listedB.total).toBe(0);
    await expect(notesB.get(created.id)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      notesB.update(created.id, {
        expectedVersion: created.version,
        title: "Cross-workspace overwrite",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      notesB.archive(created.id, { expectedVersion: created.version }),
    ).rejects.toMatchObject({ code: "not_found" });

    // Same-workspace membership is the contract scope for notes.
    const sameWorkspaceOtherUser = new MockNotesRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userB,
    });
    await expect(sameWorkspaceOtherUser.get(created.id)).resolves.toMatchObject({
      id: created.id,
    });
  });
});
