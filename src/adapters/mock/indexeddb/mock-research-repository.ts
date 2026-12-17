import type {
  EntityRef,
  IdempotencyOperation,
  IdempotencyRecord,
  MutationOptions,
  UUID,
  VersionedDeleteOptions,
} from "@/domain/contracts";
import {
  idempotencyScopeKey,
  mutationOptionsSchema,
  parseContract,
  SymposiumError,
  versionedDeleteInputSchema,
} from "@/domain/contracts";
import { parseRichDoc } from "@/domain/content";
import {
  createResearchEntryInputSchema,
  researchEntrySchema,
  researchEntryTypeSchema,
  updateResearchEntryInputSchema,
  type CreateResearchEntryInput,
  type ResearchEntry,
  type ResearchEntryList,
  type ResearchEntryUnavailable,
  type UpdateResearchEntryInput,
} from "@/domain/research";

import type { ResearchRepository } from "@/application/ports/research-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import type {
  DemoDB,
  ResearchEntryRecord,
} from "@/adapters/mock/indexeddb/schema";
import type { IDBPDatabase } from "idb";

import { hashMutationRequest } from "@/adapters/mock/indexeddb/idempotency";

export interface MockResearchRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
  /** Demo-only fault injection for research-save recovery tests. */
  readonly beforeWrite?: () => void;
}

type DtoResult =
  | { readonly ok: true; readonly entry: ResearchEntry }
  | { readonly ok: false; readonly reason: "unsupported_document" | "invalid_record" };

function toDtoResult(record: ResearchEntryRecord): DtoResult {
  try {
    const entry = parseContract(
      researchEntrySchema,
      {
        id: record.id,
        entityRef: record.entityRef,
        type: record.type,
        content: parseRichDoc(record.content),
        version: record.version,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        title: record.title,
        safeSummary: record.safeSummary,
      },
      "research entry",
    );
    return { ok: true, entry };
  } catch {
    // Legacy/unknown rows stay in storage untouched. Never surface their raw
    // content or parser details through errors.
    const reason =
      record.type === "hypothesis" ||
      record.type === "raw_thought" ||
      record.type === "investigation"
        ? "unsupported_document"
        : "invalid_record";
    return { ok: false, reason };
  }
}

function toDto(record: ResearchEntryRecord): ResearchEntry {
  const result = toDtoResult(record);
  if (result.ok) return result.entry;
  throw new SymposiumError(
    "unsupported",
    "A stored research document uses an unsupported structure. It was preserved unchanged.",
  );
}

function assertSupportedRecord(record: ResearchEntryRecord): void {
  if (!toDtoResult(record).ok) {
    throw new SymposiumError(
      "unsupported",
      "A stored research document uses an unsupported structure. It was preserved unchanged.",
    );
  }
}

function toUnavailable(
  record: ResearchEntryRecord,
  fallbackRef: EntityRef,
): ResearchEntryUnavailable | null {
  const result = toDtoResult(record);
  if (result.ok) return null;
  const idOk = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    record.id,
  );
  if (!idOk) return null;
  const entityRefOk =
    record.entityRef &&
    (record.entityRef.type === "observation" ||
      record.entityRef.type === "connection") &&
    typeof record.entityRef.id === "string" &&
    record.entityRef.id === record.entityId;
  const typeResult = researchEntryTypeSchema.safeParse(record.type);
  return {
    id: record.id,
    entityRef: entityRefOk ? record.entityRef : fallbackRef,
    type: typeResult.success ? typeResult.data : null,
    version:
      typeof record.version === "number" &&
      Number.isInteger(record.version) &&
      record.version > 0
        ? record.version
        : null,
    reason: result.reason,
    message:
      result.reason === "unsupported_document"
        ? "This research entry uses a document version or structure this workspace cannot safely display. Its original stored content was left unchanged."
        : "This stored research entry could not be validated and was left unchanged in storage.",
  };
}

export class MockResearchRepository implements ResearchRepository {
  private readonly createId: () => UUID;
  private readonly now: () => string;

  constructor(private readonly options: MockResearchRepositoryOptions) {
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return this.options.database.open();
  }

  private async assertEntity(
    db: IDBPDatabase<DemoDB>,
    ref: EntityRef,
  ): Promise<void> {
    const record =
      ref.type === "observation"
        ? await db.get("observations", ref.id)
        : await db.get("connections", ref.id);
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Entity was not found.");
    }
  }

  async listEntriesWithStatus(
    entityRef: EntityRef,
  ): Promise<ResearchEntryList> {
    const db = await this.open();
    await this.assertEntity(db, entityRef);
    const records = await db.getAllFromIndex("researchEntries", "by-entity", [
      this.options.workspaceId,
      entityRef.type,
      entityRef.id,
    ]);
    const sorted = [...records].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    const entries: ResearchEntry[] = [];
    const unavailable: ResearchEntryUnavailable[] = [];
    for (const record of sorted) {
      const converted = toDtoResult(record);
      if (converted.ok) {
        entries.push(converted.entry);
      } else {
        const item = toUnavailable(record, entityRef);
        if (item) unavailable.push(item);
      }
    }
    unavailable.sort((a, b) => a.id.localeCompare(b.id));
    return { entries, unavailable };
  }

  async listEntries(entityRef: EntityRef): Promise<ResearchEntry[]> {
    const result = await this.listEntriesWithStatus(entityRef);
    return result.entries;
  }

  async createEntry(
    input: CreateResearchEntryInput,
    options: MutationOptions,
  ): Promise<ResearchEntry> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      createResearchEntryInputSchema,
      input,
      "research entry",
    );
    const parsedOptions = parseContract(
      mutationOptionsSchema,
      { idempotencyKey: options.idempotencyKey },
      "idempotency options",
    );
    const content = parseRichDoc(parsed.content);
    const values = {
      entityRef: parsed.entityRef,
      type: parsed.type,
      content,
      title: parsed.title,
    };
    const requestHash = await hashMutationRequest(values);
    const db = await this.open();
    const operation: IdempotencyOperation = "create:research";
    const scopeKey = idempotencyScopeKey(
      this.options.workspaceId,
      this.options.userId,
      operation,
      parsedOptions.idempotencyKey,
    );

    const tx = db.transaction(
      ["researchEntries", "observations", "connections", "idempotency"],
      "readwrite",
    );

    try {
      const researchStore = tx.objectStore("researchEntries");
      const idempotencyStore = tx.objectStore("idempotency");
      const existing = await idempotencyStore.get(scopeKey);

      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SymposiumError(
            "conflict",
            "The idempotency key was already used for a different request.",
          );
        }
        const original = await researchStore.get(existing.resultId);
        if (!original || original.workspaceId !== this.options.workspaceId) {
          throw new SymposiumError(
            "internal",
            "The idempotency result could not be loaded.",
          );
        }
        await tx.done;
        return toDto(original);
      }

      const entityStore =
        parsed.entityRef.type === "observation"
          ? tx.objectStore("observations")
          : tx.objectStore("connections");
      const entity = await entityStore.get(parsed.entityRef.id);
      if (!entity || entity.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Entity was not found.");
      }

      const now = this.now();
      const record: ResearchEntryRecord = {
        id: this.createId(),
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
        entityType: parsed.entityRef.type,
        entityId: parsed.entityRef.id,
        entityRef: parsed.entityRef,
        type: parsed.type,
        content,
        title: parsed.title,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      await researchStore.put(record);

      const idempotencyRecord: IdempotencyRecord = {
        scopeKey,
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
        operation,
        key: parsedOptions.idempotencyKey,
        requestHash,
        resultId: record.id,
        createdAt: now,
      };
      await idempotencyStore.put(idempotencyRecord);
      await tx.done;
      return toDto(record);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  async updateEntry(
    id: UUID,
    input: UpdateResearchEntryInput,
  ): Promise<ResearchEntry> {
    this.options.beforeWrite?.();
    const patch = parseContract(
      updateResearchEntryInputSchema,
      input,
      "research update",
    );
    const content = parseRichDoc(patch.content);
    const db = await this.open();

    const tx = db.transaction("researchEntries", "readwrite");
    try {
      const store = tx.objectStore("researchEntries");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Research entry was not found.");
      }
      assertSupportedRecord(record);
      if (record.version !== patch.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The research entry changed since it was loaded.",
        );
      }

      const updated: ResearchEntryRecord = {
        ...record,
        content,
        title: patch.title ?? record.title,
        version: record.version + 1,
        updatedAt: this.now(),
      };
      await store.put(updated);
      await tx.done;
      return toDto(updated);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  async deleteEntry(id: UUID, options: VersionedDeleteOptions): Promise<void> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      versionedDeleteInputSchema,
      {
        expectedVersion: options.expectedVersion,
        idempotencyKey: options.idempotencyKey,
      },
      "research delete",
    );
    const db = await this.open();
    const tx = db.transaction("researchEntries", "readwrite");
    try {
      const store = tx.objectStore("researchEntries");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Research entry was not found.");
      }
      assertSupportedRecord(record);
      if (record.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The research entry changed since it was loaded.",
        );
      }
      await store.delete(id);
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }
}
