import type { IDBPDatabase } from "idb";

import {
  idempotencyKeySchema,
  idempotencyScopeKey,
  parseContract,
  SymposiumError,
  type IdempotencyOperation,
  type IdempotencyRecord,
  type MutationOptions,
  type UUID,
} from "@/domain/contracts";
import {
  activityEventSchema,
  activityListQuerySchema,
  collectionListQuerySchema,
  collectionListSchema,
  collectionSchema,
  createCollectionInputSchema,
  setCollectionMembersInputSchema,
  updateCollectionInputSchema,
  type ActivityList,
  type Collection,
  type CollectionList,
  type CollectionMember,
  type CreateCollectionInput,
  type SetCollectionMembersInput,
  type UpdateCollectionInput,
} from "@/domain/collections";

import type {
  ActivityRepository,
  CollectionListQuery,
  CollectionRepository,
} from "@/application/ports/workspace-repositories";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  ActivityEventRecord,
  CollectionMemberRecord,
  CollectionRecord,
  DemoDB,
} from "@/adapters/mock/indexeddb/schema";
import { hashMutationRequest } from "@/adapters/mock/indexeddb/idempotency";
import {
  abortIfAborted,
  activityRecord,
  assertEntityRefsExist,
  bumpDatasetRevision,
  memberLinkKey,
  parseEntityRefs,
  readDatasetRevision,
  rollbackTransaction,
  type MetaStoreLike,
} from "@/adapters/mock/indexeddb/mock-workspace-support";

export interface MockCollectionRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
  readonly beforeWrite?: () => void;
  readonly beforeRead?: () => void;
  /** Demo-only deterministic barrier for in-flight pagination verification. */
  readonly beforeReadWait?: () => Promise<void> | void;
}

function compareCollections(a: CollectionRecord, b: CollectionRecord): number {
  const byUpdated = b.updatedAt.localeCompare(a.updatedAt);
  return byUpdated !== 0 ? byUpdated : a.id.localeCompare(b.id);
}

function compareMembers(a: CollectionMemberRecord, b: CollectionMemberRecord): number {
  if (a.ordinal !== b.ordinal) return a.ordinal - b.ordinal;
  const byType = a.entityType.localeCompare(b.entityType);
  return byType !== 0 ? byType : a.entityId.localeCompare(b.entityId);
}

export class MockCollectionRepository implements CollectionRepository {
  private readonly createId: () => UUID;
  private readonly now: () => string;

  constructor(private readonly options: MockCollectionRepositoryOptions) {
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
  }

  private async membersFor(
    db: IDBPDatabase<DemoDB>,
    collectionId: UUID,
  ): Promise<CollectionMember[]> {
    const records = await db.getAllFromIndex(
      "collectionMembers",
      "by-collection",
      [this.options.workspaceId, collectionId],
    );
    const members: CollectionMember[] = [];
    for (const record of records
      .filter((item) => item.workspaceId === this.options.workspaceId)
      .sort(compareMembers)) {
      const entity =
        record.entityType === "observation"
          ? await db.get("observations", record.entityId)
          : await db.get("connections", record.entityId);
      if (!entity || entity.workspaceId !== this.options.workspaceId) {
        continue;
      }
      members.push({
        entityRef: { type: record.entityType, id: record.entityId },
        ordinal: record.ordinal,
        kind: entity.kind,
        title: entity.title ?? null,
        safeSummary: entity.safeSummary ?? null,
        archived: entity.status === "archived",
      });
    }
    return members;
  }

  private async toCollection(
    db: IDBPDatabase<DemoDB>,
    record: CollectionRecord,
  ): Promise<Collection> {
    return parseContract(
      collectionSchema,
      {
        id: record.id,
        name: record.name,
        description: record.description,
        status: record.status,
        version: record.version,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        members: await this.membersFor(db, record.id),
      },
      "collection",
    );
  }

  async list(
    query: CollectionListQuery = {},
    signal?: AbortSignal,
  ): Promise<CollectionList> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    await this.options.beforeReadWait?.();
    abortIfAborted(signal);
    const parsed = parseContract(
      collectionListQuerySchema,
      query,
      "collection query",
    );
    const status = parsed.status ?? "active";
    const limit = parsed.limit ?? 50;
    const offset = parsed.offset ?? 0;
    const db = await this.open();
    const tx = db.transaction(
      ["collections", "collectionMembers", "meta"],
      "readonly",
    );
    try {
      const metaStore = tx.objectStore("meta") as unknown as MetaStoreLike;
      const revision = await readDatasetRevision(
        metaStore,
        this.options.workspaceId,
        "collections",
      );
      const collectionStore = tx.objectStore("collections");
      const memberStore = tx.objectStore("collectionMembers");
      const records = await collectionStore
        .index("by-workspace")
        .getAll(this.options.workspaceId);
      const filtered = records
        .filter(
          (record) =>
            record.workspaceId === this.options.workspaceId &&
            (status === "all" || record.status === status),
        )
        .sort(compareCollections);
      const page = filtered.slice(offset, offset + limit);
      const items = [];
      for (const record of page) {
        const members = await memberStore
          .index("by-collection")
          .getAll([this.options.workspaceId, record.id]);
        items.push(
          parseContract(
            collectionListSchema.shape.items.element,
            {
              id: record.id,
              name: record.name,
              description: record.description,
              status: record.status,
              version: record.version,
              memberCount: members.length,
              createdAt: record.createdAt,
              updatedAt: record.updatedAt,
            },
            "collection summary",
          ),
        );
      }
      await tx.done;
      return { items, total: filtered.length, revision };
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async get(id: UUID, signal?: AbortSignal): Promise<Collection> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    const record = await db.get("collections", id);
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Collection was not found.");
    }
    return this.toCollection(db, record);
  }

  async create(
    input: CreateCollectionInput,
    options: MutationOptions,
  ): Promise<Collection> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      createCollectionInputSchema,
      input,
      "collection",
    );
    const key = parseContract(
      idempotencyKeySchema,
      options?.idempotencyKey,
      "idempotency key",
    );
    const description = parsed.description ?? "";
    const requestHash = await hashMutationRequest({
      operation: "create:collection",
      workspaceId: this.options.workspaceId,
      input: { name: parsed.name, description },
    });
    const operation: IdempotencyOperation = "create:collection";
    const scopeKey = idempotencyScopeKey(
      this.options.workspaceId,
      this.options.userId,
      operation,
      key,
    );
    const db = await this.open();
    const tx = db.transaction(
      ["collections", "collectionMembers", "idempotency", "activityEvents", "meta"],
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
          .objectStore("collections")
          .get(existing.resultId);
        if (!original || original.workspaceId !== this.options.workspaceId) {
          throw new SymposiumError(
            "internal",
            "The idempotency result could not be loaded.",
          );
        }
        await tx.done;
        return this.toCollection(db, original);
      }
      const now = this.now();
      const record: CollectionRecord = {
        id: this.createId(),
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
        name: parsed.name,
        description,
        status: "active",
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      await tx.objectStore("collections").put(record);
      await idempotencyStore.put({
        scopeKey,
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
        operation,
        key,
        requestHash,
        resultId: record.id,
        createdAt: now,
      } satisfies IdempotencyRecord);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "collections",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "collection",
          entityId: record.id,
          event: "collection.created",
          createdAt: now,
        }),
      );
      await tx.done;
      return this.toCollection(db, record);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async update(id: UUID, input: UpdateCollectionInput): Promise<Collection> {
    this.options.beforeWrite?.();
    const patch = parseContract(
      updateCollectionInputSchema,
      input,
      "collection update",
    );
    const db = await this.open();
    const tx = db.transaction(
      ["collections", "collectionMembers", "activityEvents", "meta"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("collections");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Collection was not found.");
      }
      if (record.version !== patch.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The collection changed since it was loaded.",
        );
      }
      const now = this.now();
      const updated: CollectionRecord = {
        ...record,
        name: patch.name ?? record.name,
        description: patch.description ?? record.description,
        status: patch.status ?? record.status,
        version: record.version + 1,
        updatedAt: now,
      };
      await store.put(updated);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "collections",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "collection",
          entityId: id,
          event: "collection.updated",
          createdAt: now,
        }),
      );
      await tx.done;
      return this.toCollection(db, updated);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async setMembers(
    id: UUID,
    input: SetCollectionMembersInput,
  ): Promise<Collection> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      setCollectionMembersInputSchema,
      input,
      "collection membership",
    );
    const refs = parseEntityRefs(parsed.members);
    const db = await this.open();
    const tx = db.transaction(
      [
        "collections",
        "collectionMembers",
        "observations",
        "connections",
        "activityEvents",
        "meta",
      ],
      "readwrite",
    );
    try {
      const store = tx.objectStore("collections");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Collection was not found.");
      }
      if (record.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The collection changed since it was loaded.",
        );
      }
      await assertEntityRefsExist(
        async (ref) =>
          ref.type === "observation"
            ? await tx.objectStore("observations").get(ref.id)
            : await tx.objectStore("connections").get(ref.id),
        this.options.workspaceId,
        refs,
      );
      const memberStore = tx.objectStore("collectionMembers");
      const existingKeys = await memberStore
        .index("by-collection")
        .getAllKeys([this.options.workspaceId, id]);
      for (const key of existingKeys) {
        await memberStore.delete(key);
      }
      for (const [ordinal, ref] of refs.entries()) {
        await memberStore.put({
          key: memberLinkKey(id, ref),
          workspaceId: this.options.workspaceId,
          collectionId: id,
          entityType: ref.type,
          entityId: ref.id,
          ordinal,
        } satisfies CollectionMemberRecord);
      }
      const now = this.now();
      const updated: CollectionRecord = {
        ...record,
        version: record.version + 1,
        updatedAt: now,
      };
      await store.put(updated);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "collections",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "collection",
          entityId: id,
          event: "collection.members_changed",
          metadata: { memberCount: refs.length },
          createdAt: now,
        }),
      );
      await tx.done;
      return this.toCollection(db, updated);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async archive(id: UUID, expectedVersion: number): Promise<Collection> {
    this.options.beforeWrite?.();
    const db = await this.open();
    const tx = db.transaction(
      ["collections", "collectionMembers", "activityEvents", "meta"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("collections");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Collection was not found.");
      }
      if (record.version !== expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The collection changed since it was loaded.",
        );
      }
      if (record.status === "archived") {
        await tx.done;
        return this.toCollection(db, record);
      }
      const now = this.now();
      const updated: CollectionRecord = {
        ...record,
        status: "archived",
        version: record.version + 1,
        updatedAt: now,
      };
      await store.put(updated);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "collections",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "collection",
          entityId: id,
          event: "collection.archived",
          createdAt: now,
        }),
      );
      await tx.done;
      return this.toCollection(db, updated);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }
}

export interface MockActivityRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly beforeRead?: () => void;
}

export class MockActivityRepository implements ActivityRepository {
  constructor(private readonly options: MockActivityRepositoryOptions) {}

  async list(
    query: {
      entityType?: string;
      entityId?: UUID;
      limit?: number;
      offset?: number;
    } = {},
    signal?: AbortSignal,
  ): Promise<ActivityList> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const parsed = parseContract(
      activityListQuerySchema,
      query,
      "activity query",
    );
    const limit = parsed.limit ?? 100;
    const offset = parsed.offset ?? 0;
    const db = await openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
    const records = await db.getAllFromIndex(
      "activityEvents",
      "by-workspace",
      this.options.workspaceId,
    );
    const filtered = records
      .filter((record) => {
        if (record.workspaceId !== this.options.workspaceId) return false;
        if (
          parsed.entityType !== undefined &&
          parsed.entityId !== undefined &&
          (record.entityType !== parsed.entityType ||
            record.entityId !== parsed.entityId)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const byCreated = b.createdAt.localeCompare(a.createdAt);
        return byCreated !== 0 ? byCreated : a.id.localeCompare(b.id);
      });
    const items = filtered.slice(offset, offset + limit).map((record) =>
      parseContract(
        activityEventSchema,
        {
          id: record.id,
          actorId: record.actorId,
          entityType: record.entityType,
          entityId: record.entityId,
          event: record.event,
          metadata: record.metadata,
          createdAt: record.createdAt,
        },
        "activity event",
      ),
    );
    return { items, total: filtered.length };
  }
}

export type { ActivityEventRecord };
