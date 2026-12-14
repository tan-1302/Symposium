import type { EntityRef, UUID } from "@/domain/contracts";
import { parseContract, SymposiumError } from "@/domain/contracts";
import { parseRichDoc } from "@/domain/content";
import {
  createResearchEntryInputSchema,
  researchEntrySchema,
  updateResearchEntryInputSchema,
  type CreateResearchEntryInput,
  type ResearchEntry,
  type UpdateResearchEntryInput,
} from "@/domain/research";

import type { ResearchRepository } from "@/application/ports/research-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import type {
  DemoDB,
  ResearchEntryRecord,
} from "@/adapters/mock/indexeddb/schema";
import type { IDBPDatabase } from "idb";

export interface MockResearchRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
}

function toDto(record: ResearchEntryRecord): ResearchEntry {
  return parseContract(
    researchEntrySchema,
    {
      id: record.id,
      entityRef: record.entityRef,
      type: record.type,
      content: record.content,
      version: record.version,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      title: record.title,
      safeSummary: record.safeSummary,
    },
    "research entry",
  );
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

  async listEntries(
    entityRef: EntityRef,
  ): Promise<ResearchEntry[]> {
    const db = await this.open();
    await this.assertEntity(db, entityRef);
    const records = await db.getAllFromIndex("researchEntries", "by-entity", [
      this.options.workspaceId,
      entityRef.type,
      entityRef.id,
    ]);
    return records
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(toDto);
  }

  async createEntry(
    input: CreateResearchEntryInput,
  ): Promise<ResearchEntry> {
    const parsed = parseContract(
      createResearchEntryInputSchema,
      input,
      "research entry",
    );
    const content = parseRichDoc(parsed.content);
    const db = await this.open();
    await this.assertEntity(db, parsed.entityRef);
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
    await db.put("researchEntries", record);
    return toDto(record);
  }

  async updateEntry(
    id: UUID,
    input: UpdateResearchEntryInput,
  ): Promise<ResearchEntry> {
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

  async deleteEntry(id: UUID): Promise<void> {
    const db = await this.open();
    const tx = db.transaction("researchEntries", "readwrite");
    try {
      const store = tx.objectStore("researchEntries");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Research entry was not found.");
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
