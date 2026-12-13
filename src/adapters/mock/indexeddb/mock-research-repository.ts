import type { EntityRef, UUID } from "@/domain/contracts";
import { parseContract, SymposiumError } from "@/domain/contracts";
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
    _signal?: AbortSignal,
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
    _signal?: AbortSignal,
  ): Promise<ResearchEntry> {
    const parsed = parseContract(
      createResearchEntryInputSchema,
      input,
      "research entry",
    );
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
      content: parsed.content,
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
    _signal?: AbortSignal,
  ): Promise<ResearchEntry> {
    const patch = parseContract(
      updateResearchEntryInputSchema,
      input,
      "research update",
    );
    const db = await this.open();
    const record = await db.get("researchEntries", id);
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
      content: patch.content,
      title: patch.title ?? record.title,
      version: record.version + 1,
      updatedAt: this.now(),
    };
    await db.put("researchEntries", updated);
    return toDto(updated);
  }

  async deleteEntry(id: UUID, _signal?: AbortSignal): Promise<void> {
    const db = await this.open();
    const record = await db.get("researchEntries", id);
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Research entry was not found.");
    }
    await db.delete("researchEntries", id);
  }
}
