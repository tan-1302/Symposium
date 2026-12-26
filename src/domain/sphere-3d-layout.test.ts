import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/domain/graph";
import {
  computeSphere3DLayout,
  mergeSphere3DPositions,
  normalizeSphere3DPoint,
  sphericalDistance,
} from "@/domain/sphere-3d-layout";

function node(id: string, title = id): GraphNode {
  return {
    id,
    entityKind: "observation",
    title,
    dimensionLabel: null,
    origin: "manual",
    summary: "",
    relationshipCount: 0,
    status: "draft",
    position: { x: 0, y: 0 },
  };
}

function edge(id: string, source: string, target: string): GraphEdge {
  return {
    id,
    relationshipId: `rel-${id}`,
    relationshipKind: "connection",
    source,
    target,
    label: id,
    displayAlias: null,
    curved: false,
    style: null,
  };
}

describe("3D sphere layout", () => {
  it("returns an empty layout for an empty graph", () => {
    expect(computeSphere3DLayout([], [])).toEqual({ positions: {}, order: [] });
  });

  it("places every eligible entity on the unit sphere exactly once", () => {
    const nodes = Array.from({ length: 40 }, (_, index) =>
      node(`node-${String(index).padStart(2, "0")}`),
    );
    const layout = computeSphere3DLayout(nodes, []);
    expect(layout.order).toHaveLength(40);
    expect(new Set(layout.order).size).toBe(40);
    for (const point of Object.values(layout.positions)) {
      expect(Math.hypot(point.x, point.y, point.z)).toBeCloseTo(1, 6);
    }
  });

  it("is deterministic for the same canonical graph", () => {
    const nodes = [node("b"), node("a"), node("c"), node("d")];
    const edges = [edge("e1", "a", "b"), edge("e2", "c", "d")];
    const first = computeSphere3DLayout(nodes, edges);
    const shuffled = computeSphere3DLayout([...nodes].reverse(), [...edges].reverse());
    expect(shuffled).toEqual(first);
  });

  it("keeps connected components clustered more tightly than unrelated nodes", () => {
    const nodes = [
      ...Array.from({ length: 8 }, (_, index) => node(`left-${index}`)),
      ...Array.from({ length: 8 }, (_, index) => node(`right-${index}`)),
    ];
    const edges: GraphEdge[] = [];
    for (let index = 0; index < 7; index += 1) {
      edges.push(edge(`l-${index}`, `left-${index}`, `left-${index + 1}`));
      edges.push(edge(`r-${index}`, `right-${index}`, `right-${index + 1}`));
    }
    const { positions } = computeSphere3DLayout(nodes, edges);
    const left = Array.from({ length: 8 }, (_, index) => positions[`left-${index}`]);
    const right = Array.from({ length: 8 }, (_, index) => positions[`right-${index}`]);
    let withinLeft = 0;
    let withinRight = 0;
    let crossCount = 0;
    let cross = 0;
    for (let i = 0; i < left.length; i += 1) {
      for (let j = i + 1; j < left.length; j += 1) {
        withinLeft += sphericalDistance(left[i], left[j]);
        withinRight += sphericalDistance(right[i], right[j]);
      }
      for (let j = 0; j < right.length; j += 1) {
        cross += sphericalDistance(left[i], right[j]);
        crossCount += 1;
      }
    }
    const withinAverage = (withinLeft + withinRight) / (28 * 2);
    const crossAverage = cross / crossCount;
    expect(withinAverage).toBeLessThan(crossAverage * 0.75);
  });

  it("ignores edges whose endpoints are not eligible and self loops", () => {
    const layout = computeSphere3DLayout(
      [node("a"), node("b")],
      [edge("missing", "a", "zzz"), edge("self", "a", "a")],
    );
    expect(Object.keys(layout.positions).sort()).toEqual(["a", "b"]);
  });

  it("normalizes manual positions and only overrides eligible ids", () => {
    const base = computeSphere3DLayout([node("a"), node("b")], []);
    const merged = mergeSphere3DPositions(
      base.positions,
      {
        a: { x: 0, y: 3, z: 4 },
        ghost: { x: 1, y: 0, z: 0 },
        b: { x: Number.NaN, y: 0, z: 1 },
      },
      new Set(["a", "b"]),
    );
    expect(merged.a).toEqual({ x: 0, y: 0.6, z: 0.8 });
    expect(merged.b).toEqual(base.positions.b);
    expect(merged.ghost).toBeUndefined();
    expect(normalizeSphere3DPoint({ x: 0, y: 0, z: 0 })).toBeNull();
  });
});
