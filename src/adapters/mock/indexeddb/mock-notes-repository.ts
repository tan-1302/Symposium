import type { IDBPDatabase } from "idb";

import {
  idempotencyKeySchema,
  idempotencyScopeKey,
  normalizeTags,
  parseContract,
  SymposiumError,
  tagsSchema,
  type EntityRef,
  type IdempotencyOperation,
  type IdempotencyRecord,
  type MutationOptions,
  type UUID,
} from "@/domain/contracts";
import {
  parseRichDoc,
  plainTextFromRichDoc,
  type RichDoc,
} from "@/domain/content";
import {
  archiveNoteInputSchema,
  createNoteInputSchema,
  deleteNoteInputSchema,
  noteListQuerySchema,
  noteSchema,
  noteSummarySchema,
  updateNoteInputSchema,
  type ArchiveNoteInput,
  type CreateNoteInput,
  type DeleteNoteInput,
  type Note,
  type NoteList,
  type NoteListQuery,
  type NoteSummary,
  type UpdateNoteInput,
} from "@/domain/notes";

import type {
  NoteListOptions,
  NotesRepository,
} from "@/application/ports/workspace-repositories";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  DemoDB,
  NoteEntityRecord,
  NoteRecord,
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

export interface MockNotesRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
  /** Demo-only fault injection for save recovery verification. */
  readonly beforeWrite?: () => void;
  readonly beforeRead?: () => void;
  /** Demo-only deterministic barrier for in-flight pagination verification. */
  readonly beforeReadWait?: () => Promise<void> | void;
}

function compareNotes(a: NoteRecord, b: NoteRecord): number {
  const byUpdated = b.updatedAt.localeCompare(a.updatedAt);
  return byUpdated !== 0 ? byUpdated : a.id.localeCompare(b.id);
}

function toEntityRefs(records: readonly NoteEntityRecord[]): EntityRef[] {
  return sortEntityRefs(
    records.map((record) => ({
      type: record.entityType,
      id: record.entityId,
    })),
  );
}

function toNote(
  record: NoteRecord,
  entities: readonly EntityRef[],
): Note {
  const content = parseRichDoc(record.content);
  return parseContract(
    noteSchema,
    {
      id: record.id,
      title: record.title,
      content,
      tags: record.tags,
      status: record.status,
      version: record.version,
      entities,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    },
    "note",
  );
}

function toSummary(
  record: NoteRecord,
  entities: readonly EntityRef[],
): NoteSummary {
  return parseContract(
    noteSummarySchema,
    {
      id: record.id,
      title: record.title,
      tags: record.tags,
      status: record.status,
      version: record.version,
      entities,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      plainTextPreview: record.plainText.slice(0, 200),
    },
    "note summary",
  );
}

export class MockNotesRepository implements NotesRepository {
  private readonly createId: () => UUID;
  private readonly now: () => string;

  constructor(private readonly options: MockNotesRepositoryOptions) {
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
  }

  private async entityRefsFor(
    db: IDBPDatabase<DemoDB>,
    noteId: UUID,
  ): Promise<EntityRef[]> {
    const links = await db.getAllFromIndex("noteEntities", "by-note", [
      this.options.workspaceId,
      noteId,
    ]);
    return toEntityRefs(links);
  }

  async list(
    query: NoteListOptions = {},
    signal?: AbortSignal,
  ): Promise<NoteList> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    await this.options.beforeReadWait?.();
    abortIfAborted(signal);
    const parsedQuery = parseContract(noteListQuerySchema, query, "note query");
    const normalized = this.normalizeQuery(parsedQuery);
    const db = await this.open();
    const tx = db.transaction(["notes", "noteEntities", "meta"], "readonly");
    try {
      const metaStore = tx.objectStore("meta") as unknown as MetaStoreLike;
      const revision = await readDatasetRevision(
        metaStore,
        this.options.workspaceId,
        "notes",
      );
      const noteStore = tx.objectStore("notes");
      const linkStore = tx.objectStore("noteEntities");
      const records = await noteStore
        .index("by-workspace")
        .getAll(this.options.workspaceId);

      const q = normalized.q?.toLowerCase() ?? null;
      const tag = normalized.tag?.toLowerCase() ?? null;
      const status = normalized.status ?? "active";
      const links =
        normalized.entityType && normalized.entityId
          ? await linkStore.index("by-entity").getAll([
              this.options.workspaceId,
              normalized.entityType,
              normalized.entityId,
            ])
          : null;
      const entityNoteIds = links
        ? new Set(links.map((link) => link.noteId))
        : null;
      const limit = normalized.limit ?? 50;
      const offset = normalized.offset ?? 0;

      const filtered = records
        .filter((record) => {
          if (record.workspaceId !== this.options.workspaceId) return false;
          if (status !== "all" && record.status !== status) return false;
          if (entityNoteIds && !entityNoteIds.has(record.id)) return false;
          if (
            tag &&
            !record.tags.some((candidate) => candidate.toLowerCase() === tag)
          ) {
            return false;
          }
          if (q) {
            const haystack = [
              record.title,
              record.plainText,
              record.tags.join(" "),
            ]
              .join(" ")
              .toLowerCase();
            if (!haystack.includes(q)) return false;
          }
          return true;
        })
        .sort(compareNotes);

      const page = filtered.slice(offset, offset + limit);
      const items: NoteSummary[] = [];
      for (const record of page) {
        const noteLinks = await linkStore
          .index("by-note")
          .getAll([this.options.workspaceId, record.id]);
        items.push(toSummary(record, toEntityRefs(noteLinks)));
      }
      await tx.done;
      return { items, total: filtered.length, revision };
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  private normalizeQuery(query: NoteListQuery): NoteListQuery {
    if ((query.entityType !== undefined) !== (query.entityId !== undefined)) {
      throw new SymposiumError(
        "validation",
        "entityType and entityId must be provided together.",
      );
    }
    return {
      ...query,
      q: query.q?.trim() ? query.q.trim() : undefined,
      tag: query.tag?.trim() ? query.tag.trim() : undefined,
    };
  }

  async get(id: UUID, signal?: AbortSignal): Promise<Note> {
    abortIfAborted(signal);
    this.options.beforeRead?.();
    const noteId = parseContract(
      noteSchema.shape.id,
      id,
      "note id",
    );
    const db = await this.open();
    const record = await db.get("notes", noteId);
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Note was not found.");
    }
    return toNote(record, await this.entityRefsFor(db, record.id));
  }

  async create(
    input: CreateNoteInput,
    options: MutationOptions,
  ): Promise<Note> {
    this.options.beforeWrite?.();
    const parsed = parseContract(createNoteInputSchema, input, "note");
    const key = parseContract(
      idempotencyKeySchema,
      options?.idempotencyKey,
      "idempotency key",
    );
    const content = parseRichDoc(parsed.content);
    const tags = parseContract(
      tagsSchema,
      normalizeTags(parsed.tags ?? []),
      "note tags",
    );
    const entities = parseEntityRefs(parsed.entities ?? []);
    const requestHash = await hashMutationRequest({
      operation: "create:note",
      workspaceId: this.options.workspaceId,
      input: {
        title: parsed.title,
        content,
        tags,
        entities,
      },
    });
    const operation: IdempotencyOperation = "create:note";
    const scopeKey = idempotencyScopeKey(
      this.options.workspaceId,
      this.options.userId,
      operation,
      key,
    );
    const db = await this.open();
    const tx = db.transaction(
      [
        "notes",
        "noteEntities",
        "observations",
        "connections",
        "idempotency",
        "activityEvents",
        "meta",
      ],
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
        const original = await tx.objectStore("notes").get(existing.resultId);
        if (!original || original.workspaceId !== this.options.workspaceId) {
          throw new SymposiumError(
            "internal",
            "The idempotency result could not be loaded.",
          );
        }
        const originalLinks = await tx
          .objectStore("noteEntities")
          .index("by-note")
          .getAll([this.options.workspaceId, original.id]);
        await tx.done;
        return toNote(original, toEntityRefs(originalLinks));
      }

      await assertEntityRefsExist(
        async (ref) =>
          ref.type === "observation"
            ? await tx.objectStore("observations").get(ref.id)
            : await tx.objectStore("connections").get(ref.id),
        this.options.workspaceId,
        entities,
      );

      const now = this.now();
      const record: NoteRecord = {
        id: this.createId(),
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
        title: parsed.title,
        content,
        plainText: plainTextFromRichDoc(content),
        tags,
        status: "active",
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      await tx.objectStore("notes").put(record);
      const entityStore = tx.objectStore("noteEntities");
      for (const ref of entities) {
        await entityStore.put({
          key: entityLinkKey(record.id, ref),
          workspaceId: this.options.workspaceId,
          noteId: record.id,
          entityType: ref.type,
          entityId: ref.id,
        } satisfies NoteEntityRecord);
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
        "notes",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "note",
          entityId: record.id,
          event: "note.created",
          metadata: { entityCount: entities.length },
          createdAt: now,
        }),
      );
      await tx.done;
      return toNote(record, sortEntityRefs(entities));
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async update(id: UUID, input: UpdateNoteInput): Promise<Note> {
    this.options.beforeWrite?.();
    const noteId = parseContract(noteSchema.shape.id, id, "note id");
    const patch = parseContract(updateNoteInputSchema, input, "note update");
    const content: RichDoc | null =
      patch.content !== undefined ? parseRichDoc(patch.content) : null;
    const tags =
      patch.tags !== undefined
        ? parseContract(
            tagsSchema,
            normalizeTags(patch.tags),
            "note tags",
          )
        : null;
    const entities =
      patch.entities !== undefined ? parseEntityRefs(patch.entities) : null;
    const db = await this.open();
    const tx = db.transaction(
      ["notes", "noteEntities", "observations", "connections", "activityEvents", "meta"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("notes");
      const record = await store.get(noteId);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Note was not found.");
      }
      if (record.version !== patch.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The note changed since it was loaded.",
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

      const now = this.now();
      const updated: NoteRecord = {
        ...record,
        title: patch.title ?? record.title,
        content: content ?? record.content,
        plainText: content
          ? plainTextFromRichDoc(content)
          : record.plainText,
        tags: tags ?? record.tags,
        status: patch.status ?? record.status,
        version: record.version + 1,
        updatedAt: now,
      };
      await store.put(updated);

      let finalEntities: EntityRef[];
      if (entities) {
        const linkStore = tx.objectStore("noteEntities");
        const existingKeys = await linkStore
          .index("by-note")
          .getAllKeys([this.options.workspaceId, noteId]);
        for (const key of existingKeys) {
          await linkStore.delete(key);
        }
        for (const ref of entities) {
          await linkStore.put({
            key: entityLinkKey(noteId, ref),
            workspaceId: this.options.workspaceId,
            noteId,
            entityType: ref.type,
            entityId: ref.id,
          } satisfies NoteEntityRecord);
        }
        finalEntities = sortEntityRefs(entities);
      } else {
        finalEntities = toEntityRefs(
          await tx
            .objectStore("noteEntities")
            .index("by-note")
            .getAll([this.options.workspaceId, noteId]),
        );
      }

      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "notes",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "note",
          entityId: noteId,
          event: "note.updated",
          metadata: {
            contentChanged: patch.content !== undefined,
            statusChanged: patch.status !== undefined,
            entitiesChanged: patch.entities !== undefined,
          },
          createdAt: now,
        }),
      );
      await tx.done;
      return toNote(updated, finalEntities);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async archive(id: UUID, input: ArchiveNoteInput): Promise<Note> {
    this.options.beforeWrite?.();
    const noteId = parseContract(noteSchema.shape.id, id, "note id");
    const parsed = parseContract(
      archiveNoteInputSchema,
      input,
      "note archive",
    );
    const db = await this.open();
    const tx = db.transaction(
      ["notes", "noteEntities", "activityEvents", "meta"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("notes");
      const record = await store.get(noteId);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Note was not found.");
      }
      if (record.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The note changed since it was loaded.",
        );
      }
      const links = await tx
        .objectStore("noteEntities")
        .index("by-note")
        .getAll([this.options.workspaceId, noteId]);
      const entities = toEntityRefs(links);
      if (record.status === "archived") {
        await tx.done;
        return toNote(record, entities);
      }
      const now = this.now();
      const updated: NoteRecord = {
        ...record,
        status: "archived",
        version: record.version + 1,
        updatedAt: now,
      };
      await store.put(updated);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "notes",
        now,
      );
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "note",
          entityId: noteId,
          event: "note.archived",
          createdAt: now,
        }),
      );
      await tx.done;
      return toNote(updated, entities);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  /**
   * Permanent, owner/workspace-scoped deletion of a note. Cascades the note's
   * entity association rows, private attachments (metadata, bytes and pending
   * cleanup rows), its idempotency results and its activity events. Linked
   * observations, connections and other notes are never touched.
   */
  async delete(id: UUID, input: DeleteNoteInput): Promise<void> {
    this.options.beforeWrite?.();
    const noteId = parseContract(noteSchema.shape.id, id, "note id");
    const parsed = parseContract(deleteNoteInputSchema, input, "note delete");
    const db = await this.open();
    const tx = db.transaction(
      [
        "notes",
        "noteEntities",
        "attachments",
        "attachmentCleanup",
        "idempotency",
        "activityEvents",
        "meta",
      ],
      "readwrite",
    );
    try {
      const store = tx.objectStore("notes");
      const record = await store.get(noteId);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Note was not found.");
      }
      if (record.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The note changed since it was loaded.",
        );
      }

      const linkStore = tx.objectStore("noteEntities");
      const linkKeys = await linkStore
        .index("by-note")
        .getAllKeys([this.options.workspaceId, noteId]);
      for (const key of linkKeys) {
        await linkStore.delete(key);
      }

      const attachmentStore = tx.objectStore("attachments");
      const attachments = await attachmentStore
        .index("by-entity")
        .getAll([this.options.workspaceId, "note", noteId]);
      const cleanupStore = tx.objectStore("attachmentCleanup");
      for (const attachment of attachments) {
        const cleanupKeys = await cleanupStore
          .index("by-attachment")
          .getAllKeys([this.options.workspaceId, attachment.id]);
        for (const key of cleanupKeys) {
          await cleanupStore.delete(key);
        }
        await attachmentStore.delete(attachment.id);
      }

      const idempotencyStore = tx.objectStore("idempotency");
      const idempotencyRecords = await idempotencyStore
        .index("by-workspace")
        .getAll(this.options.workspaceId);
      for (const idempotencyRecord of idempotencyRecords) {
        if (idempotencyRecord.resultId === noteId) {
          await idempotencyStore.delete(idempotencyRecord.scopeKey);
        }
      }

      const activityStore = tx.objectStore("activityEvents");
      const activityKeys = await activityStore
        .index("by-entity")
        .getAllKeys([this.options.workspaceId, "note", noteId]);
      for (const key of activityKeys) {
        await activityStore.delete(key);
      }

      await store.delete(noteId);
      await bumpDatasetRevision(
        tx.objectStore("meta") as unknown as MetaStoreLike,
        this.options.workspaceId,
        "notes",
        this.now(),
      );
      await tx.done;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }
}
