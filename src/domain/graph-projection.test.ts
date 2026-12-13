import { describe, expect, it } from "vitest";

import type {
  Connection,
  GraphDataset,
  GraphLayout,
  Observation,
  SelfObservation,
  SelfString,
} from "@/domain/graph";
import {
  buildGraphProjection,
  getFallbackPosition,
  getGraphCounts,
  resolveSelection,
} from "@/domain/graph-projection";

const POSITION = { x: 10, y: 20 };

function observation(id: string): Observation {
  return {
    id,
    kind: "observation",
    origin: "manual",
    title: id,
    dimension: "physics",
    description: `${id} description`,
    tags: [],
    createdAt: "2026-12-12T00:00:00.000Z",
  };
}

function selfObservation(id: string): SelfObservation {
  return {
    id,
    kind: "self-observation",
    origin: "self_observation",
    title: id,
    dimension: null,
    description: `${id} note`,
    tags: [],
    createdAt: "2026-12-12T00:00:00.000Z",
  };
}

function connection(
  id: string,
  memberIds: readonly string[],
): Connection {
  return {
    id,
    kind: "connection",
    title: `${id} title`,
    memberIds,
    description: `${id} description`,
    createdAt: "2026-12-12T00:00:00.000Z",
  };
}

function selfString(id: string, memberIds: readonly string[]): SelfString {
  return {
    id,
    kind: "self-string",
    title: `${id} title`,
    memberIds,
    rationale: `${id} rationale`,
    createdAt: "2026-12-12T00:00:00.000Z",
  };
}

function dataset(overrides: {
  observations?: Observation[];
  selfObservations?: SelfObservation[];
  connections?: Connection[];
  selfStrings?: SelfString[];
  layout?: GraphLayout;
}): GraphDataset {
  return {
    observations: overrides.observations ?? [observation("a")],
    selfObservations: overrides.selfObservations ?? [],
    connections: overrides.connections ?? [],
    selfStrings: overrides.selfStrings ?? [],
    layout: overrides.layout ?? {
      id: "layout",
      positions: {},
      viewport: { x: 0, y: 0, zoom: 1 },
      updatedAt: "2026-12-12T00:00:00.000Z",
    },
  };
}

describe("buildGraphProjection", () => {
  it("uses saved positions and falls back deterministically", () => {
    const projection = buildGraphProjection(
      dataset({
        observations: [observation("a"), observation("b")],
        layout: {
          id: "layout",
          positions: { a: POSITION },
          viewport: { x: 0, y: 0, zoom: 1 },
          updatedAt: "2026-12-12T00:00:00.000Z",
        },
      }),
    );

    expect(projection.nodes[0].position).toEqual(POSITION);
    expect(projection.nodes[1].position).toEqual(getFallbackPosition(1));
  });

  it("counts both relationship kinds for a node", () => {
    const projection = buildGraphProjection(
      dataset({
        observations: [observation("a"), observation("b")],
        connections: [connection("c1", ["a", "b"])],
        selfStrings: [selfString("s1", ["a", "b"])],
      }),
    );

    expect(projection.nodes.find((node) => node.id === "a")?.relationshipCount).toBe(
      2,
    );
    expect(projection.nodes.find((node) => node.id === "b")?.relationshipCount).toBe(
      2,
    );
  });

  it("expands an n-ary relationship into pairwise edges sharing one id", () => {
    const projection = buildGraphProjection(
      dataset({
        observations: [observation("a"), observation("b"), observation("c")],
        connections: [connection("c1", ["a", "b", "c"])],
      }),
    );

    expect(projection.edges).toHaveLength(2);
    expect(projection.edges.every((edge) => edge.relationshipId === "c1")).toBe(
      true,
    );
    expect(new Set(projection.edges.map((edge) => edge.id)).size).toBe(2);
    expect(projection.edges.map((edge) => [edge.source, edge.target])).toEqual([
      ["a", "b"],
      ["a", "c"],
    ]);
  });

  it("marks self-strings as curved and keeps counts in sync", () => {
    const projection = buildGraphProjection(
      dataset({
        observations: [observation("a")],
        selfObservations: [selfObservation("s")],
        selfStrings: [selfString("s1", ["s", "a"])],
      }),
    );

    expect(projection.edges[0].curved).toBe(true);
    expect(getGraphCounts(projection)).toEqual({ nodeCount: 2, edgeCount: 1 });
  });
});

describe("resolveSelection", () => {
  const base = dataset({
    observations: [observation("a"), observation("b")],
    selfObservations: [selfObservation("s")],
    connections: [connection("c1", ["a", "b"])],
    selfStrings: [selfString("s1", ["s", "a"])],
  });

  it("resolves node details with every incident relationship", () => {
    const details = resolveSelection(base, {
      type: "node",
      entityId: "a",
      entityKind: "observation",
    });

    expect(details?.type).toBe("node");
    if (details?.type !== "node") throw new Error("expected node details");
    expect(details.entity.id).toBe("a");
    expect(details.relationshipCount).toBe(2);
  });

  it("resolves relationship details with connected entities", () => {
    const details = resolveSelection(base, {
      type: "edge",
      relationshipId: "s1",
      relationshipKind: "self-string",
    });

    expect(details?.type).toBe("edge");
    if (details?.type !== "edge") throw new Error("expected edge details");
    expect(details.entities.map((entity) => entity.id)).toEqual(["s", "a"]);
  });

  it("returns null for stale ids and empty selection", () => {
    expect(
      resolveSelection(base, {
        type: "node",
        entityId: "missing",
        entityKind: "observation",
      }),
    ).toBeNull();
    expect(
      resolveSelection(base, {
        type: "edge",
        relationshipId: "missing",
        relationshipKind: "connection",
      }),
    ).toBeNull();
    expect(resolveSelection(base, null)).toBeNull();
  });
});
