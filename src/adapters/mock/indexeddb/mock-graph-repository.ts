import type { IDBPDatabase } from "idb";

import {
  normalizeTags,
  parseContract,
  SymposiumError,
  type UUID,
} from "@/domain/contracts";
import { firstLineOfRichDoc, parseRichDoc } from "@/domain/content";
import {
  createConnectionInputSchema,
  createObservationInputSchema,
  graphSnapshotSchema,
  layoutPatchInputSchema,
  observationSchema,
  connectionSchema,
  type Connection,
  type CreateConnectionInput,
  type CreateObservationInput,
  type GraphLayout,
  type GraphSnapshot,
  type GraphViewKey,
  type LayoutPatchInput,
  type Observation,
} from "@/domain/graph";

import type {
  GraphQuery,
  GraphRepository,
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

export interface MockGraphRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
  readonly beforeRead?: () => void;
}

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

export class MockGraphRepository implements GraphRepository {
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
    signal?: AbortSignal,
  ): Promise<Observation> {
    abortIfNeeded(signal);
    const parsed = parseContract(
      createObservationInputSchema,
      input,
      "observation",
    );
    const now = this.now();

    let entity: Observation;
    if (parsed.kind === "observation") {
      entity = observationSchema.parse({
        id: this.createId(),
        version: 1,
        kind: "observation",
        origin: "manual",
        title: parsed.title,
        safeSummary: parsed.safeSummary ?? "",
        dimension: parsed.dimension ?? null,
        tags: normalizeTags(parsed.tags ?? []),
        status: "draft",
        activeRevisionId: null,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      const rawContext = parsed.rawContext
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

      entity = observationSchema.parse({
        id: this.createId(),
        version: 1,
        kind: "self-observation",
        origin: "self_observation",
        title,
        safeSummary: parsed.safeSummary ?? "",
        dimension: parsed.dimension ?? null,
        tags: normalizeTags(parsed.tags ?? []),
        status: "draft",
        activeRevisionId: null,
        rawContext: rawContext,
        createdAt: now,
        updatedAt: now,
      });
    }

    const record = {
      ...entity,
      workspaceId: this.options.workspaceId,
      createdBy: this.options.userId,
    } as ObservationRecord;
    const db = await this.open();
    await db.put("observations", record);
    return entity;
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
    signal?: AbortSignal,
  ): Promise<Connection> {
    abortIfNeeded(signal);
    const parsed = parseContract(
      createConnectionInputSchema,
      input,
      "relationship",
    );
    const now = this.now();
    const db = await this.open();

    if (parsed.kind === "connection" && !parsed.title) {
      throw new SymposiumError(
        "validation",
        "A formal Connection requires a title.",
      );
    }

    const tx = db.transaction(
      ["observations", "connections", "connectionMembers"],
      "readwrite",
    );

    for (const memberId of parsed.memberIds) {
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

    const entity: Connection =
      parsed.kind === "connection"
        ? connectionSchema.parse({
            id: this.createId(),
            version: 1,
            kind: "connection",
            title: parsed.title,
            safeSummary: parsed.safeSummary ?? "",
            memberIds: parsed.memberIds,
            status: "draft",
            activeRevisionId: null,
            createdAt: now,
            updatedAt: now,
          })
        : connectionSchema.parse({
            id: this.createId(),
            version: 1,
            kind: "self-string",
            title: parsed.title ?? null,
            safeSummary: parsed.safeSummary ?? "",
            rationale: parsed.rationale,
            style: parsed.style ?? {
              tone: "normal",
              weight: 1,
              dash: "dashed",
            },
            memberIds: parsed.memberIds,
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
    await tx.objectStore("connections").put(record);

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

    await tx.done;
    return entity;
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
