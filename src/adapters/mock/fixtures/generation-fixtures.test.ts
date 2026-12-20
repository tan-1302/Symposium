import { describe, expect, it } from "vitest";

import {
  buildFixtureFromKey,
  connectionFixtureKeyForTitles,
  isSimulatedProvenance,
  observationFixtureKeyForTitle,
  remapFixtureSources,
  resolveObservationFixture,
  supportedSimulatedConnectionMembers,
  supportedSimulatedObservationTopics,
  validateSimulatedFixture,
  type SimulatedResearchFixture,
} from "@/adapters/mock/fixtures/generation-fixtures";

function allObservationFixtures(): SimulatedResearchFixture[] {
  return supportedSimulatedObservationTopics().map((title) => {
    const key = observationFixtureKeyForTitle(title);
    expect(key).not.toBeNull();
    const fixture = buildFixtureFromKey(key!);
    expect(fixture).not.toBeNull();
    return fixture!;
  });
}

function allConnectionFixtures(): SimulatedResearchFixture[] {
  return supportedSimulatedConnectionMembers().map((members) => {
    const key = connectionFixtureKeyForTitles(members);
    expect(key).not.toBeNull();
    const fixture = buildFixtureFromKey(key!);
    expect(fixture).not.toBeNull();
    return fixture!;
  });
}

describe("FE-06 simulated research fixtures", () => {
  it("builds and validates deterministic Observation fixtures for every supported topic", () => {
    const fixtures = allObservationFixtures();
    expect(fixtures.length).toBeGreaterThanOrEqual(10);
    const keys = new Set<string>();
    for (const fixture of fixtures) {
      validateSimulatedFixture(fixture);
      expect(fixture.entityType).toBe("observation");
      expect(fixture.stage2.relationshipDetails).toBeUndefined();
      expect(keys.has(fixture.fixtureKey)).toBe(false);
      keys.add(fixture.fixtureKey);
      expect(isSimulatedProvenance(fixture.provenance)).toBe(true);
      expect(fixture.sources.some((s) => s.visibility === "pre_reveal")).toBe(
        true,
      );
      expect(fixture.sources.some((s) => s.visibility === "post_reveal")).toBe(
        true,
      );
      expect(fixture.stage1.historicalPeriod).not.toBeNull();
      expect(fixture.stage1.originators.length).toBeGreaterThan(0);
      expect(fixture.stage1.investigationQuestions.length).toBeGreaterThanOrEqual(
        3,
      );
      expect(fixture.stage1.sourceIds.length).toBeGreaterThan(0);
      expect(fixture.stage2.claims.length).toBeGreaterThan(0);
    }
  });

  it("builds and validates canonical Connection fixtures including multi-member relationships", () => {
    const fixtures = allConnectionFixtures();
    expect(fixtures.length).toBeGreaterThanOrEqual(9);
    let hasMultiMember = false;
    for (const fixture of fixtures) {
      validateSimulatedFixture(fixture);
      expect(fixture.entityType).toBe("connection");
      expect(fixture.stage2.relationshipDetails).toBeDefined();
      const memberSet = fixture.fixtureKey.slice("conn:".length).split("|");
      if (memberSet.length >= 3) hasMultiMember = true;
    }
    expect(hasMultiMember).toBe(true);
  });

  it("resolves Observation fixtures case-insensitively and returns null for unsupported topics", () => {
    const light = resolveObservationFixture("  LIGHT  ");
    expect(light?.fixtureKey).toBe("obs:light");
    expect(light?.stage2.mechanism.blocks.some((block) => block.type === "math_block")).toBe(
      true,
    );
    const math = light?.stage2.mechanism.blocks.find(
      (block) => block.type === "math_block",
    );
    expect(math).toEqual({ type: "math_block", latex: "E = h f" });

    expect(resolveObservationFixture("An Unsupported Personal Thought")).toBeNull();
    expect(observationFixtureKeyForTitle("Quantum Basket Weaving")).toBeNull();
  });

  it("keys Connection fixtures by canonical member title set and rejects unsupported sets", () => {
    const first = connectionFixtureKeyForTitles([
      "Light",
      "Music",
      "Wave Phenomena",
    ]);
    const reversed = connectionFixtureKeyForTitles([
      "Wave Phenomena",
      "Music",
      "Light",
    ]);
    expect(first).toBe("conn:light|music|wave phenomena");
    expect(reversed).toBe(first);
    expect(connectionFixtureKeyForTitles(["Light", "Unknown Topic"])).toBeNull();
    expect(buildFixtureFromKey("obs:does-not-exist")).toBeNull();
  });

  it("never cites post-reveal sources or titles from Stage 1", () => {
    for (const fixture of [
      ...allObservationFixtures(),
      ...allConnectionFixtures(),
    ]) {
      const stage1Json = JSON.stringify(fixture.stage1);
      for (const source of fixture.sources) {
        if (source.visibility === "post_reveal") {
          expect(stage1Json).not.toContain(source.id);
          expect(stage1Json).not.toContain(source.title);
        }
      }
    }
  });

  it("allocates fresh revision-local source ids without mutating fixtures", () => {
    const fixture = resolveObservationFixture("Music")!;
    const originalSnapshot = JSON.stringify(fixture);
    const map = new Map(
      fixture.sources.map((source, index) => [
        source.id,
        `90000000-0000-4000-8000-00000000000${index + 1}`,
      ]),
    );
    const remapped = remapFixtureSources(fixture, map);
    expect(JSON.stringify(fixture)).toBe(originalSnapshot);
    validateSimulatedFixture({
      ...fixture,
      ...remapped,
      sources: fixture.sources.map((source) => ({
        ...source,
        id: map.get(source.id)!,
      })),
    });
    const remappedJson = JSON.stringify(remapped);
    for (const source of fixture.sources) {
      expect(remappedJson).not.toContain(source.id);
      expect(remappedJson).toContain(map.get(source.id)!);
    }
  });

  it("rejects malformed generated content before publication", () => {
    const fixture = resolveObservationFixture("Light")!;
    const broken = JSON.parse(JSON.stringify(fixture)) as SimulatedResearchFixture;
    (broken.stage1 as unknown as { schemaVersion: number }).schemaVersion = 2;
    expect(() => validateSimulatedFixture(broken)).toThrow();
  });

  it("rejects Stage 1 fixtures that cite post-reveal sources", () => {
    const fixture = resolveObservationFixture("Light")!;
    const postSource = fixture.sources.find(
      (source) => source.visibility === "post_reveal",
    )!;
    const broken = JSON.parse(JSON.stringify(fixture)) as SimulatedResearchFixture;
    (broken.stage1.sourceIds as string[]).push(postSource.id);
    expect(() => validateSimulatedFixture(broken)).toThrow(/post-reveal/);
  });
});
