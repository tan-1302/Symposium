import type { IDBPDatabase } from "idb";

import {
  idempotencyScopeKey,
  mutationOptionsSchema,
  normalizeTags,
  parseContract,
  SymposiumError,
  versionedDeleteInputSchema,
  type IdempotencyOperation,
  type IdempotencyRecord,
  type MutationOptions,
  type UUID,
  type VersionedDeleteOptions,
} from "@/domain/contracts";
import { firstLineOfRichDoc, parseRichDoc } from "@/domain/content";
import {
  KNOWLEDGE_SEARCH_LIMIT,
  archivePreviewSchema,
  archiveResultSchema,
  connectionSchema,
  createConnectionInputSchema,
  createObservationInputSchema,
  graphSnapshotSchema,
  knowledgeSearchQuerySchema,
  knowledgeSearchResultSchema,
  layoutPatchInputSchema,
  observationSchema,
  relationshipFallbackLabel,
  updateConnectionInputSchema,
  updateObservationInputSchema,
  type ArchivePreview,
  type ArchiveResult,
  type Connection,
  type CreateConnectionInput,
  type CreateObservationInput,
  type GraphLayout,
  type GraphSnapshot,
  type GraphViewKey,
  type KnowledgeSearchQuery,
  type KnowledgeSearchResult,
  type LayoutPatchInput,
  type Observation,
  type SearchMatchField,
  type UpdateConnectionInput,
  type UpdateObservationInput,
} from "@/domain/graph";

import type {
  GraphManagementRepository,
  GraphQuery,
} from "@/application/ports/graph-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import {
  toConnectionEntity,
  toGraphLinkDto,
  toGraphNodeDto,
  toLayoutDto,
  toObservationEntity,
} from "@/adapters/mock/indexeddb/mappers";
import type {
  ConnectionMemberRecord,
  ConnectionRecord,
  DemoDB,
  LayoutPositionRecord,
  LayoutRecord,
  ObservationRecord,
} from "@/adapters/mock/indexeddb/schema";
import { hashMutationRequest } from "@/adapters/mock/indexeddb/idempotency";

export interface MockGraphRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
  readonly beforeRead?: () => void;
  /** Demo-only fault injection for layout-write recovery tests. */
  readonly beforeWrite?: () => void;
}

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

function includesText(value: string | null, needle: string): boolean {
  return Boolean(value && value.toLocaleLowerCase().includes(needle));
}

function matchObservation(
  record: ObservationRecord,
  needle: string,
): SearchMatchField[] {
  const fields: SearchMatchField[] = [];
  if (includesText(record.title, needle)) fields.push("title");
  if (includesText(record.safeSummary, needle)) fields.push("safeSummary");
  if (includesText(record.dimension, needle)) fields.push("dimension");
  if (record.tags.some((tag) => includesText(tag, needle))) fields.push("tag");

  const kindTokens =
    record.kind === "observation"
      ? ["observation"]
      : ["self-observation", "self observation"];
  if (kindTokens.some((token) => token.includes(needle))) {
    fields.push("kind");
  }

  return fields;
}

function matchRelationship(
  record: ConnectionRecord,
  needle: string,
): SearchMatchField[] {
  const fields: SearchMatchField[] = [];
  const title = record.title ?? relationshipFallbackLabel(record.kind);
  if (includesText(title, needle)) fields.push("title");
  if (includesText(record.safeSummary, needle)) fields.push("safeSummary");

  const kindTokens =
    record.kind === "connection"
      ? ["connection"]
      : ["self-string", "self string"];
  if (kindTokens.some((token) => token.includes(needle))) {
    fields.push("kind");
  }

  return fields;
}

/** Title-prefix matches rank first; other field matches follow. */
function matchScore(title: string, needle: string): number {
  const normalized = title.toLocaleLowerCase();
  if (normalized.startsWith(needle)) return 0;
  if (normalized.includes(needle)) return 1;
  return 2;
}


export class MockGraphRepository implements GraphManagementRepository {
  private readonly createId: () => UUID;
  private readonly now: () => string;

  constructor(private readonly options: MockGraphRepositoryOptions) {
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return this.options.database.open();
  }

  async getGraph(
    query: GraphQuery = {},
    signal?: AbortSignal,
  ): Promise<GraphSnapshot> {
    abortIfNeeded(signal);
    this.options.beforeRead?.();

    const db = await this.open();
    const workspaceId = this.options.workspaceId;
    const viewKey: GraphViewKey = query.viewKey ?? "canvas";

    const observationRecords = (
      await db.getAllFromIndex("observations", "by-workspace", workspaceId)
    ).filter((record) => record.status !== "archived");
    const connectionRecords = (
      await db.getAllFromIndex("connections", "by-workspace", workspaceId)
    ).filter((record) => record.status !== "archived");

    const activeNodeIds = new Set(observationRecords.map((node) => node.id));
    const relationships = [];

    for (const record of connectionRecords) {
      const verified = await this.verifyMembership(db, record);
      if (verified.memberIds.some((id) => !activeNodeIds.has(id))) {
        throw new SymposiumError(
          "internal",
          "A relationship references an unavailable observation.",
        );
      }
      relationships.push(toGraphLinkDto(verified));
    }

    const linkCounts = new Map<string, number>();
    for (const relationship of relationships) {
      for (const memberId of relationship.memberIds) {
        linkCounts.set(memberId, (linkCounts.get(memberId) ?? 0) + 1);
      }
    }

    const nodes = observationRecords.map((record) =>
      toGraphNodeDto(record, linkCounts.get(record.id) ?? 0),
    );

    const layout = await this.getLayoutRecord(db, viewKey);
    const positions = await db.getAllFromIndex("layoutPositions", "by-layout", [
      workspaceId,
      layout.id,
    ]);

    const snapshot = parseContract(
      graphSnapshotSchema,
      {
        nodes,
        relationships,
        layout: toLayoutDto(
          layout,
          positions.filter((position) =>
            activeNodeIds.has(position.observationId),
          ),
        ),
        counts: { nodes: nodes.length, relationships: relationships.length },
        nextCursor: null,
      },
      "graph snapshot",
    );

    abortIfNeeded(signal);
    return snapshot;
  }

  async getLayout(
    viewKey: GraphViewKey,
    signal?: AbortSignal,
  ): Promise<GraphLayout> {
    abortIfNeeded(signal);
    const db = await this.open();
    const layout = await this.getLayoutRecord(db, viewKey);
    const positions = await db.getAllFromIndex("layoutPositions", "by-layout", [
      this.options.workspaceId,
      layout.id,
    ]);
    return toLayoutDto(layout, positions);
  }

  async patchLayout(
    viewKey: GraphViewKey,
    input: LayoutPatchInput,
    signal?: AbortSignal,
  ): Promise<GraphLayout> {
    abortIfNeeded(signal);
    this.options.beforeWrite?.();
    const patch = parseContract(layoutPatchInputSchema, input, "layout patch");
    const db = await this.open();

    // Ensure this session's layout row exists before the atomic mutation.
    await this.getLayoutRecord(db, viewKey);

    const tx = db.transaction(
      ["layouts", "layoutPositions", "observations"],
      "readwrite",
    );

    try {
      const layoutStore = tx.objectStore("layouts");
      const positionStore = tx.objectStore("layoutPositions");
      const observationStore = tx.objectStore("observations");
      const current = await layoutStore
        .index("by-workspace-user-view")
        .get([this.options.workspaceId, this.options.userId, viewKey]);

      if (!current) {
        throw new SymposiumError("not_found", "Layout was not found.");
      }

      // Version check and every write happen in the same read-write
      // transaction, so concurrent updates serialize instead of overwriting.
      if (current.version !== patch.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The layout changed since it was loaded. Reload and try again.",
        );
      }

      // Validate all referenced observations before writing any position.
      for (const position of patch.positions) {
        const observation = await observationStore.get(position.observationId);
        if (
          !observation ||
          observation.workspaceId !== this.options.workspaceId ||
          observation.status === "archived"
        ) {
          throw new SymposiumError(
            "validation",
            "A layout position references an unknown observation.",
          );
        }
      }

      for (const position of patch.positions) {
        const record: LayoutPositionRecord = {
          key: `${current.id}:${position.observationId}`,
          workspaceId: this.options.workspaceId,
          layoutId: current.id,
          observationId: position.observationId,
          x: position.x,
          y: position.y,
          pinned: position.pinned ?? false,
        };
        await positionStore.put(record);
      }

      const updated: LayoutRecord = {
        ...current,
        viewport: patch.viewport ?? current.viewport,
        version: current.version + 1,
        updatedAt: this.now(),
      };
      await layoutStore.put(updated);
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction may already have completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError; the original failure is re-thrown below.
      }
      throw error;
    }

    return this.getLayout(viewKey, signal);
  }

  async getObservation(
    id: UUID,
    signal?: AbortSignal,
  ): Promise<Observation> {
    abortIfNeeded(signal);
    const db = await this.open();
    const record = await db.get("observations", id);
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Observation was not found.");
    }
    return toObservationEntity(record);
  }

  async createObservation(
    input: CreateObservationInput,
    options: MutationOptions,
  ): Promise<Observation> {
    abortIfNeeded(options.signal);
    const parsed = parseContract(
      createObservationInputSchema,
      input,
      "observation",
    );
    const parsedOptions = parseContract(
      mutationOptionsSchema,
      { idempotencyKey: options.idempotencyKey },
      "idempotency options",
    );

    const rawContext =
      parsed.kind === "self-observation" && parsed.rawContext
        ? parseRichDoc(parsed.rawContext)
        : null;
    const fallback = rawContext ? firstLineOfRichDoc(rawContext) : "";
    const title = parsed.title ?? fallback;
    if (!title) {
      throw new SymposiumError(
        "validation",
        "A Self-Observation requires a title or non-empty raw context.",
      );
    }

    const values =
      parsed.kind === "observation"
        ? {
            kind: "observation" as const,
            origin: "manual" as const,
            title: parsed.title,
            safeSummary: parsed.safeSummary ?? "",
            dimension: parsed.dimension ?? null,
            tags: normalizeTags(parsed.tags ?? []),
          }
        : {
            kind: "self-observation" as const,
            origin: "self_observation" as const,
            title,
            safeSummary: parsed.safeSummary ?? "",
            dimension: parsed.dimension ?? null,
            tags: normalizeTags(parsed.tags ?? []),
            rawContext,
          };

    const requestHash = await hashMutationRequest(values);
    const db = await this.open();
    const operation: IdempotencyOperation = "create:observation";
    const scopeKey = idempotencyScopeKey(
      this.options.workspaceId,
      this.options.userId,
      operation,
      parsedOptions.idempotencyKey,
    );

    const tx = db.transaction(
      ["observations", "idempotency"],
      "readwrite",
    );

    try {
      const observationStore = tx.objectStore("observations");
      const idempotencyStore = tx.objectStore("idempotency");
      const existing = await idempotencyStore.get(scopeKey);

      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SymposiumError(
            "conflict",
            "The idempotency key was already used for a different request.",
          );
        }
        const original = await observationStore.get(existing.resultId);
        if (
          !original ||
          original.workspaceId !== this.options.workspaceId
        ) {
          throw new SymposiumError(
            "internal",
            "The idempotency result could not be loaded.",
          );
        }
        await tx.done;
        return toObservationEntity(original);
      }

      const now = this.now();
      const entity = observationSchema.parse({
        ...values,
        id: this.createId(),
        version: 1,
        status: "draft",
        activeRevisionId: null,
        createdAt: now,
        updatedAt: now,
      });
      const record = {
        ...entity,
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
      } as ObservationRecord;

      await observationStore.put(record);
      const idempotencyRecord: IdempotencyRecord = {
        scopeKey,
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
        operation,
        key: parsedOptions.idempotencyKey,
        requestHash,
        resultId: entity.id,
        createdAt: now,
      };
      await idempotencyStore.put(idempotencyRecord);
      await tx.done;
      return entity;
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

  async getConnection(
    id: UUID,
    signal?: AbortSignal,
  ): Promise<Connection> {
    abortIfNeeded(signal);
    const db = await this.open();
    const record = await db.get("connections", id);
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Relationship was not found.");
    }
    const verified = await this.verifyMembership(db, record);
    return toConnectionEntity(verified);
  }

  async createConnection(
    input: CreateConnectionInput,
    options: MutationOptions,
  ): Promise<Connection> {
    abortIfNeeded(options.signal);
    const parsed = parseContract(
      createConnectionInputSchema,
      input,
      "relationship",
    );
    const parsedOptions = parseContract(
      mutationOptionsSchema,
      { idempotencyKey: options.idempotencyKey },
      "idempotency options",
    );

    if (parsed.kind === "connection" && !parsed.title) {
      throw new SymposiumError(
        "validation",
        "A formal Connection requires a title.",
      );
    }

    const values =
      parsed.kind === "connection"
        ? {
            kind: "connection" as const,
            title: parsed.title,
            safeSummary: parsed.safeSummary ?? "",
            memberIds: parsed.memberIds,
          }
        : {
            kind: "self-string" as const,
            title: parsed.title ?? null,
            safeSummary: parsed.safeSummary ?? "",
            rationale: parsed.rationale,
            style: parsed.style ?? {
              tone: "normal" as const,
              weight: 1,
              dash: "dashed" as const,
            },
            memberIds: parsed.memberIds,
          };

    const requestHash = await hashMutationRequest(values);
    const db = await this.open();
    const operation: IdempotencyOperation = "create:connection";
    const scopeKey = idempotencyScopeKey(
      this.options.workspaceId,
      this.options.userId,
      operation,
      parsedOptions.idempotencyKey,
    );

    const tx = db.transaction(
      ["observations", "connections", "connectionMembers", "idempotency"],
      "readwrite",
    );

    try {
      const connectionStore = tx.objectStore("connections");
      const idempotencyStore = tx.objectStore("idempotency");
      const existing = await idempotencyStore.get(scopeKey);

      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SymposiumError(
            "conflict",
            "The idempotency key was already used for a different request.",
          );
        }
        const original = await connectionStore.get(existing.resultId);
        if (!original || original.workspaceId !== this.options.workspaceId) {
          throw new SymposiumError(
            "internal",
            "The idempotency result could not be loaded.",
          );
        }
        await tx.done;
        return toConnectionEntity(original);
      }

      for (const memberId of values.memberIds) {
        const observation = await tx.objectStore("observations").get(memberId);
        if (
          !observation ||
          observation.workspaceId !== this.options.workspaceId ||
          observation.status === "archived"
        ) {
          throw new SymposiumError(
            "validation",
            "A relationship member was not found in this workspace.",
          );
        }
      }

      const now = this.now();
      const entity: Connection = connectionSchema.parse({
        ...values,
        id: this.createId(),
        version: 1,
        status: "draft",
        activeRevisionId: null,
        createdAt: now,
        updatedAt: now,
      });
      const record = {
        ...entity,
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
      } as ConnectionRecord;

      await connectionStore.put(record);

      for (const [ordinal, observationId] of entity.memberIds.entries()) {
        const member: ConnectionMemberRecord = {
          key: `${entity.id}:${observationId}`,
          workspaceId: this.options.workspaceId,
          connectionId: entity.id,
          observationId,
          ordinal,
        };
        await tx.objectStore("connectionMembers").put(member);
      }

      const idempotencyRecord: IdempotencyRecord = {
        scopeKey,
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
        operation,
        key: parsedOptions.idempotencyKey,
        requestHash,
        resultId: entity.id,
        createdAt: now,
      };
      await idempotencyStore.put(idempotencyRecord);
      await tx.done;
      return entity;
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

  async updateObservation(
    id: UUID,
    input: UpdateObservationInput,
    signal?: AbortSignal,
  ): Promise<Observation> {
    abortIfNeeded(signal);
    const patch = parseContract(
      updateObservationInputSchema,
      input,
      "observation update",
    );
    const db = await this.open();
    const tx = db.transaction("observations", "readwrite");

    try {
      const store = tx.objectStore("observations");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Observation was not found.");
      }
      if (record.status === "archived") {
        throw new SymposiumError(
          "validation",
          "Archived knowledge cannot be edited.",
        );
      }
      if (record.version !== patch.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The observation changed since it was loaded. Reload and try again.",
        );
      }
      if (record.kind === "observation" && patch.rawContext !== undefined) {
        throw new SymposiumError(
          "validation",
          "Only Self-Observations store raw personal context.",
        );
      }

      const rawContext =
        record.kind === "self-observation"
          ? patch.rawContext === undefined
            ? record.rawContext
            : patch.rawContext === null
              ? null
              : parseRichDoc(patch.rawContext)
          : null;

      const base = {
        id: record.id,
        version: record.version + 1,
        title: patch.title ?? record.title,
        safeSummary: patch.safeSummary ?? record.safeSummary,
        dimension:
          patch.dimension === undefined ? record.dimension : patch.dimension,
        tags:
          patch.tags === undefined ? [...record.tags] : normalizeTags(patch.tags),
        status: record.status,
        activeRevisionId: record.activeRevisionId,
        createdAt: record.createdAt,
        updatedAt: this.now(),
      };

      const entity =
        record.kind === "observation"
          ? observationSchema.parse({
              ...base,
              kind: "observation",
              origin: record.origin,
            })
          : observationSchema.parse({
              ...base,
              kind: "self-observation",
              origin: "self_observation",
              rawContext,
            });

      await store.put({
        ...entity,
        workspaceId: this.options.workspaceId,
        createdBy: record.createdBy,
      } as ObservationRecord);
      await tx.done;
      return entity;
    } catch (error) {
      await this.settleFailedTransaction(tx);
      throw error;
    }
  }

  async updateConnection(
    id: UUID,
    input: UpdateConnectionInput,
    signal?: AbortSignal,
  ): Promise<Connection> {
    abortIfNeeded(signal);
    const patch = parseContract(
      updateConnectionInputSchema,
      input,
      "relationship update",
    );
    const db = await this.open();
    const tx = db.transaction(
      ["connections", "connectionMembers", "observations"],
      "readwrite",
    );

    try {
      const connectionStore = tx.objectStore("connections");
      const record = await connectionStore.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Relationship was not found.");
      }
      if (record.status === "archived") {
        throw new SymposiumError(
          "validation",
          "Archived knowledge cannot be edited.",
        );
      }
      if (record.version !== patch.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The relationship changed since it was loaded. Reload and try again.",
        );
      }
      if (record.kind === "connection") {
        if (patch.rationale !== undefined || patch.style !== undefined) {
          throw new SymposiumError(
            "validation",
            "Only Self-Strings store a personal rationale and style.",
          );
        }
        if (patch.title === null) {
          throw new SymposiumError(
            "validation",
            "A formal Connection requires a title.",
          );
        }
      }

      const memberIds = patch.memberIds ?? record.memberIds;
      if (new Set(memberIds).size !== memberIds.length) {
        throw new SymposiumError(
          "validation",
          "Relationship members must be distinct.",
        );
      }
      if (record.kind === "self-string" && memberIds.length !== 2) {
        throw new SymposiumError(
          "validation",
          "A Self-String must connect exactly two nodes.",
        );
      }

      const observationStore = tx.objectStore("observations");
      for (const memberId of memberIds) {
        const member = await observationStore.get(memberId);
        if (
          !member ||
          member.workspaceId !== this.options.workspaceId ||
          member.status === "archived"
        ) {
          throw new SymposiumError(
            "validation",
            "A relationship member was not found in this workspace.",
          );
        }
      }

      const membershipChanged =
        memberIds.length !== record.memberIds.length ||
        memberIds.some(
          (memberId, index) => memberId !== record.memberIds[index],
        );

      const base = {
        id: record.id,
        version: record.version + 1,
        safeSummary: patch.safeSummary ?? record.safeSummary,
        memberIds: [...memberIds],
        status: membershipChanged ? ("draft" as const) : record.status,
        activeRevisionId: membershipChanged ? null : record.activeRevisionId,
        createdAt: record.createdAt,
        updatedAt: this.now(),
      };

      const entity =
        record.kind === "connection"
          ? connectionSchema.parse({
              ...base,
              kind: "connection",
              title: patch.title ?? record.title,
            })
          : connectionSchema.parse({
              ...base,
              kind: "self-string",
              title: patch.title === undefined ? record.title : patch.title,
              rationale: patch.rationale ?? record.rationale,
              style: patch.style ?? record.style,
            });

      if (membershipChanged) {
        const memberStore = tx.objectStore("connectionMembers");
        const keys = await memberStore
          .index("by-connection")
          .getAllKeys([this.options.workspaceId, record.id]);
        for (const key of keys) {
          await memberStore.delete(key);
        }
        for (const [ordinal, observationId] of memberIds.entries()) {
          const member: ConnectionMemberRecord = {
            key: `${record.id}:${observationId}`,
            workspaceId: this.options.workspaceId,
            connectionId: record.id,
            observationId,
            ordinal,
          };
          await memberStore.put(member);
        }
      }

      await connectionStore.put({
        ...entity,
        workspaceId: this.options.workspaceId,
        createdBy: record.createdBy,
      } as ConnectionRecord);
      await tx.done;
      return entity;
    } catch (error) {
      await this.settleFailedTransaction(tx);
      throw error;
    }
  }

  async previewObservationArchive(
    id: UUID,
    signal?: AbortSignal,
  ): Promise<ArchivePreview> {
    abortIfNeeded(signal);
    const db = await this.open();
    const record = await db.get("observations", id);
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Observation was not found.");
    }
    if (record.status === "archived") {
      throw new SymposiumError(
        "validation",
        "This observation is already archived.",
      );
    }

    const incidents = await this.incidentRelationships(db, id);
    const preserved = await this.preservedCounts(db, "observation", id);
    const positions = await db.countFromIndex(
      "layoutPositions",
      "by-observation",
      [this.options.workspaceId, id],
    );

    return parseContract(
      archivePreviewSchema,
      {
        entityType: "observation",
        entityId: record.id,
        version: record.version,
        affectedRelationships: incidents.map((incident) => ({
          id: incident.id,
          kind: incident.kind,
          title: incident.title,
          memberIds: [...incident.memberIds],
        })),
        counts: {
          affectedRelationships: incidents.length,
          preservedResearchEntries: preserved.researchEntries,
          preservedRevisions: preserved.revisions,
          preservedSourceLinks: preserved.sourceLinks,
          preservedLayoutPositions: positions,
        },
      },
      "archive preview",
    );
  }

  async previewConnectionArchive(
    id: UUID,
    signal?: AbortSignal,
  ): Promise<ArchivePreview> {
    abortIfNeeded(signal);
    const db = await this.open();
    const record = await db.get("connections", id);
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Relationship was not found.");
    }
    if (record.status === "archived") {
      throw new SymposiumError(
        "validation",
        "This relationship is already archived.",
      );
    }

    const preserved = await this.preservedCounts(db, "connection", id);

    return parseContract(
      archivePreviewSchema,
      {
        entityType: "connection",
        entityId: record.id,
        version: record.version,
        affectedRelationships: [],
        counts: {
          affectedRelationships: 0,
          preservedResearchEntries: preserved.researchEntries,
          preservedRevisions: preserved.revisions,
          preservedSourceLinks: preserved.sourceLinks,
          preservedLayoutPositions: 0,
        },
      },
      "archive preview",
    );
  }

  /**
   * Archives an Observation and every incidence in one transaction. Ordered
   * membership, research entries, revisions, sources and layout positions are
   * retained; nothing is permanently deleted in this milestone.
   */
  async archiveObservation(
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ArchiveResult> {
    const parsed = parseContract(
      versionedDeleteInputSchema,
      {
        expectedVersion: options.expectedVersion,
        idempotencyKey: options.idempotencyKey,
      },
      "observation archive",
    );
    const db = await this.open();
    const tx = db.transaction(
      ["observations", "connections", "connectionMembers"],
      "readwrite",
    );

    try {
      const observationStore = tx.objectStore("observations");
      const connectionStore = tx.objectStore("connections");
      const record = await observationStore.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Observation was not found.");
      }
      if (record.status === "archived") {
        throw new SymposiumError(
          "conflict",
          "This observation was already archived.",
        );
      }
      if (record.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The observation changed since the preview was loaded. Reload and try again.",
        );
      }

      const memberRows = await tx
        .objectStore("connectionMembers")
        .index("by-observation")
        .getAll([this.options.workspaceId, id]);
      const incidentIds = [
        ...new Set(memberRows.map((row) => row.connectionId)),
      ];
      const archivedRelationshipIds: UUID[] = [];
      const now = this.now();

      for (const connectionId of incidentIds) {
        const connection = await connectionStore.get(connectionId);
        if (
          !connection ||
          connection.workspaceId !== this.options.workspaceId ||
          connection.status === "archived"
        ) {
          continue;
        }
        await connectionStore.put({
          ...connection,
          status: "archived",
          version: connection.version + 1,
          updatedAt: now,
        });
        archivedRelationshipIds.push(connection.id);
      }

      await observationStore.put({
        ...record,
        status: "archived",
        version: record.version + 1,
        updatedAt: now,
      });
      await tx.done;

      return parseContract(
        archiveResultSchema,
        {
          entityType: "observation",
          entityId: record.id,
          version: record.version + 1,
          archivedRelationshipIds,
        },
        "archive result",
      );
    } catch (error) {
      await this.settleFailedTransaction(tx);
      throw error;
    }
  }

  async archiveConnection(
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ArchiveResult> {
    const parsed = parseContract(
      versionedDeleteInputSchema,
      {
        expectedVersion: options.expectedVersion,
        idempotencyKey: options.idempotencyKey,
      },
      "relationship archive",
    );
    const db = await this.open();
    const tx = db.transaction("connections", "readwrite");

    try {
      const store = tx.objectStore("connections");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Relationship was not found.");
      }
      if (record.status === "archived") {
        throw new SymposiumError(
          "conflict",
          "This relationship was already archived.",
        );
      }
      if (record.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The relationship changed since the preview was loaded. Reload and try again.",
        );
      }

      await store.put({
        ...record,
        status: "archived",
        version: record.version + 1,
        updatedAt: this.now(),
      });
      await tx.done;

      return parseContract(
        archiveResultSchema,
        {
          entityType: "connection",
          entityId: record.id,
          version: record.version + 1,
          archivedRelationshipIds: [],
        },
        "archive result",
      );
    } catch (error) {
      await this.settleFailedTransaction(tx);
      throw error;
    }
  }

  /**
   * Local lexical search over safe graph metadata. Raw personal context,
   * revisions and Stage 2 content are never indexed or returned.
   */
  async search(
    query: KnowledgeSearchQuery,
    signal?: AbortSignal,
  ): Promise<KnowledgeSearchResult[]> {
    abortIfNeeded(signal);
    const parsed = parseContract(
      knowledgeSearchQuerySchema,
      query,
      "search query",
    );
    const needle = parsed.text.toLocaleLowerCase();
    const db = await this.open();

    const observations = (
      await db.getAllFromIndex(
        "observations",
        "by-workspace",
        this.options.workspaceId,
      )
    ).filter((record) => record.status !== "archived");
    const connections = (
      await db.getAllFromIndex(
        "connections",
        "by-workspace",
        this.options.workspaceId,
      )
    ).filter((record) => record.status !== "archived");

    const scored: { result: KnowledgeSearchResult; score: number }[] = [];

    for (const record of observations) {
      const matchedFields = matchObservation(record, needle);
      if (matchedFields.length === 0) continue;

      scored.push({
        score: matchScore(record.title, needle),
        result: parseContract(
          knowledgeSearchResultSchema,
          {
            type: "node",
            id: record.id,
            kind: record.kind,
            title: record.title,
            safeSummary: record.safeSummary,
            dimension: record.dimension,
            tags: [...record.tags],
            matchedFields,
          },
          "search result",
        ),
      });
    }

    for (const record of connections) {
      const title = record.title ?? relationshipFallbackLabel(record.kind);
      const matchedFields = matchRelationship(record, needle);
      if (matchedFields.length === 0) continue;

      scored.push({
        score: matchScore(title, needle),
        result: parseContract(
          knowledgeSearchResultSchema,
          {
            type: "relationship",
            id: record.id,
            kind: record.kind,
            title,
            safeSummary: record.safeSummary,
            dimension: null,
            tags: [],
            matchedFields,
          },
          "search result",
        ),
      });
    }

    const results = scored
      .sort(
        (a, b) =>
          a.score - b.score || a.result.title.localeCompare(b.result.title),
      )
      .slice(0, KNOWLEDGE_SEARCH_LIMIT)
      .map((entry) => entry.result);

    abortIfNeeded(signal);
    return results;
  }

  private async settleFailedTransaction(tx: {
    abort(): void;
    done: Promise<unknown>;
  }): Promise<void> {
    try {
      tx.abort();
    } catch {
      // Already completed or aborted.
    }
    try {
      await tx.done;
    } catch {
      // Expected AbortError; the caller re-throws the original failure.
    }
  }

  private async incidentRelationships(
    db: IDBPDatabase<DemoDB>,
    observationId: UUID,
  ): Promise<ConnectionRecord[]> {
    const rows = await db.getAllFromIndex("connectionMembers", "by-observation", [
      this.options.workspaceId,
      observationId,
    ]);
    const incidents: ConnectionRecord[] = [];

    for (const connectionId of new Set(rows.map((row) => row.connectionId))) {
      const record = await db.get("connections", connectionId);
      if (
        record &&
        record.workspaceId === this.options.workspaceId &&
        record.status !== "archived"
      ) {
        incidents.push(record);
      }
    }

    return incidents.sort((a, b) => a.id.localeCompare(b.id));
  }

  private async preservedCounts(
    db: IDBPDatabase<DemoDB>,
    entityType: "observation" | "connection",
    entityId: UUID,
  ): Promise<{
    researchEntries: number;
    revisions: number;
    sourceLinks: number;
  }> {
    const scope: [string, string, string] = [
      this.options.workspaceId,
      entityType,
      entityId,
    ];
    return {
      researchEntries: await db.countFromIndex(
        "researchEntries",
        "by-entity",
        scope,
      ),
      revisions: await db.countFromIndex("revisions", "by-entity", scope),
      sourceLinks: await db.countFromIndex("sourceLinks", "by-entity", scope),
    };
  }

  private async getLayoutRecord(
    db: IDBPDatabase<DemoDB>,
    viewKey: GraphViewKey,
  ): Promise<LayoutRecord> {
    const indexKey: [string, string, string] = [
      this.options.workspaceId,
      this.options.userId,
      viewKey,
    ];
    const existing = await db.getFromIndex(
      "layouts",
      "by-workspace-user-view",
      indexKey,
    );
    if (existing) return existing;

    const layout: LayoutRecord = {
      id: this.createId(),
      workspaceId: this.options.workspaceId,
      userId: this.options.userId,
      viewKey,
      viewport: { x: 0, y: 0, zoom: 1 },
      version: 1,
      updatedAt: this.now(),
    };

    try {
      await db.add("layouts", layout);
      return layout;
    } catch (error) {
      // A concurrent first read may have created the same user/view layout.
      const raced = await db.getFromIndex(
        "layouts",
        "by-workspace-user-view",
        indexKey,
      );
      if (raced) return raced;
      throw error;
    }
  }

  /**
   * Relationship membership is ordered in the join store. A mismatch between
   * the parent member array and the join rows is an integrity failure, not a
   * silent partial render.
   */
  private async verifyMembership(
    db: IDBPDatabase<DemoDB>,
    record: ConnectionRecord,
  ): Promise<ConnectionRecord> {
    const rows = await db.getAllFromIndex("connectionMembers", "by-connection", [
      this.options.workspaceId,
      record.id,
    ]);
    const memberIds = [...rows]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((row) => row.observationId);

    const sameLength = memberIds.length === record.memberIds.length;
    const sameOrder = memberIds.every(
      (memberId, index) => memberId === record.memberIds[index],
    );

    if (!sameLength || !sameOrder) {
      throw new SymposiumError(
        "internal",
        "Relationship membership failed an integrity check.",
      );
    }

    return { ...record, memberIds };
  }
}
