import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockLearningRepository } from "@/adapters/mock/indexeddb/mock-learning-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { STAGE2_CANARY } from "@/adapters/mock/fixtures/demo-seed";
import { richDocFromPlainText } from "@/domain/content";

const dbName = `symposium-test-${crypto.randomUUID()}`;
const database = new DemoDatabase(dbName);
const mutation = () => ({ idempotencyKey: crypto.randomUUID() });

const graphOptions = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;

beforeAll(async () => {
  const db = await database.open();
  await initializeDemoData(db);
});

afterAll(async () => {
  await database.delete();
});

describe("demo graph repository", () => {
  it("loads the 14/13 UUID seed as safe DTOs", async () => {
    const snapshot = await new MockGraphRepository(graphOptions).getGraph();

    expect(snapshot.counts).toEqual({ nodes: 14, relationships: 13 });
    expect(Object.keys(snapshot.layout.positions)).toHaveLength(14);
    expect(snapshot.nodes.every((node) => /^[0-9a-f-]{36}$/i.test(node.id))).toBe(true);
    expect(snapshot.relationships.every((link) => link.memberIds.length >= 2)).toBe(true);
  });

  it("creates a self observation and a self string without a provider", async () => {
    const graph = new MockGraphRepository(graphOptions);
    const created = await graph.createObservation(
      {
        kind: "self-observation",
        rawContext: richDocFromPlainText("A new personal observation"),
      },
      mutation(),
    );
    const second = await graph.createObservation(
      {
        kind: "observation",
        title: "A manual formal draft",
      },
      mutation(),
    );
    const link = await graph.createConnection(
      {
        kind: "self-string",
        memberIds: [created.id, second.id],
        rationale: "A personal bridge",
      },
      mutation(),
    );

    const snapshot = await new MockGraphRepository(graphOptions).getGraph();
    expect(snapshot.nodes.some((node) => node.id === created.id)).toBe(true);
    expect(snapshot.relationships.some((item) => item.id === link.id)).toBe(true);
  });

  it("rejects duplicate self-string endpoints and invalid members", async () => {
    const graph = new MockGraphRepository(graphOptions);
    await expect(
      graph.createConnection(
        {
          kind: "self-string",
          memberIds: [demoIds.observations.light, demoIds.observations.light],
          rationale: "invalid",
        },
        mutation(),
      ),
    ).rejects.toMatchObject({ code: "validation" });

    await expect(
      graph.createConnection(
        {
          kind: "connection",
          title: "Cross workspace link",
          memberIds: [
            demoIds.observations.light,
            "99999999-9999-4999-8999-999999999999",
          ],
        },
        mutation(),
      ),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("persists layouts with optimistic versions", async () => {
    const graph = new MockGraphRepository(graphOptions);
    const layout = await graph.getLayout("canvas");
    const next = await graph.patchLayout("canvas", {
      expectedVersion: layout.version,
      positions: [{ observationId: demoIds.observations.light, x: 1, y: 2 }],
    });
    expect(next.version).toBe(layout.version + 1);

    await expect(
      graph.patchLayout("canvas", {
        expectedVersion: layout.version,
        positions: [{ observationId: demoIds.observations.light, x: 3, y: 4 }],
      }),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("simulates a recoverable read failure", async () => {
    let fail = true;
    const graph = new MockGraphRepository({
      ...graphOptions,
      beforeRead: () => {
        if (!fail) return;
        fail = false;
        throw new Error("Simulated failure");
      },
    });

    await expect(graph.getGraph()).rejects.toThrow("Simulated failure");
    await expect(graph.getGraph()).resolves.toBeTruthy();
  });

  it("scopes data by workspace and never auto-seeds", async () => {
    const other = new MockGraphRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    const empty = await other.getGraph();
    expect(empty.nodes).toHaveLength(0);
    expect(empty.relationships).toHaveLength(0);

    const fresh = new DemoDatabase(`symposium-empty-${crypto.randomUUID()}`);
    const unseeded = await new MockGraphRepository({
      database: fresh,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    }).getGraph();
    expect(unseeded.nodes).toHaveLength(0);
    await fresh.delete();
  });
});

describe("learning and content contracts", () => {
  it("keeps Stage 2 content absent while locked and reveals it explicitly", async () => {
    const ref = { type: "observation" as const, id: demoIds.observations.light };
    const learning = new MockLearningRepository(graphOptions);
    const locked = await learning.getLearning(ref);

    expect(locked.stage2.state).toBe("locked");
    expect(JSON.stringify(locked)).not.toContain(STAGE2_CANARY);
    expect(locked.sources.every((source) => source.visibility === "pre_reveal")).toBe(
      true,
    );

    const revealed = await learning.reveal(ref, locked.stage2.revisionId!);
    expect(revealed.stage2.state).toBe("revealed");
    expect(JSON.stringify(revealed)).toContain(STAGE2_CANARY);

    const again = await learning.reveal(ref, locked.stage2.revisionId!);
    expect(again.stage2.state).toBe("revealed");
  });

  it("round-trips personal LaTeX without rewriting it", async () => {
    const research = new MockResearchRepository(graphOptions);
    const latex = "\\frac{d}{dx}x^2=2x";
    const created = await research.createEntry(
      {
        entityRef: { type: "observation", id: demoIds.observations.light },
        type: "hypothesis",
        content: {
          schemaVersion: 1,
          doc: {
            type: "doc",
            content: [{ type: "blockMath", attrs: { latex } }],
          },
        },
      },
      mutation(),
    );

    const entries = await new MockResearchRepository(graphOptions).listEntries({
      type: "observation",
      id: demoIds.observations.light,
    });
    const stored = entries.find((entry) => entry.id === created.id);
    expect(stored).toBeDefined();
    expect(JSON.stringify(stored?.content)).toContain("\\frac{d}{dx}x^2=2x");
  });
});
