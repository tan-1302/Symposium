import { describe, expect, it } from "vitest";

import type { GraphLinkDTO, GraphNodeDTO, GraphSnapshot } from "@/domain/graph";
import { buildGraphProjection } from "@/domain/graph-projection";
import {
  chooseFlowHandles,
  FLOW_NODE_SIZE,
  toFlowElements,
} from "@/features/playground/adapters/flow-adapter";

const A = "10000000-0000-4000-8000-000000000001";
const B = "10000000-0000-4000-8000-000000000002";
const SELF = "10000000-0000-4000-8000-000000000003";
const REL = "20000000-0000-4000-8000-000000000001";

const nodes: GraphNodeDTO[] = [
  {
    id: A, kind: "observation", origin: "manual", title: "Light",
    safeSummary: "Light summary", dimension: "physics", tags: [], linkCount: 1, status: "ready",
  },
  {
    id: B, kind: "observation", origin: "ai_generated", title: "Music",
    safeSummary: "Music summary", dimension: "arts", tags: [], linkCount: 1, status: "ready",
  },
  {
    id: SELF, kind: "self-observation", origin: "self_observation", title: "My note",
    safeSummary: "Personal note", dimension: "physics", tags: [], linkCount: 1, status: "draft",
  },
];

const relationships: GraphLinkDTO[] = [
  {
    id: REL, kind: "connection", title: "Shared waves", safeSummary: "Connection summary",
    memberIds: [A, B], status: "ready",
  },
  {
    id: "30000000-0000-4000-8000-000000000001", kind: "self-string", title: null,
    safeSummary: "Personal thread", memberIds: [SELF, A],
    style: { tone: "normal", weight: 1, dash: "dashed" }, status: "ready",
  },
];

const snapshot: GraphSnapshot = {
  nodes,
  relationships,
  layout: {
    id: "40000000-0000-4000-8000-000000000001", viewKey: "canvas",
    positions: { [A]: { x: 0, y: 0 }, [B]: { x: 320, y: 0 }, [SELF]: { x: 0, y: 240 } },
    viewport: { x: 0, y: 0, zoom: 1 }, version: 1,
    updatedAt: "2026-12-12T09:00:00.000Z",
  },
  counts: { nodes: 3, relationships: 2 },
  nextCursor: null,
};

describe("React Flow adapter", () => {
  it("maps safe DTOs to typed nodes and edges", () => {
    const projection = buildGraphProjection(snapshot);
    const elements = toFlowElements(snapshot, projection);

    expect(elements.nodes.map((node) => node.type)).toEqual([
      "observation", "observation", "self-observation",
    ]);
    expect(elements.nodes[0].data.node.title).toBe("Light");
    expect(elements.nodes[0].position).toEqual({ x: 0, y: 0 });
    expect(elements.edges.map((edge) => edge.type)).toEqual([
      "connection", "self-string",
    ]);
    expect(elements.edges[0].source).toBe(A);
    expect(elements.edges[0].target).toBe(B);
    expect(elements.edges[0].ariaLabel).toContain("Shared waves");
  });

  it("uses unique node and edge ids and facing handles", () => {
    const projection = buildGraphProjection(snapshot);
    const elements = toFlowElements(snapshot, projection);
    const ids = [
      ...elements.nodes.map((node) => node.id),
      ...elements.edges.map((edge) => edge.id),
    ];
    expect(new Set(ids).size).toBe(ids.length);

    for (const edge of elements.edges) {
      expect(edge.sourceHandle).toMatch(/^source-(left|right|top|bottom)$/);
      expect(edge.targetHandle).toMatch(/^target-(left|right|top|bottom)$/);
    }
  });
});

describe("facing handle selection", () => {
  const half = FLOW_NODE_SIZE.width / 2;
  it("chooses horizontal handles", () => {
    expect(chooseFlowHandles({ x: 0, y: 0 }, { x: half * 2, y: 0 })).toEqual({
      sourceHandle: "source-right", targetHandle: "target-left",
    });
    expect(chooseFlowHandles({ x: half * 2, y: 0 }, { x: 0, y: 0 })).toEqual({
      sourceHandle: "source-left", targetHandle: "target-right",
    });
  });
  it("chooses vertical handles", () => {
    expect(chooseFlowHandles({ x: 0, y: 0 }, { x: 0, y: 200 })).toEqual({
      sourceHandle: "source-bottom", targetHandle: "target-top",
    });
    expect(chooseFlowHandles({ x: 0, y: 200 }, { x: 0, y: 0 })).toEqual({
      sourceHandle: "source-top", targetHandle: "target-bottom",
    });
  });
});
