import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockClusterRepository } from "@/adapters/mock/indexeddb/mock-cluster-repository";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";

const database = new DemoDatabase(`symposium-fe07-clusters-${crypto.randomUUID()}`);
const optionsA = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;
const optionsB = {
  database,
  workspaceId: demoIds.workspaceB,
  userId: demoIds.userB,
} as const;
const optionsSameWorkspaceOtherUser = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userB,
} as const;

beforeAll(async () => {
  await initializeDemoData(await database.open());
});

afterAll(async () => {
  await database.delete();
});

describe("FE-07 manual graph clusters", () => {
  it("creates clusters with canonical observation UUIDs without copying entities", async () => {
    const clusters = new MockClusterRepository(optionsA);
    const created = await clusters.createCluster(
      {
        name: "Light and music",
        members: [
          { observationId: demoIds.observations.selfLight, isPrimary: true },
          { observationId: demoIds.observations.light, isPrimary: false },
        ],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(created.version).toBe(1);
    expect(created.members).toHaveLength(2);
    expect(created.members.map((member) => member.observationId).sort()).toEqual(
      [demoIds.observations.selfLight, demoIds.observations.light].sort(),
    );

    const list = await clusters.listClusters();
    expect(list.some((cluster) => cluster.id === created.id)).toBe(true);
    // Removing a cluster membership must never remove the canonical observation.
    const graph = await new MockGraphRepository(optionsA).getGraph();
    expect(graph.nodes.some((node) => node.id === demoIds.observations.selfLight)).toBe(true);
    expect(graph.nodes.some((node) => node.id === demoIds.observations.light)).toBe(true);
  });

  it("is idempotent for repeated create requests and rejects key reuse with different input", async () => {
    const clusters = new MockClusterRepository(optionsA);
    const key = crypto.randomUUID();
    const first = await clusters.createCluster(
      { name: "Idempotent cluster" },
      { idempotencyKey: key },
    );
    const second = await clusters.createCluster(
      { name: "Idempotent cluster" },
      { idempotencyKey: key },
    );
    expect(second.id).toBe(first.id);
    expect((await clusters.listClusters()).filter((c) => c.name === "Idempotent cluster")).toHaveLength(1);

    await expect(
      clusters.createCluster(
        { name: "Different name with same key" },
        { idempotencyKey: key },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("supports multiple memberships and enforces one primary visual group per observation", async () => {
    const clusters = new MockClusterRepository(optionsA);
    const first = await clusters.createCluster(
      { name: "Primary group" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const second = await clusters.createCluster(
      { name: "Secondary group" },
      { idempotencyKey: crypto.randomUUID() },
    );

    await clusters.updateCluster(first.id, {
      expectedVersion: first.version,
      members: [{ observationId: demoIds.observations.music, isPrimary: true }],
    });
    const updatedSecond = await clusters.updateCluster(second.id, {
      expectedVersion: second.version,
      members: [{ observationId: demoIds.observations.music, isPrimary: true }],
    });

    const list = await clusters.listClusters();
    const firstAfter = list.find((cluster) => cluster.id === first.id)!;
    const secondAfter = list.find((cluster) => cluster.id === second.id)!;
    expect(secondAfter.version).toBe(updatedSecond.version);
    // Both memberships exist; only the newer cluster holds the primary flag.
    expect(firstAfter.members.find((m) => m.observationId === demoIds.observations.music)?.isPrimary).toBe(false);
    expect(secondAfter.members.find((m) => m.observationId === demoIds.observations.music)?.isPrimary).toBe(true);
  });

  it("supports rename, optimistic concurrency conflicts and overlapping updates", async () => {
    const clusters = new MockClusterRepository(optionsA);
    const created = await clusters.createCluster(
      { name: "Original name" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const renamed = await clusters.updateCluster(created.id, {
      expectedVersion: created.version,
      name: "Renamed cluster",
    });
    expect(renamed.name).toBe("Renamed cluster");
    expect(renamed.version).toBe(created.version + 1);

    await expect(
      clusters.updateCluster(created.id, {
        expectedVersion: created.version,
        name: "Stale rename",
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    const overlapping = await Promise.allSettled([
      clusters.updateCluster(renamed.id, {
        expectedVersion: renamed.version,
        name: "Concurrent A",
      }),
      clusters.updateCluster(renamed.id, {
        expectedVersion: renamed.version,
        name: "Concurrent B",
      }),
    ]);
    const fulfilled = overlapping.filter((result) => result.status === "fulfilled");
    const rejected = overlapping.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "conflict" });

    const final = (await clusters.listClusters()).find((cluster) => cluster.id === created.id)!;
    expect(final.version).toBe(renamed.version + 1);
    expect(["Concurrent A", "Concurrent B"]).toContain(final.name);
  });

  it("removes members from a cluster without deleting observations or relationships, and deletes only the cluster", async () => {
    const clusters = new MockClusterRepository(optionsA);
    const created = await clusters.createCluster(
      {
        name: "Temporary group",
        members: [
          { observationId: demoIds.observations.light, isPrimary: true },
          { observationId: demoIds.observations.music, isPrimary: true },
        ],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    const afterRemove = await clusters.updateCluster(created.id, {
      expectedVersion: created.version,
      members: [{ observationId: demoIds.observations.light, isPrimary: true }],
    });
    expect(afterRemove.members).toHaveLength(1);

    const graphBefore = await new MockGraphRepository(optionsA).getGraph();
    await clusters.deleteCluster(created.id, { expectedVersion: afterRemove.version });
    expect((await clusters.listClusters()).some((cluster) => cluster.id === created.id)).toBe(false);

    const graphAfter = await new MockGraphRepository(optionsA).getGraph();
    expect(graphAfter.counts).toEqual(graphBefore.counts);
    expect(graphAfter.nodes.some((node) => node.id === demoIds.observations.music)).toBe(true);
    expect(
      graphAfter.relationships.some((link) => link.id === demoIds.relationships.lightMusic),
    ).toBe(true);
  });

  it("rejects archived or cross-workspace members and isolates repositories by workspace", async () => {
    const graph = new MockGraphRepository(optionsA);
    const draft = await graph.createObservation(
      { kind: "observation", title: "Temporary archived draft" },
      { idempotencyKey: crypto.randomUUID() },
    );
    await graph.archiveObservation(draft.id, { expectedVersion: draft.version });

    const clustersA = new MockClusterRepository(optionsA);
    await expect(
      clustersA.createCluster(
        {
          name: "Invalid member",
          members: [{ observationId: draft.id, isPrimary: true }],
        },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "validation" });

    const created = await clustersA.createCluster(
      { name: "Workspace A private group" },
      { idempotencyKey: crypto.randomUUID() },
    );

    const clustersB = new MockClusterRepository(optionsB);
    expect(await clustersB.listClusters()).toHaveLength(0);
    await expect(
      clustersB.updateCluster(created.id, {
        expectedVersion: created.version,
        name: "Cross-workspace edit",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      clustersB.deleteCluster(created.id, { expectedVersion: created.version }),
    ).rejects.toMatchObject({ code: "not_found" });

    // Same workspace, different actor: workspace-scoped collaborative data is visible.
    const clustersOtherActor = new MockClusterRepository(optionsSameWorkspaceOtherUser);
    expect(
      (await clustersOtherActor.listClusters()).some((cluster) => cluster.id === created.id),
    ).toBe(true);
  });
});
