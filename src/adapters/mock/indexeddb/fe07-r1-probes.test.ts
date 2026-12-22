import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockClusterRepository } from "@/adapters/mock/indexeddb/mock-cluster-repository";
import { MockSuggestionRepository } from "@/adapters/mock/indexeddb/mock-suggestion-repository";
import { richDocFromPlainText } from "@/domain/content";

const database = new DemoDatabase(
  `symposium-fe07-r1-probes-${crypto.randomUUID()}`,
);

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
const sameWorkspaceOtherActor = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userB,
} as const;

const RAW_CANARY = "FE07_R1_PRIVATE_RAW_CONTEXT_CANARY";

beforeAll(async () => {
  await initializeDemoData(await database.open());
});

afterAll(async () => {
  await database.close();
  await database.delete();
});

const mutation = () => ({ idempotencyKey: crypto.randomUUID() });

async function createLexicalThought(
  graph: MockGraphRepository,
  suffix: string,
) {
  return graph.createObservation(
    {
      kind: "self-observation",
      title: `Sunset prism light ${suffix}`,
      safeSummary:
        "Amber light through wet glass made me think about optics and physics.",
      dimension: "physics",
      tags: ["optics", "perception"],
      rawContext: richDocFromPlainText(
        `Private raw reflection ${RAW_CANARY} ${suffix}`,
      ),
    },
    mutation(),
  );
}

describe("FE-07-R1 focused concurrency and privacy probes", () => {
  it("persists one concurrent view-layout update and rejects the stale expectedVersion", async () => {
    const graph = new MockGraphRepository(optionsA);
    const layout = await graph.getLayout("canvas");
    // Reset a deterministic starting point for this view.
    const start = await graph.patchLayout("canvas", {
      expectedVersion: layout.version,
      positions: [
        {
          observationId: demoIds.observations.light,
          x: 10,
          y: 20,
        },
      ],
    });
    const results = await Promise.allSettled([
      graph.patchLayout("canvas", {
        expectedVersion: start.version,
        positions: [
          {
            observationId: demoIds.observations.light,
            x: 100,
            y: 200,
          },
        ],
      }),
      graph.patchLayout("canvas", {
        expectedVersion: start.version,
        positions: [
          {
            observationId: demoIds.observations.light,
            x: 300,
            y: 400,
          },
        ],
      }),
    ]);
    const fulfilled = results.filter(
      (result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof graph.patchLayout>>> =>
        result.status === "fulfilled",
    );
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ code: "conflict" });
    const persisted = await graph.getLayout("canvas");
    expect(persisted.version).toBe(start.version + 1);
    expect(persisted.positions[demoIds.observations.light]).toMatchObject({
      x: fulfilled[0]!.value.positions[demoIds.observations.light]?.x,
      y: fulfilled[0]!.value.positions[demoIds.observations.light]?.y,
    });
  });

  it("serializes concurrent primary cluster assignment so at most one primary membership survives", async () => {
    const clusters = new MockClusterRepository(optionsA);
    const graph = new MockGraphRepository(optionsA);
    const target = await createLexicalThought(graph, "primary probe");
    const first = await clusters.createCluster(
      { name: "Concurrent primary A" },
      mutation(),
    );
    const second = await clusters.createCluster(
      { name: "Concurrent primary B" },
      mutation(),
    );
    const results = await Promise.allSettled([
      clusters.updateCluster(first.id, {
        expectedVersion: first.version,
        members: [{ observationId: target.id, isPrimary: true }],
      }),
      clusters.updateCluster(second.id, {
        expectedVersion: second.version,
        members: [{ observationId: target.id, isPrimary: true }],
      }),
    ]);
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    const list = await clusters.listClusters();
    const memberships = list.flatMap((cluster) =>
      cluster.members
        .filter((member) => member.observationId === target.id)
        .map((member) => ({ clusterId: cluster.id, isPrimary: member.isPrimary })),
    );
    expect(memberships).toHaveLength(2);
    expect(memberships.filter((member) => member.isPrimary)).toHaveLength(1);
    const active = await graph.getObservation(target.id);
    expect(active.status).not.toBe("archived");
  });

  it("handles cluster deletion racing a membership mutation without losing canonical observations", async () => {
    const clusters = new MockClusterRepository(optionsA);
    const graph = new MockGraphRepository(optionsA);
    const target = await createLexicalThought(graph, "delete race");
    const doomed = await clusters.createCluster(
      {
        name: "Deleted cluster",
        members: [{ observationId: target.id, isPrimary: true }],
      },
      mutation(),
    );
    const mutable = await clusters.createCluster(
      { name: "Mutated cluster" },
      mutation(),
    );
    const [deleted, updated] = await Promise.allSettled([
      clusters.deleteCluster(doomed.id, {
        expectedVersion: doomed.version,
        idempotencyKey: crypto.randomUUID(),
      }),
      clusters.updateCluster(mutable.id, {
        expectedVersion: mutable.version,
        members: [{ observationId: target.id, isPrimary: true }],
      }),
    ]);
    expect(deleted.status).toBe("fulfilled");
    expect(updated.status).toBe("fulfilled");
    const list = await clusters.listClusters();
    expect(list.some((cluster) => cluster.id === doomed.id)).toBe(false);
    const mutableAfter = list.find((cluster) => cluster.id === mutable.id)!;
    expect(mutableAfter.members).toEqual([
      { observationId: target.id, isPrimary: true },
    ]);
    const observation = await graph.getObservation(target.id);
    expect(observation.id).toBe(target.id);
    expect(observation.status).not.toBe("archived");
  });

  it("resolves concurrent suggestion acceptance versus rejection with exactly one winner", async () => {
    const graph = new MockGraphRepository(optionsA);
    const suggestions = new MockSuggestionRepository(optionsA);
    const thought = await createLexicalThought(graph, "accept reject race");
    const generated = await suggestions.generateSuggestions(
      { sourceObservationId: thought.id, limit: 1 },
      mutation(),
    );
    const suggestion = generated[0]!;
    const before = await graph.getGraph();
    const results = await Promise.allSettled([
      suggestions.acceptSuggestion(
        suggestion.id,
        { expectedVersion: suggestion.version },
        { idempotencyKey: crypto.randomUUID() },
      ),
      suggestions.rejectSuggestion(
        suggestion.id,
        { expectedVersion: suggestion.version },
      ),
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const rejection = rejected[0];
    if (!rejection || rejection.status !== "rejected") {
      throw new Error("Expected one rejected operation.");
    }
    expect(rejection.reason).toMatchObject({ code: "conflict" });
    const all = await suggestions.listSuggestions({
      sourceObservationId: thought.id,
    });
    const stored = all.find((item) => item.id === suggestion.id)!;
    const after = await graph.getGraph();
    if (stored.state === "accepted") {
      expect(stored.acceptedConnectionId).toBeTruthy();
      expect(after.counts.relationships).toBe(before.counts.relationships + 1);
    } else {
      expect(stored.state).toBe("rejected");
      expect(stored.acceptedConnectionId).toBeNull();
      expect(after.counts.relationships).toBe(before.counts.relationships);
    }
  });

  it("rejects acceptance after an endpoint is archived and leaves the suggestion/graph unchanged", async () => {
    const graph = new MockGraphRepository(optionsA);
    const suggestions = new MockSuggestionRepository(optionsA);
    const thought = await createLexicalThought(graph, "archived endpoint");
    const generated = await suggestions.generateSuggestions(
      { sourceObservationId: thought.id, limit: 1 },
      mutation(),
    );
    const suggestion = generated[0]!;
    const target = await graph.getObservation(suggestion.targetObservationId);
    await graph.archiveObservation(target.id, {
      expectedVersion: target.version,
      idempotencyKey: crypto.randomUUID(),
    });
    const before = await graph.getGraph();
    await expect(
      suggestions.acceptSuggestion(
        suggestion.id,
        { expectedVersion: suggestion.version },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "validation" });
    const after = await graph.getGraph();
    expect(after.counts.relationships).toBe(before.counts.relationships);
    const stored = (
      await suggestions.listSuggestions({ sourceObservationId: thought.id })
    ).find((item) => item.id === suggestion.id)!;
    expect(stored.state).toBe("pending");
    expect(stored.acceptedConnectionId).toBeNull();
  });

  it("accepts after safe endpoint metadata changes using canonical identities without inventing stale invalidation", async () => {
    const graph = new MockGraphRepository(optionsA);
    const suggestions = new MockSuggestionRepository(optionsA);
    const thought = await createLexicalThought(graph, "metadata change");
    const generated = await suggestions.generateSuggestions(
      { sourceObservationId: thought.id, limit: 1 },
      mutation(),
    );
    const suggestion = generated[0]!;
    const target = await graph.getObservation(suggestion.targetObservationId);
    await graph.updateObservation(target.id, {
      expectedVersion: target.version,
      safeSummary: "Updated safe metadata after suggestion generation.",
      tags: [...target.tags, "reviewed"],
    });
    const beforeCounts = await graph.getGraph();
    const accepted = await suggestions.acceptSuggestion(
      suggestion.id,
      {
        expectedVersion: suggestion.version,
        rationale: "User reviewed the suggestion after the metadata edit.",
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(accepted.suggestion.state).toBe("accepted");
    expect(accepted.connection.memberIds).toEqual([
      thought.id,
      suggestion.targetObservationId,
    ]);
    if (accepted.connection.kind !== "self-string") {
      throw new Error("Expected accepted self-string.");
    }
    expect(accepted.connection.rationale).toBe(
      "User reviewed the suggestion after the metadata edit.",
    );
    const afterCounts = await graph.getGraph();
    expect(afterCounts.counts.relationships).toBe(
      beforeCounts.counts.relationships + 1,
    );
    expect(
      (
        await suggestions.listSuggestions({
          sourceObservationId: thought.id,
        })
      ).filter((item) => item.id === suggestion.id),
    ).toHaveLength(1);
  });

  it("keeps graph snapshots workspace-owned and excludes private raw context from safe DTOs", async () => {
    const graphA = new MockGraphRepository(optionsA);
    const graphSameWorkspaceOtherActor = new MockGraphRepository(
      sameWorkspaceOtherActor,
    );
    const graphB = new MockGraphRepository(optionsB);
    const thought = await createLexicalThought(graphA, "privacy boundary");
    const snapshotA = await graphA.getGraph({ limit: 100 });
    const snapshotSameWorkspace = await graphSameWorkspaceOtherActor.getGraph({
      limit: 100,
    });
    const snapshotB = await graphB.getGraph({ limit: 100 });
    expect(JSON.stringify(snapshotA)).not.toContain(RAW_CANARY);
    // The database guide's workspace ownership model is authoritative for
    // single-owner demo workspaces: graph DTOs are workspace-scoped, not
    // creator-scoped, while private raw context never leaves the entity store.
    expect(snapshotSameWorkspace.nodes.some((node) => node.id === thought.id)).toBe(
      true,
    );
    expect(snapshotB.nodes.some((node) => node.id === thought.id)).toBe(false);
  });
});
