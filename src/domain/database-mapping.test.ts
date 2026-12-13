import { describe, expect, it } from "vitest";

import {
  fromDatabaseConnectionKind,
  fromDatabaseObservationKind,
  toDatabaseConnectionKind,
  toDatabaseObservationKind,
  connectionFieldMap,
  observationFieldMap,
} from "@/domain/database-mapping";
import { demoSeed } from "@/adapters/mock/fixtures/demo-seed";

describe("C03 database mapping", () => {
  it("maps UI kinds to DB vocabulary and back", () => {
    expect(toDatabaseObservationKind("observation")).toBe("standard");
    expect(toDatabaseObservationKind("self-observation")).toBe("self_observation");
    expect(fromDatabaseObservationKind("standard")).toBe("observation");
    expect(toDatabaseConnectionKind("connection")).toBe("structured");
    expect(fromDatabaseConnectionKind("self_string")).toBe("self-string");
  });

  it("uses snake_case fields in the planned record map", () => {
    expect(observationFieldMap.activeRevisionId).toBe("active_revision_id");
    expect(connectionFieldMap.memberIds).toBe("connection_members");
  });

  it("seeds 14 observations and 13 relationships with unique UUIDs", () => {
    expect(demoSeed.observations).toHaveLength(14);
    expect(demoSeed.connections).toHaveLength(13);
    const ids = [
      ...demoSeed.observations.map((item) => item.id),
      ...demoSeed.connections.map((item) => item.id),
    ];
    expect(new Set(ids).size).toBe(ids.length);
    expect(demoSeed.connections.filter((item) => item.kind === "self-string")).toHaveLength(5);
  });
});
