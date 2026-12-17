import { describe, expect, it } from "vitest";

import type { GraphSnapshot } from "@/domain/graph";
import { buildHomeMetrics } from "@/features/home/home-metrics";

const snapshot: GraphSnapshot = {
  nodes: [
    {
      id: "10000000-0000-4000-8000-000000000001",
      kind: "observation",
      origin: "manual",
      title: "Light",
      safeSummary: "Light summary",
      dimension: "physics",
      tags: [],
      linkCount: 3,
      status: "ready",
    },
    {
      id: "10000000-0000-4000-8000-000000000002",
      kind: "observation",
      origin: "manual",
      title: "Music",
      safeSummary: "Music summary",
      dimension: "arts",
      tags: [],
      linkCount: 1,
      status: "ready",
    },
    {
      id: "10000000-0000-4000-8000-000000000003",
      kind: "self-observation",
      origin: "self_observation",
      title: "Private note",
      safeSummary: "Personal summary",
      dimension: null,
      tags: [],
      linkCount: 2,
      status: "draft",
    },
  ],
  relationships: [
    {
      id: "20000000-0000-4000-8000-000000000001",
      kind: "connection",
      title: "Shared waves",
      safeSummary: "Connection summary",
      memberIds: [
        "10000000-0000-4000-8000-000000000001",
        "10000000-0000-4000-8000-000000000002",
      ],
      status: "ready",
    },
    {
      id: "30000000-0000-4000-8000-000000000001",
      kind: "self-string",
      title: null,
      safeSummary: "Personal thread",
      memberIds: [
        "10000000-0000-4000-8000-000000000003",
        "10000000-0000-4000-8000-000000000001",
      ],
      style: { tone: "normal", weight: 1, dash: "dashed" },
      status: "ready",
    },
  ],
  layout: {
    id: "40000000-0000-4000-8000-000000000001",
    viewKey: "canvas",
    positions: {},
    viewport: { x: 0, y: 0, zoom: 1 },
    version: 1,
    updatedAt: "2026-12-16T09:00:00.000Z",
  },
  counts: { nodes: 3, relationships: 2 },
  nextCursor: null,
};

describe("Home dashboard metrics", () => {
  it("summarizes real safe entity counts", () => {
    const metrics = buildHomeMetrics(snapshot);
    expect(metrics.observations).toBe(2);
    expect(metrics.selfObservations).toBe(1);
    expect(metrics.connections).toBe(1);
    expect(metrics.selfStrings).toBe(1);
    expect(metrics.totalNodes).toBe(3);
    expect(metrics.totalRelationships).toBe(2);
  });

  it("ranks featured entities by relationship count", () => {
    const metrics = buildHomeMetrics(snapshot);
    expect(metrics.featured.map((entity) => entity.title)).toEqual([
      "Light",
      "Private note",
      "Music",
    ]);
    expect(metrics.featured[0]).toMatchObject({
      kind: "observation",
      dimension: "physics",
      linkCount: 3,
    });
  });

  it("respects the featured limit and handles an empty workspace", () => {
    expect(buildHomeMetrics(snapshot, 1).featured).toHaveLength(1);
    const empty = buildHomeMetrics({
      ...snapshot,
      nodes: [],
      relationships: [],
      counts: { nodes: 0, relationships: 0 },
    });
    expect(empty.featured).toEqual([]);
    expect(empty.totalNodes).toBe(0);
    expect(empty.connections).toBe(0);
  });
});
