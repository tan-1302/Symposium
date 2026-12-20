import { describe, expect, it } from "vitest";

import {
  buildGenerationCacheRecord,
  buildSimulatedCacheIdentity,
  buildSimulatedCacheKey,
  expectedFixtureVersion,
  generationCacheRecordKey,
  markGenerationCacheHit,
  validateGenerationCacheRecord,
} from "@/adapters/mock/indexeddb/generation-cache";
import { resolveObservationFixture } from "@/adapters/mock/fixtures/generation-fixtures";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";

const workspaceA = demoIds.workspaceA;
const userA = demoIds.userA;
const fixture = resolveObservationFixture("Light")!;
const fixtureVersion = expectedFixtureVersion(fixture.fixtureKey);

function identity(overrides: Record<string, unknown> = {}) {
  return {
    workspaceId: workspaceA,
    userId: userA,
    entityType: "observation" as const,
    fixtureKey: fixture.fixtureKey,
    fixtureVersion,
    observationTitle: "Light",
    ...overrides,
  };
}

describe("FE-06-R1 deterministic generation cache identity", () => {
  it("normalizes conservative title differences while preserving distinct inputs", () => {
    const base = buildSimulatedCacheKey(identity());
    expect(
      buildSimulatedCacheKey(identity({ observationTitle: "  LIGHT  " })),
    ).toBe(base);
    expect(
      buildSimulatedCacheKey(identity({ observationTitle: "Light " })),
    ).toBe(base);
    expect(
      buildSimulatedCacheKey(identity({ observationTitle: "Music" })),
    ).not.toBe(base);
    expect(
      buildSimulatedCacheKey(
        identity({ workspaceId: demoIds.workspaceB }),
      ),
    ).not.toBe(base);
    expect(
      buildSimulatedCacheKey(identity({ userId: demoIds.userB })),
    ).not.toBe(base);
  });

  it("includes ordered Connection membership and member versions in cache identity", () => {
    const base = buildSimulatedCacheKey({
      workspaceId: workspaceA,
      userId: userA,
      entityType: "connection",
      fixtureKey: "conn:light|music",
      fixtureVersion: "1",
      members: [
        { id: demoIds.observations.light, title: "Light", version: 1 },
        { id: demoIds.observations.music, title: "Music", version: 1 },
      ],
    });
    const reordered = buildSimulatedCacheKey({
      workspaceId: workspaceA,
      userId: userA,
      entityType: "connection",
      fixtureKey: "conn:light|music",
      fixtureVersion: "1",
      members: [
        { id: demoIds.observations.music, title: "Music", version: 1 },
        { id: demoIds.observations.light, title: "Light", version: 1 },
      ],
    });
    const memberEdited = buildSimulatedCacheKey({
      workspaceId: workspaceA,
      userId: userA,
      entityType: "connection",
      fixtureKey: "conn:light|music",
      fixtureVersion: "1",
      members: [
        { id: demoIds.observations.light, title: "Light", version: 2 },
        { id: demoIds.observations.music, title: "Music", version: 1 },
      ],
    });
    expect(reordered).not.toBe(base);
    expect(memberEdited).not.toBe(base);
    expect(
      buildSimulatedCacheKey({
        workspaceId: workspaceA,
        userId: userA,
        entityType: "connection",
        fixtureKey: "conn:light|music",
        fixtureVersion: "1",
        members: [
          { id: demoIds.observations.light, title: "  LIGHT ", version: 1 },
          { id: demoIds.observations.music, title: "music", version: 1 },
        ],
      }),
    ).toBe(base);
  });

  it("ties cache records to workspace/actor scope and current policy/schema", () => {
    const cacheKey = buildSimulatedCacheKey(identity());
    const canonicalIdentity = buildSimulatedCacheIdentity(identity());
    const record = buildGenerationCacheRecord({
      workspaceId: workspaceA,
      userId: userA,
      cacheKey,
      canonicalIdentity,
      fixture,
      now: "2026-12-20T10:00:00.000Z",
    });
    expect(record.key).toBe(generationCacheRecordKey(workspaceA, userA, cacheKey));
    const valid = validateGenerationCacheRecord(record, {
      workspaceId: workspaceA,
      userId: userA,
      entityType: "observation",
      fixtureKey: fixture.fixtureKey,
      canonicalIdentity,
    });
    expect(valid.status).toBe("hit");
    if (valid.status !== "hit") throw new Error("expected hit");
    expect(valid.fixture.stage1).toEqual(fixture.stage1);

    expect(
      validateGenerationCacheRecord(record, {
        workspaceId: demoIds.workspaceB,
        userId: userA,
        entityType: "observation",
        fixtureKey: fixture.fixtureKey,
        canonicalIdentity,
      }).status,
    ).toBe("incompatible");
    expect(
      validateGenerationCacheRecord(record, {
        workspaceId: workspaceA,
        userId: demoIds.userB,
        entityType: "observation",
        fixtureKey: fixture.fixtureKey,
        canonicalIdentity,
      }).status,
    ).toBe("incompatible");
    expect(
      validateGenerationCacheRecord(
        { ...record, policyVersion: "legacy" },
        {
          workspaceId: workspaceA,
          userId: userA,
          entityType: "observation",
          fixtureKey: fixture.fixtureKey,
          canonicalIdentity,
        },
      ).status,
    ).toBe("incompatible");
    expect(
      validateGenerationCacheRecord(
        { ...record, schemaVersion: 0 },
        {
          workspaceId: workspaceA,
          userId: userA,
          entityType: "observation",
          fixtureKey: fixture.fixtureKey,
          canonicalIdentity,
        },
      ).status,
    ).toBe("incompatible");
  });

  it("rejects hash matches whose stored canonical inputs differ or are missing", () => {
    const lightIdentity = buildSimulatedCacheKey(identity());
    const lightCanonical = buildSimulatedCacheIdentity(identity());
    const musicCanonical = buildSimulatedCacheIdentity(
      identity({ observationTitle: "Music" }),
    );
    const record = buildGenerationCacheRecord({
      workspaceId: workspaceA,
      userId: userA,
      cacheKey: lightIdentity,
      canonicalIdentity: musicCanonical,
      fixture,
      now: "2026-12-20T10:00:00.000Z",
    });
    // Even though the record is stored under the expected cache key/hash, the
    // full canonical input comparison must reject the mismatched identity.
    expect(
      validateGenerationCacheRecord(record, {
        workspaceId: workspaceA,
        userId: userA,
        entityType: "observation",
        fixtureKey: fixture.fixtureKey,
        canonicalIdentity: lightCanonical,
      }).status,
    ).toBe("incompatible");
    const legacy = { ...record, canonicalIdentity: undefined };
    expect(
      validateGenerationCacheRecord(legacy, {
        workspaceId: workspaceA,
        userId: userA,
        entityType: "observation",
        fixtureKey: fixture.fixtureKey,
        canonicalIdentity: lightCanonical,
      }).status,
    ).toBe("incompatible");
  });

  it("classifies malformed cache payloads as unavailable and tracks hit metadata", () => {
    const cacheKey = buildSimulatedCacheKey(identity());
    const canonicalIdentity = buildSimulatedCacheIdentity(identity());
    const record = buildGenerationCacheRecord({
      workspaceId: workspaceA,
      userId: userA,
      cacheKey,
      canonicalIdentity,
      fixture,
      now: "2026-12-20T10:00:00.000Z",
    });
    const corrupted = JSON.parse(JSON.stringify(record));
    corrupted.document.stage2.schemaVersion = 99;
    expect(
      validateGenerationCacheRecord(corrupted, {
        workspaceId: workspaceA,
        userId: userA,
        entityType: "observation",
        fixtureKey: fixture.fixtureKey,
        canonicalIdentity,
      }).status,
    ).toBe("unavailable");
    const hit = markGenerationCacheHit(record, "2026-12-20T11:00:00.000Z");
    expect(hit.hitCount).toBe(1);
    expect(hit.lastHitAt).toBe("2026-12-20T11:00:00.000Z");
    expect(hit.createdAt).toBe(record.createdAt);
    expect(hit.document).toEqual(record.document);
  });
});
