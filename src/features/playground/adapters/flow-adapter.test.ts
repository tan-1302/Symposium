import { describe, expect, it } from "vitest";

import { buildGraphProjection } from "@/domain/graph-projection";

import {
  chooseFlowHandles,
  FLOW_NODE_SIZE,
  toFlowElements,
} from "@/features/playground/adapters/flow-adapter";
import { syntheticGraphDataset } from "@/features/playground/data/synthetic-graph";

const projection = buildGraphProjection(syntheticGraphDataset);
const elements = toFlowElements(syntheticGraphDataset, projection);

describe("toFlowElements", () => {
  it("maps every projected entity onto a typed React Flow node", () => {
    expect(elements.nodes).toHaveLength(projection.nodes.length);

    for (const [index, node] of elements.nodes.entries()) {
      const source = projection.nodes[index];
      expect(node.id).toBe(source.id);
      expect(node.type).toBe(source.entityKind);
      expect(node.position).toEqual(source.position);
      expect(node.data.entity.id).toBe(source.entityId);
      expect(node.data.relationshipCount).toBe(source.relationshipCount);
    }
  });

  it("maps every projected relationship onto a typed edge", () => {
    expect(elements.edges).toHaveLength(projection.edges.length);

    const relationshipIds = new Set(
      [...syntheticGraphDataset.connections, ...syntheticGraphDataset.selfStrings].map(
        (relationship) => relationship.id,
      ),
    );

    for (const [index, edge] of elements.edges.entries()) {
      const source = projection.edges[index];
      expect(edge.id).toBe(source.id);
      expect(edge.type).toBe(source.relationshipKind);
      expect(edge.source).toBe(source.source);
      expect(edge.target).toBe(source.target);
      expect(relationshipIds.has(edge.data?.relationship.id ?? "")).toBe(true);
      expect(edge.ariaLabel).toContain(source.label);
    }
  });

  it("uses unique ids for all nodes and edges", () => {
    const ids = [
      ...elements.nodes.map((node) => node.id),
      ...elements.edges.map((edge) => edge.id),
    ];

    expect(new Set(ids).size).toBe(ids.length);
  });

  it("assigns facing handles to every edge", () => {
    for (const edge of elements.edges) {
      expect(edge.sourceHandle).toMatch(/^source-(left|right|top|bottom)$/);
      expect(edge.targetHandle).toMatch(/^target-(left|right|top|bottom)$/);
    }
  });
});

describe("chooseFlowHandles", () => {
  const size = FLOW_NODE_SIZE.width / 2;

  it("connects right-facing horizontal neighbours", () => {
    expect(chooseFlowHandles({ x: 0, y: 0 }, { x: size * 2, y: 0 })).toEqual({
      sourceHandle: "source-right",
      targetHandle: "target-left",
    });
  });

  it("connects left-facing horizontal neighbours", () => {
    expect(chooseFlowHandles({ x: size * 2, y: 0 }, { x: 0, y: 0 })).toEqual({
      sourceHandle: "source-left",
      targetHandle: "target-right",
    });
  });

  it("connects downward neighbours from bottom to top", () => {
    expect(chooseFlowHandles({ x: 0, y: 0 }, { x: 0, y: 200 })).toEqual({
      sourceHandle: "source-bottom",
      targetHandle: "target-top",
    });
  });

  it("connects upward neighbours from top to bottom", () => {
    expect(chooseFlowHandles({ x: 0, y: 200 }, { x: 0, y: 0 })).toEqual({
      sourceHandle: "source-top",
      targetHandle: "target-bottom",
    });
  });
});
