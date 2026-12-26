import type { IDBPDatabase } from "idb";

import {
  entityRefSchema,
  idempotencyKeySchema,
  idempotencyScopeKey,
  parseContract,
  SymposiumError,
  versionSchema,
  type EntityRef,
  type IdempotencyOperation,
  type IdempotencyRecord,
  type MutationOptions,
  type UUID,
} from "@/domain/contracts";
import {
  checklistItemSchema,
  checklistListQuerySchema,
  checklistListSchema,
  checklistSchema,
  createChecklistInputSchema,
  createChecklistItemInputSchema,
  reorderChecklistItemsInputSchema,
  updateChecklistInputSchema,
  updateChecklistItemInputSchema,
  type Checklist,
  type ChecklistItem,
  type ChecklistItemBacklink,
  type ChecklistList,
  type CreateChecklistInput,
  type CreateChecklistItemInput,
  type ReorderChecklistItemsInput,
  type UpdateChecklistInput,
  type UpdateChecklistItemInput,
} from "@/domain/checklist";

import type {
  ChecklistListQuery,
  ChecklistRepository,
} from "@/application/ports/workspace-repositories";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  ChecklistItemEntityRecord,
  ChecklistItemRecord,
  ChecklistRecord,
  DemoDB,
} from "@/adapters/mock/indexeddb/schema";
import { hashMutationRequest } from "@/adapters/mock/indexeddb/idempotency";
import {
  abortIfAborted,
  activityRecord,
  assertEntityRefsExist,
  bumpDatasetRevision,
  entityLinkKey,
  parseEntityRefs,
  readDatasetRevision,
  rollbackTransaction,
  sortEntityRefs,
  type MetaStoreLike,
} from "@/adapters/mock/indexeddb/mock-workspace-support";

export interface MockChecklistRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
  readonly beforeWrite?: () => void;
  readonly beforeRead?: () => void;
  /** Demo-only deterministic barrier for in-flight pagination verification. */
  readonly beforeReadWait?: () => Promise<void> | void;
  /**
   * Deterministic test seam invoked immediately after the association index
   * read inside the read-only backlink transaction. Represents a concurrent
   * mutation being initiated during indexed retrieval.
   */
  readonly afterBacklinkIndexRead?: () => void;
}

function compareChecklists(a: ChecklistRecord, b: ChecklistRecord): number {
  const byUpdated = b.updatedAt.localeCompare(a.updatedAt);
  return byUpdated !== 0 ? byUpdated : a.id.localeCompare(b.id);
}

function compareItems(a: ChecklistItemRecord, b: ChecklistItemRecord): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  return a.id.localeCompare(b.id);
}

function toEntityRefs(records: readonly ChecklistItemEntityRecord[]): EntityRef[] {
  return sortEntityRefs(
    records.map((record) => ({
      type: record.entityType,
      id: record.entityId,
    })),
  );
}

function toItem(
  record: ChecklistItemRecord,
  entities: readonly EntityRef[],
): ChecklistItem {
  return parseContract(
    checklistItemSchema,
    {
      id: record.id,
      checklistId: record.checklistId,
      title: record.title,
      description: record.description,
      status: record.status,
      priority: record.priority,
      dueAt: record.dueAt,
      sortOrder: record.sortOrder,
      completedAt: record.completedAt,
      archivedAt: record.archivedAt,
      version: record.version,
      entities,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    },
    "checklist item",
  );
}

function toSummary(
  record: ChecklistRecord,
  items: readonly ChecklistItemRecord[],
): ChecklistList["items"][number] {
  const activeItems = items.filter((item) => item.archivedAt === null);
  return parseContract(
    checklistListSchema.shape.items.element,
    {
      id: record.id,
      title: record.title,
      description: record.description,
      status: record.status,
      version: record.version,
      itemCount: activeItems.length,
      doneCount: activeItems.filter((item) => item.status === "done").length,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    },
    "checklist summary",
  );
}

export class MockChecklistRepository implements ChecklistRepository {
  private readonly createId: () => UUID;
  private readonly now: () => string;

  constructor(private readonly options: MockChecklistRepositoryOptions) {
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
  }

  private async activeItemRecords(
    db: IDBPDatabase<DemoDB>,
    checklistId: UUID,
  ): Promise<ChecklistItemRecord[]> {
    const records = await db.getAllFromIndex(
      "checklistItems",
      "by-checklist",
      [this.options.workspaceId, checklistId],
    );
    return records
      .filter(
        (record) =>
          record.workspaceId === this.options.workspaceId &&
          record.archivedAt === null,
      )
      .sort(compareItems);
  }

  private async itemEntitiesFor(
    db: IDBPDatabase<DemoDB>,
    itemId: UUID,
  ): Promise<EntityRef[]> {
    const links = await db.getAllFromIndex("checklistItemEntities", "by-item", [
      this.options.workspaceId,
      itemId,
    ]);
    return toEntityRefs(links);
  }

  async list(
    query: ChecklistListQuery = {},
    signal?: AbortSignal,
  ): Promise<ChecklistList> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    await this.options.beforeReadWait?.();
    abortIfAborted(signal);
    const parsed = parseContract(
      checklistListQuerySchema,
      query,
      "checklist query",
    );
    const status = parsed.status ?? "active";
    const limit = parsed.limit ?? 50;
    const offset = parsed.offset ?? 0;
    const db = await this.open();
    const tx = db.transaction(["checklists", "checklistItems", "meta"], "readonly");
    try {
      const metaStore = tx.objectStore("meta") as unknown as MetaStoreLike;
      const revision = await readDatasetRevision(
        metaStore,
        this.options.workspaceId,
        "checklists",
      );
      const checklistStore = tx.objectStore("checklists");
      const itemStore = tx.objectStore("checklistItems");
      const records = await checklistStore
        .index("by-workspace")
        .getAll(this.options.workspaceId);
      const filtered = records
        .filter(
          (record) =>
            record.workspaceId === this.options.workspaceId &&
            (status === "all" || record.status === status),
        )
        .sort(compareChecklists);
      const page = filtered.slice(offset, offset + limit);
      const items = [];
      for (const record of page) {
        const itemRecords = await itemStore
          .index("by-checklist")
          .getAll([this.options.workspaceId, record.id]);
        items.push(toSummary(record, itemRecords));
      }
      await tx.done;
      return { items, total: filtered.length, revision };
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async get(id: UUID, signal?: AbortSignal): Promise<Checklist> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    const record = await db.get("checklists", id);
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Checklist was not found.");
    }
    const itemRecords = await this.activeItemRecords(db, id);
    const items: ChecklistItem[] = [];
    for (const itemRecord of itemRecords) {
      items.push(
        toItem(itemRecord, await this.itemEntitiesFor(db, itemRecord.id)),
      );
    }
    return parseContract(
      checklistSchema,
      {
        id: record.id,
        title: record.title,
        description: record.description,
        status: record.status,
        version: record.version,
        items,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      },
      "checklist",
    );
  }

  async listItemBacklinks(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ChecklistItemBacklink[]> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const ref = parseContract(
      entityRefSchema,
      entityRef,
      "entity backlink reference",
    );
    const db = await this.open();
    const tx = db.transaction(
      ["checklistItemEntities", "checklistItems", "checklists"],
      "readonly",
    );
    try {
      const linkStore = tx.objectStore("checklistItemEntities");
      const itemStore = tx.objectStore("checklistItems");
      const checklistStore = tx.objectStore("checklists");
      const links = await linkStore
        .index("by-entity")
        .getAll([this.options.workspaceId, ref.type, ref.id]);
      this.options.afterBacklinkIndexRead?.();
      const backlinks: ChecklistItemBacklink[] = [];
      const seenItems = new Set<UUID>();
      for (const link of links) {
        if (
          link.workspaceId !== this.options.workspaceId ||
          link.entityType !== ref.type ||
          link.entityId !== ref.id
        ) {
          continue;
        }
        if (seenItems.has(link.itemId)) continue;
        seenItems.add(link.itemId);
        const itemRecord = await itemStore.get(link.itemId);
        if (!itemRecord || itemRecord.workspaceId !== this.options.workspaceId) {
          throw new SymposiumError(
            "internal",
            "A linked checklist task could not be loaded.",
          );
        }
        if (itemRecord.archivedAt !== null) continue;
        const itemLinks = await linkStore
          .index("by-item")
          .getAll([this.options.workspaceId, itemRecord.id]);
        const entities = toEntityRefs(itemLinks);
        // The returned task must genuinely carry the requested association
        // within this same consistent read-only transaction snapshot.
        if (
          !entities.some(
            (candidate) =>
              candidate.type === ref.type && candidate.id === ref.id,
          )
        ) {
          continue;
        }
        const checklist = await checklistStore.get(itemRecord.checklistId);
        if (!checklist || checklist.workspaceId !== this.options.workspaceId) {
          throw new SymposiumError(
            "internal",
            "A linked checklist could not be loaded.",
          );
        }
        backlinks.push({
          checklistId: checklist.id,
          checklistTitle: checklist.title,
          checklistStatus: checklist.status,
          checklistVersion: checklist.version,
          item: toItem(itemRecord, entities),
        });
      }
      await tx.done;
      return backlinks.sort((a, b) => {
        const byUpdated = b.item.updatedAt.localeCompare(a.item.updatedAt);
        return byUpdated !== 0 ? byUpdated : a.item.id.localeCompare(b.item.id);
      });
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async create(
    input: CreateChecklistInput,
    options: MutationOptions,
  ): Promise<ChecklistList["items"][number]> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      createChecklistInputSchema,
      input,
      "checklist",
    );
    const key = parseContract(
      idempotencyKeySchema,
      options?.idempotencyKey,
      "idempotency key",
    );
    const description = parsed.description ?? "";
    const requestHash = await hashMutationRequest({
      operation: "create:checklist",
      workspaceId: this.options.workspaceId,
      input: { title: parsed.title, description },
    });
    const operation: IdempotencyOperation = "create:checklist";
    const scopeKey = idempotencyScopeKey(
      this.options.workspaceId,
      this.options.userId,
      operation,
      key,
    );
    const db = await this.open();
    const tx = db.transaction(
      ["checklists", "checklistItems", "idempotency", "activityEvents", "meta"],
      "readwrite",
    );
    try {
      const idempotencyStore = tx.objectStore("idempotency");
      const existing = await idempotencyStore.get(scopeKey);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SymposiumError(
            "conflict",
            "The idempotency key was already used for a different request.",
          );
        }
        const original = await tx
          .objectStore("checklists")
          .get(existing.resultId);
        if (!original || original.workspaceId !== this.options.workspaceId) {
          throw new SymposiumError(
            "internal",
            "The idempotency result could not be loaded.",
          );
        }
        await tx.done;
        return toSummary(original, []);
      }
      const now = this.now();
      const record: ChecklistRecord = {
        id: this.createId(),
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
        title: parsed.title,
        description,
        status: "active",
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      await tx.objectStore("checklists").put(record);
      const idempotencyRecord: IdempotencyRecord = {
        scopeKey,
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
        operation,
        key,
        requestHash,
        resultId: record.id,
        createdAt: now,
      };
      await idempotencyStore.put(idempotencyRecord);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "checklists",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "checklist",
          entityId: record.id,
          event: "checklist.created",
          createdAt: now,
        }),
      );
      await tx.done;
      return toSummary(record, []);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async update(
    id: UUID,
    input: UpdateChecklistInput,
  ): Promise<ChecklistList["items"][number]> {
    this.options.beforeWrite?.();
    const patch = parseContract(updateChecklistInputSchema, input, "checklist update");
    const db = await this.open();
    const tx = db.transaction(
      ["checklists", "checklistItems", "activityEvents", "meta"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("checklists");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Checklist was not found.");
      }
      if (record.version !== patch.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The checklist changed since it was loaded.",
        );
      }
      const now = this.now();
      const updated: ChecklistRecord = {
        ...record,
        title: patch.title ?? record.title,
        description: patch.description ?? record.description,
        status: patch.status ?? record.status,
        version: record.version + 1,
        updatedAt: now,
      };
      await store.put(updated);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "checklists",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "checklist",
          entityId: id,
          event: "checklist.updated",
          createdAt: now,
        }),
      );
      const items = await tx
        .objectStore("checklistItems")
        .index("by-checklist")
        .getAll([this.options.workspaceId, id]);
      await tx.done;
      return toSummary(updated, items);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async archive(
    id: UUID,
    expectedVersion: number,
  ): Promise<ChecklistList["items"][number]> {
    this.options.beforeWrite?.();
    const db = await this.open();
    const tx = db.transaction(
      ["checklists", "checklistItems", "activityEvents", "meta"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("checklists");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Checklist was not found.");
      }
      if (record.version !== expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The checklist changed since it was loaded.",
        );
      }
      const items = await tx
        .objectStore("checklistItems")
        .index("by-checklist")
        .getAll([this.options.workspaceId, id]);
      if (record.status === "archived") {
        await tx.done;
        return toSummary(record, items);
      }
      const now = this.now();
      const updated: ChecklistRecord = {
        ...record,
        status: "archived",
        version: record.version + 1,
        updatedAt: now,
      };
      await store.put(updated);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "checklists",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "checklist",
          entityId: id,
          event: "checklist.archived",
          createdAt: now,
        }),
      );
      await tx.done;
      return toSummary(updated, items);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  /**
   * Permanent, workspace-scoped deletion of a checklist. Cascades every task
   * (active and archived) and its entity association rows, plus checklist /
   * task activity events and idempotency results. Observations, connections,
   * notes, collections and other checklists are never touched.
   */
  async delete(id: UUID, expectedVersion: number): Promise<void> {
    this.options.beforeWrite?.();
    const checklistId = parseContract(
      checklistSchema.shape.id,
      id,
      "checklist id",
    );
    const version = parseContract(
      versionSchema,
      expectedVersion,
      "checklist version",
    );
    const db = await this.open();
    const tx = db.transaction(
      [
        "checklists",
        "checklistItems",
        "checklistItemEntities",
        "idempotency",
        "activityEvents",
        "meta",
      ],
      "readwrite",
    );
    try {
      const store = tx.objectStore("checklists");
      const record = await store.get(checklistId);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Checklist was not found.");
      }
      if (record.version !== version) {
        throw new SymposiumError(
          "conflict",
          "The checklist changed since it was loaded.",
        );
      }

      const itemStore = tx.objectStore("checklistItems");
      const items = await itemStore
        .index("by-checklist")
        .getAll([this.options.workspaceId, checklistId]);
      const itemEntityStore = tx.objectStore("checklistItemEntities");
      for (const item of items) {
        const entityKeys = await itemEntityStore
          .index("by-item")
          .getAllKeys([this.options.workspaceId, item.id]);
        for (const key of entityKeys) {
          await itemEntityStore.delete(key);
        }
        await itemStore.delete(item.id);
      }
      await store.delete(checklistId);

      const removedIds = new Set<string>([
        checklistId,
        ...items.map((item) => item.id),
      ]);
      const idempotencyStore = tx.objectStore("idempotency");
      const idempotencyRecords = await idempotencyStore
        .index("by-workspace")
        .getAll(this.options.workspaceId);
      for (const idempotencyRecord of idempotencyRecords) {
        if (removedIds.has(idempotencyRecord.resultId)) {
          await idempotencyStore.delete(idempotencyRecord.scopeKey);
        }
      }

      const activityStore = tx.objectStore("activityEvents");
      const activityRecords = await activityStore
        .index("by-workspace")
        .getAll(this.options.workspaceId);
      for (const event of activityRecords) {
        const belongsToChecklist =
          (event.entityType === "checklist" && event.entityId === checklistId) ||
          (event.entityType === "checklist_item" &&
            (removedIds.has(event.entityId) ||
              event.metadata.checklistId === checklistId));
        if (belongsToChecklist) {
          await activityStore.delete(event.id);
        }
      }

      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "checklists",
        this.now(),
      );
      await tx.done;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async createItem(
    checklistId: UUID,
    input: CreateChecklistItemInput,
    options: MutationOptions,
  ): Promise<ChecklistItem> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      createChecklistItemInputSchema,
      input,
      "checklist item",
    );
    const key = parseContract(
      idempotencyKeySchema,
      options?.idempotencyKey,
      "idempotency key",
    );
    const description = parsed.description ?? "";
    const status = parsed.status ?? "todo";
    const priority = parsed.priority ?? "normal";
    const dueAt = parsed.dueAt ?? null;
    const entities = parseEntityRefs(parsed.entities ?? []);
    const requestHash = await hashMutationRequest({
      operation: "create:checklist-item",
      workspaceId: this.options.workspaceId,
      checklistId,
      input: { title: parsed.title, description, status, priority, dueAt, entities },
    });
    const operation: IdempotencyOperation = "create:checklist-item";
    const scopeKey = idempotencyScopeKey(
      this.options.workspaceId,
      this.options.userId,
      operation,
      key,
    );
    const db = await this.open();
    const tx = db.transaction(
      [
        "checklists",
        "checklistItems",
        "checklistItemEntities",
        "observations",
        "connections",
        "idempotency",
        "activityEvents",
        "meta",
      ],
      "readwrite",
    );
    try {
      const checklist = await tx.objectStore("checklists").get(checklistId);
      if (!checklist || checklist.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Checklist was not found.");
      }
      if (checklist.status === "archived") {
        throw new SymposiumError(
          "validation",
          "This checklist is archived. Restore it before adding items.",
        );
      }
      const idempotencyStore = tx.objectStore("idempotency");
      const existing = await idempotencyStore.get(scopeKey);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SymposiumError(
            "conflict",
            "The idempotency key was already used for a different request.",
          );
        }
        const original = await tx
          .objectStore("checklistItems")
          .get(existing.resultId);
        if (!original || original.workspaceId !== this.options.workspaceId) {
          throw new SymposiumError(
            "internal",
            "The idempotency result could not be loaded.",
          );
        }
        const links = await tx
          .objectStore("checklistItemEntities")
          .index("by-item")
          .getAll([this.options.workspaceId, original.id]);
        await tx.done;
        return toItem(original, toEntityRefs(links));
      }
      await assertEntityRefsExist(
        async (ref) =>
          ref.type === "observation"
            ? await tx.objectStore("observations").get(ref.id)
            : await tx.objectStore("connections").get(ref.id),
        this.options.workspaceId,
        entities,
      );
      const siblings = await tx
        .objectStore("checklistItems")
        .index("by-checklist")
        .getAll([this.options.workspaceId, checklistId]);
      const maxSort = siblings.reduce(
        (max, item) => Math.max(max, item.sortOrder),
        0,
      );
      const now = this.now();
      const record: ChecklistItemRecord = {
        id: this.createId(),
        workspaceId: this.options.workspaceId,
        checklistId,
        createdBy: this.options.userId,
        title: parsed.title,
        description,
        status,
        priority,
        dueAt,
        sortOrder: maxSort === 0 ? 1 : maxSort + 1,
        completedAt: status === "done" ? now : null,
        archivedAt: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      await tx.objectStore("checklistItems").put(record);
      const entityStore = tx.objectStore("checklistItemEntities");
      for (const ref of entities) {
        await entityStore.put({
          key: entityLinkKey(record.id, ref),
          workspaceId: this.options.workspaceId,
          itemId: record.id,
          entityType: ref.type,
          entityId: ref.id,
        } satisfies ChecklistItemEntityRecord);
      }
      const idempotencyRecord: IdempotencyRecord = {
        scopeKey,
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
        operation,
        key,
        requestHash,
        resultId: record.id,
        createdAt: now,
      };
      await idempotencyStore.put(idempotencyRecord);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "checklists",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "checklist_item",
          entityId: record.id,
          event: "task.created",
          metadata: { checklistId, status, priority },
          createdAt: now,
        }),
      );
      await tx.done;
      return toItem(record, sortEntityRefs(entities));
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async updateItem(
    id: UUID,
    input: UpdateChecklistItemInput,
  ): Promise<ChecklistItem> {
    this.options.beforeWrite?.();
    const patch = parseContract(
      updateChecklistItemInputSchema,
      input,
      "checklist item update",
    );
    const entities =
      patch.entities !== undefined ? parseEntityRefs(patch.entities) : null;
    const db = await this.open();
    const tx = db.transaction(
      [
        "checklists",
        "checklistItems",
        "checklistItemEntities",
        "observations",
        "connections",
        "activityEvents",
        "meta",
      ],
      "readwrite",
    );
    try {
      const itemStore = tx.objectStore("checklistItems");
      const record = await itemStore.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Task was not found.");
      }
      const checklist = await tx
        .objectStore("checklists")
        .get(record.checklistId);
      if (!checklist || checklist.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Checklist was not found.");
      }
      if (checklist.status === "archived") {
        throw new SymposiumError(
          "validation",
          "This checklist is archived. Restore it before changing items.",
        );
      }
      if (record.version !== patch.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The task changed since it was loaded.",
        );
      }
      if (entities) {
        await assertEntityRefsExist(
          async (ref) =>
            ref.type === "observation"
              ? await tx.objectStore("observations").get(ref.id)
              : await tx.objectStore("connections").get(ref.id),
          this.options.workspaceId,
          entities,
        );
      }
      const nextTitle = patch.title ?? record.title;
      const nextDescription = patch.description ?? record.description;
      const nextStatus = patch.status ?? record.status;
      const nextPriority = patch.priority ?? record.priority;
      const nextDueAt =
        patch.dueAt !== undefined ? patch.dueAt : record.dueAt;
      const changed =
        nextTitle !== record.title ||
        nextDescription !== record.description ||
        nextStatus !== record.status ||
        nextPriority !== record.priority ||
        nextDueAt !== record.dueAt ||
        entities !== null;
      if (!changed) {
        const links = await tx
          .objectStore("checklistItemEntities")
          .index("by-item")
          .getAll([this.options.workspaceId, id]);
        await tx.done;
        return toItem(record, toEntityRefs(links));
      }
      const now = this.now();
      const completedAt =
        nextStatus === "done" ? (record.completedAt ?? now) : null;
      const updated: ChecklistItemRecord = {
        ...record,
        title: nextTitle,
        description: nextDescription,
        status: nextStatus,
        priority: nextPriority,
        dueAt: nextDueAt,
        completedAt,
        version: record.version + 1,
        updatedAt: now,
      };
      await itemStore.put(updated);
      let finalEntities: EntityRef[];
      if (entities) {
        const linkStore = tx.objectStore("checklistItemEntities");
        const existingKeys = await linkStore
          .index("by-item")
          .getAllKeys([this.options.workspaceId, id]);
        for (const linkKey of existingKeys) {
          await linkStore.delete(linkKey);
        }
        for (const ref of entities) {
          await linkStore.put({
            key: entityLinkKey(id, ref),
            workspaceId: this.options.workspaceId,
            itemId: id,
            entityType: ref.type,
            entityId: ref.id,
          } satisfies ChecklistItemEntityRecord);
        }
        finalEntities = sortEntityRefs(entities);
      } else {
        const links = await tx
          .objectStore("checklistItemEntities")
          .index("by-item")
          .getAll([this.options.workspaceId, id]);
        finalEntities = toEntityRefs(links);
      }
      let event = "task.updated";
      if (record.status !== "done" && nextStatus === "done") {
        event = "task.completed";
      } else if (record.status === "done" && nextStatus !== "done") {
        event = "task.reopened";
      }
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "checklists",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "checklist_item",
          entityId: id,
          event,
          metadata: {
            checklistId: record.checklistId,
            status: nextStatus,
            priority: nextPriority,
          },
          createdAt: now,
        }),
      );
      await tx.done;
      return toItem(updated, finalEntities);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async archiveItem(id: UUID, expectedVersion: number): Promise<ChecklistItem> {
    this.options.beforeWrite?.();
    const db = await this.open();
    const tx = db.transaction(
      ["checklists", "checklistItems", "checklistItemEntities", "activityEvents", "meta"],
      "readwrite",
    );
    try {
      const itemStore = tx.objectStore("checklistItems");
      const record = await itemStore.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Task was not found.");
      }
      const checklist = await tx
        .objectStore("checklists")
        .get(record.checklistId);
      if (!checklist || checklist.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Checklist was not found.");
      }
      if (checklist.status === "archived") {
        throw new SymposiumError(
          "validation",
          "This checklist is archived. Restore it before changing items.",
        );
      }
      if (record.version !== expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The task changed since it was loaded.",
        );
      }
      const links = await tx
        .objectStore("checklistItemEntities")
        .index("by-item")
        .getAll([this.options.workspaceId, id]);
      if (record.archivedAt !== null) {
        await tx.done;
        return toItem(record, toEntityRefs(links));
      }
      const now = this.now();
      const updated: ChecklistItemRecord = {
        ...record,
        archivedAt: now,
        version: record.version + 1,
        updatedAt: now,
      };
      await itemStore.put(updated);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "checklists",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "checklist_item",
          entityId: id,
          event: "task.archived",
          metadata: { checklistId: record.checklistId },
          createdAt: now,
        }),
      );
      await tx.done;
      return toItem(updated, toEntityRefs(links));
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async reorder(
    checklistId: UUID,
    input: ReorderChecklistItemsInput,
  ): Promise<Checklist> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      reorderChecklistItemsInputSchema,
      input,
      "checklist reorder",
    );
    if (new Set(parsed.itemIds).size !== parsed.itemIds.length) {
      throw new SymposiumError(
        "validation",
        "Reorder itemIds must not contain duplicates.",
      );
    }
    const db = await this.open();
    const tx = db.transaction(
      ["checklists", "checklistItems", "checklistItemEntities", "activityEvents", "meta"],
      "readwrite",
    );
    try {
      const checklistStore = tx.objectStore("checklists");
      const checklist = await checklistStore.get(checklistId);
      if (!checklist || checklist.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Checklist was not found.");
      }
      if (checklist.status === "archived") {
        throw new SymposiumError(
          "validation",
          "This checklist is archived. Restore it before reordering items.",
        );
      }
      if (checklist.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The checklist changed since it was loaded.",
        );
      }
      const allItems = await tx
        .objectStore("checklistItems")
        .index("by-checklist")
        .getAll([this.options.workspaceId, checklistId]);
      const active = allItems
        .filter((item) => item.archivedAt === null)
        .sort(compareItems);
      const activeIds = new Set(active.map((item) => item.id));
      if (
        active.length !== parsed.itemIds.length ||
        parsed.itemIds.some((id) => !activeIds.has(id))
      ) {
        throw new SymposiumError(
          "validation",
          "itemIds must match the active checklist items.",
        );
      }
      const now = this.now();
      const byId = new Map(active.map((item) => [item.id, item]));
      const itemStore = tx.objectStore("checklistItems");
      for (const [index, id] of parsed.itemIds.entries()) {
        const item = byId.get(id);
        if (!item) continue;
        await itemStore.put({
          ...item,
          sortOrder: index + 1,
          version: item.version + 1,
          updatedAt: now,
        } satisfies ChecklistItemRecord);
      }
      const updatedChecklist: ChecklistRecord = {
        ...checklist,
        version: checklist.version + 1,
        updatedAt: now,
      };
      await checklistStore.put(updatedChecklist);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "checklists",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "checklist",
          entityId: checklistId,
          event: "checklist.reordered",
          metadata: { itemCount: parsed.itemIds.length },
          createdAt: now,
        }),
      );
      const reordered = await tx
        .objectStore("checklistItems")
        .index("by-checklist")
        .getAll([this.options.workspaceId, checklistId]);
      const items: ChecklistItem[] = [];
      for (const itemRecord of reordered
        .filter((item) => item.archivedAt === null)
        .sort(compareItems)) {
        const links = await tx
          .objectStore("checklistItemEntities")
          .index("by-item")
          .getAll([this.options.workspaceId, itemRecord.id]);
        items.push(toItem(itemRecord, toEntityRefs(links)));
      }
      await tx.done;
      return parseContract(
        checklistSchema,
        {
          id: updatedChecklist.id,
          title: updatedChecklist.title,
          description: updatedChecklist.description,
          status: updatedChecklist.status,
          version: updatedChecklist.version,
          items,
          createdAt: updatedChecklist.createdAt,
          updatedAt: updatedChecklist.updatedAt,
        },
        "checklist",
      );
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }
}
