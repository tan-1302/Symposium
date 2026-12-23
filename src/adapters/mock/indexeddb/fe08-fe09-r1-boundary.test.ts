import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockChecklistRepository } from "@/adapters/mock/indexeddb/mock-checklist-repository";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockNotesRepository } from "@/adapters/mock/indexeddb/mock-notes-repository";
import { createWorkspaceService } from "@/application/services/workspace-service";
import { SymposiumError, type UUID } from "@/domain/contracts";
import type { RichDoc } from "@/domain/content";

const database = new DemoDatabase(
  `symposium-fe08-fe09-r1-boundary-${crypto.randomUUID()}`,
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

const NOTE_COUNT = 101;
const CHECKLIST_COUNT = 101;
const BOUNDARY_OBSERVATION_COUNT = 115;
const BASE_TIME = Date.parse("2026-12-20T09:00:00.000Z");

const oldestNoteId = "90000000-0000-4000-8000-000000000000";
const workspaceBNoteId = "90000000-0000-4000-8000-000000009999";
const oldestChecklistId = "95000000-0000-4000-8000-000000000000";
const boundaryItemId = "96000000-0000-4000-8000-000000000001";
const archivedItemId = "96000000-0000-4000-8000-000000000002";
const unrelatedItemId = "96000000-0000-4000-8000-000000000003";
const boundaryObservationTargetId =
  "93000000-0000-4000-8000-000000000000";
const workspaceBObservationId = "94000000-0000-4000-8000-000000000001";

function pad(index: number): string {
  return String(index).padStart(12, "0");
}

function stamp(offsetSeconds: number): string {
  return new Date(BASE_TIME + offsetSeconds * 1000).toISOString();
}

function noteId(index: number): UUID {
  return `90000000-0000-4000-8000-${pad(index)}`;
}

function checklistId(index: number): UUID {
  return `95000000-0000-4000-8000-${pad(index)}`;
}

function observationId(index: number): UUID {
  return `93000000-0000-4000-8000-${pad(index)}`;
}

function docWithParagraph(text: string): RichDoc {
  return {
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text }],
        },
      ],
    },
  };
}

async function seedBoundaryFixtures(db: Awaited<ReturnType<DemoDatabase["open"]>>): Promise<void> {
  const tx = db.transaction(
    [
      "notes",
      "noteEntities",
      "checklists",
      "checklistItems",
      "checklistItemEntities",
      "observations",
    ],
    "readwrite",
  );

  for (let index = 0; index < NOTE_COUNT; index += 1) {
    const id = noteId(index);
    const isOldest = index === 0;
    const title = `Boundary note ${String(index).padStart(3, "0")}`;
    const text = isOldest
      ? "Unique boundary phrase omega beyond first page"
      : `Boundary note body ${index}`;
    tx.objectStore("notes").put({
      id,
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      title,
      content: docWithParagraph(text),
      plainText: text,
      tags: isOldest ? ["beyond-boundary-tag"] : [`batch-${index % 3}`],
      status: "active",
      version: 1,
      createdAt: stamp(index + 1),
      updatedAt: stamp(index + 1),
    });
    tx.objectStore("noteEntities").put({
      key: `${id}:observation:${demoIds.observations.fourier}`,
      workspaceId: demoIds.workspaceA,
      noteId: id,
      entityType: "observation",
      entityId: demoIds.observations.fourier,
    });
  }
  tx.objectStore("notes").put({
    id: workspaceBNoteId,
    workspaceId: demoIds.workspaceB,
    createdBy: demoIds.userB,
    title: "Workspace B private boundary note",
    content: docWithParagraph("Unique boundary phrase omega in another workspace"),
    plainText: "Unique boundary phrase omega in another workspace",
    tags: ["workspace-b-only"],
    status: "active",
    version: 1,
    createdAt: stamp(NOTE_COUNT + 5),
    updatedAt: stamp(NOTE_COUNT + 5),
  });

  for (let index = 0; index < CHECKLIST_COUNT; index += 1) {
    const id = checklistId(index);
    tx.objectStore("checklists").put({
      id,
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      title: `Boundary checklist ${String(index).padStart(3, "0")}`,
      description: `Boundary checklist description ${index}`,
      status: "active",
      version: 1,
      createdAt: stamp(index + 1),
      updatedAt: stamp(index + 1),
    });
  }
  const itemStamp = stamp(CHECKLIST_COUNT + 10);
  tx.objectStore("checklistItems").put({
    id: boundaryItemId,
    workspaceId: demoIds.workspaceA,
    checklistId: oldestChecklistId,
    createdBy: demoIds.userA,
    title: "Boundary linked task",
    description: "Linked task beyond the original backlink boundary",
    status: "todo",
    priority: "normal",
    dueAt: null,
    sortOrder: 1,
    completedAt: null,
    archivedAt: null,
    version: 1,
    createdAt: itemStamp,
    updatedAt: itemStamp,
  });
  tx.objectStore("checklistItemEntities").put({
    key: `${boundaryItemId}:observation:${demoIds.observations.fourier}`,
    workspaceId: demoIds.workspaceA,
    itemId: boundaryItemId,
    entityType: "observation",
    entityId: demoIds.observations.fourier,
  });
  tx.objectStore("checklistItems").put({
    id: archivedItemId,
    workspaceId: demoIds.workspaceA,
    checklistId: checklistId(1),
    createdBy: demoIds.userA,
    title: "Archived linked task",
    description: "Archived task must stay hidden from backlinks",
    status: "todo",
    priority: "normal",
    dueAt: null,
    sortOrder: 1,
    completedAt: null,
    archivedAt: itemStamp,
    version: 2,
    createdAt: itemStamp,
    updatedAt: itemStamp,
  });
  tx.objectStore("checklistItemEntities").put({
    key: `${archivedItemId}:observation:${demoIds.observations.fourier}`,
    workspaceId: demoIds.workspaceA,
    itemId: archivedItemId,
    entityType: "observation",
    entityId: demoIds.observations.fourier,
  });
  tx.objectStore("checklistItems").put({
    id: unrelatedItemId,
    workspaceId: demoIds.workspaceA,
    checklistId: checklistId(CHECKLIST_COUNT - 1),
    createdBy: demoIds.userA,
    title: "Unrelated wave task",
    description: "Linked to a different entity",
    status: "in_progress",
    priority: "high",
    dueAt: null,
    sortOrder: 1,
    completedAt: null,
    archivedAt: null,
    version: 1,
    createdAt: itemStamp,
    updatedAt: itemStamp,
  });
  tx.objectStore("checklistItemEntities").put({
    key: `${unrelatedItemId}:observation:${demoIds.observations.wavePhenomena}`,
    workspaceId: demoIds.workspaceA,
    itemId: unrelatedItemId,
    entityType: "observation",
    entityId: demoIds.observations.wavePhenomena,
  });

  for (let index = 0; index < BOUNDARY_OBSERVATION_COUNT; index += 1) {
    const id = observationId(index);
    const isTarget = index === 0;
    const created = isTarget
      ? "2026-12-10T00:00:00.000Z"
      : stamp(1000 + index);
    tx.objectStore("observations").put({
      id,
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      kind: "observation",
      origin: "manual",
      title: `Boundary observation ${String(index).padStart(3, "0")}`,
      safeSummary: `Boundary safe summary ${index}`,
      dimension: "boundary",
      tags: ["boundary"],
      status: "ready",
      activeRevisionId: null,
      version: 1,
      createdAt: created,
      updatedAt: created,
    });
  }
  tx.objectStore("observations").put({
    id: workspaceBObservationId,
    workspaceId: demoIds.workspaceB,
    createdBy: demoIds.userB,
    kind: "observation",
    origin: "manual",
    title: "Boundary observation 000",
    safeSummary: "Workspace B counterpart with the same title",
    dimension: "boundary",
    tags: ["boundary"],
    status: "ready",
    activeRevisionId: null,
    version: 1,
    createdAt: stamp(2000),
    updatedAt: stamp(2000),
  });

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

beforeAll(async () => {
  const db = await database.open();
  await initializeDemoData(db);
  await seedBoundaryFixtures(db);
});

afterAll(async () => {
  await database.delete();
});

describe("FE-08/FE-09 R1 bounded retrieval boundaries", () => {
  it("paginates 101 notes across bounded pages with search, tags, backlinks and isolation", async () => {
    const notes = new MockNotesRepository(optionsA);
    const first = await notes.list({ limit: 50 });
    expect(first.items).toHaveLength(50);
    expect(first.total).toBe(NOTE_COUNT);
    const second = await notes.list({ limit: 50, offset: 50 });
    expect(second.items).toHaveLength(50);
    expect(second.total).toBe(NOTE_COUNT);
    const third = await notes.list({ limit: 50, offset: 100 });
    expect(third.items).toHaveLength(1);
    expect(third.items[0]?.id).toBe(oldestNoteId);
    expect(third.total).toBe(NOTE_COUNT);

    const allIds = [
      ...first.items,
      ...second.items,
      ...third.items,
    ].map((item) => item.id);
    expect(new Set(allIds).size).toBe(NOTE_COUNT);

    const search = await notes.list({
      q: "Unique boundary phrase omega",
      status: "all",
    });
    expect(search.items.map((item) => item.id)).toEqual([oldestNoteId]);

    const tagged = await notes.list({
      tag: "beyond-boundary-tag",
      status: "all",
    });
    expect(tagged.items.map((item) => item.id)).toEqual([oldestNoteId]);

    const backlinkPage = await notes.list({
      entityType: "observation",
      entityId: demoIds.observations.fourier,
      status: "all",
      limit: 50,
      offset: 100,
    });
    expect(backlinkPage.total).toBe(NOTE_COUNT);
    expect(backlinkPage.items.map((item) => item.id)).toEqual([oldestNoteId]);

    const notesB = new MockNotesRepository(optionsB);
    const listedB = await notesB.list({ status: "all" });
    expect(listedB.total).toBe(1);
    expect(listedB.items.some((item) => item.id === oldestNoteId)).toBe(false);
    expect(
      (await notesB.list({ q: "Unique boundary phrase omega" })).items.some(
        (item) => item.id === oldestNoteId,
      ),
    ).toBe(false);
    const isolatedBacklink = await notesB.list({
      entityType: "observation",
      entityId: demoIds.observations.fourier,
      status: "all",
    });
    expect(isolatedBacklink.total).toBe(0);

    await database.close();
    await database.open();
    const reopened = new MockNotesRepository(optionsA);
    const reopenedThird = await reopened.list({
      limit: 50,
      offset: 100,
    });
    expect(reopenedThird.items.map((item) => item.id)).toEqual([
      oldestNoteId,
    ]);
  });

  it("paginates 101 checklists and resolves indexed backlinks beyond the old prefix", async () => {
    const checklists = new MockChecklistRepository(optionsA);
    const first = await checklists.list({ status: "all", limit: 50 });
    expect(first.items).toHaveLength(50);
    expect(first.total).toBe(CHECKLIST_COUNT);
    const second = await checklists.list({
      status: "all",
      limit: 50,
      offset: 50,
    });
    expect(second.items).toHaveLength(50);
    const third = await checklists.list({
      status: "all",
      limit: 50,
      offset: 100,
    });
    expect(third.items).toHaveLength(1);
    expect(third.items[0]?.id).toBe(oldestChecklistId);
    expect(third.total).toBe(CHECKLIST_COUNT);
    const allIds = [
      ...first.items,
      ...second.items,
      ...third.items,
    ].map((item) => item.id);
    expect(new Set(allIds).size).toBe(CHECKLIST_COUNT);

    const fourierRef = {
      type: "observation" as const,
      id: demoIds.observations.fourier,
    };
    const backlinks = await checklists.listItemBacklinks(fourierRef);
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0]).toMatchObject({
      checklistId: oldestChecklistId,
      checklistTitle: "Boundary checklist 000",
      checklistStatus: "active",
      item: { id: boundaryItemId, title: "Boundary linked task" },
    });
    expect(backlinks[0]?.item.entities).toEqual([fourierRef]);

    const unrelated = await checklists.listItemBacklinks({
      type: "observation",
      id: demoIds.observations.wavePhenomena,
    });
    expect(unrelated.map((entry) => entry.item.id)).toEqual([unrelatedItemId]);

    await expect(
      new MockChecklistRepository(optionsB).listItemBacklinks(fourierRef),
    ).resolves.toEqual([]);

    await database.close();
    await database.open();
    const reopened = new MockChecklistRepository(optionsA);
    expect((await reopened.listItemBacklinks(fourierRef)).map(
      (entry) => entry.item.id,
    )).toEqual([boundaryItemId]);
  });

  it("pages the workspace-service backlink fallback across all checklists and propagates errors", async () => {
    const repository = new MockChecklistRepository(optionsA);
    const session = {
      userId: demoIds.userA,
      workspaceId: demoIds.workspaceA,
      role: "owner" as const,
      displayName: "Avery",
      workspaceName: "Workspace A",
    };
    const fallbackChecklistPort = {
      list: (query?: Parameters<MockChecklistRepository["list"]>[0], signal?: AbortSignal) =>
        repository.list(query, signal),
      get: (id: UUID, signal?: AbortSignal) => repository.get(id, signal),
    };
    const service = createWorkspaceService({
      session,
      notes: {} as never,
      checklists: fallbackChecklistPort as never,
      collections: {} as never,
      activity: {} as never,
      attachments: {} as never,
    });
    const fourierRef = {
      type: "observation" as const,
      id: demoIds.observations.fourier,
    };
    const backlinks = await service.listEntityChecklistBacklinks(fourierRef);
    expect(backlinks.map((entry) => entry.item.id)).toEqual([boundaryItemId]);

    const failingService = createWorkspaceService({
      session,
      notes: {} as never,
      checklists: {
        list: async () => {
          throw new SymposiumError("transient", "Simulated backlink failure");
        },
        get: async () => {
          throw new SymposiumError("transient", "Simulated backlink failure");
        },
      } as never,
      collections: {} as never,
      activity: {} as never,
      attachments: {} as never,
    });
    await expect(
      failingService.listEntityChecklistBacklinks(fourierRef),
    ).rejects.toMatchObject({ code: "transient" });
  });

  it("discovers 115 eligible entities beyond the first graph page via bounded paging and search", async () => {
    const graph = new MockGraphRepository(optionsA);
    const firstPage = await graph.getGraph({ viewKey: "canvas", limit: 100 });
    expect(firstPage.counts.nodes).toBeGreaterThanOrEqual(
      BOUNDARY_OBSERVATION_COUNT,
    );
    expect(firstPage.nodes).toHaveLength(100);
    expect(
      firstPage.nodes.some((node) => node.id === boundaryObservationTargetId),
    ).toBe(false);
    expect(firstPage.nextCursor).toEqual(expect.any(String));

    const loadedIds = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await graph.getGraph({
        viewKey: "canvas",
        limit: 100,
        cursor,
      });
      for (const node of page.nodes) loadedIds.add(node.id);
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor !== null && pages < 10);
    expect(loadedIds.size).toBe(firstPage.counts.nodes);
    expect(loadedIds.has(boundaryObservationTargetId)).toBe(true);

    const search = await graph.search({ text: "Boundary observation 000" });
    expect(search.some((result) => result.id === boundaryObservationTargetId)).toBe(
      true,
    );
    expect(search.some((result) => result.id === workspaceBObservationId)).toBe(
      false,
    );

    const graphB = new MockGraphRepository(optionsB);
    const searchB = await graphB.search({ text: "Boundary observation 000" });
    expect(searchB.some((result) => result.id === workspaceBObservationId)).toBe(
      true,
    );
    expect(
      searchB.some((result) => result.id === boundaryObservationTargetId),
    ).toBe(false);
    const bPage = await graphB.getGraph({ viewKey: "canvas", limit: 100 });
    expect(
      bPage.nodes.some((node) => node.id === boundaryObservationTargetId),
    ).toBe(false);
  });
});
