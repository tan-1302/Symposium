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
import { SymposiumError, type EntityRef, type UUID } from "@/domain/contracts";
import type { CollectionList } from "@/domain/collections";
import type {
  ChecklistList,
} from "@/domain/checklist";
import type { RichDoc } from "@/domain/content";
import type { NoteList, NoteSummary } from "@/domain/notes";

const BASE_TIME = Date.parse("2026-12-20T09:00:00.000Z");
const ACTIVE_COUNT = 101;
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
let clockTick = 0;

function clock(): string {
  clockTick += 1;
  return new Date(BASE_TIME + (5000 + clockTick) * 1000).toISOString();
}

function stamp(offsetSeconds: number): string {
  return new Date(BASE_TIME + offsetSeconds * 1000).toISOString();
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

function collectionId(index: number): UUID {
  return `97000000-0000-4000-8000-${pad12(index)}`;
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

function noteOptions() {
  return {
    database,
    workspaceId: demoIds.workspaceA,
    userId: demoIds.userA,
    now: clock,
  };
}

function checklistOptions() {
  return {
    database,
    workspaceId: demoIds.workspaceA,
    userId: demoIds.userA,
    now: clock,
  };
}

function collectionOptions() {
  return {
    database,
    workspaceId: demoIds.workspaceA,
    userId: demoIds.userA,
    now: clock,
  };
}

const ARCHIVED_NOTE_ID = noteId(200);
const ARCHIVED_CHECKLIST_ID = checklistId(200);
const ARCHIVED_COLLECTION_ID = collectionId(200);
const BOUNDARY_ITEM_ID = "96000000-0000-4000-8000-000000000001";
const HEAD_ITEM_ID = "96000000-0000-4000-8000-000000000090";

async function seedNotes(
  db: Awaited<ReturnType<DemoDatabase["open"]>>,
  options: { linkToFourier?: boolean } = {},
): Promise<void> {
  const tx = db.transaction(["notes", "noteEntities"], "readwrite");
  for (let index = 0; index < ACTIVE_COUNT; index += 1) {
    const id = noteId(index);
    const title = `Boundary note ${String(index).padStart(3, "0")}`;
    const text =
      index === 0
        ? "Boundary alpha unique phrase beyond first page"
        : `Boundary note body ${index}`;
    tx.objectStore("notes").put({
      id,
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      title,
      content: doc(text),
      plainText: text,
      tags:
        index === 0
          ? ["batch-all", "batch-0", "boundary-tag"]
          : ["batch-all", `batch-${index % 3}`],
      status: "active",
      version: 1,
      createdAt: stamp(index + 1),
      updatedAt: stamp(index + 1),
    });
    if (options.linkToFourier) {
      tx.objectStore("noteEntities").put({
        key: `${id}:observation:${demoIds.observations.fourier}`,
        workspaceId: demoIds.workspaceA,
        noteId: id,
        entityType: "observation",
        entityId: demoIds.observations.fourier,
      });
    }
  }
  tx.objectStore("notes").put({
    id: ARCHIVED_NOTE_ID,
    workspaceId: demoIds.workspaceA,
    createdBy: demoIds.userA,
    title: "Archived boundary note",
    content: doc("Archived boundary body"),
    plainText: "Archived boundary body",
    tags: ["archived-tag"],
    status: "archived",
    version: 1,
    createdAt: stamp(-20),
    updatedAt: stamp(-20),
  });
  await tx.done;
}

async function seedChecklists(
  db: Awaited<ReturnType<DemoDatabase["open"]>>,
  options: {
    count?: number;
    itemInOldest?: boolean;
    itemInHead?: boolean;
    oldestItemEntities?: readonly EntityRef[];
    oldestItemArchived?: boolean;
  } = {},
): Promise<void> {
  const count = options.count ?? ACTIVE_COUNT;
  const tx = db.transaction(
    ["checklists", "checklistItems", "checklistItemEntities"],
    "readwrite",
  );
  for (let index = 0; index < count; index += 1) {
    tx.objectStore("checklists").put({
      id: checklistId(index),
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
  tx.objectStore("checklists").put({
    id: ARCHIVED_CHECKLIST_ID,
    workspaceId: demoIds.workspaceA,
    createdBy: demoIds.userA,
    title: "Archived boundary checklist",
    description: "Archived checklist",
    status: "archived",
    version: 1,
    createdAt: stamp(-20),
    updatedAt: stamp(-20),
  });
  const itemStamp = stamp(count + 100);
  if (options.itemInOldest) {
    tx.objectStore("checklistItems").put({
      id: BOUNDARY_ITEM_ID,
      workspaceId: demoIds.workspaceA,
      checklistId: checklistId(0),
      createdBy: demoIds.userA,
      title: "Boundary linked task",
      description: "Boundary linked task description",
      status: "todo",
      priority: "normal",
      dueAt: null,
      sortOrder: 1,
      completedAt: null,
      archivedAt: options.oldestItemArchived ? itemStamp : null,
      version: options.oldestItemArchived ? 2 : 1,
      createdAt: itemStamp,
      updatedAt: itemStamp,
    });
    for (const ref of options.oldestItemEntities ?? []) {
      tx.objectStore("checklistItemEntities").put({
        key: `${BOUNDARY_ITEM_ID}:${ref.type}:${ref.id}`,
        workspaceId: demoIds.workspaceA,
        itemId: BOUNDARY_ITEM_ID,
        entityType: ref.type,
        entityId: ref.id,
      });
    }
  }
  if (options.itemInHead) {
    tx.objectStore("checklistItems").put({
      id: HEAD_ITEM_ID,
      workspaceId: demoIds.workspaceA,
      checklistId: checklistId(count - 1),
      createdBy: demoIds.userA,
      title: "Head checklist task",
      description: "Head item",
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
  }
  await tx.done;
}

async function seedCollections(
  db: Awaited<ReturnType<DemoDatabase["open"]>>,
): Promise<void> {
  const tx = db.transaction(["collections"], "readwrite");
  for (let index = 0; index < ACTIVE_COUNT; index += 1) {
    tx.objectStore("collections").put({
      id: collectionId(index),
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      name: `Boundary collection ${String(index).padStart(3, "0")}`,
      description: `Boundary collection description ${index}`,
      status: "active",
      version: 1,
      createdAt: stamp(index + 1),
      updatedAt: stamp(index + 1),
    });
  }
  tx.objectStore("collections").put({
    id: ARCHIVED_COLLECTION_ID,
    workspaceId: demoIds.workspaceA,
    createdBy: demoIds.userA,
    name: "Archived boundary collection",
    description: "Archived collection",
    status: "archived",
    version: 1,
    createdAt: stamp(-20),
    updatedAt: stamp(-20),
  });
  await tx.done;
}

async function collectStatic<TItem extends { id: string }, TPage extends { items: readonly TItem[]; total: number }>(
  fetchPage: (offset: number, limit: number) => Promise<TPage>,
): Promise<string[]> {
  const traversal = await traverseConsistentList<TItem, TPage, Map<string, TItem>>({
    pageSize: PAGE_SIZE,
    maxAttempts: 1,
    fetchPage: (offset, limit) => fetchPage(offset, limit),
    createResult: () => new Map<string, TItem>(),
    visitPage: (map, items) => {
      for (const item of items) map.set(item.id, item);
    },
  });
  return [...traversal.value.keys()];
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
  clockTick = 0;
  database = new DemoDatabase(
    `symposium-fe08-fe09-r2-consistency-${crypto.randomUUID()}`,
  );
  const db = await database.open();
  await initializeDemoData(db);
});

afterEach(async () => {
  await database.delete();
});

describe("R2 snapshot-validated list pagination", () => {
  const noteScenarios: readonly {
    name: string;
    query: { status: "active" | "all"; q?: string; tag?: string };
    mutate: (repository: MockNotesRepository) => Promise<unknown>;
  }[] = [
    {
      name: "archive a loaded note",
      query: { status: "active" },
      mutate: (repository) =>
        repository.archive(noteId(90), { expectedVersion: 1 }),
    },
    {
      name: "archive an unloaded note",
      query: { status: "active" },
      mutate: (repository) =>
        repository.archive(noteId(10), { expectedVersion: 1 }),
    },
    {
      name: "restore an archived note",
      query: { status: "active" },
      mutate: (repository) =>
        repository.update(ARCHIVED_NOTE_ID, {
          expectedVersion: 1,
          status: "active",
        }),
    },
    {
      name: "create a note",
      query: { status: "active" },
      mutate: (repository) =>
        repository.create(
          {
            title: "Created during traversal",
            content: doc("Created during traversal"),
            tags: ["new-tag"],
          },
          { idempotencyKey: crypto.randomUUID() },
        ),
    },
    {
      name: "edit an unseen note (ordering change)",
      query: { status: "active" },
      mutate: (repository) =>
        repository.update(noteId(10), {
          expectedVersion: 1,
          title: "Edited unseen note",
        }),
    },
    {
      name: "change tags on an unseen note",
      query: { status: "active" },
      mutate: (repository) =>
        repository.update(noteId(10), {
          expectedVersion: 1,
          tags: ["changed-tag"],
        }),
    },
    {
      name: "change membership of a tag-filtered list",
      query: { status: "active", tag: "batch-all" },
      mutate: (repository) =>
        repository.update(noteId(10), {
          expectedVersion: 1,
          tags: ["changed-tag"],
        }),
    },
    {
      name: "change membership of a search-filtered list",
      query: { status: "active", q: "Boundary" },
      mutate: (repository) =>
        repository.update(noteId(10), {
          expectedVersion: 1,
          title: "Renamed during traversal",
        }),
    },
    {
      name: "change ordering in the all-status view",
      query: { status: "all" },
      mutate: (repository) =>
        repository.update(ARCHIVED_NOTE_ID, {
          expectedVersion: 1,
          title: "Edited archived note",
        }),
    },
  ];

  for (const scenario of noteScenarios) {
    it(`rejects a note continuation after: ${scenario.name}`, async () => {
      await seedNotes(await database.open());
      const repository = new MockNotesRepository(noteOptions());
      const fetchPage = (offset: number, limit: number) =>
        repository.list({ ...scenario.query, limit, offset });
      const first = await fetchConsistentListPage({
        pageSize: PAGE_SIZE,
        offset: 0,
        expectedRevision: null, expectedTotal: null,
        fetchPage,
      });
      expect(first.items).toHaveLength(PAGE_SIZE);
      expect(first.total).toBe(
        scenario.query.status === "all" ? ACTIVE_COUNT + 1 : ACTIVE_COUNT,
      );

      await scenario.mutate(repository);

      await expect(
        fetchConsistentListPage({
          pageSize: PAGE_SIZE,
          offset: PAGE_SIZE,
          expectedRevision: first.consistencyRevision, expectedTotal: first.total,
          fetchPage,
        }),
      ).rejects.toBeInstanceOf(ListConsistencyError);
    });
  }

  it("restarts once and returns the complete note set after a mutation between pages", async () => {
    await seedNotes(await database.open());
    const repository = new MockNotesRepository(noteOptions());
    const wideFetch = async (offset: number, limit: number) =>
      repository.list({ status: "active", limit, offset });
    let mutated = false;
    const result = await traverseConsistentList<
      NoteSummary,
      NoteList,
      Map<string, NoteSummary>
    >({
      pageSize: PAGE_SIZE,
      maxAttempts: 2,
      fetchPage: async (offset, limit) => {
        const page = await wideFetch(offset, limit);
        if (!mutated && offset === 0) {
          mutated = true;
          await repository.archive(noteId(90), { expectedVersion: 1 });
        }
        return page;
      },
      createResult: () => new Map<string, NoteSummary>(),
      visitPage: (map, items) => {
        for (const item of items) map.set(item.id, item);
      },
    });
    const expected = await collectStatic(wideFetch);
    expect([...result.value.keys()].sort()).toEqual([...expected].sort());
    expect(result.value.size).toBe(ACTIVE_COUNT - 1);
    expect(result.value.has(noteId(50))).toBe(true);
    expect(result.value.has(noteId(0))).toBe(true);
    expect(result.value.has(noteId(90))).toBe(false);
  });

  it("detects a mutation that lands while a note page request is outstanding", async () => {
    await seedNotes(await database.open());
    const repository = new MockNotesRepository(noteOptions());
    const first = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 0,
      expectedRevision: null, expectedTotal: null,
      fetchPage: (offset, limit) =>
        repository.list({ status: "active", limit, offset }),
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let gated = false;
    const pending = fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: PAGE_SIZE,
      expectedRevision: first.consistencyRevision, expectedTotal: first.total,
      fetchPage: async (offset, limit) => {
        if (!gated) {
          gated = true;
          await gate;
        }
        return repository.list({ status: "active", limit, offset });
      },
    });
    await Promise.resolve();
    await repository.archive(noteId(90), { expectedVersion: 1 });
    release();
    await expect(pending).rejects.toBeInstanceOf(ListConsistencyError);
  });

  const checklistScenarios: readonly {
    name: string;
    query: { status: "active" | "all" };
    mutate: (repository: MockChecklistRepository) => Promise<unknown>;
  }[] = [
    {
      name: "archive a loaded checklist",
      query: { status: "active" },
      mutate: (repository) => repository.archive(checklistId(90), 1),
    },
    {
      name: "archive an unloaded checklist",
      query: { status: "active" },
      mutate: (repository) => repository.archive(checklistId(10), 1),
    },
    {
      name: "restore an archived checklist",
      query: { status: "active" },
      mutate: (repository) =>
        repository.update(ARCHIVED_CHECKLIST_ID, {
          expectedVersion: 1,
          status: "active",
        }),
    },
    {
      name: "create a checklist",
      query: { status: "active" },
      mutate: (repository) =>
        repository.create(
          { title: "Created during traversal", description: "" },
          { idempotencyKey: crypto.randomUUID() },
        ),
    },
    {
      name: "edit an unseen checklist",
      query: { status: "active" },
      mutate: (repository) =>
        repository.update(checklistId(10), {
          expectedVersion: 1,
          title: "Edited unseen checklist",
        }),
    },
    {
      name: "archive a checklist in the all-status view",
      query: { status: "all" },
      mutate: (repository) => repository.archive(checklistId(90), 1),
    },
    {
      name: "change item counts on a head checklist",
      query: { status: "active" },
      mutate: (repository) =>
        repository.updateItem(HEAD_ITEM_ID, {
          expectedVersion: 1,
          status: "done",
        }),
    },
  ];

  for (const scenario of checklistScenarios) {
    it(`rejects a checklist continuation after: ${scenario.name}`, async () => {
      await seedChecklists(await database.open(), { itemInHead: true });
      const repository = new MockChecklistRepository(checklistOptions());
      const fetchPage = (offset: number, limit: number) =>
        repository.list({ ...scenario.query, limit, offset });
      const first = await fetchConsistentListPage({
        pageSize: PAGE_SIZE,
        offset: 0,
        expectedRevision: null, expectedTotal: null,
        fetchPage,
      });
      expect(first.items).toHaveLength(PAGE_SIZE);
      expect(first.total).toBe(
        scenario.query.status === "all" ? ACTIVE_COUNT + 1 : ACTIVE_COUNT,
      );

      await scenario.mutate(repository);

      await expect(
        fetchConsistentListPage({
          pageSize: PAGE_SIZE,
          offset: PAGE_SIZE,
          expectedRevision: first.consistencyRevision, expectedTotal: first.total,
          fetchPage,
        }),
      ).rejects.toBeInstanceOf(ListConsistencyError);
    });
  }

  it("restarts once and returns the complete checklist set after an archive mutation", async () => {
    await seedChecklists(await database.open());
    const repository = new MockChecklistRepository(checklistOptions());
    const wideFetch = async (offset: number, limit: number) =>
      repository.list({ status: "active", limit, offset });
    let mutated = false;
    const result = await traverseConsistentList<
      ChecklistList["items"][number],
      ChecklistList,
      Map<string, ChecklistList["items"][number]>
    >({
      pageSize: PAGE_SIZE,
      maxAttempts: 2,
      fetchPage: async (offset, limit) => {
        const page = await wideFetch(offset, limit);
        if (!mutated && offset === 0) {
          mutated = true;
          await repository.archive(checklistId(90), 1);
        }
        return page;
      },
      createResult: () => new Map(),
      visitPage: (map, items) => {
        for (const item of items) map.set(item.id, item);
      },
    });
    const expected = await collectStatic(wideFetch);
    expect([...result.value.keys()].sort()).toEqual([...expected].sort());
    expect(result.value.size).toBe(ACTIVE_COUNT - 1);
    expect(result.value.has(checklistId(50))).toBe(true);
    expect(result.value.has(checklistId(90))).toBe(false);
  });

  it("detects collection mutations and converges to the persisted collection set", async () => {
    await seedCollections(await database.open());
    const repository = new MockCollectionRepository(collectionOptions());
    const wideFetch = async (offset: number, limit: number) =>
      repository.list({ status: "active", limit, offset });
    const first = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 0,
      expectedRevision: null, expectedTotal: null,
      fetchPage: wideFetch,
    });
    await repository.archive(collectionId(90), 1);
    await expect(
      fetchConsistentListPage({
        pageSize: PAGE_SIZE,
        offset: PAGE_SIZE,
        expectedRevision: first.consistencyRevision, expectedTotal: first.total,
        fetchPage: wideFetch,
      }),
    ).rejects.toBeInstanceOf(ListConsistencyError);
    const result = await traverseConsistentList<
      CollectionList["items"][number],
      CollectionList,
      Map<string, CollectionList["items"][number]>
    >({
      pageSize: PAGE_SIZE,
      maxAttempts: 2,
      fetchPage: wideFetch,
      createResult: () => new Map(),
      visitPage: (map, items) => {
        for (const item of items) map.set(item.id, item);
      },
    });
    expect(result.value.size).toBe(ACTIVE_COUNT - 1);
    expect(result.value.has(collectionId(50))).toBe(true);
    expect(result.value.has(collectionId(90))).toBe(false);
  });

  it("bounds retries and surfaces conflict for continuous note mutations", async () => {
    await seedNotes(await database.open());
    const repository = new MockNotesRepository(noteOptions());
    let version = 1;
    let calls = 0;
    const result = traverseConsistentList<
      NoteSummary,
      NoteList,
      Map<string, NoteSummary>
    >({
      pageSize: PAGE_SIZE,
      maxAttempts: 2,
      fetchPage: async (offset, limit) => {
        calls += 1;
        await repository.update(noteId(10), {
          expectedVersion: version,
          title: `Continuous edit ${calls}`,
        });
        version += 1;
        return repository.list({ status: "active", limit, offset });
      },
      createResult: () => new Map(),
      visitPage: (map, items) => {
        for (const item of items) map.set(item.id, item);
      },
    });
    await expect(result).rejects.toBeInstanceOf(ListConsistencyError);
    expect(calls).toBeLessThanOrEqual(8);
  });

  it("validates tag catalog traversal under mutation and never returns a partial catalog", async () => {
    await seedNotes(await database.open());
    const repository = new MockNotesRepository(noteOptions());
    let mutated = false;
    const traversal = await traverseConsistentList<NoteSummary, NoteList, Set<string>>({
      pageSize: 100,
      maxAttempts: 2,
      fetchPage: async (offset, limit) => {
        const page = await repository.list({ status: "all", limit, offset });
        if (!mutated && offset === 0) {
          mutated = true;
          await repository.create(
            {
              title: "Boundary new tagged note",
              content: doc("new tag note"),
              tags: ["new-tag"],
            },
            { idempotencyKey: crypto.randomUUID() },
          );
        }
        return page;
      },
      createResult: () => new Set<string>(),
      visitPage: (tags, items) => {
        for (const note of items) {
          for (const tag of note.tags) tags.add(tag);
        }
      },
    });
    expect(traversal.value.has("new-tag")).toBe(true);
    expect(traversal.value.has("boundary-tag")).toBe(true);
    expect(traversal.value.has("batch-all")).toBe(true);
  });

  it("validates entity-filtered note backlinks under mutation", async () => {
    await seedNotes(await database.open(), { linkToFourier: true });
    const repository = new MockNotesRepository(noteOptions());
    const query = {
      entityType: FOURIER_REF.type,
      entityId: FOURIER_REF.id,
      status: "all" as const,
    };
    const wideFetch = async (offset: number, limit: number) =>
      repository.list({ ...query, limit, offset });
    const first = await fetchConsistentListPage({
      pageSize: PAGE_SIZE,
      offset: 0,
      expectedRevision: null, expectedTotal: null,
      fetchPage: wideFetch,
    });
    expect(first.total).toBe(ACTIVE_COUNT);
    await repository.archive(noteId(90), { expectedVersion: 1 });
    await expect(
      fetchConsistentListPage({
        pageSize: PAGE_SIZE,
        offset: PAGE_SIZE,
        expectedRevision: first.consistencyRevision, expectedTotal: first.total,
        fetchPage: wideFetch,
      }),
    ).rejects.toBeInstanceOf(ListConsistencyError);
    const result = await traverseConsistentList<
      NoteSummary,
      NoteList,
      Map<string, NoteSummary>
    >({
      pageSize: PAGE_SIZE,
      maxAttempts: 2,
      fetchPage: wideFetch,
      createResult: () => new Map(),
      visitPage: (map, items) => {
        for (const item of items) map.set(item.id, item);
      },
    });
    expect(result.value.size).toBe(ACTIVE_COUNT);
    expect(result.value.get(noteId(90))?.status).toBe("archived");
  });
});

describe("R2 consistent checklist backlink fallback", () => {
  it("matches indexed backlinks on 101 checklists and converges after an unseen checklist update", async () => {
    await seedChecklists(await database.open(), {
      itemInOldest: true,
      oldestItemEntities: [FOURIER_REF],
    });
    const repository = new MockChecklistRepository(checklistOptions());
    const indexedStatic = await repository.listItemBacklinks(FOURIER_REF);
    expect(indexedStatic).toHaveLength(1);
    const fallbackStatic = await fallbackServiceFor(
      fallbackPortFrom(repository),
    ).listEntityChecklistBacklinks(FOURIER_REF);
    expect(fallbackStatic).toEqual(indexedStatic);

    let mutated = false;
    const mutatingPort = {
      list: async (
        query?: Parameters<MockChecklistRepository["list"]>[0],
        signal?: AbortSignal,
      ) => {
        const page = await repository.list(query, signal);
        if (!mutated && (query?.offset ?? 0) === 0) {
          mutated = true;
          await repository.update(checklistId(0), {
            expectedVersion: 1,
            title: "Updated unseen checklist",
          });
        }
        return page;
      },
      get: (id: UUID, signal?: AbortSignal) => repository.get(id, signal),
    };
    const fallback = await fallbackServiceFor(
      mutatingPort,
    ).listEntityChecklistBacklinks(FOURIER_REF);
    const indexedAfter = await repository.listItemBacklinks(FOURIER_REF);
    expect(fallback).toEqual(indexedAfter);
    expect(fallback).toHaveLength(1);
    expect(fallback[0]?.checklistTitle).toBe("Updated unseen checklist");
  });

  it("converges after updating a previously scanned checklist during fallback", async () => {
    await seedChecklists(await database.open(), {
      itemInOldest: true,
      oldestItemEntities: [FOURIER_REF],
    });
    const repository = new MockChecklistRepository(checklistOptions());
    let mutated = false;
    const port = {
      list: (
        query?: Parameters<MockChecklistRepository["list"]>[0],
        signal?: AbortSignal,
      ) => repository.list(query, signal),
      get: async (id: UUID, signal?: AbortSignal) => {
        const checklist = await repository.get(id, signal);
        if (!mutated && id === checklistId(0)) {
          mutated = true;
          await repository.update(checklistId(0), {
            expectedVersion: checklist.version,
            title: "Updated scanned checklist",
          });
        }
        return checklist;
      },
    };
    const fallback = await fallbackServiceFor(port).listEntityChecklistBacklinks(
      FOURIER_REF,
    );
    const indexed = await repository.listItemBacklinks(FOURIER_REF);
    expect(fallback).toEqual(indexed);
    expect(fallback[0]?.checklistTitle).toBe("Updated scanned checklist");
  });

  it("converges when an association is added during fallback and does not return false empty", async () => {
    await seedChecklists(await database.open(), {
      itemInOldest: true,
      oldestItemEntities: [],
    });
    const repository = new MockChecklistRepository(checklistOptions());
    expect(await repository.listItemBacklinks(FOURIER_REF)).toEqual([]);
    let mutated = false;
    const port = {
      list: (
        query?: Parameters<MockChecklistRepository["list"]>[0],
        signal?: AbortSignal,
      ) => repository.list(query, signal),
      get: async (id: UUID, signal?: AbortSignal) => {
        const checklist = await repository.get(id, signal);
        if (!mutated && id === checklistId(0)) {
          mutated = true;
          const item = checklist.items[0];
          if (!item) throw new Error("Expected boundary item");
          await repository.updateItem(item.id, {
            expectedVersion: item.version,
            entities: [FOURIER_REF],
          });
        }
        return checklist;
      },
    };
    const fallback = await fallbackServiceFor(port).listEntityChecklistBacklinks(
      FOURIER_REF,
    );
    const indexed = await repository.listItemBacklinks(FOURIER_REF);
    expect(fallback).toEqual(indexed);
    expect(fallback).toHaveLength(1);
    expect(fallback[0]?.item.id).toBe(BOUNDARY_ITEM_ID);
  });

  it("converges after removing an association during fallback", async () => {
    await seedChecklists(await database.open(), {
      itemInOldest: true,
      oldestItemEntities: [FOURIER_REF],
    });
    const repository = new MockChecklistRepository(checklistOptions());
    let mutated = false;
    const port = {
      list: (
        query?: Parameters<MockChecklistRepository["list"]>[0],
        signal?: AbortSignal,
      ) => repository.list(query, signal),
      get: async (id: UUID, signal?: AbortSignal) => {
        const checklist = await repository.get(id, signal);
        if (!mutated && id === checklistId(0)) {
          mutated = true;
          const item = checklist.items[0];
          if (!item) throw new Error("Expected boundary item");
          await repository.updateItem(item.id, {
            expectedVersion: item.version,
            entities: [],
          });
        }
        return checklist;
      },
    };
    const fallback = await fallbackServiceFor(port).listEntityChecklistBacklinks(
      FOURIER_REF,
    );
    expect(await repository.listItemBacklinks(FOURIER_REF)).toEqual([]);
    expect(fallback).toEqual([]);
  });

  it("converges after archiving a checklist during fallback", async () => {
    await seedChecklists(await database.open(), {
      itemInOldest: true,
      oldestItemEntities: [FOURIER_REF],
    });
    const repository = new MockChecklistRepository(checklistOptions());
    let mutated = false;
    const port = {
      list: (
        query?: Parameters<MockChecklistRepository["list"]>[0],
        signal?: AbortSignal,
      ) => repository.list(query, signal),
      get: async (id: UUID, signal?: AbortSignal) => {
        const checklist = await repository.get(id, signal);
        if (id === checklistId(0) && !mutated) {
          mutated = true;
          await repository.archive(checklistId(0), checklist.version);
        }
        return checklist;
      },
    };
    const archivedChecklist = await fallbackServiceFor(
      port,
    ).listEntityChecklistBacklinks(FOURIER_REF);
    expect(archivedChecklist).toEqual(
      await repository.listItemBacklinks(FOURIER_REF),
    );
    expect(archivedChecklist).toHaveLength(1);
    expect(archivedChecklist[0]?.checklistStatus).toBe("archived");
  });

  it("converges after archiving an item during fallback", async () => {
    await seedChecklists(await database.open(), {
      itemInOldest: true,
      oldestItemEntities: [FOURIER_REF],
    });
    const repository = new MockChecklistRepository(checklistOptions());
    let mutated = false;
    const port = {
      list: (
        query?: Parameters<MockChecklistRepository["list"]>[0],
        signal?: AbortSignal,
      ) => repository.list(query, signal),
      get: async (id: UUID, signal?: AbortSignal) => {
        const checklist = await repository.get(id, signal);
        if (id === checklistId(0) && !mutated) {
          mutated = true;
          const item = checklist.items[0];
          if (item) {
            await repository.archiveItem(item.id, item.version);
          }
        }
        return checklist;
      },
    };
    const archivedItem = await fallbackServiceFor(
      port,
    ).listEntityChecklistBacklinks(FOURIER_REF);
    expect(archivedItem).toEqual([]);
    expect(await repository.listItemBacklinks(FOURIER_REF)).toEqual([]);
  });

  it("propagates repository errors immediately during fallback", async () => {
    await seedChecklists(await database.open(), {
      itemInOldest: true,
      oldestItemEntities: [FOURIER_REF],
    });
    const repository = new MockChecklistRepository(checklistOptions());
    const port = {
      list: (
        query?: Parameters<MockChecklistRepository["list"]>[0],
        signal?: AbortSignal,
      ) => repository.list(query, signal),
      get: async () => {
        throw new SymposiumError("transient", "Simulated detail failure");
      },
    };
    await expect(
      fallbackServiceFor(port).listEntityChecklistBacklinks(FOURIER_REF),
    ).rejects.toMatchObject({ code: "transient" });
  });

  it("bounds retries and surfaces conflict for continuous backlink mutations", async () => {
    await seedChecklists(await database.open(), {
      itemInOldest: true,
      oldestItemEntities: [FOURIER_REF],
    });
    const repository = new MockChecklistRepository(checklistOptions());
    let version = 1;
    let listCalls = 0;
    const port = {
      list: async (
        query?: Parameters<MockChecklistRepository["list"]>[0],
        signal?: AbortSignal,
      ) => {
        listCalls += 1;
        await repository.update(checklistId(0), {
          expectedVersion: version,
          title: `Continuous checklist change ${listCalls}`,
        });
        version += 1;
        return repository.list(query, signal);
      },
      get: (id: UUID, signal?: AbortSignal) => repository.get(id, signal),
    };
    await expect(
      fallbackServiceFor(port).listEntityChecklistBacklinks(FOURIER_REF),
    ).rejects.toBeInstanceOf(ListConsistencyError);
    expect(listCalls).toBeLessThanOrEqual(12);
  });

  it(
    "matches indexed and fallback retrieval across 1,001 checklists",
    async () => {
      const COUNT = 1001;
      await seedChecklists(await database.open(), {
        count: COUNT,
        itemInOldest: true,
        oldestItemEntities: [FOURIER_REF],
      });
      const repository = new MockChecklistRepository(checklistOptions());
      const indexed = await repository.listItemBacklinks(FOURIER_REF);
      const fallback = await fallbackServiceFor(
        fallbackPortFrom(repository),
      ).listEntityChecklistBacklinks(FOURIER_REF);
      expect(indexed).toHaveLength(1);
      expect(fallback).toEqual(indexed);
      expect(fallback[0]?.checklistId).toBe(checklistId(0));
      expect(fallback[0]?.item.id).toBe(BOUNDARY_ITEM_ID);

      const unrelated = await fallbackServiceFor(
        fallbackPortFrom(repository),
      ).listEntityChecklistBacklinks(WAVE_REF);
      expect(unrelated).toEqual([]);
    },
    30_000,
  );
});
