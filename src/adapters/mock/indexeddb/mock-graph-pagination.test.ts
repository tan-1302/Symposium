import { afterAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { mergePlaygroundPages } from "@/features/playground/queries/use-playground-graph";
import { richDocFromPlainText } from "@/domain/content";
import { projectGraphSnapshot } from "@/domain/graph-views";
import { buildGraphProjection } from "@/domain/graph-projection";
import type { GraphSnapshot } from "@/domain/graph";
import type {
  ConnectionRecord,
  ObservationRecord,
} from "@/adapters/mock/indexeddb/schema";

const databases: DemoDatabase[] = [];

afterAll(async () => {
  for (const database of databases) {
    try {
      await database.delete();
    } catch {
      // Best-effort cleanup.
    }
  }
});

const BASE = Date.parse("2026-12-21T00:00:00.000Z");
const T = (offsetSeconds: number) =>
  new Date(BASE + offsetSeconds * 1000).toISOString();

function observationId(index: number): string {
  return `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function connectionId(index: number): string {
  return `20000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function observationRecord(
  index: number,
  self = false,
  overrides: Record<string, unknown> = {},
): ObservationRecord {
  const stamp = T(index + 1);
  const base = {
    id: observationId(index),
    workspaceId: demoIds.workspaceA,
    createdBy: demoIds.userA,
    title: self ? `Private thought ${index}` : `Formal observation ${index}`,
    safeSummary: `Synthetic safe summary ${index}`,
    dimension: self ? "perception" : "physics",
    tags: ["synthetic", self ? "personal" : "formal"],
    status: "ready" as const,
    activeRevisionId: null,
    version: 1,
    createdAt: stamp,
    updatedAt: stamp,
    ...overrides,
  };
  if (self) {
    return {
      ...base,
      kind: "self-observation",
      origin: "self_observation",
      rawContext: richDocFromPlainText(
        `Private raw context for thought ${index}`,
      ),
    } as ObservationRecord;
  }
  return {
    ...base,
    kind: "observation",
    origin: "manual",
  } as ObservationRecord;
}

function connectionRecord(
  index: number,
  kind: "connection" | "self-string",
  memberIds: string[],
  overrides: Record<string, unknown> = {},
): ConnectionRecord {
  const stamp = T(5000 + index);
  const base = {
    id: connectionId(index),
    workspaceId: demoIds.workspaceA,
    createdBy: demoIds.userA,
    title: kind === "self-string" ? `Personal thread ${index}` : `Formal link ${index}`,
    safeSummary: `Synthetic relationship ${index}`,
    memberIds,
    status: "ready" as const,
    activeRevisionId: null,
    version: 1,
    createdAt: stamp,
    updatedAt: stamp,
    ...overrides,
  };
  if (kind === "self-string") {
    return {
      ...base,
      kind: "self-string",
      rationale: `Personal rationale ${index}`,
      style: { tone: "normal", weight: 1, dash: "dashed" },
    } as ConnectionRecord;
  }
  return { ...base, kind: "connection" } as ConnectionRecord;
}

function memberRows(connection: { id: string; memberIds: string[] }) {
  return connection.memberIds.map((observationId, ordinal) => ({
    key: `${connection.id}:${observationId}`,
    workspaceId: demoIds.workspaceA,
    connectionId: connection.id,
    observationId,
    ordinal,
  }));
}

interface Fixture {
  readonly database: DemoDatabase;
  readonly raw: Awaited<ReturnType<DemoDatabase["open"]>>;
  readonly repository: MockGraphRepository;
  readonly multiSpanId: string;
  readonly activeObservations: number;
  readonly activeRelationships: number;
}

async function seedLargeWorkspace(): Promise<Fixture> {
  const database = new DemoDatabase(
    `symposium-fe07-r1-pagination-${crypto.randomUUID()}`,
  );
  databases.push(database);
  const raw = await database.open();

  const observations: ReturnType<typeof observationRecord>[] = [];
  for (let index = 0; index < 126; index += 1) {
    observations.push(observationRecord(index, index >= 120));
  }
  observations.push(
    observationRecord(900, false, {
      status: "archived",
      title: "Archived node",
    }),
  );

  const relationships: ReturnType<typeof connectionRecord>[] = [];
  let connectionIndex = 0;
  for (let index = 0; index < 80; index += 1) {
    relationships.push(
      connectionRecord(connectionIndex, "connection", [
        observationId(index),
        observationId(index + 1),
      ]),
    );
    connectionIndex += 1;
  }
  for (let index = 0; index < 5; index += 1) {
    relationships.push(
      connectionRecord(connectionIndex, "connection", [
        observationId(index),
        observationId(index + 50),
        observationId(index + 100),
      ]),
    );
    connectionIndex += 1;
  }
  for (let index = 0; index < 4; index += 1) {
    relationships.push(
      connectionRecord(connectionIndex, "self-string", [
        observationId(120 + index),
        observationId(index),
      ]),
    );
    connectionIndex += 1;
  }
  const multiSpan = connectionRecord(connectionIndex, "connection", [
    observationId(125),
    observationId(80),
    observationId(0),
  ]);
  relationships.push(multiSpan);
  relationships.push(
    connectionRecord(999, "connection", [
      observationId(1),
      observationId(2),
    ], { status: "archived", title: "Archived relationship" }),
  );

  const workspaceBObservations = [0, 1, 2].map((index) => ({
    ...observationRecord(index),
    id: observationId(700 + index),
    workspaceId: demoIds.workspaceB,
    createdBy: demoIds.userB,
    title: `Workspace B observation ${index}`,
  }));
  const workspaceBConnection = {
    ...connectionRecord(700, "connection", [
      observationId(700),
      observationId(701),
    ]),
    workspaceId: demoIds.workspaceB,
    createdBy: demoIds.userB,
  };

  const tx = raw.transaction(
    ["observations", "connections", "connectionMembers"],
    "readwrite",
  );
  for (const record of [
    ...observations,
    ...workspaceBObservations,
  ]) {
    void tx.objectStore("observations").put(record);
  }
  for (const record of [...relationships, workspaceBConnection]) {
    void tx.objectStore("connections").put(record);
    for (const row of memberRows(record)) {
      void tx.objectStore("connectionMembers").put(
        record.workspaceId === demoIds.workspaceB
          ? { ...row, workspaceId: demoIds.workspaceB }
          : row,
      );
    }
  }
  await tx.done;

  return {
    database,
    raw,
    repository: new MockGraphRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    }),
    multiSpanId: multiSpan.id,
    activeObservations: 126,
    activeRelationships: 90,
  };
}

describe("FE-07-R1 bounded graph pagination", () => {
  it("retrieves bounded keyset pages without full-store materialization and preserves canonical identity", async () => {
    const fixture = await seedLargeWorkspace();
    const { raw, repository } = fixture;
    const originalGetAll = raw.getAll.bind(raw);
    const originalGetAllFromIndex = raw.getAllFromIndex.bind(raw);
    raw.getAll = (async (store: string, ...args: unknown[]) => {
      if (store === "observations" || store === "connections") {
        throw new Error(`Unbounded getAll(${store}) must not be used by graph pages.`);
      }
      return (originalGetAll as (...parameters: unknown[]) => Promise<unknown>)(
        store,
        ...args,
      );
    }) as typeof raw.getAll;
    raw.getAllFromIndex = (async (
      store: string,
      index: string,
      ...args: unknown[]
    ) => {
      if (store === "observations" || store === "connections") {
        throw new Error(
          `Unbounded getAllFromIndex(${store}, ${index}) must not be used by graph pages.`,
        );
      }
      return (
        originalGetAllFromIndex as (...parameters: unknown[]) => Promise<unknown>
      )(store, index, ...args);
    }) as typeof raw.getAllFromIndex;

    try {
      const first = await repository.getGraph({ limit: 50 });
      expect(first.nodes).toHaveLength(50);
      expect(first.relationships).toHaveLength(50);
      expect(first.counts).toEqual({
        nodes: fixture.activeObservations,
        relationships: fixture.activeRelationships,
      });
      expect(first.page).toMatchObject({
        limit: 50,
        loaded: { nodes: 50, relationships: 50 },
        total: {
          nodes: fixture.activeObservations,
          relationships: fixture.activeRelationships,
        },
        hasMore: true,
        partial: true,
        scope: "workspace",
        consistency: "read-committed-keyset",
      });
      expect(first.nextCursor).toEqual(expect.any(String));
      expect(first.nextCursor!.length).toBeLessThanOrEqual(256);
      expect(first.nodes[0]?.id).toBe(observationId(125));
      expect(
        first.nodes.every((node) =>
          /^[0-9a-f-]{36}$/i.test(node.id),
        ),
      ).toBe(true);

      const pages = [first];
      let cursor: string | null = first.nextCursor;
      let guard = 0;
      while (cursor && guard < 12) {
        const page = await repository.getGraph({ limit: 50, cursor });
        pages.push(page);
        cursor = page.nextCursor;
        guard += 1;
      }
      expect(cursor).toBeNull();
      expect(guard).toBeLessThan(12);
      const last = pages[pages.length - 1]!;
      expect(last.nextCursor).toBeNull();
      expect(last.page?.hasMore).toBe(false);

      const nodeIds = pages.flatMap((page) => page.nodes.map((node) => node.id));
      const relationshipIds = pages.flatMap((page) =>
        page.relationships.map((relationship) => relationship.id),
      );
      expect(new Set(nodeIds).size).toBe(nodeIds.length);
      expect(new Set(relationshipIds).size).toBe(relationshipIds.length);
      expect(nodeIds).toHaveLength(fixture.activeObservations);
      expect(relationshipIds).toHaveLength(fixture.activeRelationships);
      expect(nodeIds).not.toContain(observationId(900));
      expect(relationshipIds).not.toContain(connectionId(999));

      const relationshipPages = pages.flatMap((page) =>
        page.relationships.filter((relationship) => relationship.id === fixture.multiSpanId),
      );
      expect(relationshipPages).toHaveLength(1);
      expect(relationshipPages[0]?.memberIds).toEqual([
        observationId(125),
        observationId(80),
        observationId(0),
      ]);

      // Partial pages never render a dangling edge.
      for (const page of pages.slice(0, -1)) {
        const projected = projectGraphSnapshot(page, { viewKey: "canvas" });
        const visibleIds = new Set(projected.snapshot.nodes.map((node) => node.id));
        expect(
          projected.snapshot.relationships.every((relationship) =>
            relationship.memberIds.every((id) => visibleIds.has(id)),
          ),
        ).toBe(true);
      }

      const merged = mergePlaygroundPages(
        pages.map((page) => ({
          snapshot: page,
          projection: buildGraphProjection(page),
        })),
      )!;
      expect(merged.snapshot.nodes).toHaveLength(fixture.activeObservations);
      expect(merged.snapshot.relationships).toHaveLength(
        fixture.activeRelationships,
      );
      expect(merged.snapshot.page?.loaded).toEqual({
        nodes: fixture.activeObservations,
        relationships: fixture.activeRelationships,
      });
      expect(merged.snapshot.page?.partial).toBe(false);
      const projection = buildGraphProjection(merged.snapshot);
      const multiSegments = projection.edges.filter(
        (edge) => edge.relationshipId === fixture.multiSpanId,
      );
      expect(multiSegments).toHaveLength(2);
      expect(
        multiSegments.every(
          (edge) => edge.source === observationId(125),
        ),
      ).toBe(true);
    } finally {
      raw.getAll = originalGetAll;
      raw.getAllFromIndex = originalGetAllFromIndex;
    }
  });

  it("rejects invalid page sizes, malformed cursors and cursors from other scopes", async () => {
    const fixture = await seedLargeWorkspace();
    const { database, repository } = fixture;
    await expect(repository.getGraph({ limit: 0 })).rejects.toMatchObject({
      code: "validation",
    });
    await expect(repository.getGraph({ limit: 101 })).rejects.toMatchObject({
      code: "validation",
    });
    await expect(repository.getGraph({ limit: 1.5 })).rejects.toMatchObject({
      code: "validation",
    });
    await expect(
      repository.getGraph({ cursor: "not-a-valid-cursor" }),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      repository.getGraph({ cursor: "v1|w=x|a=y|k=canvas|n=x|r=x" }),
    ).rejects.toMatchObject({ code: "validation" });

    const first = await repository.getGraph({ limit: 5 });
    expect(first.nextCursor).toBeTruthy();

    const otherWorkspace = new MockGraphRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    await expect(
      otherWorkspace.getGraph({ cursor: first.nextCursor }),
    ).rejects.toMatchObject({ code: "validation" });

    const otherActor = new MockGraphRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userB,
    });
    await expect(
      otherActor.getGraph({ cursor: first.nextCursor }),
    ).rejects.toMatchObject({ code: "validation" });

    await expect(
      repository.getGraph({ viewKey: "sphere", cursor: first.nextCursor }),
    ).rejects.toMatchObject({ code: "validation" });

    const bPage = await otherWorkspace.getGraph({ limit: 5 });
    expect(bPage.nodes.map((node) => node.title)).toEqual([
      "Workspace B observation 2",
      "Workspace B observation 1",
      "Workspace B observation 0",
    ]);
    expect(bPage.counts).toEqual({ nodes: 3, relationships: 1 });
    expect(
      bPage.nodes.every((node) =>
        node.title.startsWith("Workspace B"),
      ),
    ).toBe(true);
  });

  it("defines live read-committed keyset behavior for insertions, edits and archival between pages", async () => {
    const fixture = await seedLargeWorkspace();
    const { raw, repository } = fixture;
    const first = await repository.getGraph({ limit: 50 });
    expect(first.nextCursor).toBeTruthy();

    const inserted = observationRecord(500, false, {
      title: "Inserted between pages",
      updatedAt: T(9000),
      createdAt: T(9000),
    });
    await raw.put("observations", inserted);
    const edited = observationRecord(0, false, {
      title: "Edited unloaded node",
      updatedAt: T(9500),
    });
    await raw.put("observations", edited);
    // Archive an unloaded node on the final page. Incident relationships are
    // archived in the same transaction by the supported archive operation.
    const archivalRepo = new MockGraphRepository({
      database: fixture.database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });
    const archivedNode = observationRecord(10);
    await archivalRepo.archiveObservation(observationId(10), {
      expectedVersion: archivedNode.version,
      idempotencyKey: crypto.randomUUID(),
    });

    const visited: string[] = first.nodes.map((node) => node.id);
    let cursor = first.nextCursor;
    let guard = 0;
    while (cursor && guard < 12) {
      const page = await repository.getGraph({ limit: 50, cursor });
      for (const node of page.nodes) visited.push(node.id);
      cursor = page.nextCursor;
      guard += 1;
    }
    expect(new Set(visited).size).toBe(visited.length);
    // Newer-than-cursor insert/edit moved ahead of the cursor and are not
    // silently revisited in the same live continuation pass.
    expect(visited).not.toContain(inserted.id);
    expect(visited).not.toContain(edited.id);
    // Archived-before-load node is omitted from later pages.
    expect(visited).not.toContain(observationId(10));

    // Refresh from the first page observes the new live authorized state.
    const fresh = await repository.getGraph({ limit: 50 });
    expect(fresh.nodes[0]?.id).toBe(edited.id);
    expect(fresh.nodes.slice(0, 3).map((node) => node.id)).toContain(inserted.id);
    expect(fresh.counts.nodes).toBe(fixture.activeObservations); // +1 insert -1 archive
    expect(fresh.counts.relationships).toBe(fixture.activeRelationships - 2);
  });

  it("bounds Sphere retrieval to Sphere context and preserves direct personal-to-formal bridges outside the Canvas page", async () => {
    const database = new DemoDatabase(
      `symposium-fe07-r1-sphere-${crypto.randomUUID()}`,
    );
    databases.push(database);
    const raw = await database.open();

    const self = observationRecord(0, true, {
      title: "Old personal thought",
      rawContext: richDocFromPlainText("Old private thought"),
      updatedAt: T(1),
      createdAt: T(1),
    });
    const bridgeFormal = observationRecord(1, false, {
      title: "Old bridged formal",
      updatedAt: T(2),
      createdAt: T(2),
    });
    const oneHopFormal = observationRecord(2, false, {
      title: "One-hop formal context",
      updatedAt: T(3),
      createdAt: T(3),
    });
    const observations = [self, bridgeFormal, oneHopFormal];
    for (let index = 3; index < 123; index += 1) {
      observations.push(observationRecord(index));
    }
    const selfString = connectionRecord(0, "self-string", [
      self.id,
      bridgeFormal.id,
    ], {
      title: "Personal bridge",
      updatedAt: T(6000),
      createdAt: T(6000),
    });
    const formalBridge = connectionRecord(1, "connection", [
      bridgeFormal.id,
      oneHopFormal.id,
    ], {
      updatedAt: T(5500),
      createdAt: T(5500),
    });
    const tx = raw.transaction(
      ["observations", "connections", "connectionMembers"],
      "readwrite",
    );
    for (const record of observations) {
      void tx.objectStore("observations").put(record);
    }
    for (const record of [selfString, formalBridge]) {
      void tx.objectStore("connections").put(record);
      for (const row of memberRows(record)) {
        void tx.objectStore("connectionMembers").put(row);
      }
    }
    await tx.done;

    const repository = new MockGraphRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    });

    // The initial Canvas page contains newer formal nodes, so the old private
    // thought and its formal bridge are outside the Canvas page.
    const canvasFirst = await repository.getGraph({ limit: 50 });
    expect(canvasFirst.nodes.some((node) => node.id === self.id)).toBe(false);
    expect(
      canvasFirst.nodes.some((node) => node.id === bridgeFormal.id),
    ).toBe(false);
    const canvasProjection = projectGraphSnapshot(canvasFirst, {
      viewKey: "canvas",
    });
    const canvasVisibleIds = new Set(
      canvasProjection.snapshot.nodes.map((node) => node.id),
    );
    expect(
      canvasProjection.snapshot.relationships.every((relationship) =>
        relationship.memberIds.every((id) => canvasVisibleIds.has(id)),
      ),
    ).toBe(true);

    // Sphere retrieval pages Self-Observations only and expands direct bridge
    // context plus bounded one-hop formal context, so the personal thought and
    // its bridge are present without loading the full 123-node workspace.
    const spherePage = await repository.getGraph({
      viewKey: "sphere",
      limit: 10,
    });
    expect(spherePage.page?.scope).toBe("sphere");
    expect(spherePage.nextCursor).toBeNull();
    const sphereNodeIds = new Set(spherePage.nodes.map((node) => node.id));
    expect(sphereNodeIds.has(self.id)).toBe(true);
    expect(sphereNodeIds.has(bridgeFormal.id)).toBe(true);
    expect(sphereNodeIds.has(oneHopFormal.id)).toBe(true);
    expect(spherePage.nodes.length).toBeLessThan(123);
    const sphereLinks = new Map(
      spherePage.relationships.map((relationship) => [
        relationship.id,
        relationship,
      ]),
    );
    expect(sphereLinks.get(selfString.id)?.memberIds).toEqual([
      self.id,
      bridgeFormal.id,
    ]);
    expect(sphereLinks.get(formalBridge.id)?.memberIds).toEqual([
      bridgeFormal.id,
      oneHopFormal.id,
    ]);
    expect(spherePage.counts).toEqual({
      nodes: 123,
      relationships: 2,
    });
    expect(spherePage.page?.partial).toBe(true);

    const baseSphere = projectGraphSnapshot(spherePage, { viewKey: "sphere" });
    expect(baseSphere.snapshot.nodes.map((node) => node.id).sort()).toEqual(
      [self.id, bridgeFormal.id].sort(),
    );
    expect(
      baseSphere.snapshot.relationships.map((relationship) => relationship.id),
    ).toEqual([selfString.id]);
    const expandedSphere = projectGraphSnapshot(spherePage, {
      viewKey: "sphere",
      sphereExpandFormal: true,
    });
    expect(expandedSphere.snapshot.nodes.map((node) => node.id)).toContain(
      oneHopFormal.id,
    );
    expect(
      expandedSphere.snapshot.relationships.map(
        (relationship) => relationship.id,
      ),
    ).toEqual(expect.arrayContaining([selfString.id, formalBridge.id]));
  });

  it("merges pages by canonical identity while preserving positions, viewport and totals", () => {
    function pageSnapshot(
      nodeId: string,
      relationshipId: string,
      updatedAt: string,
      cursor: string | null,
      positions: Record<string, { x: number; y: number }>,
      version = 2,
    ): GraphSnapshot {
      return {
        nodes: [
          {
            id: nodeId,
            kind: "observation",
            origin: "manual",
            title: nodeId,
            safeSummary: "safe",
            dimension: null,
            tags: [],
            linkCount: 0,
            status: "ready",
          },
        ],
        relationships: [
          {
            id: relationshipId,
            kind: "connection",
            title: "connection",
            safeSummary: "safe",
            memberIds: [nodeId],
            status: "ready",
          },
        ],
        layout: {
          id: "40000000-0000-4000-8000-000000000001",
          viewKey: "canvas",
          positions,
          viewport: { x: version, y: version, zoom: 1 },
          version,
          updatedAt,
        },
        counts: { nodes: 2, relationships: 2 },
        nextCursor: cursor,
        page: {
          limit: 1,
          loaded: { nodes: 1, relationships: 1 },
          total: { nodes: 2, relationships: 2 },
          hasMore: cursor !== null,
          partial: true,
          scope: "workspace",
          consistency: "read-committed-keyset",
        },
      };
    }
    const first = pageSnapshot(
      observationId(0),
      connectionId(0),
      T(1),
      "cursor-1",
      { [observationId(0)]: { x: 10, y: 20 } },
    );
    const second = pageSnapshot(
      observationId(1),
      connectionId(1),
      T(2),
      null,
      { [observationId(1)]: { x: 30, y: 40 } },
    );
    const duplicate = pageSnapshot(
      observationId(0),
      connectionId(0),
      T(3),
      null,
      { [observationId(0)]: { x: 10, y: 20 } },
    );
    const merged = mergePlaygroundPages(
      [first, second, duplicate].map((snapshot) => ({
        snapshot,
        projection: buildGraphProjection(snapshot),
      })),
    )!;
    expect(merged.snapshot.nodes.map((node) => node.id)).toEqual([
      observationId(0),
      observationId(1),
    ]);
    expect(merged.snapshot.relationships.map((link) => link.id)).toEqual([
      connectionId(0),
      connectionId(1),
    ]);
    expect(merged.snapshot.layout.id).toBe(first.layout.id);
    expect(merged.snapshot.layout.positions).toEqual({
      [observationId(0)]: { x: 10, y: 20 },
      [observationId(1)]: { x: 30, y: 40 },
    });
    expect(merged.snapshot.nextCursor).toBeNull();
    expect(merged.snapshot.page?.loaded).toEqual({ nodes: 2, relationships: 2 });
    expect(merged.snapshot.page?.partial).toBe(false);
  });
});
