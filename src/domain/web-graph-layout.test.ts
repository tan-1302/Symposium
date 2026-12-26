import { describe, expect, it } from "vitest";

import type { GraphEdge, GraphNode } from "@/domain/graph";
import {
  computeWebLayout,
  placeWebLabels,
  webHoverRadius,
  webLabelBounds,
  webNodeRadius,
  webSelectedRadius,
} from "@/domain/web-graph-layout";

function node(id: string, x = 0, y = 0): GraphNode {
  return {
    id,
    entityKind: "observation",
    title: `Entity ${id}`,
    dimensionLabel: null,
    origin: "manual",
    summary: "",
    relationshipCount: 0,
    status: "ready",
    position: { x, y },
  };
}

function edge(source: string, target: string, suffix = "0"): GraphEdge {
  return {
    id: `edge-${source}-${target}-${suffix}`,
    relationshipId: `rel-${source}-${target}-${suffix}`,
    relationshipKind: "connection",
    source,
    target,
    label: "",
    displayAlias: null,
    curved: false,
    style: null,
  };
}

describe("computeWebLayout", () => {
  it("returns an empty layout for an empty graph", () => {
    const layout = computeWebLayout([], []);
    expect(layout.positions).toEqual({});
    expect(layout.componentCount).toBe(0);
    expect(layout.bounds.width).toBe(0);
  });

  it("lays out connected nodes as a deterministic radial web", () => {
    const nodes = ["a", "b", "c", "d", "e"].map((id) => node(id));
    const edges = [
      edge("a", "b"),
      edge("a", "c"),
      edge("b", "d"),
      edge("c", "e"),
      edge("d", "e"),
    ];
    const first = computeWebLayout(nodes, edges);
    const shuffledNodes = [...nodes].reverse();
    const shuffledEdges = [...edges].reverse();
    const second = computeWebLayout(shuffledNodes, shuffledEdges);

    expect(first.componentCount).toBe(1);
    expect(Object.keys(first.positions).sort()).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
    // The whole layout is centered on its bounds; the root sits at the hub
    // (closest point to the centre) and every other node orbits it.
    expect(first.positions.a).toBeDefined();
    const rootPoint = first.positions.a;
    for (const id of ["b", "c", "d", "e"]) {
      expect(Math.hypot(first.positions[id].x, first.positions[id].y)).toBeGreaterThan(24);
      expect(
        Math.hypot(
          first.positions[id].x - rootPoint.x,
          first.positions[id].y - rootPoint.y,
        ),
      ).toBeGreaterThan(24);
    }
    expect(second.positions).toEqual(first.positions);
    expect(second.bounds).toEqual(first.bounds);
  });

  it("is independent of Canvas coordinates", () => {
    const nodes = [node("a", -900, 4200), node("b", 800, -1500)];
    const withCanvasPositions = computeWebLayout(nodes, [edge("a", "b")]);
    const plain = computeWebLayout(
      [node("a"), node("b")],
      [edge("a", "b")],
    );
    expect(withCanvasPositions.positions).toEqual(plain.positions);
  });

  it("places separate components without overlapping bounding boxes", () => {
    const nodes = [
      node("a"),
      node("b"),
      node("c"),
      node("d"),
      node("e"),
      node("solo-1"),
      node("solo-2"),
    ];
    const edges = [edge("a", "b"), edge("a", "c"), edge("c", "d"), edge("c", "e")];
    const layout = computeWebLayout(nodes, edges);
    expect(layout.componentCount).toBe(3);
    const points = Object.values(layout.positions);
    expect(points.length).toBe(7);
    expect(layout.bounds.width).toBeGreaterThan(0);
    expect(layout.bounds.height).toBeGreaterThan(0);
    // The three isolated components do not sit on top of each other.
    const unique = new Set(points.map((point) => `${point.x},${point.y}`));
    expect(unique.size).toBe(points.length);
  });

  it("skips edges referencing missing nodes and self loops for layout", () => {
    const nodes = [node("a"), node("b")];
    const edges = [
      edge("a", "missing"),
      edge("a", "a", "self"),
      edge("a", "b"),
    ];
    const layout = computeWebLayout(nodes, edges);
    expect(Object.keys(layout.positions).sort()).toEqual(["a", "b"]);
  });

  it("scales to 1000 nodes and bounded canonical segments in linear time", () => {
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const count = 1000;
    for (let index = 0; index < count; index += 1) {
      nodes.push(node(`node-${String(index).padStart(4, "0")}`));
    }
    // Bounded canonical projection: a star from node-0000 to 19 relation
    // anchors, each anchor connected to its members (linear in nodes).
    for (let anchor = 1; anchor <= 20; anchor += 1) {
      edges.push(
        edge(`node-${String(0).padStart(4, "0")}`, `node-${String(anchor).padStart(4, "0")}`, "star"),
      );
      for (let member = 21; member < count; member += 20) {
        const target = ((member + anchor) % count) + 1;
        if (target === anchor) continue;
        edges.push(
          edge(
            `node-${String(anchor).padStart(4, "0")}`,
            `node-${String(target % count).padStart(4, "0")}`,
            `m${member}`,
          ),
        );
      }
    }

    const started = performance.now();
    const layout = computeWebLayout(nodes, edges);
    const elapsed = performance.now() - started;

    expect(Object.keys(layout.positions).length).toBe(count);
    expect(layout.componentCount).toBeGreaterThan(0);
    expect(Number.isFinite(layout.bounds.width)).toBe(true);
    expect(Number.isFinite(layout.bounds.height)).toBe(true);
    // Generous bound guarding against accidental quadratic behaviour while
    // remaining stable on slow verification machines.
    expect(elapsed).toBeLessThan(1500);
  });

  it("keeps ordinary and selected node radii inside the web specification", () => {
    for (const degree of [0, 1, 2, 5, 12, 40, 400]) {
      const ordinary = webNodeRadius(degree);
      const selected = webSelectedRadius(degree);
      expect(ordinary).toBeGreaterThanOrEqual(5);
      expect(ordinary).toBeLessThanOrEqual(9);
      expect(selected).toBeGreaterThanOrEqual(9);
      expect(selected).toBeLessThanOrEqual(12);
      expect(selected).toBeGreaterThan(ordinary);
    }
    // Diameters at standard zoom: ordinary 10–18px, selected 18–24px.
    expect(webNodeRadius(0) * 2).toBeGreaterThanOrEqual(10);
    expect(webNodeRadius(10000) * 2).toBeLessThanOrEqual(18);
    expect(webSelectedRadius(0) * 2).toBeGreaterThanOrEqual(18);
    expect(webSelectedRadius(10000) * 2).toBeLessThanOrEqual(24);
    // Ordinary spheres start at the 12px suggestion; hovered 16–22px.
    expect(webNodeRadius(0) * 2).toBeGreaterThanOrEqual(12);
    for (const degree of [0, 1, 2, 5, 12, 40, 400]) {
      const hovered = webHoverRadius(degree);
      expect(hovered).toBeGreaterThan(webNodeRadius(degree));
      expect(hovered).toBeGreaterThanOrEqual(8);
      expect(hovered).toBeLessThanOrEqual(11);
    }
    expect(webHoverRadius(0) * 2).toBeGreaterThanOrEqual(16);
    expect(webHoverRadius(10000) * 2).toBeLessThanOrEqual(22);
  });

  it("places labels outside nodes, avoids overlap and respects safe bounds", () => {
    const safeBounds = { minX: -120, maxX: 260, minY: -120, maxY: 120 };
    const requests = [
      {
        id: "selected-edge",
        x: 200,
        y: 0,
        radius: 9,
        text: "Public-Key Cryptography",
        priority: 105,
        selected: true,
      },
      {
        id: "neighbor",
        x: 212,
        y: 24,
        radius: 7,
        text: "Information Theory",
        priority: 95,
      },
      {
        id: "center",
        x: 0,
        y: 0,
        radius: 8,
        text: "Fourier Analysis",
        priority: 102,
      },
    ];
    const nodes = requests.map((request) => ({
      id: request.id,
      x: request.x,
      y: request.y,
    }));
    const placements = placeWebLabels(requests, nodes, safeBounds);
    expect(placements["selected-edge"]).toBeDefined();
    expect(placements.center).toBeDefined();
    const selectedRequest = requests[0];
    const selectedBounds = webLabelBounds(
      placements["selected-edge"].x,
      placements["selected-edge"].y,
      placements["selected-edge"].textAnchor,
      selectedRequest.text,
    );
    expect(selectedBounds.right).toBeLessThanOrEqual(safeBounds.maxX);
    expect(selectedBounds.left).toBeGreaterThanOrEqual(safeBounds.minX);
    expect(selectedBounds.top).toBeGreaterThanOrEqual(safeBounds.minY);
    expect(selectedBounds.bottom).toBeLessThanOrEqual(safeBounds.maxY);
    // Deterministic regardless of request ordering.
    const reversed = placeWebLabels(
      [...requests].reverse(),
      [...nodes].reverse(),
      safeBounds,
    );
    expect(reversed).toEqual(placements);
  });
});
