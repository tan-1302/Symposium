import { describe, expect, it } from "vitest";

import {
  demoIds,
  demoRelationshipAliases,
  demoWorkspacePositions,
} from "@/adapters/mock/fixtures/demo-ids";
import {
  createDemoSeed,
  demoSeed,
} from "@/adapters/mock/fixtures/demo-seed";

describe("deterministic demo fixture", () => {
  it("keeps the 14-node / 13-relationship demonstration dataset", () => {
    expect(demoSeed.observations).toHaveLength(14);
    expect(demoSeed.connections).toHaveLength(13);
    expect(
      demoSeed.observations.filter((node) => node.kind === "observation"),
    ).toHaveLength(10);
    expect(
      demoSeed.observations.filter((node) => node.kind === "self-observation"),
    ).toHaveLength(4);
    expect(
      demoSeed.connections.filter((link) => link.kind === "connection"),
    ).toHaveLength(8);
    expect(
      demoSeed.connections.filter((link) => link.kind === "self-string"),
    ).toHaveLength(5);
  });

  it("keeps referential integrity and cardinality rules", () => {
    const nodeIds = new Set(demoSeed.observations.map((node) => node.id));

    for (const relationship of demoSeed.connections) {
      expect(new Set(relationship.memberIds).size).toBe(
        relationship.memberIds.length,
      );
      for (const memberId of relationship.memberIds) {
        expect(nodeIds.has(memberId)).toBe(true);
      }
      if (relationship.kind === "self-string") {
        expect(relationship.memberIds).toHaveLength(2);
      } else {
        expect(relationship.memberIds.length).toBeGreaterThanOrEqual(2);
      }
    }

    for (const member of demoSeed.members) {
      expect(nodeIds.has(member.observationId)).toBe(true);
    }
  });

  it("provides a deterministic finite position for every node", () => {
    for (const observation of demoSeed.observations) {
      const position = demoWorkspacePositions[observation.id];
      expect(position, observation.id).toBeDefined();
      expect(Number.isFinite(position?.x)).toBe(true);
      expect(Number.isFinite(position?.y)).toBe(true);
    }
  });

  it("uses relationship UUIDs as alias keys and display aliases as labels", () => {
    const relationshipIds = new Set(
      demoSeed.connections.map((relationship) => relationship.id),
    );
    const aliases = Object.values(demoRelationshipAliases);

    expect(Object.keys(demoRelationshipAliases)).toHaveLength(13);
    expect(Object.keys(demoRelationshipAliases).every((id) => relationshipIds.has(id))).toBe(true);
    expect(new Set(aliases).size).toBe(aliases.length);
    expect(demoRelationshipAliases[demoIds.relationships.lightMusic]).toBe("CN-01");
    expect(demoRelationshipAliases[demoIds.relationships.selfLightToLight]).toBe("SS-01");
  });

  it("builds an identical seed on every call", () => {
    expect(JSON.stringify(createDemoSeed())).toBe(JSON.stringify(demoSeed));
  });
});
