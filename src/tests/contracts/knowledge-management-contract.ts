import { describe, expect, it } from "vitest";

import type { EntityRef } from "@/domain/contracts";
import { richDocFromPlainText } from "@/domain/content";
import type { GraphManagementRepository } from "@/application/ports/graph-repository";
import type { LearningRepository } from "@/application/ports/learning-repository";
import type { ResearchRepository } from "@/application/ports/research-repository";

export interface ManagementContractSession {
  readonly workspaceId: string;
  readonly userId: string;
}

export interface ManagementContractFixture {
  readonly primary: ManagementContractSession;
  readonly secondary: ManagementContractSession;
  /** Another actor in the primary workspace for layout ownership checks. */
  readonly sameWorkspaceUser: ManagementContractSession;
  /** Unique Stage 2 canary from the fixture; must never appear in search. */
  readonly canary: string;
}

/** Deterministic researched-history fixture returned by the adapter setup. */
export interface ResearchedHistoryFixture {
  readonly entityRef: EntityRef;
  readonly activeRevisionId: string;
  readonly historicalRevisionId: string;
  readonly allRevisionIds: readonly string[];
  readonly researchEntryIds: readonly string[];
  readonly sourceLinkIds: readonly string[];
  readonly revealRevisionIds: readonly string[];
  readonly canary: string;
}

export interface RelationshipHistoryFixture extends ResearchedHistoryFixture {
  readonly memberIds: readonly string[];
}

export type ObservationHistoryFixture = ResearchedHistoryFixture;

export interface HistoryInspection {
  readonly revisionIds: readonly string[];
  readonly memberSnapshots: readonly (readonly string[] | null)[];
  readonly stage1RevisionIds: readonly string[];
  readonly stage2RevisionIds: readonly string[];
  readonly researchEntryIds: readonly string[];
  readonly revealKeys: readonly string[];
  readonly sourceLinkIds: readonly string[];
  readonly sourceLinkVisibilities: Readonly<Record<string, string>>;
  readonly layoutPositionCount: number;
}

export interface KnowledgeManagementContractEnvironment {
  readonly name: string;
  readonly fixture: ManagementContractFixture;
  graph(session: ManagementContractSession): GraphManagementRepository;
  research(session: ManagementContractSession): ResearchRepository;
  learning(session: ManagementContractSession): LearningRepository;
  /**
   * Adapter-owned setup for researched entities. The same shape can be seeded in
   * PostgreSQL (private revisions, reveals, sources, membership snapshots).
   */
  seedResearchedRelationship(
    session: ManagementContractSession,
  ): Promise<RelationshipHistoryFixture>;
  seedResearchedObservation(
    session: ManagementContractSession,
  ): Promise<ObservationHistoryFixture>;
  inspectHistory(
    session: ManagementContractSession,
    entityRef: EntityRef,
  ): Promise<HistoryInspection>;
}

/**
 * FE-03B shared contract suite: creation of all four kinds, editing with
 * optimistic concurrency, duplicate/self-loop rejection, ordered and atomic
 * membership, archive preview/archival with historical preservation, safe
 * local search, layout persistence and workspace isolation.
 *
 * System 2 can run this against the HTTP/PostgreSQL adapter once the additive
 * `GraphManagementRepository` operations exist. It is separate from
 * `runRepositoryContractTests` so the FE-03A suite keeps its signature.
 */
export function runKnowledgeManagementContractTests(
  env: KnowledgeManagementContractEnvironment,
): void {
  const { fixture } = env;
  const unique = (label: string) => `${label} ${crypto.randomUUID()}`;
  const mutation = () => ({ idempotencyKey: crypto.randomUUID() });

  async function createNode(
    label: string,
    kind: "observation" | "self-observation" = "observation",
  ) {
    const graph = env.graph(fixture.primary);
    return kind === "observation"
      ? graph.createObservation({ kind, title: unique(label) }, mutation())
      : graph.createObservation(
          { kind, rawContext: richDocFromPlainText(unique(label)) },
          mutation(),
        );
  }

  describe(`knowledge management contract: ${env.name}`, () => {
    it("creates all four entity kinds and persists them after reload", async () => {
      const graph = env.graph(fixture.primary);
      const observation = await graph.createObservation(
        {
          kind: "observation",
          title: unique("Formal observation"),
          safeSummary: "A manual safe summary",
          dimension: "physics",
          tags: ["alpha", "beta"],
        },
        mutation(),
      );
      const selfObservation = await graph.createObservation(
        {
          kind: "self-observation",
          rawContext: richDocFromPlainText("A private raw thought"),
        },
        mutation(),
      );
      const connection = await graph.createConnection(
        {
          kind: "connection",
          title: unique("Formal connection"),
          safeSummary: "Shared structure",
          memberIds: [observation.id, selfObservation.id],
        },
        mutation(),
      );
      const selfString = await graph.createConnection(
        {
          kind: "self-string",
          rationale: "A personal bridge",
          memberIds: [observation.id, selfObservation.id],
        },
        mutation(),
      );

      expect(selfObservation.title.trim().length).toBeGreaterThan(0);
      expect(selfObservation.kind).toBe("self-observation");

      // A fresh repository instance proves durability, not in-memory state.
      const reloaded = env.graph(fixture.primary);
      const storedObservation = await reloaded.getObservation(observation.id);
      expect(storedObservation.title).toBe(observation.title);
      expect(storedObservation.tags).toEqual(["alpha", "beta"]);
      expect(storedObservation.status).toBe("draft");

      const storedConnection = await reloaded.getConnection(connection.id);
      expect(storedConnection.memberIds).toEqual([
        observation.id,
        selfObservation.id,
      ]);
      const storedString = await reloaded.getConnection(selfString.id);
      expect(storedString.kind).toBe("self-string");
      expect(storedString.memberIds).toHaveLength(2);

      const snapshot = await reloaded.getGraph();
      expect(snapshot.nodes.some((node) => node.id === observation.id)).toBe(
        true,
      );
      expect(
        snapshot.relationships.some((link) => link.id === connection.id),
      ).toBe(true);
    });
    it("edits observations with expected versions and never overwrites newer data", async () => {
      const graph = env.graph(fixture.primary);
      const created = await graph.createObservation(
        { kind: "observation", title: unique("Editable observation") },
        mutation(),
      );

      const edited = await graph.updateObservation(created.id, {
        expectedVersion: created.version,
        title: unique("Edited title"),
        safeSummary: "Edited safe summary",
        dimension: "mathematics",
        tags: ["edited"],
      });
      expect(edited.version).toBe(created.version + 1);
      expect(edited.title).not.toBe(created.title);

      await expect(
        graph.updateObservation(created.id, {
          expectedVersion: created.version,
          title: "Stale overwrite",
        }),
      ).rejects.toMatchObject({ code: "conflict" });

      // A stale save must not modify the stored entity (draft is retained by
      // the caller; the repository is the authority on committed data).
      const afterConflict = await env
        .graph(fixture.primary)
        .getObservation(created.id);
      expect(afterConflict.title).toBe(edited.title);
      expect(afterConflict.version).toBe(edited.version);

      const second = await graph.updateObservation(created.id, {
        expectedVersion: edited.version,
        safeSummary: "Second edit",
      });
      expect(second.version).toBe(edited.version + 1);

      await expect(
        env.graph(fixture.secondary).updateObservation(created.id, {
          expectedVersion: second.version,
          title: "Other workspace",
        }),
      ).rejects.toMatchObject({ code: "not_found" });
    });
    it("edits relationship content and replaces membership atomically", async () => {
      const graph = env.graph(fixture.primary);
      const first = await createNode("Member one");
      const second = await createNode("Member two");
      const third = await createNode("Member three");

      const connection = await graph.createConnection(
        {
          kind: "connection",
          title: unique("Editable connection"),
          memberIds: [first.id, second.id],
        },
        mutation(),
      );

      const retitled = await graph.updateConnection(connection.id, {
        expectedVersion: connection.version,
        title: unique("Connection title edit"),
        safeSummary: "Updated safe summary",
      });
      expect(retitled.version).toBe(connection.version + 1);
      expect(retitled.memberIds).toEqual([first.id, second.id]);

      const extended = await graph.updateConnection(connection.id, {
        expectedVersion: retitled.version,
        memberIds: [third.id, first.id, second.id],
      });
      expect(extended.memberIds).toEqual([third.id, first.id, second.id]);
      expect(extended.activeRevisionId).toBeNull();

      const reloaded = await env
        .graph(fixture.primary)
        .getConnection(connection.id);
      expect(reloaded.memberIds).toEqual([third.id, first.id, second.id]);

      await expect(
        graph.updateConnection(connection.id, {
          expectedVersion: extended.version,
          memberIds: [first.id, first.id],
        }),
      ).rejects.toMatchObject({ code: "validation" });

      const unchanged = await env
        .graph(fixture.primary)
        .getConnection(connection.id);
      expect(unchanged.memberIds).toEqual([third.id, first.id, second.id]);

      const selfString = await graph.createConnection(
        {
          kind: "self-string",
          rationale: "Personal rationale",
          memberIds: [first.id, second.id],
          style: { tone: "strong", weight: 2, dash: "dashed" },
        },
        mutation(),
      );

      const restyled = await graph.updateConnection(selfString.id, {
        expectedVersion: selfString.version,
        title: null,
        rationale: "Edited personal rationale",
        style: { tone: "muted", weight: 1, dash: "solid" },
      });
      expect(restyled.title).toBeNull();
      expect(restyled.kind === "self-string" && restyled.rationale).toBe(
        "Edited personal rationale",
      );

      await expect(
        graph.updateConnection(selfString.id, {
          expectedVersion: restyled.version,
          memberIds: [first.id, second.id, third.id],
        }),
      ).rejects.toMatchObject({ code: "validation" });

      await expect(
        graph.updateConnection(selfString.id, {
          expectedVersion: restyled.version,
          memberIds: [first.id, first.id],
        }),
      ).rejects.toMatchObject({ code: "validation" });

      const formal = await graph.createConnection(
        {
          kind: "connection",
          title: unique("Formal rules"),
          memberIds: [first.id, second.id],
        },
        mutation(),
      );
      await expect(
        graph.updateConnection(formal.id, {
          expectedVersion: formal.version,
          title: null,
        }),
      ).rejects.toMatchObject({ code: "validation" });
      await expect(
        graph.updateConnection(formal.id, {
          expectedVersion: formal.version,
          rationale: "Not allowed on a formal Connection",
        }),
      ).rejects.toMatchObject({ code: "validation" });
    });
    it("rejects invalid entities, duplicate members and self-loops", async () => {
      const graph = env.graph(fixture.primary);
      const first = await createNode("Invalid target one");
      const second = await createNode("Invalid target two");
      const third = await createNode("Invalid target three");

      await expect(
        graph.createObservation(
          { kind: "observation", title: "   " },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });

      await expect(
        graph.createObservation({ kind: "self-observation" }, mutation()),
      ).rejects.toMatchObject({ code: "validation" });

      await expect(
        graph.createConnection(
          {
            kind: "connection",
            title: unique("Duplicate members"),
            memberIds: [first.id, first.id],
          },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });

      await expect(
        graph.createConnection(
          {
            kind: "self-string",
            rationale: "Self-loop",
            memberIds: [first.id, first.id],
          },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });

      await expect(
        graph.createConnection(
          {
            kind: "self-string",
            rationale: "Three endpoints",
            memberIds: [first.id, second.id, third.id],
          },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });

      await expect(
        graph.createConnection(
          {
            kind: "connection",
            title: unique("Unknown member"),
            memberIds: [first.id, "99999999-9999-4999-8999-999999999999"],
          },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });

      await expect(
        graph.updateObservation(first.id, {
          expectedVersion: first.version,
          title: "Unknown patch field",
          status: "archived",
        } as never),
      ).rejects.toMatchObject({ code: "validation" });

      await expect(
        graph.updateObservation(first.id, {
          expectedVersion: first.version,
        }),
      ).rejects.toMatchObject({ code: "validation" });
    });

    it("creates two- and three-member relationships with ordered, atomic membership", async () => {
      const graph = env.graph(fixture.primary);
      const first = await createNode("Order first");
      const second = await createNode("Order second");
      const third = await createNode("Order third");

      const threeMember = await graph.createConnection(
        {
          kind: "connection",
          title: unique("Three-member connection"),
          memberIds: [third.id, first.id, second.id],
        },
        mutation(),
      );
      expect(threeMember.memberIds).toEqual([third.id, first.id, second.id]);

      const reloaded = await env
        .graph(fixture.primary)
        .getConnection(threeMember.id);
      expect(reloaded.memberIds).toEqual([third.id, first.id, second.id]);

      const twoMember = await graph.createConnection(
        {
          kind: "connection",
          title: unique("Two-member connection"),
          memberIds: [second.id, first.id],
        },
        mutation(),
      );
      expect(twoMember.memberIds).toHaveLength(2);

      const before = (await graph.getGraph()).relationships.length;
      await expect(
        graph.createConnection(
          {
            kind: "connection",
            title: unique("Atomic failure"),
            memberIds: [first.id, second.id, "99999999-9999-4999-8999-999999999999"],
          },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });

      const after = await graph.getGraph();
      expect(after.relationships.length).toBe(before);
      expect(after.relationships.some((link) => link.memberIds.length === 3)).toBe(
        true,
      );
    });
    it("archives an observation with incident relationships and preserves history", async () => {
      const graph = env.graph(fixture.primary);
      const research = env.research(fixture.primary);
      const anchor = await createNode("Archive anchor");
      const neighbour = await createNode("Archive neighbour");
      const other = await createNode("Archive other");

      const connection = await graph.createConnection(
        {
          kind: "connection",
          title: unique("Archived incidence"),
          memberIds: [anchor.id, neighbour.id],
        },
        mutation(),
      );
      const selfString = await graph.createConnection(
        {
          kind: "self-string",
          rationale: "Incident personal thread",
          memberIds: [anchor.id, other.id],
        },
        mutation(),
      );

      await research.createEntry(
        {
          entityRef: { type: "observation", id: anchor.id },
          type: "hypothesis",
          content: richDocFromPlainText("Preserved observation research"),
        },
        mutation(),
      );
      await research.createEntry(
        {
          entityRef: { type: "connection", id: connection.id },
          type: "investigation",
          content: richDocFromPlainText("Preserved relationship research"),
        },
        mutation(),
      );

      const preview = await graph.previewObservationArchive(anchor.id);
      expect(preview.version).toBe(anchor.version);
      expect(preview.counts.affectedRelationships).toBe(2);
      expect(
        preview.affectedRelationships.map((item) => item.id).sort(),
      ).toEqual([connection.id, selfString.id].sort());
      expect(preview.counts.preservedResearchEntries).toBe(1);

      await expect(
        graph.archiveObservation(anchor.id, {
          expectedVersion: anchor.version + 5,
        }),
      ).rejects.toMatchObject({ code: "conflict" });

      const result = await graph.archiveObservation(anchor.id, {
        expectedVersion: anchor.version,
      });
      expect(result.archivedRelationshipIds.sort()).toEqual(
        [connection.id, selfString.id].sort(),
      );

      const snapshot = await env.graph(fixture.primary).getGraph();
      expect(snapshot.nodes.some((node) => node.id === anchor.id)).toBe(false);
      expect(
        snapshot.relationships.some((link) => link.id === connection.id),
      ).toBe(false);
      expect(
        snapshot.relationships.some((link) => link.id === selfString.id),
      ).toBe(false);
      expect(snapshot.nodes.some((node) => node.id === neighbour.id)).toBe(true);

      // Historical membership and research survive archival.
      const archivedConnection = await env
        .graph(fixture.primary)
        .getConnection(connection.id);
      expect(archivedConnection.status).toBe("archived");
      expect(archivedConnection.memberIds).toEqual([anchor.id, neighbour.id]);

      const relationshipResearch = await research.listEntries({
        type: "connection",
        id: connection.id,
      });
      expect(
        JSON.stringify(relationshipResearch.map((entry) => entry.content)),
      ).toContain("Preserved relationship research");

      const observationResearch = await research.listEntries({
        type: "observation",
        id: anchor.id,
      });
      expect(observationResearch).toHaveLength(1);

      await expect(
        graph.updateObservation(anchor.id, {
          expectedVersion: result.version,
          title: "Archived cannot be edited",
        }),
      ).rejects.toMatchObject({ code: "validation" });

      await expect(
        graph.archiveObservation(anchor.id, {
          expectedVersion: result.version,
        }),
      ).rejects.toMatchObject({ code: "conflict" });

      await expect(
        graph.previewObservationArchive(anchor.id),
      ).rejects.toMatchObject({ code: "validation" });

      const search = await graph.search({ text: anchor.title.slice(0, 12) });
      expect(search.some((entry) => entry.id === anchor.id)).toBe(false);
    });
    it("archives a relationship without deleting its members or research", async () => {
      const graph = env.graph(fixture.primary);
      const research = env.research(fixture.primary);
      const first = await createNode("Relationship member one");
      const second = await createNode("Relationship member two");

      const relationship = await graph.createConnection(
        {
          kind: "self-string",
          rationale: "Archive this personal thread",
          memberIds: [first.id, second.id],
        },
        mutation(),
      );
      await research.createEntry(
        {
          entityRef: { type: "connection", id: relationship.id },
          type: "raw_thought",
          content: richDocFromPlainText("Preserved personal rationale research"),
        },
        mutation(),
      );

      const preview = await graph.previewConnectionArchive(relationship.id);
      expect(preview.counts.preservedResearchEntries).toBe(1);
      expect(preview.affectedRelationships).toHaveLength(0);

      await expect(
        graph.archiveConnection(relationship.id, {
          expectedVersion: relationship.version + 1,
        }),
      ).rejects.toMatchObject({ code: "conflict" });

      await graph.archiveConnection(relationship.id, {
        expectedVersion: relationship.version,
      });

      const snapshot = await env.graph(fixture.primary).getGraph();
      expect(
        snapshot.relationships.some((link) => link.id === relationship.id),
      ).toBe(false);
      expect(snapshot.nodes.some((node) => node.id === first.id)).toBe(true);
      expect(snapshot.nodes.some((node) => node.id === second.id)).toBe(true);

      const entries = await research.listEntries({
        type: "connection",
        id: relationship.id,
      });
      expect(entries).toHaveLength(1);

      await expect(
        env.graph(fixture.secondary).archiveConnection(relationship.id, {
          expectedVersion: relationship.version,
        }),
      ).rejects.toMatchObject({ code: "not_found" });
    });
    it("searches safe metadata only and excludes archived or private content", async () => {
      const graph = env.graph(fixture.primary);
      const token = crypto.randomUUID().slice(0, 8);

      const formal = await graph.createObservation(
        {
          kind: "observation",
          title: `Searchable ${token}`,
          safeSummary: `Summary ${token}`,
          dimension: `dim-${token}`,
          tags: [`tag-${token}`],
        },
        mutation(),
      );
      const personal = await graph.createObservation(
        {
          kind: "self-observation",
          title: unique("Private capture"),
          rawContext: richDocFromPlainText(`SECRET-RAW-${token}`),
        },
        mutation(),
      );
      const relationship = await graph.createConnection(
        {
          kind: "connection",
          title: `Relationship ${token}`,
          memberIds: [formal.id, personal.id],
        },
        mutation(),
      );
      const archived = await graph.createObservation(
        { kind: "observation", title: `Archived ${token}` },
        mutation(),
      );
      await graph.archiveObservation(archived.id, {
        expectedVersion: archived.version,
      });

      const byTitle = await graph.search({ text: token });
      expect(byTitle.some((entry) => entry.id === formal.id)).toBe(true);
      expect(byTitle.some((entry) => entry.id === personal.id)).toBe(false);
      expect(byTitle.some((entry) => entry.id === archived.id)).toBe(false);
      expect(
        byTitle.some((entry) => entry.id === relationship.id),
      ).toBe(true);
      expect(
        byTitle.find((entry) => entry.id === formal.id)?.matchedFields,
      ).toContain("title");

      const byDimension = await graph.search({ text: `dim-${token}` });
      expect(byDimension.map((entry) => entry.id)).toContain(formal.id);

      const byTag = await graph.search({ text: `tag-${token}` });
      expect(byTag.map((entry) => entry.id)).toContain(formal.id);
      expect(
        byTag.find((entry) => entry.id === formal.id)?.matchedFields,
      ).toContain("tag");

      const byKind = await graph.search({ text: "self-observation" });
      expect(
        byKind.some((entry) => entry.kind === "self-observation"),
      ).toBe(true);

      const byRelationshipKind = await graph.search({ text: "connection" });
      expect(
        byRelationshipKind.some((entry) => entry.kind === "connection"),
      ).toBe(true);

      // Raw personal content and Stage 2 content are not searchable.
      expect(await graph.search({ text: `SECRET-RAW-${token}` })).toEqual([]);
      expect(await graph.search({ text: fixture.canary })).toEqual([]);

      await expect(graph.search({ text: "a" })).rejects.toMatchObject({
        code: "validation",
      });

      expect(
        await env.graph(fixture.secondary).search({ text: token }),
      ).toEqual([]);
    });
    it("persists node positions and viewport per view", async () => {
      const graph = env.graph(fixture.primary);
      const node = await createNode("Layout persistence node");
      const layout = await graph.getLayout("canvas");

      const patched = await graph.patchLayout("canvas", {
        expectedVersion: layout.version,
        positions: [{ observationId: node.id, x: 123.5, y: -45.25, pinned: true }],
        viewport: { x: 12, y: 84, zoom: 1.5 },
      });
      expect(patched.version).toBe(layout.version + 1);

      const reloaded = await env.graph(fixture.primary).getLayout("canvas");
      expect(reloaded.positions[node.id]).toEqual({
        x: 123.5,
        y: -45.25,
        pinned: true,
      });
      expect(reloaded.viewport).toEqual({ x: 12, y: 84, zoom: 1.5 });

      const sphere = await env.graph(fixture.primary).getLayout("sphere");
      expect(sphere.id).not.toBe(reloaded.id);
      expect(sphere.positions[node.id]).toBeUndefined();

      const snapshot = await env.graph(fixture.primary).getGraph({
        viewKey: "canvas",
      });
      expect(snapshot.layout.positions[node.id]).toEqual({
        x: 123.5,
        y: -45.25,
        pinned: true,
      });
      expect(snapshot.layout.viewport).toEqual({ x: 12, y: 84, zoom: 1.5 });
    });

    it("serializes concurrent edits on one expected version", async () => {
      const graph = env.graph(fixture.primary);
      const created = await graph.createObservation(
        { kind: "observation", title: unique("Concurrent edit") },
        mutation(),
      );

      const results = await Promise.allSettled([
        graph.updateObservation(created.id, {
          expectedVersion: created.version,
          title: "First concurrent edit",
        }),
        graph.updateObservation(created.id, {
          expectedVersion: created.version,
          title: "Second concurrent edit",
        }),
      ]);

      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      const rejected = results.filter(
        (result) => result.status === "rejected",
      ) as PromiseRejectedResult[];
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toMatchObject({ code: "conflict" });

      const final = await env
        .graph(fixture.primary)
        .getObservation(created.id);
      expect(final.version).toBe(created.version + 1);
    });
    it("invalidates active research on membership change while preserving history", async () => {
      const primary = fixture.primary;
      const graph = env.graph(primary);
      const learning = env.learning(primary);
      const research = env.research(primary);
      const researched = await env.seedResearchedRelationship(primary);

      const before = await env.inspectHistory(primary, researched.entityRef);
      expect([...before.revisionIds].sort()).toEqual(
        [...researched.allRevisionIds].sort(),
      );
      expect(before.memberSnapshots).toEqual([
        researched.memberIds,
        researched.memberIds,
      ]);
      expect([...before.sourceLinkIds].sort()).toEqual(
        [...researched.sourceLinkIds].sort(),
      );
      expect(before.revealKeys).toHaveLength(1);
      expect(before.researchEntryIds).toEqual(
        expect.arrayContaining([researched.researchEntryIds[0]]),
      );

      const locked = await learning.getLearning(researched.entityRef);
      expect(locked.stage2.state).toBe("locked");
      expect(JSON.stringify(locked)).not.toContain(researched.canary);

      const summariesBefore = await learning.listRevisions(
        researched.entityRef,
      );
      const statesBefore = Object.fromEntries(
        summariesBefore.map((summary) => [summary.id, summary.stage2State]),
      );
      expect(statesBefore[researched.historicalRevisionId]).toBe("revealed");
      expect(statesBefore[researched.activeRevisionId]).toBe("locked");

      const third = await graph.createObservation(
        { kind: "observation", title: unique("Membership addition") },
        mutation(),
      );
      const current = await graph.getConnection(researched.entityRef.id);
      const updated = await graph.updateConnection(researched.entityRef.id, {
        expectedVersion: current.version,
        memberIds: [...researched.memberIds, third.id],
      });

      expect(updated.activeRevisionId).toBeNull();
      expect(updated.status).toBe("draft");
      expect(updated.memberIds).toEqual([...researched.memberIds, third.id]);

      const afterLearning = await learning.getLearning(researched.entityRef);
      expect(afterLearning.revisionId).toBeNull();
      expect(afterLearning.stage2.state).toBe("not_generated");
      expect(JSON.stringify(afterLearning)).not.toContain(researched.canary);

      const summariesAfter = await learning.listRevisions(
        researched.entityRef,
      );
      expect(
        Object.fromEntries(
          summariesAfter.map((summary) => [summary.id, summary.stage2State]),
        ),
      ).toEqual(statesBefore);

      const after = await env.inspectHistory(primary, researched.entityRef);
      expect([...after.revisionIds].sort()).toEqual(
        [...before.revisionIds].sort(),
      );
      expect(after.memberSnapshots).toEqual(before.memberSnapshots);
      expect(after.sourceLinkVisibilities).toEqual(
        before.sourceLinkVisibilities,
      );
      expect([...after.stage1RevisionIds].sort()).toEqual(
        [...before.stage1RevisionIds].sort(),
      );
      expect([...after.stage2RevisionIds].sort()).toEqual(
        [...before.stage2RevisionIds].sort(),
      );
      expect([...after.revealKeys].sort()).toEqual(
        [...before.revealKeys].sort(),
      );
      expect([...after.sourceLinkIds].sort()).toEqual(
        [...before.sourceLinkIds].sort(),
      );
      expect([...after.researchEntryIds].sort()).toEqual(
        [...before.researchEntryIds].sort(),
      );

      const entries = await research.listEntries(researched.entityRef);
      expect(entries.map((entry) => entry.id)).toContain(
        researched.researchEntryIds[0],
      );
      expect(await graph.search({ text: researched.canary })).toEqual([]);
    });

    it("archives a researched observation atomically and preserves its history", async () => {
      const primary = fixture.primary;
      const graph = env.graph(primary);
      const researched = await env.seedResearchedObservation(primary);
      const before = await env.inspectHistory(primary, researched.entityRef);
      expect(before.layoutPositionCount).toBeGreaterThan(0);

      const incidentNode = await graph.createObservation(
        { kind: "observation", title: unique("Incident archive target") },
        mutation(),
      );
      const incident = await graph.createConnection(
        {
          kind: "connection",
          title: unique("Incident with researched observation"),
          memberIds: [researched.entityRef.id, incidentNode.id],
        },
        mutation(),
      );

      const current = await graph.getObservation(researched.entityRef.id);
      const result = await graph.archiveObservation(
        researched.entityRef.id,
        { expectedVersion: current.version },
      );
      expect(result.archivedRelationshipIds).toContain(incident.id);

      const snapshot = await graph.getGraph();
      expect(
        snapshot.nodes.some((node) => node.id === researched.entityRef.id),
      ).toBe(false);
      expect(
        snapshot.relationships.some((link) => link.id === incident.id),
      ).toBe(false);

      const archivedIncident = await graph.getConnection(incident.id);
      expect(archivedIncident.status).toBe("archived");
      expect(archivedIncident.memberIds).toContain(researched.entityRef.id);

      const after = await env.inspectHistory(primary, researched.entityRef);
      expect([...after.revisionIds].sort()).toEqual(
        [...before.revisionIds].sort(),
      );
      expect([...after.stage1RevisionIds].sort()).toEqual(
        [...before.stage1RevisionIds].sort(),
      );
      expect([...after.stage2RevisionIds].sort()).toEqual(
        [...before.stage2RevisionIds].sort(),
      );
      expect([...after.revealKeys].sort()).toEqual(
        [...before.revealKeys].sort(),
      );
      expect([...after.sourceLinkIds].sort()).toEqual(
        [...before.sourceLinkIds].sort(),
      );
      expect([...after.researchEntryIds].sort()).toEqual(
        [...before.researchEntryIds].sort(),
      );
      expect(after.layoutPositionCount).toBe(before.layoutPositionCount);
      expect(after.sourceLinkVisibilities).toEqual(
        before.sourceLinkVisibilities,
      );

      const learning = await env
        .learning(primary)
        .getLearning(researched.entityRef);
      expect(JSON.stringify(learning)).not.toContain(researched.canary);
    });
  });
}







