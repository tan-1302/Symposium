import type {
  EntityRef,
  IdempotencyOperation,
  IdempotencyRecord,
  MutationOptions,
  UUID,
  VersionedDeleteOptions,
} from "@/domain/contracts";
import {
  UUID_PATTERN,
  idempotencyKeySchema,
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
  type ResearchCreationResolution,
  type ResearchEntry,
  type ResearchEntryList,
  type ResearchEntryUnavailable,
  type UpdateResearchEntryInput,
} from "@/domain/research";

import type { ResearchRepository } from "@/application/ports/research-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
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

type KnownResearchEntryType = "hypothesis" | "raw_thought" | "investigation";

function isKnownResearchType(value: unknown): value is KnownResearchEntryType {
  return (
    value === "hypothesis" ||
    value === "raw_thought" ||
    value === "investigation"
  );
}

function toDtoResult(record: ResearchEntryRecord): DtoResult {
  if (!record || typeof record !== "object") {
    return { ok: false, reason: "invalid_record" };
  }
  try {
    let content: ReturnType<typeof parseRichDoc>;
    try {
      content = parseRichDoc(record.content);
    } catch {
      return {
        ok: false,
        reason: isKnownResearchType(record.type)
          ? "unsupported_document"
          : "invalid_record",
      };
    }
    const entry = parseContract(
      researchEntrySchema,
      {
        id: record.id,
        entityRef: record.entityRef,
        type: record.type,
        content,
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
    // Legacy/unknown or malformed rows stay in storage untouched. Never surface
    // their raw content or parser details through errors.
    return { ok: false, reason: "invalid_record" };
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
  if (!record || typeof record !== "object") return null;
  const result = toDtoResult(record);
  if (result.ok) return null;
  const candidate = record as Partial<ResearchEntryRecord> & {
    readonly entityRef?: unknown;
    readonly entityId?: unknown;
  };
  if (typeof candidate.id !== "string" || !UUID_PATTERN.test(candidate.id)) {
    return null;
  }
  const entityCandidate =
    typeof candidate.entityRef === "object" && candidate.entityRef !== null
      ? (candidate.entityRef as { type?: unknown; id?: unknown })
      : null;
  const entityRefOk =
    entityCandidate !== null &&
    (entityCandidate.type === "observation" ||
      entityCandidate.type === "connection") &&
    typeof entityCandidate.id === "string" &&
    entityCandidate.id === candidate.entityId;
  const typeResult =
    typeof candidate.type === "string"
      ? researchEntryTypeSchema.safeParse(candidate.type)
      : null;
  return {
    id: candidate.id,
    entityRef: entityRefOk
      ? { type: entityCandidate.type as EntityRef["type"], id: entityCandidate.id as string }
      : fallbackRef,
    type: typeResult?.success ? typeResult.data : null,
    version:
      typeof candidate.version === "number" &&
      Number.isInteger(candidate.version) &&
      candidate.version > 0
        ? candidate.version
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
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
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
    const entries: ResearchEntry[] = [];
    const unavailable: ResearchEntryUnavailable[] = [];
    for (const record of records) {
      const converted = toDtoResult(record);
      if (converted.ok) {
        entries.push(converted.entry);
      } else {
        const item = toUnavailable(record, entityRef);
        if (item) unavailable.push(item);
      }
    }
    entries.sort((a, b) => {
      const byUpdated = b.updatedAt.localeCompare(a.updatedAt);
      return byUpdated !== 0 ? byUpdated : a.id.localeCompare(b.id);
    });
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

  async resolveCreateEntry(
    idempotencyKey: string,
  ): Promise<ResearchCreationResolution> {
    const parsedKey = parseContract(
      idempotencyKeySchema,
      idempotencyKey,
      "idempotency key",
    );
    const db = await this.open();
    const operation: IdempotencyOperation = "create:research";
    const scopeKey = idempotencyScopeKey(
      this.options.workspaceId,
      this.options.userId,
      operation,
      parsedKey,
    );
    const tx = db.transaction(["idempotency", "researchEntries"], "readonly");
    try {
      const record = await tx.objectStore("idempotency").get(scopeKey);
      if (!record) {
        await tx.done;
        return { status: "unused" };
      }
      if (
        record.operation !== operation ||
        record.workspaceId !== this.options.workspaceId ||
        record.userId !== this.options.userId ||
        record.key !== parsedKey
      ) {
        await tx.done;
        return { status: "unused" };
      }
      const original = await tx
        .objectStore("researchEntries")
        .get(record.resultId);
      await tx.done;
      if (!original || original.workspaceId !== this.options.workspaceId) {
        return { status: "missing", entryId: record.resultId };
      }
      const converted = toDtoResult(original);
      if (!converted.ok) {
        return { status: "unavailable", entryId: record.resultId };
      }
      return { status: "created", entry: converted.entry };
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
