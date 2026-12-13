import { describe, expect, it } from "vitest";

import type { KnowledgeEntity } from "@/domain/graph";
import { listKnowledgeEntities, listRelationships } from "@/domain/graph-projection";

import { syntheticGraphDataset } from "@/features/playground/data/synthetic-graph";

const entities = listKnowledgeEntities(syntheticGraphDataset);
const relationships = listRelationships(syntheticGraphDataset);

describe("synthetic graph dataset", () => {
  it("contains 10–15 nodes across both knowledge families", () => {
    expect(syntheticGraphDataset.observations.length).toBe(10);
    expect(syntheticGraphDataset.selfObservations.length).toBe(4);
    expect(entities.length).toBeGreaterThanOrEqual(10);
    expect(entities.length).toBeLessThanOrEqual(15);
  });

  it("contains multiple self-observations and both relationship kinds", () => {
    expect(syntheticGraphDataset.selfObservations.length).toBeGreaterThanOrEqual(
      2,
    );
    expect(syntheticGraphDataset.connections.length).toBeGreaterThanOrEqual(2);
    expect(syntheticGraphDataset.selfStrings.length).toBeGreaterThanOrEqual(2);
  });

  it("uses unique ids for every entity and relationship", () => {
    const entityIds = entities.map((entity) => entity.id);
    const relationshipIds = relationships.map(
      (relationship) => relationship.id,
    );

    expect(new Set(entityIds).size).toBe(entityIds.length);
    expect(new Set(relationshipIds).size).toBe(relationshipIds.length);
  });

  it("resolves every relationship member to a distinct entity", () => {
    const entityIds = new Set(entities.map((entity) => entity.id));

    for (const relationship of relationships) {
      expect(relationship.memberIds.length).toBeGreaterThanOrEqual(2);
      expect(new Set(relationship.memberIds).size).toBe(
        relationship.memberIds.length,
      );

      for (const memberId of relationship.memberIds) {
        expect(entityIds.has(memberId), `${relationship.id} -> ${memberId}`).toBe(
          true,
        );
      }
    }
  });

  it("provides one finite layout position for every entity", () => {
    for (const entity of entities) {
      const position = syntheticGraphDataset.layout.positions[entity.id];
      expect(position, entity.id).toBeDefined();
      expect(Number.isFinite(position.x)).toBe(true);
      expect(Number.isFinite(position.y)).toBe(true);
    }
  });

  it("connects every entity to at least one relationship", () => {
    const connected = new Set(
      relationships.flatMap((relationship) => relationship.memberIds),
    );

    for (const entity of entities as KnowledgeEntity[]) {
      expect(connected.has(entity.id), entity.id).toBe(true);
    }
  });
});
