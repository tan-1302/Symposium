import type { IDBPDatabase } from "idb";

import {
  LIMITS,
  idempotencyScopeKey,
  mutationOptionsSchema,
  normalizeTags,
  parseContract,
  SymposiumError,
  uuidSchema,
  versionedDeleteInputSchema,
  type IdempotencyOperation,
  type IdempotencyRecord,
  type MutationOptions,
  type UUID,
  type VersionedDeleteOptions,
} from "@/domain/contracts";
import { firstLineOfRichDoc, parseRichDoc } from "@/domain/content";
import { isGenerationJobActive } from "@/domain/generation";
import {
  GRAPH_PAGE_DEFAULT_LIMIT,
  KNOWLEDGE_SEARCH_LIMIT,
  archivePreviewSchema,
  archiveResultSchema,
  connectionSchema,
  createConnectionInputSchema,
  createObservationInputSchema,
  graphQuerySchema,
  graphSnapshotSchema,
  knowledgeSearchQuerySchema,
  knowledgeSearchResultSchema,
  layoutPatchInputSchema,
  observationDeletePreviewSchema,
  observationDeleteResultSchema,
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
  type GraphLinkDTO,
  type GraphNodeDTO,
  type GraphSnapshot,
  type GraphViewKey,
  type KnowledgeSearchQuery,
  type KnowledgeSearchResult,
  type LayoutPatchInput,
  type Observation,
  type ObservationDeletePreview,
  type ObservationDeleteResult,
  type SearchMatchField,
  type UpdateConnectionInput,
  type UpdateObservationInput,
} from "@/domain/graph";

import type {
  GraphManagementRepository,
  GraphQuery,
} from "@/application/ports/graph-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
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
  /** Async demo-only barrier used to exercise pending-read concurrency. */
  readonly beforeReadWait?: () => Promise<void>;
  /** Demo-only fault injection for layout-write recovery tests. */
  readonly beforeWrite?: () => void;
}

const ACTIVE_STATUSES = ["draft", "ready"] as const;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CursorKey {
  readonly updatedAt: string;
  readonly id: string;
}

type CursorStream =
  | { readonly kind: "open" }
  | { readonly kind: "after"; readonly key: CursorKey }
  | { readonly kind: "exhausted" };

interface GraphCursorState {
  readonly viewKey: GraphViewKey;
  readonly node: CursorStream;
  readonly relationship: CursorStream;
}

interface CursorHandle {
  readonly value: unknown;
  continue(): Promise<CursorHandle | null>;
}

interface CursorSource {
  openCursor(
    range: IDBKeyRange | null,
    direction?: IDBCursorDirection,
  ): Promise<CursorHandle | null>;
  count(range?: IDBKeyRange): Promise<number>;
}

type CursorStoreName = "observations" | "connections";

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

function cursorKeyPart(key: CursorKey | null): string {
  return key ? `a:${key.updatedAt},${key.id}` : "x";
}

function encodeGraphCursor(
  workspaceId: UUID,
  userId: UUID,
  state: GraphCursorState,
): string {
  const encoded = [
    "v1",
    `w=${workspaceId}`,
    `a=${userId}`,
    `k=${state.viewKey}`,
    `n=${state.node.kind === "after" ? cursorKeyPart(state.node.key) : state.node.kind === "exhausted" ? "x" : "o"}`,
    `r=${state.relationship.kind === "after" ? cursorKeyPart(state.relationship.key) : state.relationship.kind === "exhausted" ? "x" : "o"}`,
  ].join("|");
  if (encoded.length > LIMITS.cursor) {
    throw new SymposiumError(
      "internal",
      "A graph cursor exceeded the configured size limit.",
    );
  }
  return encoded;
}

function parseCursorStream(raw: string, field: string): CursorStream {
  if (raw === "o") return { kind: "open" };
  if (raw === "x") return { kind: "exhausted" };
  if (!raw.startsWith("a:")) {
    throw new SymposiumError("validation", `The graph cursor ${field} is invalid.`);
  }
  const body = raw.slice(2);
  const separator = body.indexOf(",");
  const updatedAt = separator >= 0 ? body.slice(0, separator) : "";
  const id = separator >= 0 ? body.slice(separator + 1) : "";
  if (
    !updatedAt ||
    Number.isNaN(Date.parse(updatedAt)) ||
    !UUID_PATTERN.test(id)
  ) {
    throw new SymposiumError("validation", `The graph cursor ${field} is invalid.`);
  }
  return { kind: "after", key: { updatedAt, id } };
}

function decodeGraphCursor(
  raw: string | null | undefined,
  workspaceId: UUID,
  userId: UUID,
  viewKey: GraphViewKey,
): GraphCursorState {
  if (!raw) {
    return {
      viewKey,
      node: { kind: "open" },
      relationship: { kind: "open" },
    };
  }
  if (raw.length > LIMITS.cursor) {
    throw new SymposiumError(
      "validation",
      "The graph cursor is invalid. Reload the first page.",
    );
  }
  const parts = raw.split("|");
  if (parts.length !== 6 || parts[0] !== "v1") {
    throw new SymposiumError(
      "validation",
      "The graph cursor is invalid. Reload the first page.",
    );
  }
  const fields = new Map<string, string>();
  for (const part of parts.slice(1)) {
    const separator = part.indexOf("=");
    if (separator <= 0) {
      throw new SymposiumError(
        "validation",
        "The graph cursor is invalid. Reload the first page.",
      );
    }
    fields.set(part.slice(0, separator), part.slice(separator + 1));
  }
  if (
    fields.get("w") !== workspaceId ||
    fields.get("a") !== userId ||
    fields.get("k") !== viewKey
  ) {
    throw new SymposiumError(
      "validation",
      "The graph cursor does not belong to this workspace, actor or view.",
    );
  }
  const nodeRaw = fields.get("n");
  const relationshipRaw = fields.get("r");
  if (nodeRaw === undefined || relationshipRaw === undefined) {
    throw new SymposiumError(
      "validation",
      "The graph cursor is invalid. Reload the first page.",
    );
  }
  return {
    viewKey,
    node: parseCursorStream(nodeRaw, "node"),
    relationship: parseCursorStream(relationshipRaw, "relationship"),
  };
}

function compareDescending(left: CursorKey, right: CursorKey): number {
  if (left.updatedAt !== right.updatedAt) {
    return left.updatedAt < right.updatedAt ? 1 : -1;
  }
  if (left.id === right.id) return 0;
  return left.id < right.id ? 1 : -1;
}

function cursorRange(
  prefix: readonly (string | number)[],
  after: CursorKey | undefined,
): IDBKeyRange {
  const lower = [...prefix, "", ""];
  const upper = after
    ? [...prefix, after.updatedAt, after.id]
    : [...prefix, "\uffff", "\uffff"];
  return IDBKeyRange.bound(lower, upper, false, Boolean(after));
}

function graphStoreIndex(
  tx: { objectStore(name: string): unknown },
  storeName: CursorStoreName,
  indexName: string,
): CursorSource {
  const store = tx.objectStore(storeName) as {
    index(name: string): unknown;
  };
  return store.index(indexName) as CursorSource;
}

async function collectActivePage<T extends CursorKey>(
  db: IDBPDatabase<DemoDB>,
  storeName: CursorStoreName,
  indexName: string,
  workspaceId: UUID,
  prefixExtra: readonly string[],
  stream: CursorStream,
  limit: number,
): Promise<{
  readonly records: T[];
  readonly last: CursorKey | null;
  readonly hasMore: boolean;
}> {
  if (stream.kind === "exhausted") {
    return { records: [], last: null, hasMore: false };
  }
  const after = stream.kind === "after" ? stream.key : undefined;
  const tx = db.transaction(storeName, "readonly");
  const index = graphStoreIndex(tx, storeName, indexName);

  interface StreamHead {
    cursor: CursorHandle;
    key: CursorKey;
  }
  const heads: StreamHead[] = [];
  for (const status of ACTIVE_STATUSES) {
    const prefix = [workspaceId, status, ...prefixExtra];
    const opened = await index.openCursor(cursorRange(prefix, after), "prev");
    if (opened) {
      const record = opened.value as T;
      heads.push({
        cursor: opened,
        key: { updatedAt: record.updatedAt, id: record.id },
      });
    }
  }

  const records: T[] = [];
  while (records.length < limit && heads.length > 0) {
    let bestIndex = 0;
    for (let indexPosition = 1; indexPosition < heads.length; indexPosition += 1) {
      if (
        compareDescending(
          heads[indexPosition]!.key,
          heads[bestIndex]!.key,
        ) < 0
      ) {
        bestIndex = indexPosition;
      }
    }
    const chosen = heads[bestIndex]!;
    const record = chosen.cursor.value as T;
    records.push(record);
    const nextCursor = await chosen.cursor.continue();
    if (nextCursor) {
      const nextRecord = nextCursor.value as T;
      heads[bestIndex] = {
        cursor: nextCursor,
        key: { updatedAt: nextRecord.updatedAt, id: nextRecord.id },
      };
    } else {
      heads.splice(bestIndex, 1);
    }
  }

  await tx.done;
  const lastRecord = records[records.length - 1];
  return {
    records,
    last: lastRecord
      ? { updatedAt: lastRecord.updatedAt, id: lastRecord.id }
      : null,
    hasMore: heads.length > 0,
  };
}

async function countActiveIndex(
  db: IDBPDatabase<DemoDB>,
  storeName: CursorStoreName,
  indexName: string,
  workspaceId: UUID,
  prefixExtra: readonly string[] = [],
): Promise<number> {
  const tx = db.transaction(storeName, "readonly");
  const index = graphStoreIndex(tx, storeName, indexName);
  let total = 0;
  for (const status of ACTIVE_STATUSES) {
    const prefix = [workspaceId, status, ...prefixExtra];
    total += await index.count(
      IDBKeyRange.bound(
        [...prefix, "", ""],
        [...prefix, "\uffff", "\uffff"],
      ),
    );
  }
  await tx.done;
  return total;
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
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
  }

  async getGraph(
    query: GraphQuery = {},
    signal?: AbortSignal,
  ): Promise<GraphSnapshot> {
    abortIfNeeded(signal);
    this.options.beforeRead?.();
    await this.options.beforeReadWait?.();
    abortIfNeeded(signal);

    const parsedQuery = parseContract(graphQuerySchema, query, "graph query");
    const db = await this.open();
    const workspaceId = this.options.workspaceId;
    const viewKey: GraphViewKey = parsedQuery.viewKey ?? "canvas";
    const limit = parsedQuery.limit ?? GRAPH_PAGE_DEFAULT_LIMIT;
    const cursorState = decodeGraphCursor(
      parsedQuery.cursor,
      workspaceId,
      this.options.userId,
      viewKey,
    );
    const isSphere = viewKey === "sphere";

    const [totalNodes, totalRelationships] = await Promise.all([
      countActiveIndex(
        db,
        "observations",
        "by-workspace-status-updated",
        workspaceId,
      ),
      countActiveIndex(
        db,
        "connections",
        "by-workspace-status-updated",
        workspaceId,
      ),
    ]);

    const observationCache = new Map<string, ObservationRecord>();
    const loadActiveObservation = async (
      id: UUID,
    ): Promise<ObservationRecord> => {
      const cached = observationCache.get(id);
      if (cached) return cached;
      const record = await db.get("observations", id);
      if (
        !record ||
        record.workspaceId !== workspaceId ||
        record.status === "archived"
      ) {
        throw new SymposiumError(
          "internal",
          "A relationship references an unavailable observation.",
        );
      }
      observationCache.set(id, record);
      return record;
    };

    const countIncidentLinks = async (observationId: UUID): Promise<number> => {
      const rows = await db.getAllFromIndex(
        "connectionMembers",
        "by-observation",
        [workspaceId, observationId],
      );
      const connectionIds = new Set(rows.map((row) => row.connectionId));
      let count = 0;
      for (const connectionId of connectionIds) {
        const connection = await db.get("connections", connectionId);
        if (
          connection &&
          connection.workspaceId === workspaceId &&
          connection.status !== "archived"
        ) {
          count += 1;
        }
      }
      return count;
    };

    const nodePage = await collectActivePage<ObservationRecord>(
      db,
      "observations",
      isSphere
        ? "by-workspace-status-kind-updated"
        : "by-workspace-status-updated",
      workspaceId,
      isSphere ? ["self-observation"] : [],
      cursorState.node,
      limit,
    );

    const nodeRecords = new Map<string, ObservationRecord>();
    for (const record of nodePage.records) {
      observationCache.set(record.id, record);
      nodeRecords.set(record.id, record);
    }

    const linksById = new Map<
      string,
      { record: ConnectionRecord; link: GraphLinkDTO }
    >();
    const verifyAndAddRelationship = async (
      record: ConnectionRecord,
    ): Promise<void> => {
      if (linksById.has(record.id)) return;
      if (
        record.workspaceId !== workspaceId ||
        record.status === "archived"
      ) {
        return;
      }
      const verified = await this.verifyMembership(db, record);
      for (const memberId of verified.memberIds) {
        await loadActiveObservation(memberId);
      }
      linksById.set(record.id, {
        record: verified,
        link: toGraphLinkDto(verified),
      });
    };

    let relationshipPage: {
      records: ConnectionRecord[];
      last: CursorKey | null;
      hasMore: boolean;
    } = { records: [], last: null, hasMore: false };

    if (isSphere) {
      const directCandidates = new Map<string, ConnectionRecord>();
      for (const selfRecord of nodePage.records) {
        const rows = await db.getAllFromIndex(
          "connectionMembers",
          "by-observation",
          [workspaceId, selfRecord.id],
        );
        for (const connectionId of new Set(
          rows.map((row) => row.connectionId),
        )) {
          const connection = await db.get("connections", connectionId);
          if (
            !connection ||
            connection.workspaceId !== workspaceId ||
            connection.status === "archived" ||
            connection.kind !== "self-string" ||
            !connection.memberIds.includes(selfRecord.id)
          ) {
            continue;
          }
          directCandidates.set(connection.id, connection);
        }
      }

      const sortedDirect = [...directCandidates.values()].sort((a, b) =>
        compareDescending(
          { updatedAt: a.updatedAt, id: a.id },
          { updatedAt: b.updatedAt, id: b.id },
        ),
      );
      for (const relationship of sortedDirect) {
        const verified = await this.verifyMembership(db, relationship);
        await verifyAndAddRelationship(verified);
        for (const memberId of verified.memberIds) {
          const member = await loadActiveObservation(memberId);
          nodeRecords.set(member.id, member);
        }
      }

      // Bounded one-hop formal context around direct bridges. Direct bridges
      // are always included intact; this extra optional context is capped per
      // page so Sphere loading stays bounded while opt-in expansion works
      // without requiring the formal endpoint to have been on a Canvas page.
      const bridgeIds = new Set<string>();
      for (const entry of linksById.values()) {
        for (const memberId of entry.link.memberIds) {
          const member = nodeRecords.get(memberId);
          if (member?.kind === "observation") bridgeIds.add(memberId);
        }
      }
      const contextCandidates = new Map<string, ConnectionRecord>();
      for (const bridgeId of bridgeIds) {
        const rows = await db.getAllFromIndex(
          "connectionMembers",
          "by-observation",
          [workspaceId, bridgeId],
        );
        for (const connectionId of new Set(
          rows.map((row) => row.connectionId),
        )) {
          if (linksById.has(connectionId)) continue;
          const connection = await db.get("connections", connectionId);
          if (
            !connection ||
            connection.workspaceId !== workspaceId ||
            connection.status === "archived" ||
            !connection.memberIds.includes(bridgeId)
          ) {
            continue;
          }
          const verified = await this.verifyMembership(db, connection);
          const members = await Promise.all(
            verified.memberIds.map((memberId) =>
              loadActiveObservation(memberId),
            ),
          );
          if (!members.every((member) => member.kind === "observation")) {
            continue;
          }
          contextCandidates.set(connection.id, verified);
        }
      }
      const sortedContext = [...contextCandidates.values()]
        .sort((a, b) =>
          compareDescending(
            { updatedAt: a.updatedAt, id: a.id },
            { updatedAt: b.updatedAt, id: b.id },
          ),
        )
        .slice(0, limit);
      for (const relationship of sortedContext) {
        await verifyAndAddRelationship(relationship);
        for (const memberId of relationship.memberIds) {
          const member = await loadActiveObservation(memberId);
          nodeRecords.set(member.id, member);
        }
      }
    } else {
      relationshipPage = await collectActivePage<ConnectionRecord>(
        db,
        "connections",
        "by-workspace-status-updated",
        workspaceId,
        [],
        cursorState.relationship,
        limit,
      );
      for (const record of relationshipPage.records) {
        await verifyAndAddRelationship(record);
      }
    }

    const relationshipEntries = [...linksById.values()].sort((a, b) =>
      compareDescending(
        { updatedAt: a.record.updatedAt, id: a.record.id },
        { updatedAt: b.record.updatedAt, id: b.record.id },
      ),
    );
    const relationships = relationshipEntries.map((entry) => entry.link);

    const nodes: GraphNodeDTO[] = [];
    for (const record of nodeRecords.values()) {
      const linkCount = await countIncidentLinks(record.id);
      nodes.push(toGraphNodeDto(record, linkCount));
    }

    const layout = await this.getLayoutRecord(db, viewKey);
    const positions: LayoutPositionRecord[] = [];
    for (const node of nodeRecords.values()) {
      const position = await db.get(
        "layoutPositions",
        `${layout.id}:${node.id}`,
      );
      if (
        position &&
        position.workspaceId === workspaceId &&
        position.layoutId === layout.id
      ) {
        positions.push(position);
      }
    }

    let nextCursor: string | null = null;
    if (isSphere) {
      if (nodePage.hasMore && nodePage.last) {
        nextCursor = encodeGraphCursor(workspaceId, this.options.userId, {
          viewKey,
          node: { kind: "after", key: nodePage.last },
          relationship: { kind: "exhausted" },
        });
      }
    } else if (nodePage.hasMore || relationshipPage.hasMore) {
      nextCursor = encodeGraphCursor(workspaceId, this.options.userId, {
        viewKey,
        node:
          nodePage.hasMore && nodePage.last
            ? { kind: "after", key: nodePage.last }
            : { kind: "exhausted" },
        relationship:
          relationshipPage.hasMore && relationshipPage.last
            ? { kind: "after", key: relationshipPage.last }
            : { kind: "exhausted" },
      });
    }

    const counts = {
      nodes: totalNodes,
      relationships: totalRelationships,
    };
    const loaded = {
      nodes: nodes.length,
      relationships: relationships.length,
    };
    const snapshot = parseContract(
      graphSnapshotSchema,
      {
        nodes,
        relationships,
        layout: toLayoutDto(layout, positions),
        counts,
        nextCursor,
        page: {
          limit,
          loaded,
          total: counts,
          hasMore: nextCursor !== null,
          partial:
            nextCursor !== null ||
            loaded.nodes < counts.nodes ||
            loaded.relationships < counts.relationships,
          scope: isSphere ? "sphere" : "workspace",
          consistency: "read-committed-keyset",
        },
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
   * Preview for permanent Observation / Self-Observation deletion. Lists every
   * connected relationship (active and archived) that would be removed and
   * counts the associated research, learning history, reference links,
   * memberships, saved positions and blocking active generation jobs.
   */
  async previewObservationDelete(
    id: UUID,
    signal?: AbortSignal,
  ): Promise<ObservationDeletePreview> {
    abortIfNeeded(signal);
    const obsId = parseContract(uuidSchema, id, "observation id");
    const db = await this.open();
    const record = await db.get("observations", obsId);
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Observation was not found.");
    }

    const memberRows = await db.getAllFromIndex(
      "connectionMembers",
      "by-observation",
      [this.options.workspaceId, obsId],
    );
    const connectionIds = [
      ...new Set(memberRows.map((row) => row.connectionId)),
    ].sort((a, b) => a.localeCompare(b));
    const connections: ConnectionRecord[] = [];
    for (const connectionId of connectionIds) {
      const connection = await db.get("connections", connectionId);
      if (
        connection &&
        connection.workspaceId === this.options.workspaceId
      ) {
        connections.push(connection);
      }
    }

    const scopes: Array<["observation" | "connection", UUID]> = [
      ["observation", obsId],
      ...connections.map(
        (connection) =>
          ["connection", connection.id] as ["connection", UUID],
      ),
    ];
    let deletedResearchEntries = 0;
    let deletedRevisions = 0;
    let removedSourceLinks = 0;
    let removedAttachments = 0;
    let removedNoteLinks = 0;
    let removedChecklistLinks = 0;
    let removedCollectionLinks = 0;
    let activeGenerationJobs = 0;
    for (const [entityType, entityId] of scopes) {
      const entries = await db.getAllFromIndex("researchEntries", "by-entity", [
        this.options.workspaceId,
        entityType,
        entityId,
      ]);
      deletedResearchEntries += entries.length;
      for (const entry of entries) {
        removedAttachments += await db.countFromIndex(
          "attachments",
          "by-entity",
          [this.options.workspaceId, "research_entry", entry.id],
        );
      }
      deletedRevisions += await db.countFromIndex("revisions", "by-entity", [
        this.options.workspaceId,
        entityType,
        entityId,
      ]);
      removedSourceLinks += await db.countFromIndex(
        "sourceLinks",
        "by-entity",
        [this.options.workspaceId, entityType, entityId],
      );
      removedAttachments += await db.countFromIndex("attachments", "by-entity", [
        this.options.workspaceId,
        entityType,
        entityId,
      ]);
      removedNoteLinks += await db.countFromIndex("noteEntities", "by-entity", [
        this.options.workspaceId,
        entityType,
        entityId,
      ]);
      removedChecklistLinks += await db.countFromIndex(
        "checklistItemEntities",
        "by-entity",
        [this.options.workspaceId, entityType, entityId],
      );
      removedCollectionLinks += await db.countFromIndex(
        "collectionMembers",
        "by-entity",
        [this.options.workspaceId, entityType, entityId],
      );
      const jobs = await db.getAllFromIndex("generationJobs", "by-target", [
        this.options.workspaceId,
        entityType,
        entityId,
      ]);
      activeGenerationJobs += jobs.filter((job) =>
        isGenerationJobActive(job.state),
      ).length;
    }

    const removedClusterMemberships = await db.countFromIndex(
      "clusterMembers",
      "by-observation",
      [this.options.workspaceId, obsId],
    );
    const removedLayoutPositions = await db.countFromIndex(
      "layoutPositions",
      "by-observation",
      [this.options.workspaceId, obsId],
    );
    const suggestions = await db.getAllFromIndex(
      "suggestions",
      "by-workspace",
      this.options.workspaceId,
    );
    const connectionIdSet = new Set(connections.map((item) => item.id));
    const removedSuggestions = suggestions.filter(
      (suggestion) =>
        suggestion.sourceObservationId === obsId ||
        suggestion.targetObservationId === obsId ||
        (suggestion.acceptedConnectionId !== null &&
          connectionIdSet.has(suggestion.acceptedConnectionId)),
    ).length;

    return parseContract(
      observationDeletePreviewSchema,
      {
        entityType: "observation",
        entityId: record.id,
        kind: record.kind,
        title: record.title ?? null,
        version: record.version,
        affectedRelationships: connections.map((connection) => ({
          id: connection.id,
          kind: connection.kind,
          title: connection.title ?? null,
          memberIds: [...connection.memberIds],
        })),
        counts: {
          affectedRelationships: connections.length,
          deletedResearchEntries,
          deletedRevisions,
          removedSourceLinks,
          removedAttachments,
          removedNoteLinks,
          removedChecklistLinks,
          removedCollectionLinks,
          removedClusterMemberships,
          removedLayoutPositions,
          removedSuggestions,
          activeGenerationJobs,
        },
      },
      "observation delete preview",
    );
  }

  /**
   * Permanently deletes an Observation or Self-Observation and everything
   * structurally owned by it: incident Connections/Self-Strings (active and
   * archived), their research entries, revisions, reveals, source links,
   * attachments, association rows (notes, checklist items, collections,
   * clusters), saved layout positions, suggestions and stale activity events.
   * Other observations, notes, checklist items, collections, clusters, source
   * library entries and workspace data are preserved. Active AI generation
   * jobs block deletion until they are cancelled so no worker can publish into
   * a deleted entity.
   */
  async deleteObservation(
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ObservationDeleteResult> {
    this.options.beforeWrite?.();
    const obsId = parseContract(uuidSchema, id, "observation id");
    const parsed = parseContract(
      versionedDeleteInputSchema,
      {
        expectedVersion: options.expectedVersion,
        idempotencyKey: options.idempotencyKey,
      },
      "observation delete",
    );
    const workspaceId = this.options.workspaceId;
    const db = await this.open();
    const tx = db.transaction(
      [
        "observations",
        "connections",
        "connectionMembers",
        "researchEntries",
        "revisions",
        "reveals",
        "sourceLinks",
        "attachments",
        "attachmentCleanup",
        "noteEntities",
        "checklistItemEntities",
        "collectionMembers",
        "clusterMembers",
        "layoutPositions",
        "suggestions",
        "generationJobs",
        "idempotency",
        "activityEvents",
      ],
      "readwrite",
    );
    try {
      const observationStore = tx.objectStore("observations");
      const record = await observationStore.get(obsId);
      if (!record || record.workspaceId !== workspaceId) {
        throw new SymposiumError("not_found", "Observation was not found.");
      }
      if (record.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The observation changed since the preview was loaded. Reload and try again.",
        );
      }

      const memberStore = tx.objectStore("connectionMembers");
      const memberRows = await memberStore
        .index("by-observation")
        .getAll([workspaceId, obsId]);
      const connectionIds = [
        ...new Set(memberRows.map((row) => row.connectionId)),
      ].sort((a, b) => a.localeCompare(b));
      const connectionStore = tx.objectStore("connections");
      const connections: ConnectionRecord[] = [];
      for (const connectionId of connectionIds) {
        const connection = await connectionStore.get(connectionId);
        if (connection && connection.workspaceId === workspaceId) {
          connections.push(connection);
        }
      }
      const deletedConnectionIds = connections.map((item) => item.id);
      const deletedConnectionSet = new Set<UUID>(deletedConnectionIds);
      const scopes: Array<["observation" | "connection", UUID]> = [
        ["observation", obsId],
        ...deletedConnectionIds.map(
          (connectionId) =>
            ["connection", connectionId] as ["connection", UUID],
        ),
      ];

      const generationStore = tx.objectStore("generationJobs");
      let activeGenerationJobs = 0;
      for (const [entityType, entityId] of scopes) {
        const jobs = await generationStore
          .index("by-target")
          .getAll([workspaceId, entityType, entityId]);
        activeGenerationJobs += jobs.filter((job) =>
          isGenerationJobActive(job.state),
        ).length;
      }
      if (activeGenerationJobs > 0) {
        throw new SymposiumError(
          "conflict",
          `This observation has ${activeGenerationJobs} active AI generation ${activeGenerationJobs === 1 ? "job" : "jobs"} for it or its connected relationships. Cancel them before deleting.`,
        );
      }

      const removedIds = new Set<UUID>([obsId, ...deletedConnectionIds]);
      const removedResearchIds = new Set<UUID>();
      const attachmentStore = tx.objectStore("attachments");
      const cleanupStore = tx.objectStore("attachmentCleanup");
      const deleteAttachments = async (
        entityType: string,
        entityId: UUID,
      ): Promise<void> => {
        const attachments = await attachmentStore
          .index("by-entity")
          .getAll([workspaceId, entityType, entityId]);
        for (const attachment of attachments) {
          const cleanupKeys = await cleanupStore
            .index("by-attachment")
            .getAllKeys([workspaceId, attachment.id]);
          for (const key of cleanupKeys) {
            await cleanupStore.delete(key);
          }
          await attachmentStore.delete(attachment.id);
        }
      };

      const researchStore = tx.objectStore("researchEntries");
      for (const [entityType, entityId] of scopes) {
        const entries = await researchStore
          .index("by-entity")
          .getAll([workspaceId, entityType, entityId]);
        for (const entry of entries) {
          await deleteAttachments("research_entry", entry.id);
          await researchStore.delete(entry.id);
          removedResearchIds.add(entry.id);
        }
      }

      const revisionStore = tx.objectStore("revisions");
      const revealStore = tx.objectStore("reveals");
      const sourceLinkStore = tx.objectStore("sourceLinks");
      const noteEntityStore = tx.objectStore("noteEntities");
      const checklistEntityStore = tx.objectStore("checklistItemEntities");
      const collectionMemberStore = tx.objectStore("collectionMembers");
      for (const [entityType, entityId] of scopes) {
        const scope: [UUID, string, UUID] = [workspaceId, entityType, entityId];
        for (const key of await revisionStore
          .index("by-entity")
          .getAllKeys(scope)) {
          await revisionStore.delete(key);
        }
        for (const key of await sourceLinkStore
          .index("by-entity")
          .getAllKeys(scope)) {
          await sourceLinkStore.delete(key);
        }
        for (const key of await noteEntityStore
          .index("by-entity")
          .getAllKeys(scope)) {
          await noteEntityStore.delete(key);
        }
        for (const key of await checklistEntityStore
          .index("by-entity")
          .getAllKeys(scope)) {
          await checklistEntityStore.delete(key);
        }
        for (const key of await collectionMemberStore
          .index("by-entity")
          .getAllKeys(scope)) {
          await collectionMemberStore.delete(key);
        }
        await deleteAttachments(entityType, entityId);
      }

      const revealRecords = await revealStore.getAll();
      for (const reveal of revealRecords) {
        if (
          reveal.workspaceId === workspaceId &&
          scopes.some(
            ([entityType, entityId]) =>
              reveal.entityType === entityType && reveal.entityId === entityId,
          )
        ) {
          await revealStore.delete(reveal.key);
        }
      }

      const clusterMemberStore = tx.objectStore("clusterMembers");
      for (const key of await clusterMemberStore
        .index("by-observation")
        .getAllKeys([workspaceId, obsId])) {
        await clusterMemberStore.delete(key);
      }
      const layoutPositionStore = tx.objectStore("layoutPositions");
      for (const key of await layoutPositionStore
        .index("by-observation")
        .getAllKeys([workspaceId, obsId])) {
        await layoutPositionStore.delete(key);
      }

      const suggestionStore = tx.objectStore("suggestions");
      const suggestions = await suggestionStore
        .index("by-workspace")
        .getAll(workspaceId);
      for (const suggestion of suggestions) {
        if (
          suggestion.sourceObservationId === obsId ||
          suggestion.targetObservationId === obsId ||
          (suggestion.acceptedConnectionId !== null &&
            deletedConnectionSet.has(suggestion.acceptedConnectionId))
        ) {
          await suggestionStore.delete(suggestion.id);
        }
      }

      for (const connectionId of deletedConnectionIds) {
        for (const key of await memberStore
          .index("by-connection")
          .getAllKeys([workspaceId, connectionId])) {
          await memberStore.delete(key);
        }
        await connectionStore.delete(connectionId);
      }
      for (const key of await memberStore
        .index("by-observation")
        .getAllKeys([workspaceId, obsId])) {
        await memberStore.delete(key);
      }

      const idempotencyStore = tx.objectStore("idempotency");
      const idempotencyRecords = await idempotencyStore
        .index("by-workspace")
        .getAll(workspaceId);
      for (const idempotencyRecord of idempotencyRecords) {
        if (
          removedIds.has(idempotencyRecord.resultId) ||
          removedResearchIds.has(idempotencyRecord.resultId)
        ) {
          await idempotencyStore.delete(idempotencyRecord.scopeKey);
        }
      }

      const activityStore = tx.objectStore("activityEvents");
      const activityRecords = await activityStore
        .index("by-workspace")
        .getAll(workspaceId);
      for (const event of activityRecords) {
        if (
          removedIds.has(event.entityId) ||
          removedResearchIds.has(event.entityId)
        ) {
          await activityStore.delete(event.id);
        }
      }

      await observationStore.delete(obsId);
      await tx.done;

      return parseContract(
        observationDeleteResultSchema,
        {
          entityType: "observation",
          entityId: obsId,
          deletedRelationshipIds: deletedConnectionIds,
        },
        "observation delete result",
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
