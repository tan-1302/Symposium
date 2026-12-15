import { describe, expect, it } from "vitest";

import type { GraphLinkDTO } from "@/domain/graph";
import { findParallelRelationship } from "@/features/knowledge/forms/relationship-duplicates";

const link: GraphLinkDTO = {
  id: "20000000-0000-4000-8000-000000000001",
  kind: "connection",
  title: "Existing",
  safeSummary: "",
  memberIds: [
    "10000000-0000-4000-8000-000000000001",
    "10000000-0000-4000-8000-000000000002",
  ],
  status: "ready",
};

describe("parallel relationship warning", () => {
  it("matches unordered membership in either direction", () => {
    expect(
      findParallelRelationship([link], [...link.memberIds].reverse())?.id,
    ).toBe(link.id);
  });

  it("ignores the relationship being edited and different member sets", () => {
    expect(
      findParallelRelationship([link], link.memberIds, link.id),
    ).toBeUndefined();
    expect(
      findParallelRelationship([link], [link.memberIds[0], "10000000-0000-4000-8000-000000000003"]),
    ).toBeUndefined();
  });

  it("does not warn before two distinct members exist", () => {
    expect(findParallelRelationship([link], [link.memberIds[0]])).toBeUndefined();
  });
});
