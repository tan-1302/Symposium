import type { EntityRef, UUID } from "@/domain/contracts";
import { parseContract, SymposiumError } from "@/domain/contracts";
import type { ManualSourceDTO, ManualSourceInput } from "@/domain/sources";
import { manualSourceDtoSchema, manualSourceInputSchema } from "@/domain/sources";

import type { SourceRepository } from "@/application/ports/source-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  DemoDB,
  SourceLinkRecord,
  SourceRecord,
} from "@/adapters/mock/indexeddb/schema";
import type { IDBPDatabase } from "idb";

export interface MockSourceRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
}

function linkKeyFor(
  sourceId: UUID,
  entityRef: EntityRef,
): string {
  return `manual:${sourceId}:${entityRef.type}:${entityRef.id}`;
}

function toManualDto(
  source: SourceRecord,
  link: SourceLinkRecord,
  entityRef: EntityRef,
): ManualSourceDTO {
  return parseContract(
    manualSourceDtoSchema,
    {
      linkKey: link.key,
      id: source.id,
      entityRef,
      title: source.title,
      url: source.url,
      authors: [...source.authors],
      publisher: source.publisher,
      publishedAt: source.publishedAt,
      retrievedAt: source.retrievedAt,
      sourceType: source.sourceType,
      snippet: source.snippet,
      citationKey: link.citationKey,
      visibility: link.visibility,
      revisionId: link.revisionId,
      manual: true,
    },
    "manual source",
  );
}

export class MockSourceRepository implements SourceRepository {
  private readonly createId: () => UUID;

  constructor(private readonly options: MockSourceRepositoryOptions) {
    this.createId = options.createId ?? (() => crypto.randomUUID());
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

  async listManualSources(
    entityRef: EntityRef,
  ): Promise<ManualSourceDTO[]> {
    const db = await this.open();
    await this.assertEntity(db, entityRef);
    const links = await db.getAllFromIndex("sourceLinks", "by-entity", [
      this.options.workspaceId,
      entityRef.type,
      entityRef.id,
    ]);
    const result: ManualSourceDTO[] = [];
    for (const link of links) {
      if (link.revisionId !== null) continue;
      if (link.workspaceId !== this.options.workspaceId) continue;
      const source = await db.get("sources", link.sourceId);
      if (!source || source.workspaceId !== this.options.workspaceId) continue;
      if (source.createdBy !== this.options.userId) continue;
      result.push(toManualDto(source, link, entityRef));
    }
    return result.sort((a, b) => a.title.localeCompare(b.title));
  }

  async createManualSource(
    entityRef: EntityRef,
    input: ManualSourceInput,
  ): Promise<ManualSourceDTO> {
    const parsed = parseContract(
      manualSourceInputSchema,
      input,
      "manual source",
    );
    const db = await this.open();
    const tx = db.transaction(
      ["sources", "sourceLinks", "observations", "connections"],
      "readwrite",
    );
    try {
      const entityStore =
        entityRef.type === "observation"
          ? tx.objectStore("observations")
          : tx.objectStore("connections");
      const entity = await entityStore.get(entityRef.id);
      if (!entity || entity.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Entity was not found.");
      }
      const sourceId = this.createId();
      const source: SourceRecord = {
        id: sourceId,
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
        title: parsed.title,
        url: parsed.url,
        authors: parsed.authors,
        publisher: parsed.publisher,
        publishedAt: parsed.publishedAt,
        retrievedAt: parsed.retrievedAt,
        sourceType: parsed.sourceType,
        snippet: parsed.snippet,
      };
      const link: SourceLinkRecord = {
        key: linkKeyFor(sourceId, entityRef),
        workspaceId: this.options.workspaceId,
        sourceId,
        entityType: entityRef.type,
        entityId: entityRef.id,
        revisionId: null,
        citationKey: parsed.citationKey,
        visibility: "pre_reveal",
      };
      await tx.objectStore("sources").put(source);
      await tx.objectStore("sourceLinks").put(link);
      await tx.done;
      return toManualDto(source, link, entityRef);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already aborted/completed.
      }
      try {
        await tx.done;
      } catch {
        // Expected abort.
      }
      throw error;
    }
  }

  async updateManualSource(
    linkKey: string,
    input: ManualSourceInput,
  ): Promise<ManualSourceDTO> {
    const parsed = parseContract(
      manualSourceInputSchema,
      input,
      "manual source",
    );
    const db = await this.open();
    const tx = db.transaction(["sources", "sourceLinks"], "readwrite");
    try {
      const linkStore = tx.objectStore("sourceLinks");
      const link = await linkStore.get(linkKey);
      if (
        !link ||
        link.workspaceId !== this.options.workspaceId ||
        link.revisionId !== null
      ) {
        throw new SymposiumError(
          "forbidden",
          "Generated research sources are immutable and cannot be edited here.",
        );
      }
      const sourceStore = tx.objectStore("sources");
      const source = await sourceStore.get(link.sourceId);
      if (
        !source ||
        source.workspaceId !== this.options.workspaceId ||
        source.createdBy !== this.options.userId
      ) {
        throw new SymposiumError("not_found", "Source was not found.");
      }
      const updatedSource: SourceRecord = {
        ...source,
        title: parsed.title,
        url: parsed.url,
        authors: parsed.authors,
        publisher: parsed.publisher,
        publishedAt: parsed.publishedAt,
        retrievedAt: parsed.retrievedAt,
        sourceType: parsed.sourceType,
        snippet: parsed.snippet,
      };
      const updatedLink: SourceLinkRecord = {
        ...link,
        citationKey: parsed.citationKey,
      };
      await sourceStore.put(updatedSource);
      await linkStore.put(updatedLink);
      await tx.done;
      return toManualDto(
        updatedSource,
        updatedLink,
        { type: link.entityType, id: link.entityId },
      );
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already aborted/completed.
      }
      try {
        await tx.done;
      } catch {
        // Expected abort.
      }
      throw error;
    }
  }

  async unlinkManualSource(linkKey: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(["sources", "sourceLinks"], "readwrite");
    try {
      const linkStore = tx.objectStore("sourceLinks");
      const link = await linkStore.get(linkKey);
      if (!link || link.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Source link was not found.");
      }
      if (link.revisionId !== null) {
        throw new SymposiumError(
          "forbidden",
          "Generated research sources are immutable and cannot be unlinked here.",
        );
      }
      await linkStore.delete(linkKey);
      const allLinks = await linkStore.getAll();
      const stillReferenced = allLinks.some(
        (item) =>
          item.workspaceId === this.options.workspaceId &&
          item.sourceId === link.sourceId,
      );
      if (!stillReferenced) {
        await tx.objectStore("sources").delete(link.sourceId);
      }
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already aborted/completed.
      }
      try {
        await tx.done;
      } catch {
        // Expected abort.
      }
      throw error;
    }
  }
}
