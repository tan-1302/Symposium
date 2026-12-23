import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { MockChecklistRepository } from "@/adapters/mock/indexeddb/mock-checklist-repository";
import { MockCollectionRepository } from "@/adapters/mock/indexeddb/mock-collection-repository";
import { MockNotesRepository } from "@/adapters/mock/indexeddb/mock-notes-repository";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import {
  fetchConsistentListPage,
  ListConsistencyError,
  traverseConsistentList,
} from "@/application/services/list-consistency";
import { createWorkspaceService } from "@/application/services/workspace-service";
import { type EntityRef, type UUID } from "@/domain/contracts";
import type { ChecklistList } from "@/domain/checklist";
import type { RichDoc } from "@/domain/content";
import type { NoteList, NoteSummary } from "@/domain/notes";

const BASE_TIME = Date.parse("2026-12-20T09:00:00.000Z");
const PAGE_SIZE = 50;
const FOURIER_REF: EntityRef = {
  type: "observation",
  id: demoIds.observations.fourier,
};
const WAVE_REF: EntityRef = {
  type: "observation",
  id: demoIds.observations.wavePhenomena,
};

let database: DemoDatabase;

function stampMs(offsetMs: number): string {
  return new Date(BASE_TIME + offsetMs).toISOString();
}

function pad12(index: number): string {
  return String(index).padStart(12, "0");
}

function noteId(index: number): UUID {
  return `90000000-0000-4000-8000-${pad12(index)}`;
}

function checklistId(index: number): UUID {
  return `95000000-0000-4000-8000-${pad12(index)}`;
}

function doc(text: string): RichDoc {
  return {
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    },
  };
}

function optionsA(now?: () => string) {
  return {
    database,
    workspaceId: demoIds.workspaceA,
    userId: demoIds.userA,
    ...(now ? { now } : {}),
  };
}

function optionsB(now?: () => string) {
  return {
    database,
    workspaceId: demoIds.workspaceB,
    userId: demoIds.userB,
    ...(now ? { now } : {}),
  };
}

async function seedNotesForR2Reproduction(
  db: Awaited<ReturnType<DemoDatabase["open"]>>,
): Promise<void> {
  const tx = db.transaction(["notes", "noteEntities"], "readwrite");
  for (let index = 0; index <= 200; index += 1) {
    if (index === 125) continue;
    const id = noteId(index);
    const title = `Boundary note ${String(index).padStart(3, "0")}`;
    const text = `Boundary note body ${index}`;
    tx.objectStore("notes").put({
      id,
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      title,
      content: doc(text),
      plainText: text,
      tags: ["boundary-all"],
      status: "active",
      version: 1,
      createdAt: stampMs(index * 1000),
      updatedAt: stampMs(index * 1000),
    });
  }
  tx.objectStore("notes").put({
    id: noteId(125),
    workspaceId: demoIds.workspaceA,
    createdBy: demoIds.userA,
    title: "Boundary note 125",
    content: doc("Boundary note body 125"),
    plainText: "Boundary note body 125",
    tags: ["boundary-all"],
    status: "archived",
    version: 1,
    createdAt: stampMs(125 * 1000),
    updatedAt: stampMs(125 * 1000),
  });
  await tx.done;
}

async function seedChecklistsForR2Reproduction(
  db: Awaited<ReturnType<DemoDatabase["open"]>>,
): Promise<void> {
  const tx = db.transaction(["checklists", "checklistItems"], "readwrite");
  for (let index = 0; index <= 200; index += 1) {
    if (index === 125) continue;
    tx.objectStore("checklists").put({
      id: checklistId(index),
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      title: `Boundary checklist ${String(index).padStart(3, "0")}`,
      description: `Boundary checklist description ${index}`,
      status: "active",
      version: 1,
      createdAt: stampMs(index * 1000),
      updatedAt: stampMs(index * 1000),
    });
  }
  tx.objectStore("checklists").put({
    id: checklistId(125),
    workspaceId: demoIds.workspaceA,
    createdBy: demoIds.userA,
    title: "Boundary checklist 125",
    description: "Boundary checklist description 125",
    status: "archived",
    version: 1,
    createdAt: stampMs(125 * 1000),
    updatedAt: stampMs(125 * 1000),
  });
  await tx.done;
}

async function seedNotesForFilters(
  db: Awaited<ReturnType<DemoDatabase["open"]>>,
): Promise<void> {
  const tx = db.transaction(["notes"], "readwrite");
  for (let index = 0; index < 101; index += 1) {
    const id = noteId(index);
    const text = `Filter note body ${index}`;
    tx.objectStore("notes").put({
      id,
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      title: `Filter note ${String(index).padStart(3, "0")}`,
      content: doc(text),
      plainText: text,
      tags: index === 0 ? ["batch-all", "other-only"] : ["batch-all"],
      status: "active",
      version: 1,
      createdAt: stampMs(index * 1000),
      updatedAt: stampMs(index * 1000),
    });
  }
  await tx.done;
}

async function seedChecklistWithItem(
  db: Awaited<ReturnType<DemoDatabase["open"]>>,
  entities: readonly EntityRef[],
): Promise<{ checklistId: UUID; itemId: UUID }> {
  const checklistUuid = checklistId(10);
  const itemUuid = "96000000-0000-4000-8000-000000000010";
  const tx = db.transaction(
    ["checklists", "checklistItems", "checklistItemEntities", "meta"],
    "readwrite",
  );
  const now = stampMs(10_000);
  tx.objectStore("checklists").put({
    id: checklistUuid,
    workspaceId: demoIds.workspaceA,
    createdBy: demoIds.userA,
    title: "Backlink checklist",
    description: "Backlink checklist description",
    status: "active",
    version: 1,
    createdAt: now,
    updatedAt: now,
  });
  tx.objectStore("checklistItems").put({
    id: itemUuid,
    workspaceId: demoIds.workspaceA,
    checklistId: checklistUuid,
    createdBy: demoIds.userA,
    title: "Backlink task",
    description: "Backlink task description",
    status: "todo",
    priority: "normal",
    dueAt: null,
    sortOrder: 1,
    completedAt: null,
    archivedAt: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });
  for (const ref of entities) {
    tx.objectStore("checklistItemEntities").put({
      key: `${itemUuid}:${ref.type}:${ref.id}`,
      workspaceId: demoIds.workspaceA,
      itemId: itemUuid,
      entityType: ref.type,
      entityId: ref.id,
    });
  }
  const existingRevision = await tx.objectStore("meta").get(
    `dataset-revision:${demoIds.workspaceA}:checklists`,
  );
  const current =
    existingRevision &&
    typeof existingRevision === "object" &&
    "value" in existingRevision
      ? (existingRevision.value as { revision?: number }).revision ?? 0
      : 0;
  tx.objectStore("meta").put({
    key: `dataset-revision:${demoIds.workspaceA}:checklists`,
    value: {
      kind: "dataset-revision",
      workspaceId: demoIds.workspaceA,
      dataset: "checklists",
      revision: current + 1,
      updatedAt: now,
    },
  });
  await tx.done;
  return { checklistId: checklistUuid, itemId: itemUuid };
}

function fallbackServiceFor(port: unknown) {
  return createWorkspaceService({
    session: {
      userId: demoIds.userA,
      workspaceId: demoIds.workspaceA,
      role: "owner" as const,
      displayName: "Avery",
      workspaceName: "Workspace A",
    },
    notes: {} as never,
    checklists: port as never,
    collections: {} as never,
    activity: {} as never,
    attachments: {} as never,
  });
}

function fallbackPortFrom(repository: MockChecklistRepository) {
  return {
    list: (
      query?: Parameters<MockChecklistRepository["list"]>[0],
      signal?: AbortSignal,
    ) => repository.list(query, signal),
    get: (id: UUID, signal?: AbortSignal) => repository.get(id, signal),
  };
}

beforeEach(async () => {
  database = new DemoDatabase(
    `symposium-fe08-fe09-r3-authoritative-${crypto.randomUUID()}`,
  );
  await initializeDemoData(await database.open());
});

afterEach(async () => {
  await database.delete();
});

describe("R3 authoritative dataset revisions", () => {
  it("bumps revisions atomically for every mutation, does not bump on idempotent/stale failures, and isolates workspaces", async () => {
    const notes = new MockNotesRepository(optionsA());
    const checklists = new MockChecklistRepository(optionsA());
    const collections = new MockCollectionRepository(optionsA());
    const notesB = new MockNotesRepository(optionsB());

    expect((await notes.list({ status: "all" })).revision).toBe(0);
    const noteKey = crypto.randomUUID();
    const note = await notes.create(
      { title: "Revision note", content: doc("Revision note"), tags: [] },
      { idempotencyKey: noteKey },
    );
    expect((await notes.list({ status: "all" })).revision).toBe(1);
    await notes.create(
      { title: "Revision note", content: doc("Revision note"), tags: [] },
      { idempotencyKey: noteKey },
    );
    expect((await notes.list({ status: "all" })).revision).toBe(1);
    const updatedNote = await notes.update(note.id, {
      expectedVersion: note.version,
      title: "Revision note updated",
    });
    expect((await notes.list({ status: "all" })).revision).toBe(2);
    await notes.archive(note.id, { expectedVersion: updatedNote.version });
    expect((await notes.list({ status: "all" })).revision).toBe(3);
    await expect(
      notes.update(note.id, {
        expectedVersion: note.version,
        title: "Stale revision edit",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect((await notes.list({ status: "all" })).revision).toBe(3);

    expect((await notesB.list({ status: "all" })).revision).toBe(0);
    await notesB.create(
      { title: "Workspace B note", content: doc("Workspace B"), tags: [] },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect((await notesB.list({ status: "all" })).revision).toBe(1);
    expect((await notes.list({ status: "all" })).revision).toBe(3);

    expect((await checklists.list({ status: "all" })).revision).toBe(0);
    const checklist = await checklists.create(
      { title: "Revision checklist" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect((await checklists.list({ status: "all" })).revision).toBe(1);
    const itemAKey = crypto.randomUUID();
    const itemA = await checklists.createItem(
      checklist.id,
      { title: "Revision task A" },
      { idempotencyKey: itemAKey },
    );
    expect((await checklists.list({ status: "all" })).revision).toBe(2);
    await checklists.createItem(
      checklist.id,
      { title: "Revision task A" },
      { idempotencyKey: itemAKey },
    );
    expect((await checklists.list({ status: "all" })).revision).toBe(2);
    const itemB = await checklists.createItem(
      checklist.id,
      { title: "Revision task B" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect((await checklists.list({ status: "all" })).revision).toBe(3);
    const itemADone = await checklists.updateItem(itemA.id, {
      expectedVersion: itemA.version,
      status: "done",
    });
    expect((await checklists.list({ status: "all" })).revision).toBe(4);
    await expect(
      checklists.updateItem(itemA.id, {
        expectedVersion: itemA.version,
        title: "Stale task edit",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect((await checklists.list({ status: "all" })).revision).toBe(4);
    const reordered = await checklists.reorder(checklist.id, {
      expectedVersion: checklist.version,
      itemIds: [itemB.id, itemADone.id],
    });
    expect((await checklists.list({ status: "all" })).revision).toBe(5);
    const reorderedItemB = reordered.items.find(
      (item) => item.id === itemB.id,
    );
    expect(reorderedItemB).toBeDefined();
    await checklists.archiveItem(itemB.id, reorderedItemB!.version);
    expect((await checklists.list({ status: "all" })).revision).toBe(6);
    const renamed = await checklists.update(checklist.id, {
      expectedVersion: reordered.version,
      title: "Revision checklist updated",
    });
    expect((await checklists.list({ status: "all" })).revision).toBe(7);
    const archivedChecklist = await checklists.archive(
      checklist.id,
      renamed.version,
    );
    expect((await checklists.list({ status: "all" })).revision).toBe(8);
    await checklists.archive(checklist.id, archivedChecklist.version);
    expect((await checklists.list({ status: "all" })).revision).toBe(8);

    expect((await collections.list({ status: "all" })).revision).toBe(0);
    const collection = await collections.create(
      { name: "Revision collection" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect((await collections.list({ status: "all" })).revision).toBe(1);
    const withMembers = await collections.setMembers(collection.id, {
      expectedVersion: collection.version,
      members: [FOURIER_REF],
    });
    expect((await collections.list({ status: "all" })).revision).toBe(2);
    const renamedCollection = await collections.update(collection.id, {
      expectedVersion: withMembers.version,
      name: "Revision collection updated",
    });
    expect((await collections.list({ status: "all" })).revision).toBe(3);
    await collections.archive(collection.id, renamedCollection.version);
    expect((await collections.list({ status: "all" })).revision).toBe(4);
    await expect(
      collections.update(collection.id, {
        expectedVersion: collection.version,
        name: "Stale collection edit",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect((await collections.list({ status: "all" })).revision).toBe(4);
  });

  it("reproduces the 201-note R2-01 later-page archive/restore scenario and rejects the continuation authoritatively", async () => {
    await seedNotesForR2Reproduction(await database.open());
    const mutationTimes = [stampMs(75_500), stampMs(125_500)];
    let mutationIndex = 0;
    const repository = new MockNotesRepository(
      optionsA(() => mutationTimes[mutationIndex++] ?? stampMs(999_000)),
    );
    const fetchPage = (offset: number, limit: number) =>
      repository.list({ status: "active", limit, offset });

    const first = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 0,
      expectedRevision: null,
      expectedTotal: null,
      fetchPage,
    });
    expect(first.total).toBe(200);
    expect(first.consistencyRevision).toBe(0);
    const second = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 50,
      expectedRevision: first.consistencyRevision,
      expectedTotal: first.total,
      fetchPage,
    });
    const third = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 100,
      expectedRevision: first.consistencyRevision,
      expectedTotal: first.total,
      fetchPage,
    });
    const loadedIds = [
      ...first.items,
      ...second.items,
      ...third.items,
    ].map((item) => item.id);
    expect(loadedIds).toHaveLength(150);
    expect(loadedIds).toContain(noteId(75));
    expect(loadedIds).not.toContain(noteId(125));
    const preMutationHead = first.items.map((item) => ({
      id: item.id,
      updatedAt: item.updatedAt,
      version: item.version,
      status: item.status,
    }));
    const preMutationTotal = first.total;

    // Both mutation timestamps strictly increase but stay below the head
    // page timestamps (head minimum is index 151 = 151,000ms).
    await repository.archive(noteId(75), { expectedVersion: 1 });
    await repository.update(noteId(125), {
      expectedVersion: 1,
      status: "active",
    });
    expect(mutationTimes[0] > stampMs(75 * 1000)).toBe(true);
    expect(mutationTimes[1] > stampMs(125 * 1000)).toBe(true);
    expect(mutationTimes[1] > mutationTimes[0]).toBe(true);
    expect(Date.parse(mutationTimes[0]) < Date.parse(stampMs(151 * 1000))).toBe(
      true,
    );
    expect(Date.parse(mutationTimes[1]) < Date.parse(stampMs(151 * 1000))).toBe(
      true,
    );

    const postMutationHeadPage = await fetchPage(0, PAGE_SIZE);
    const postMutationHead = postMutationHeadPage.items.map((item) => ({
      id: item.id,
      updatedAt: item.updatedAt,
      version: item.version,
      status: item.status,
    }));
    // The old R2 heuristic (head fingerprint + total) would see no change and
    // accept the stale continuation.
    expect(postMutationHead).toEqual(preMutationHead);
    expect(postMutationHeadPage.total).toBe(preMutationTotal);
    expect(postMutationHeadPage.revision).toBe(2);

    await expect(
      fetchConsistentListPage({
        pageSize: PAGE_SIZE,
        offset: 150,
        expectedRevision: first.consistencyRevision,
        expectedTotal: first.total,
        fetchPage,
      }),
    ).rejects.toBeInstanceOf(ListConsistencyError);

    const staleRawPage = await fetchPage(150, PAGE_SIZE);
    const staleUnion = new Set([
      ...loadedIds,
      ...staleRawPage.items.map((item) => item.id),
    ]);
    expect(staleUnion.size).toBe(200);
    expect(staleUnion.has(noteId(75))).toBe(true);
    expect(staleUnion.has(noteId(125))).toBe(false);

    const converged = await traverseConsistentList<
      NoteSummary,
      NoteList,
      Map<string, NoteSummary>
    >({
      pageSize: PAGE_SIZE,
      maxAttempts: 2,
      fetchPage,
      createResult: () => new Map<string, NoteSummary>(),
      visitPage: (map, items) => {
        for (const item of items) map.set(item.id, item);
      },
    });
    expect(converged.revision).toBe(2);
    expect(converged.value.size).toBe(200);
    expect(converged.value.has(noteId(125))).toBe(true);
    expect(converged.value.has(noteId(75))).toBe(false);
    expect(
      converged.value.get(noteId(75)),
    ).toBeUndefined();
    const persistedActive = await repository.list({
      status: "active",
      limit: 100,
      offset: 100,
    });
    expect(persistedActive.total).toBe(200);
    expect(persistedActive.items).toHaveLength(100);
    const expectedActiveIds = new Set<string>();
    for (let offset = 0; offset < 200; offset += 100) {
      const page = await repository.list({
        status: "active",
        limit: 100,
        offset,
      });
      for (const item of page.items) expectedActiveIds.add(item.id);
    }
    expect([...converged.value.keys()].sort()).toEqual(
      [...expectedActiveIds].sort(),
    );
  });

  it("reproduces the 201-checklist R2-01 later-page archive/restore scenario and rejects the continuation authoritatively", async () => {
    await seedChecklistsForR2Reproduction(await database.open());
    const mutationTimes = [stampMs(75_500), stampMs(125_500)];
    let mutationIndex = 0;
    const repository = new MockChecklistRepository(
      optionsA(() => mutationTimes[mutationIndex++] ?? stampMs(999_000)),
    );
    const fetchPage = (offset: number, limit: number) =>
      repository.list({ status: "active", limit, offset });

    const first = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 0,
      expectedRevision: null,
      expectedTotal: null,
      fetchPage,
    });
    expect(first.total).toBe(200);
    expect(first.consistencyRevision).toBe(0);
    const second = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 50,
      expectedRevision: first.consistencyRevision,
      expectedTotal: first.total,
      fetchPage,
    });
    const third = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 100,
      expectedRevision: first.consistencyRevision,
      expectedTotal: first.total,
      fetchPage,
    });
    const loadedIds = [
      ...first.items,
      ...second.items,
      ...third.items,
    ].map((item) => item.id);
    expect(loadedIds).toContain(checklistId(75));
    expect(loadedIds).not.toContain(checklistId(125));
    const preMutationHead = first.items.map((item) => ({
      id: item.id,
      updatedAt: item.updatedAt,
      version: item.version,
      status: item.status,
    }));
    const preMutationTotal = first.total;

    await repository.archive(checklistId(75), 1);
    await repository.update(checklistId(125), {
      expectedVersion: 1,
      status: "active",
    });
    expect(Date.parse(mutationTimes[0]) < Date.parse(stampMs(151 * 1000))).toBe(
      true,
    );
    expect(Date.parse(mutationTimes[1]) < Date.parse(stampMs(151 * 1000))).toBe(
      true,
    );

    const postMutationHeadPage = await fetchPage(0, PAGE_SIZE);
    expect(
      postMutationHeadPage.items.map((item) => ({
        id: item.id,
        updatedAt: item.updatedAt,
        version: item.version,
        status: item.status,
      })),
    ).toEqual(preMutationHead);
    expect(postMutationHeadPage.total).toBe(preMutationTotal);
    expect(postMutationHeadPage.revision).toBe(2);

    await expect(
      fetchConsistentListPage({
        pageSize: PAGE_SIZE,
        offset: 150,
        expectedRevision: first.consistencyRevision,
        expectedTotal: first.total,
        fetchPage,
      }),
    ).rejects.toBeInstanceOf(ListConsistencyError);

    const staleRawPage = await fetchPage(150, PAGE_SIZE);
    const staleUnion = new Set([
      ...loadedIds,
      ...staleRawPage.items.map((item) => item.id),
    ]);
    expect(staleUnion.size).toBe(200);
    expect(staleUnion.has(checklistId(75))).toBe(true);
    expect(staleUnion.has(checklistId(125))).toBe(false);

    const converged = await traverseConsistentList<
      ChecklistList["items"][number],
      ChecklistList,
      Map<string, ChecklistList["items"][number]>
    >({
      pageSize: PAGE_SIZE,
      maxAttempts: 2,
      fetchPage,
      createResult: () => new Map(),
      visitPage: (map, items) => {
        for (const item of items) map.set(item.id, item);
      },
    });
    expect(converged.revision).toBe(2);
    expect(converged.value.size).toBe(200);
    expect(converged.value.has(checklistId(125))).toBe(true);
    expect(converged.value.has(checklistId(75))).toBe(false);
  });

  it("invalidates filtered continuations on any dataset mutation while workspace B mutations leave workspace A revisions intact", async () => {
    await seedNotesForFilters(await database.open());
    const repository = new MockNotesRepository(optionsA());
    const repositoryB = new MockNotesRepository(optionsB());
    const query = { status: "all" as const, tag: "batch-all" };
    const fetchPage = (offset: number, limit: number) =>
      repository.list({ ...query, limit, offset });
    const first = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 0,
      expectedRevision: null,
      expectedTotal: null,
      fetchPage,
    });
    expect(first.total).toBe(101);
    expect(first.consistencyRevision).toBe(0);

    // A workspace B mutation does not affect workspace A revisions or pages.
    await repositoryB.create(
      { title: "Workspace B filter note", content: doc("B"), tags: ["batch-all"] },
      { idempotencyKey: crypto.randomUUID() },
    );
    const secondWorkspaceA = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 50,
      expectedRevision: first.consistencyRevision,
      expectedTotal: first.total,
      fetchPage,
    });
    expect(secondWorkspaceA.items).toHaveLength(50);

    // A mutation outside the filtered subset still bumps the workspace notes
    // revision, so a continuation cannot bypass consistency.
    const freshFirst = await fetchPage(0, PAGE_SIZE);
    await repository.update(noteId(0), {
      expectedVersion: 1,
      tags: ["other-only"],
    });
    await expect(
      fetchConsistentListPage({
        pageSize: PAGE_SIZE,
        offset: 50,
        expectedRevision: freshFirst.revision ?? null,
        expectedTotal: freshFirst.total,
        fetchPage,
      }),
    ).rejects.toBeInstanceOf(ListConsistencyError);
  });

  it("keeps indexed backlink results internally consistent under deterministic association removal interleaving", async () => {
    const { itemId } = await seedChecklistWithItem(await database.open(), [
      FOURIER_REF,
    ]);
    const holder: { current: MockChecklistRepository | null } = { current: null };
    let removal: Promise<unknown> | null = null;
    let interleaved = false;
    const repository = new MockChecklistRepository({
      ...optionsA(),
      afterBacklinkIndexRead: () => {
        if (interleaved || !holder.current) return;
        interleaved = true;
        removal = holder.current.updateItem(itemId, {
          expectedVersion: 1,
          entities: [WAVE_REF],
        });
      },
    });
    holder.current = repository;
    const backlinks = await repository.listItemBacklinks(FOURIER_REF);
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0]?.item.id).toBe(itemId);
    expect(backlinks[0]?.item.entities).toEqual([FOURIER_REF]);
    await removal;
    expect(await repository.listItemBacklinks(FOURIER_REF)).toEqual([]);
    const waveBacklinks = await repository.listItemBacklinks(WAVE_REF);
    expect(waveBacklinks).toHaveLength(1);
    expect(waveBacklinks[0]?.item.entities).toEqual([WAVE_REF]);
  });

  it("keeps indexed backlink results internally consistent under deterministic association addition interleaving", async () => {
    const { itemId } = await seedChecklistWithItem(await database.open(), []);
    expect(
      await new MockChecklistRepository(optionsA()).listItemBacklinks(FOURIER_REF),
    ).toEqual([]);
    const holder: { current: MockChecklistRepository | null } = { current: null };
    let addition: Promise<unknown> | null = null;
    let interleaved = false;
    const repository = new MockChecklistRepository({
      ...optionsA(),
      afterBacklinkIndexRead: () => {
        if (interleaved || !holder.current) return;
        interleaved = true;
        addition = holder.current.updateItem(itemId, {
          expectedVersion: 1,
          entities: [FOURIER_REF],
        });
      },
    });
    holder.current = repository;
    const beforeCommit = await repository.listItemBacklinks(FOURIER_REF);
    expect(beforeCommit).toEqual([]);
    await addition;
    const afterCommit = await repository.listItemBacklinks(FOURIER_REF);
    expect(afterCommit).toHaveLength(1);
    expect(afterCommit[0]?.item.id).toBe(itemId);
    expect(afterCommit[0]?.item.entities).toEqual([FOURIER_REF]);
  });

  it("keeps indexed backlink lifecycle reads consistent when an item is archived during retrieval", async () => {
    const { itemId } = await seedChecklistWithItem(await database.open(), [
      FOURIER_REF,
    ]);
    const holder: { current: MockChecklistRepository | null } = { current: null };
    let archival: Promise<unknown> | null = null;
    let interleaved = false;
    const repository = new MockChecklistRepository({
      ...optionsA(),
      afterBacklinkIndexRead: () => {
        if (interleaved || !holder.current) return;
        interleaved = true;
        archival = holder.current.archiveItem(itemId, 1);
      },
    });
    holder.current = repository;
    const backlinks = await repository.listItemBacklinks(FOURIER_REF);
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0]?.item.archivedAt).toBeNull();
    expect(backlinks[0]?.item.entities).toEqual([FOURIER_REF]);
    await archival;
    expect(await repository.listItemBacklinks(FOURIER_REF)).toEqual([]);
  });

  it("keeps indexed/fallback equivalence, exact entity membership, and cross-workspace isolation", async () => {
    const { checklistId: checklistUuid, itemId } = await seedChecklistWithItem(
      await database.open(),
      [FOURIER_REF, WAVE_REF],
    );
    const repository = new MockChecklistRepository(optionsA());
    const fourier = await repository.listItemBacklinks(FOURIER_REF);
    const wave = await repository.listItemBacklinks(WAVE_REF);
    expect(fourier).toHaveLength(1);
    expect(wave).toHaveLength(1);
    expect(fourier[0]?.item.id).toBe(itemId);
    expect(fourier[0]?.item.entities).toEqual(wave[0]?.item.entities);
    expect(fourier[0]?.item.entities).toHaveLength(2);
    expect(fourier[0]?.item.entities).toContainEqual(FOURIER_REF);
    expect(fourier[0]?.item.entities).toContainEqual(WAVE_REF);
    expect(fourier[0]?.checklistId).toBe(checklistUuid);

    const fallbackFourier = await fallbackServiceFor(
      fallbackPortFrom(repository),
    ).listEntityChecklistBacklinks(FOURIER_REF);
    const fallbackWave = await fallbackServiceFor(
      fallbackPortFrom(repository),
    ).listEntityChecklistBacklinks(WAVE_REF);
    expect(fallbackFourier).toEqual(fourier);
    expect(fallbackWave).toEqual(wave);

    const repositoryB = new MockChecklistRepository(optionsB());
    expect(await repositoryB.listItemBacklinks(FOURIER_REF)).toEqual([]);
    expect(await repositoryB.listItemBacklinks(WAVE_REF)).toEqual([]);
    const fallbackB = await fallbackServiceFor(
      fallbackPortFrom(repositoryB),
    ).listEntityChecklistBacklinks(FOURIER_REF);
    expect(fallbackB).toEqual([]);
  });
});
