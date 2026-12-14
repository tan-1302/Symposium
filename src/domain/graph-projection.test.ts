import { describe, expect, it } from "vitest";

import type {
  GraphLinkDTO,
  GraphNodeDTO,
  GraphSnapshot,
} from "@/domain/graph";
import {
  buildGraphProjection,
  getFallbackPosition,
  getGraphCounts,
  resolveSelection,
} from "@/domain/graph-projection";

const T = "2026-12-12T09:00:00.000Z";

function node(
  id: string,
  kind: GraphNodeDTO["kind"],
  title: string,
  linkCount = 0,
): GraphNodeDTO {
  return {
    id,
    kind,
    origin: kind === "observation" ? "manual" : "self_observation",
    title,
    safeSummary: `${title} summary`,
    dimension: "physics",
    tags: [],
    linkCount,
    status: "ready",
  };
}

function link(
  id: string,
  kind: GraphLinkDTO["kind"],
  memberIds: string[],
  title: string | null = "Relationship",
): GraphLinkDTO {
  return {
    id,
    kind,
    title,
    safeSummary: "Safe summary",
    memberIds,
    style: kind === "self-string" ? { tone: "normal", weight: 1, dash: "dashed" } : undefined,
    status: "ready",
  };
}

function snapshot(
  nodes: GraphNodeDTO[],
  relationships: GraphLinkDTO[],
  positions: GraphSnapshot["layout"]["positions"] = {},
): GraphSnapshot {
  return {
    nodes,
    relationships,
    layout: {
      id: "40000000-0000-4000-8000-000000000001",
      viewKey: "canvas",
      positions,
      viewport: { x: 0, y: 0, zoom: 1 },
      version: 1,
      updatedAt: T,
    },
    counts: { nodes: nodes.length, relationships: relationships.length },
    nextCursor: null,
  };
}

const A = "10000000-0000-4000-8000-000000000001";
const B = "10000000-0000-4000-8000-000000000002";
const C = "10000000-0000-4000-8000-000000000003";
const SELF = "10000000-0000-4000-8000-000000000004";

describe("graph projection", () => {
  it("renders a multi-member relationship as unique pairwise edges", () => {
    const projection = buildGraphProjection(
      snapshot(
        [node(A, "observation", "A", 1), node(B, "observation", "B", 1), node(C, "observation", "C", 1)],
        [link("20000000-0000-4000-8000-000000000001", "connection", [A, B, C])],
      ),
    );

    expect(projection.edges).toHaveLength(2);
    expect(projection.edges.every((edge) => edge.relationshipId === "20000000-0000-4000-8000-000000000001")).toBe(true);
    expect(new Set(projection.edges.map((edge) => edge.id)).size).toBe(2);
    expect(projection.edges.map((edge) => [edge.source, edge.target])).toEqual([
      [A, B],
      [A, C],
    ]);
  });

  it("keeps relationship counts and deterministic positions", () => {
    const projection = buildGraphProjection(
      snapshot(
        [node(A, "observation", "A", 2), node(B, "observation", "B", 2)],
        [link("20000000-0000-4000-8000-000000000001", "connection", [A, B])],
        { [A]: { x: 10, y: 20 } },
      ),
    );

    expect(projection.nodes[0].relationshipCount).toBe(2);
    expect(projection.nodes[0].position).toEqual({ x: 10, y: 20 });
    expect(projection.nodes[1].position).toEqual(getFallbackPosition(1));
    expect(getGraphCounts(projection)).toEqual({ nodeCount: 2, edgeCount: 1 });
  });

  it("marks self-strings as curved and applies display aliases", () => {
    const projection = buildGraphProjection(
      snapshot(
        [node(SELF, "self-observation", "Self"), node(A, "observation", "A")],
        [link("30000000-0000-4000-8000-000000000001", "self-string", [SELF, A], null)],
      ),
      { relationshipAliases: { "30000000-0000-4000-8000-000000000001": "SS-01" } },
    );

    expect(projection.edges[0].curved).toBe(true);
    expect(projection.edges[0].displayAlias).toBe("SS-01");
    expect(projection.edges[0].label).toBe("SS-01");
  });

  it("resolves node and edge selections from safe DTOs", () => {
    const graph = snapshot(
      [node(A, "observation", "A", 1), node(B, "self-observation", "B", 1)],
      [link("20000000-0000-4000-8000-000000000001", "connection", [A, B])],
    );

    expect(
      resolveSelection(graph, {
        type: "node",
        entityId: A,
        entityKind: "observation",
      })?.type,
    ).toBe("node");

    const edge = resolveSelection(graph, {
      type: "edge",
      relationshipId: "20000000-0000-4000-8000-000000000001",
      relationshipKind: "connection",
    });
    expect(edge?.type).toBe("edge");
    if (edge?.type !== "edge") throw new Error("expected edge details");
    expect(edge.entities.map((entity) => entity.id)).toEqual([A, B]);

    expect(
      resolveSelection(graph, {
        type: "node",
        entityId: "99999999-9999-4999-8999-999999999999",
        entityKind: "observation",
      }),
    ).toBeNull();
  });
});
