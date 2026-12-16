import { describe, expect, it } from "vitest";

import type {
  GraphLinkDTO,
  GraphNodeDTO,
  GraphSnapshot,
} from "@/domain/graph";
import { buildGraphProjection } from "@/domain/graph-projection";
import { toFlowElements } from "@/features/playground/adapters/flow-adapter";
import { flowElementsSignature } from "@/features/playground/adapters/flow-sync";

const A = "10000000-0000-4000-8000-000000000001";
const B = "10000000-0000-4000-8000-000000000002";
const SELF = "10000000-0000-4000-8000-000000000003";
const REL = "30000000-0000-4000-8000-000000000001";

const nodes: GraphNodeDTO[] = [
  {
    id: A,
    kind: "observation",
    origin: "manual",
    title: "Light",
    safeSummary: "Light summary",
    dimension: "physics",
    tags: [],
    linkCount: 1,
    status: "ready",
  },
  {
    id: B,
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
    id: SELF,
    kind: "self-observation",
    origin: "self_observation",
    title: "My note",
    safeSummary: "Personal note",
    dimension: "physics",
    tags: [],
    linkCount: 1,
    status: "draft",
  },
];

function snapshotWith(style: GraphLinkDTO["style"]): GraphSnapshot {
  return {
    nodes,
    relationships: [
      {
        id: REL,
        kind: "self-string",
        title: "Personal thread",
        safeSummary: "Thread",
        memberIds: [SELF, A],
        style,
        status: "ready",
      },
    ],
    layout: {
      id: "40000000-0000-4000-8000-000000000001",
      viewKey: "canvas",
      positions: { [A]: { x: 0, y: 0 }, [B]: { x: 320, y: 0 }, [SELF]: { x: 0, y: 240 } },
      viewport: { x: 0, y: 0, zoom: 1 },
      version: 1,
      updatedAt: "2026-12-12T09:00:00.000Z",
    },
    counts: { nodes: 3, relationships: 1 },
    nextCursor: null,
  };
}

function signature(snapshot: GraphSnapshot): string {
  const projection = buildGraphProjection(snapshot);
  const elements = toFlowElements(snapshot, projection);
  return flowElementsSignature(elements.nodes, elements.edges);
}

describe("React Flow render signatures", () => {
  it("is stable for identical projections", () => {
    const style = { tone: "normal" as const, weight: 1, dash: "dashed" as const };
    expect(signature(snapshotWith(style))).toBe(signature(snapshotWith(style)));
  });

  it("detects every relationship style property", () => {
    const base = signature(
      snapshotWith({ tone: "normal", weight: 1, dash: "dashed" }),
    );

    expect(
      signature(snapshotWith({ tone: "strong", weight: 1, dash: "dashed" })),
    ).not.toBe(base);
    expect(
      signature(snapshotWith({ tone: "normal", weight: 3, dash: "dashed" })),
    ).not.toBe(base);
    expect(
      signature(snapshotWith({ tone: "normal", weight: 1, dash: "solid" })),
    ).not.toBe(base);
    expect(
      signature(snapshotWith({ tone: "muted", weight: 4, dash: "solid" })),
    ).not.toBe(base);
  });

  it("detects node metadata, position and handle changes", () => {
    const base = signature(
      snapshotWith({ tone: "normal", weight: 1, dash: "dashed" }),
    );

    const renamed = snapshotWith({ tone: "normal", weight: 1, dash: "dashed" });
    const renamedNodes = renamed.nodes.map((node) =>
      node.id === A ? { ...node, title: "Light edited" } : node,
    );
    expect(signature({ ...renamed, nodes: renamedNodes })).not.toBe(base);

    const moved = snapshotWith({ tone: "normal", weight: 1, dash: "dashed" });
    expect(
      signature({
        ...moved,
        layout: {
          ...moved.layout,
          positions: { ...moved.layout.positions, [A]: { x: 40, y: 0 } },
        },
      }),
    ).not.toBe(base);
  });
});
