import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockChecklistRepository } from "@/adapters/mock/indexeddb/mock-checklist-repository";

const database = new DemoDatabase(
  `symposium-fe09-checklist-${crypto.randomUUID()}`,
);
const optionsA = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;

beforeAll(async () => {
  await initializeDemoData(await database.open());
});

afterAll(async () => {
  await database.delete();
});

describe("FE-09 mock Checklist repository", () => {
  it("creates checklists and items, derives progress and persists across reopen", async () => {
    const repo = new MockChecklistRepository(optionsA);
    const checklist = await repo.create(
      { title: "Fourier revision plan", description: "Weekly research tasks" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(checklist).toMatchObject({
      status: "active",
      version: 1,
      itemCount: 0,
      doneCount: 0,
    });

    const first = await repo.createItem(
      checklist.id,
      {
        title: "Re-read convolution notes",
        description: "Focus on theorem proofs",
        priority: "high",
        dueAt: "2026-12-31T18:30:00.000Z",
        entities: [
          { type: "observation", id: demoIds.observations.fourier },
        ],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(first).toMatchObject({
      status: "todo",
      priority: "high",
      sortOrder: 1,
      completedAt: null,
      archivedAt: null,
      version: 1,
    });
    expect(first.entities).toEqual([
      { type: "observation", id: demoIds.observations.fourier },
    ]);

    const second = await repo.createItem(
      checklist.id,
      { title: "Write practice problems" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(second.sortOrder).toBe(2);

    const done = await repo.updateItem(first.id, {
      expectedVersion: first.version,
      status: "done",
    });
    expect(done.completedAt).not.toBeNull();
    expect(done.version).toBe(2);

    const summary = (await repo.list()).items.find(
      (item) => item.id === checklist.id,
    );
    expect(summary).toMatchObject({ itemCount: 2, doneCount: 1 });

    await database.close();
    await database.open();
    const reopened = new MockChecklistRepository(optionsA);
    const loaded = await reopened.get(checklist.id);
    expect(loaded.items.map((item) => item.title)).toEqual([
      "Re-read convolution notes",
      "Write practice problems",
    ]);
    expect(loaded.items[0]?.completedAt).toBe(done.completedAt);
  });

  it("recomputes progress after complete, reopen, delete and reorder", async () => {
    const repo = new MockChecklistRepository(optionsA);
    const checklist = await repo.create(
      { title: "Progress behaviour" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const a = await repo.createItem(
      checklist.id,
      { title: "A" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const b = await repo.createItem(
      checklist.id,
      { title: "B" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const c = await repo.createItem(
      checklist.id,
      { title: "C" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect((await repo.list()).items.find((x) => x.id === checklist.id)).toMatchObject(
      { itemCount: 3, doneCount: 0 },
    );

    const aDone = await repo.updateItem(a.id, {
      expectedVersion: a.version,
      status: "done",
    });
    const bDone = await repo.updateItem(b.id, {
      expectedVersion: b.version,
      status: "done",
    });
    expect(bDone.status).toBe("done");
    expect((await repo.list()).items.find((x) => x.id === checklist.id)).toMatchObject(
      { itemCount: 3, doneCount: 2 },
    );

    // Reopen clears completedAt; a no-op update does not bump the version.
    const reopenedA = await repo.updateItem(a.id, {
      expectedVersion: aDone.version,
      status: "todo",
    });
    expect(reopenedA.completedAt).toBeNull();
    const noOp = await repo.updateItem(a.id, {
      expectedVersion: reopenedA.version,
      status: "todo",
    });
    expect(noOp.version).toBe(reopenedA.version);

    // Order is persisted and reorder bumps checklist and item versions.
    const reordered = await repo.reorder(checklist.id, {
      expectedVersion: checklist.version,
      itemIds: [c.id, b.id, a.id],
    });
    expect(reordered.version).toBe(checklist.version + 1);
    expect(reordered.items.map((item) => item.id)).toEqual([c.id, b.id, a.id]);
    expect(reordered.items.map((item) => item.sortOrder)).toEqual([1, 2, 3]);
    expect(
      reordered.items.find((item) => item.id === c.id)?.version,
    ).toBe(c.version + 1);

    await expect(
      repo.reorder(checklist.id, {
        expectedVersion: checklist.version,
        itemIds: [c.id, b.id, a.id],
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    const removed = await repo.archiveItem(c.id, c.version + 1);
    expect(removed.archivedAt).not.toBeNull();
    const afterDelete = await repo.get(checklist.id);
    expect(afterDelete.items.map((item) => item.id)).toEqual([b.id, a.id]);
    expect((await repo.list()).items.find((x) => x.id === checklist.id)).toMatchObject(
      { itemCount: 2, doneCount: 1 },
    );

    await expect(
      repo.reorder(checklist.id, {
        expectedVersion: reordered.version,
        itemIds: [b.id, a.id, c.id],
      }),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("handles repeated creates, stale versions and lifecycle restrictions", async () => {
    const repo = new MockChecklistRepository(optionsA);
    const key = crypto.randomUUID();
    const checklist = await repo.create(
      { title: "Idempotent checklist" },
      { idempotencyKey: key },
    );
    const again = await repo.create(
      { title: "Idempotent checklist" },
      { idempotencyKey: key },
    );
    expect(again.id).toBe(checklist.id);
    await expect(
      repo.create(
        { title: "Different title" },
        { idempotencyKey: key },
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    const itemKey = crypto.randomUUID();
    const item = await repo.createItem(
      checklist.id,
      { title: "Repeated item" },
      { idempotencyKey: itemKey },
    );
    const itemAgain = await repo.createItem(
      checklist.id,
      { title: "Repeated item" },
      { idempotencyKey: itemKey },
    );
    expect(itemAgain.id).toBe(item.id);
    const detail = await repo.get(checklist.id);
    expect(detail.items).toHaveLength(1);

    await expect(
      repo.updateItem(item.id, {
        expectedVersion: item.version + 3,
        title: "Stale edit",
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    const archived = await repo.archive(checklist.id, checklist.version);
    expect(archived).toMatchObject({ status: "archived", version: 2 });
    const archivedAgain = await repo.archive(checklist.id, archived.version);
    expect(archivedAgain.version).toBe(archived.version);

    await expect(
      repo.createItem(
        checklist.id,
        { title: "Blocked item" },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      repo.updateItem(item.id, {
        expectedVersion: item.version,
        status: "done",
      }),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      repo.reorder(checklist.id, {
        expectedVersion: archived.version,
        itemIds: [item.id],
      }),
    ).rejects.toMatchObject({ code: "validation" });

    const restored = await repo.update(checklist.id, {
      expectedVersion: archived.version,
      status: "active",
    });
    expect(restored.status).toBe("active");
    const canAdd = await repo.createItem(
      checklist.id,
      { title: "After restore" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(canAdd.sortOrder).toBeGreaterThan(1);
  });

  it("isolates workspaces and rejects foreign entity associations", async () => {
    const repoA = new MockChecklistRepository(optionsA);
    const repoB = new MockChecklistRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    const checklist = await repoA.create(
      { title: "Workspace A tasks" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const item = await repoA.createItem(
      checklist.id,
      { title: "A item" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect((await repoB.list({ status: "all" })).items).toHaveLength(0);
    await expect(repoB.get(checklist.id)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      repoB.createItem(
        checklist.id,
        { title: "Cross-workspace item" },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      repoB.updateItem(item.id, {
        expectedVersion: item.version,
        title: "Cross-workspace edit",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      repoB.archiveItem(item.id, item.version),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      repoB.reorder(checklist.id, {
        expectedVersion: checklist.version,
        itemIds: [item.id],
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      repoB.archive(checklist.id, checklist.version),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      repoB.createItem(
        (await repoB.create(
          { title: "Workspace B" },
          { idempotencyKey: crypto.randomUUID() },
        )).id,
        {
          title: "Foreign association",
          entities: [
            { type: "observation", id: demoIds.observations.light },
          ],
        },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
