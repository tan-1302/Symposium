import { describe, expect, it } from "vitest";

import type { EntityRef } from "@/domain/contracts";
import type { ResearchRepository } from "@/application/ports/research-repository";
import type { GraphRepository } from "@/application/ports/graph-repository";
import type { LearningRepository } from "@/application/ports/learning-repository";
import { richDocFromPlainText } from "@/domain/content";

export interface ContractSession {
  readonly workspaceId: string;
  readonly userId: string;
}

export interface ContractFixture {
  /** Session that owns the deterministic graph fixture. */
  readonly primary: ContractSession;
  /** Different workspace/user for isolation checks. */
  readonly secondary: ContractSession;
  /** Another user in the primary workspace for layout ownership checks. */
  readonly sameWorkspaceUser: ContractSession;
  readonly expectedNodes: number;
  readonly expectedRelationships: number;
  readonly lockedRef: EntityRef;
  readonly canary: string;
}

export interface RepositoryContractEnvironment {
  readonly name: string;
  readonly fixture: ContractFixture;
  graph(session: ContractSession): GraphRepository;
  learning(session: ContractSession): LearningRepository;
  research(session: ContractSession): ResearchRepository;
}

/**
 * Storage-independent contract tests. System 2 can run this same function
 * against its HTTP/PostgreSQL repositories by supplying the environment.
 */
export function runRepositoryContractTests(
  env: RepositoryContractEnvironment,
): void {
  const { fixture } = env;
  const mutation = () => ({ idempotencyKey: crypto.randomUUID() });

  describe(`repository contract: ${env.name}`, () => {
    it("returns a referentially valid safe graph snapshot", async () => {
      const graph = env.graph(fixture.primary);
      const snapshot = await graph.getGraph();

      expect(snapshot.counts).toEqual({
        nodes: fixture.expectedNodes,
        relationships: fixture.expectedRelationships,
      });
      expect(new Set(snapshot.nodes.map((node) => node.id)).size).toBe(
        snapshot.nodes.length,
      );

      const nodeIds = new Set(snapshot.nodes.map((node) => node.id));
      for (const link of snapshot.relationships) {
        expect(link.memberIds.length).toBeGreaterThanOrEqual(2);
        expect(new Set(link.memberIds).size).toBe(link.memberIds.length);
        for (const memberId of link.memberIds) {
          expect(nodeIds.has(memberId)).toBe(true);
        }
        if (link.kind === "self-string") {
          expect(link.memberIds).toHaveLength(2);
        }
      }

      for (const position of Object.values(snapshot.layout.positions)) {
        expect(Number.isFinite(position.x)).toBe(true);
        expect(Number.isFinite(position.y)).toBe(true);
      }
    });

    it("creates self entities and relationships without a provider", async () => {
      const graph = env.graph(fixture.primary);
      const self = await graph.createObservation(
        {
          kind: "self-observation",
          rawContext: richDocFromPlainText("A personal observation"),
        },
        mutation(),
      );
      const formal = await graph.createObservation(
        {
          kind: "observation",
          title: "A manual formal draft",
        },
        mutation(),
      );
      const link = await graph.createConnection(
        {
          kind: "self-string",
          memberIds: [self.id, formal.id],
          rationale: "A personal bridge",
        },
        mutation(),
      );

      const reloaded = env.graph(fixture.primary);
      const snapshot = await reloaded.getGraph();
      expect(snapshot.nodes.some((node) => node.id === self.id)).toBe(true);
      expect(
        snapshot.relationships.some((item) => item.id === link.id),
      ).toBe(true);
    });

    it("does not leak another workspace's data", async () => {
      const snapshot = await env.graph(fixture.secondary).getGraph();
      expect(snapshot.nodes).toHaveLength(0);
      expect(snapshot.relationships).toHaveLength(0);
    });


    it("returns the original result for repeated idempotent creation", async () => {
      const graph = env.graph(fixture.primary);
      const key = crypto.randomUUID();
      const input = {
        kind: "observation" as const,
        title: `Idempotent node ${crypto.randomUUID()}`,
      };

      const first = await graph.createObservation(input, {
        idempotencyKey: key,
      });
      const replay = await graph.createObservation(input, {
        idempotencyKey: key,
      });
      expect(replay.id).toBe(first.id);

      const snapshot = await env.graph(fixture.primary).getGraph();
      expect(snapshot.nodes.filter((node) => node.title === input.title)).toHaveLength(1);

      await expect(
        graph.createObservation(
          { kind: "observation", title: `${input.title} changed` },
          { idempotencyKey: key },
        ),
      ).rejects.toMatchObject({ code: "conflict" });

      const other = env.graph(fixture.secondary);
      const isolated = await other.createObservation(input, {
        idempotencyKey: key,
      });
      expect(isolated.id).not.toBe(first.id);
    });

    it("serializes concurrent creation with one idempotency key", async () => {
      const graph = env.graph(fixture.primary);
      const key = crypto.randomUUID();
      const input = {
        kind: "observation" as const,
        title: `Concurrent idempotent ${crypto.randomUUID()}`,
      };

      const results = await Promise.all([
        graph.createObservation(input, { idempotencyKey: key }),
        graph.createObservation(input, { idempotencyKey: key }),
      ]);
      expect(results[0].id).toBe(results[1].id);

      const snapshot = await env.graph(fixture.primary).getGraph();
      expect(snapshot.nodes.filter((node) => node.title === input.title)).toHaveLength(1);
    });

    it("applies idempotency to personal research creation", async () => {
      const research = env.research(fixture.primary);
      const key = crypto.randomUUID();
      const input = {
        entityRef: fixture.lockedRef,
        type: "hypothesis" as const,
        content: richDocFromPlainText("Idempotent research"),
      };

      const first = await research.createEntry(input, {
        idempotencyKey: key,
      });
      const replay = await research.createEntry(input, {
        idempotencyKey: key,
      });
      expect(replay.id).toBe(first.id);

      await expect(
        research.createEntry(
          { ...input, content: richDocFromPlainText("Different request") },
          { idempotencyKey: key },
        ),
      ).rejects.toMatchObject({ code: "conflict" });
    });

    it("requires the current version to delete personal research", async () => {
      const research = env.research(fixture.primary);
      const created = await research.createEntry(
        {
          entityRef: fixture.lockedRef,
          type: "hypothesis",
          content: richDocFromPlainText("Delete me"),
        },
        mutation(),
      );

      await expect(
        research.deleteEntry(created.id, {
          expectedVersion: created.version + 1,
        }),
      ).rejects.toMatchObject({ code: "conflict" });

      const stillThere = await research.listEntries(fixture.lockedRef);
      expect(stillThere.some((entry) => entry.id === created.id)).toBe(true);

      await expect(
        env
          .research(fixture.secondary)
          .deleteEntry(created.id, { expectedVersion: created.version }),
      ).rejects.toMatchObject({ code: "not_found" });

      await research.deleteEntry(created.id, {
        expectedVersion: created.version,
      });
      const after = await research.listEntries(fixture.lockedRef);
      expect(after.some((entry) => entry.id === created.id)).toBe(false);
    });

    it("serializes concurrent research edit and deletion", async () => {
      const research = env.research(fixture.primary);
      const created = await research.createEntry(
        {
          entityRef: fixture.lockedRef,
          type: "hypothesis",
          content: richDocFromPlainText("Race me"),
        },
        mutation(),
      );

      const results = await Promise.allSettled([
        research.updateEntry(created.id, {
          expectedVersion: created.version,
          content: richDocFromPlainText("Updated"),
        }),
        research.deleteEntry(created.id, {
          expectedVersion: created.version,
        }),
      ]);

      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    });

    it("rejects invalid membership with typed errors", async () => {
      const graph = env.graph(fixture.primary);
      const node = await graph.createObservation(
        {
          kind: "observation",
          title: "Validation target",
        },
        mutation(),
      );
      await expect(
        graph.createConnection(
          {
            kind: "self-string",
            memberIds: [node.id, node.id],
            rationale: "invalid",
          },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });
    });

    it("keeps layouts independent per user and view", async () => {
      const primary = env.graph(fixture.primary);
      const sameWorkspace = env.graph(fixture.sameWorkspaceUser);

      const primaryLayout = await primary.getLayout("canvas");
      const otherLayout = await sameWorkspace.getLayout("canvas");
      expect(otherLayout.id).not.toBe(primaryLayout.id);

      const focusLayout = await primary.getLayout("focus");
      expect(focusLayout.id).not.toBe(primaryLayout.id);

      const updatedOther = await sameWorkspace.patchLayout("canvas", {
        expectedVersion: otherLayout.version,
        positions: [
          {
            observationId: (await primary.getGraph()).nodes[0].id,
            x: 42,
            y: 43,
          },
        ],
      });
      expect(updatedOther.version).toBe(otherLayout.version + 1);

      const unchangedPrimary = await primary.getLayout("canvas");
      expect(unchangedPrimary.version).toBe(primaryLayout.version);
    });

    it("rolls back a layout patch when a later member is invalid", async () => {
      const graph = env.graph(fixture.primary);
      const layout = await graph.getLayout("canvas");
      const firstNode = (await graph.getGraph()).nodes[0];
      const before = layout.positions[firstNode.id];

      await expect(
        graph.patchLayout("canvas", {
          expectedVersion: layout.version,
          positions: [
            { observationId: firstNode.id, x: 777, y: 888 },
            {
              observationId: "99999999-9999-4999-8999-999999999999",
              x: 1,
              y: 2,
            },
          ],
        }),
      ).rejects.toMatchObject({ code: "validation" });

      const after = await graph.getLayout("canvas");
      expect(after.version).toBe(layout.version);
      expect(after.positions[firstNode.id] ?? null).toEqual(before ?? null);
    });

    it("serializes concurrent layout updates on the same version", async () => {
      const graph = env.graph(fixture.primary);
      const layout = await graph.getLayout("canvas");
      const firstNode = (await graph.getGraph()).nodes[0];

      const results = await Promise.allSettled([
        graph.patchLayout("canvas", {
          expectedVersion: layout.version,
          positions: [{ observationId: firstNode.id, x: 10, y: 10 }],
        }),
        graph.patchLayout("canvas", {
          expectedVersion: layout.version,
          positions: [{ observationId: firstNode.id, x: 20, y: 20 }],
        }),
      ]);

      const fulfilled = results.filter((result) => result.status === "fulfilled");
      const rejected = results.filter((result) => result.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const rejection = rejected[0] as PromiseRejectedResult;
      expect(rejection.reason).toMatchObject({ code: "conflict" });

      const finalLayout = await graph.getLayout("canvas");
      expect(finalLayout.version).toBe(layout.version + 1);
    });

    it("withholds Stage 2 content until an explicit reveal", async () => {
      const learning = env.learning(fixture.primary);
      const locked = await learning.getLearning(fixture.lockedRef);

      expect(locked.stage2.state).toBe("locked");
      expect(JSON.stringify(locked)).not.toContain(fixture.canary);

      if (locked.stage2.state !== "locked") {
        throw new Error("expected a locked Stage 2 projection");
      }

      const revealed = await learning.reveal(
        fixture.lockedRef,
        locked.stage2.revisionId,
      );
      expect(revealed.stage2.state).toBe("revealed");
      expect(JSON.stringify(revealed)).toContain(fixture.canary);
    });

    it("validates and round-trips personal research content", async () => {
      const research = env.research(fixture.primary);
      const latex = "\\frac{d}{dx}x^2=2x";
      const created = await research.createEntry(
        {
          entityRef: fixture.lockedRef,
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

      expect(JSON.stringify(created.content)).toContain(latex);

      await expect(
        research.createEntry(
          {
            entityRef: fixture.lockedRef,
            type: "hypothesis",
            content: {
              schemaVersion: 1,
              doc: { type: "doc", content: [{ type: "text" }] },
            },
          },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });

      await expect(
        research.createEntry(
          {
            entityRef: fixture.lockedRef,
            type: "hypothesis",
            content: {
              schemaVersion: 1,
              doc: {
                type: "doc",
                content: [
                  { type: "blockMath", attrs: { latex: "\\input{secret}" } },
                ],
              },
            },
          },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });

      const updates = await Promise.allSettled([
        research.updateEntry(created.id, {
          expectedVersion: created.version,
          content: richDocFromPlainText("first"),
        }),
        research.updateEntry(created.id, {
          expectedVersion: created.version,
          content: richDocFromPlainText("second"),
        }),
      ]);

      expect(updates.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(updates.filter((result) => result.status === "rejected")).toHaveLength(1);
    });
  });
}
