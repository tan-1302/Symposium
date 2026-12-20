import { describe, expect, it } from "vitest";

import type { Cluster } from "@/domain/clusters";
import type {
  GraphLinkDTO,
  GraphNodeDTO,
  GraphSnapshot,
} from "@/domain/graph";
import {
  applyGraphFilters,
  buildSphereFallbackPositions,
  projectGraphSnapshot,
} from "@/domain/graph-views";

const T = "2026-12-12T09:00:00.000Z";
const A = "10000000-0000-4000-8000-000000000001";
const B = "10000000-0000-4000-8000-000000000002";
const C = "10000000-0000-4000-8000-000000000003";
const D = "10000000-0000-4000-8000-000000000004";
const SELF = "10000000-0000-4000-8000-000000000011";
const SELF2 = "10000000-0000-4000-8000-000000000012";
const R1 = "20000000-0000-4000-8000-000000000001";
const R2 = "20000000-0000-4000-8000-000000000002";
const R3 = "20000000-0000-4000-8000-000000000003";
const R4 = "20000000-0000-4000-8000-000000000004";
const R5 = "20000000-0000-4000-8000-000000000005";

function node(
  id: string,
  kind: GraphNodeDTO["kind"],
  title: string,
  overrides: Partial<GraphNodeDTO> = {},
): GraphNodeDTO {
  return {
    id,
    kind,
    origin: kind === "observation" ? "manual" : "self_observation",
    title,
    safeSummary: `${title} summary`,
    dimension: kind === "observation" ? "physics" : "arts",
    tags: kind === "observation" ? ["optics"] : ["perception"],
    linkCount: 0,
    status: "ready",
    ...overrides,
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
    safeSummary: "Safe relationship summary",
    memberIds,
    ...(kind === "self-string"
      ? {
          rationale: "Personal rationale",
          style: { tone: "normal" as const, weight: 1 as const, dash: "dashed" as const },
        }
      : {}),
    status: "ready",
  };
}

function snapshot(
  nodes: GraphNodeDTO[],
  relationships: GraphLinkDTO[],
): GraphSnapshot {
  return {
    nodes,
    relationships,
    layout: {
      id: "40000000-0000-4000-8000-000000000001",
      viewKey: "canvas",
      positions: {
        [A]: { x: 10, y: 20 },
        [B]: { x: 30, y: 40 },
        [SELF]: { x: -5, y: 7 },
      },
      viewport: { x: 12, y: -8, zoom: 0.9 },
      version: 3,
      updatedAt: T,
    },
    counts: { nodes: nodes.length, relationships: relationships.length },
    nextCursor: null,
  };
}

function cluster(
  id: string,
  name: string,
  members: Cluster["members"],
): Cluster {
  return {
    id,
    name,
    style: { tone: "normal" },
    members,
    version: 1,
    createdAt: T,
    updatedAt: T,
  };
}

describe("FE-07 Personal Thinking Sphere projection", () => {
  const baseNodes = [
    node(SELF, "self-observation", "Private thought"),
    node(SELF2, "self-observation", "Second thought"),
    node(A, "observation", "Optics", { tags: ["optics", "waves"] }),
    node(B, "observation", "Music", { dimension: "arts", tags: ["music"] }),
    node(C, "observation", "Evolution", { dimension: "biology", tags: ["selection"] }),
    node(D, "observation", "Unrelated formal"),
  ];
  const baseRelationships = [
    link(R1, "self-string", [SELF, A], "My sunset and optics"),
    link(R2, "self-string", [SELF, SELF2], "Two private thoughts"),
    link(R3, "connection", [A, B], "Formal connection"),
    link(R4, "self-string", [A, B], "Formal-to-formal self-string"),
    link(R5, "connection", [C, D], "Unrelated connection"),
  ];

  it("includes self observations, incident self-strings and directly linked formal observations only", () => {
    const projected = projectGraphSnapshot(snapshot(baseNodes, baseRelationships), {
      viewKey: "sphere",
    });
    expect(projected.snapshot.nodes.map((item) => item.id).sort()).toEqual(
      [SELF, SELF2, A].sort(),
    );
    expect(
      projected.snapshot.relationships.map((item) => item.id).sort(),
    ).toEqual([R1, R2].sort());
    expect(projected.snapshot.nodes.some((item) => item.id === B)).toBe(false);
    expect(projected.sphereExpanded).toBe(false);
    expect(projected.isPartial).toBe(true);
    // Canonical UUIDs and viewport/layout identity are preserved.
    expect(projected.snapshot.nodes.every((item) => /^[0-9a-f-]{36}$/.test(item.id))).toBe(true);
    expect(projected.snapshot.layout.id).toBe("40000000-0000-4000-8000-000000000001");
    expect(projected.snapshot.layout.viewport).toEqual({ x: 12, y: -8, zoom: 0.9 });
  });

  it("expands exactly one formal hop only when explicitly opted in and never recurses", () => {
    const extra = [
      node(D, "observation", "Signal processing"),
      node("10000000-0000-4000-8000-000000000099", "observation", "Second hop"),
    ];
    const relationships = [
      ...baseRelationships,
      link("20000000-0000-4000-8000-000000000006", "connection", [A, D]),
      link("20000000-0000-4000-8000-000000000007", "connection", [
        D,
        "10000000-0000-4000-8000-000000000099",
      ]),
    ];
    const projected = projectGraphSnapshot(
      snapshot([...baseNodes.slice(0, 5), ...extra], relationships),
      { viewKey: "sphere", sphereExpandFormal: true },
    );
    const ids = projected.snapshot.nodes.map((item) => item.id);
    expect(ids).toContain(A);
    expect(ids).toContain(D);
    expect(ids).not.toContain("10000000-0000-4000-8000-000000000099");
    expect(
      projected.snapshot.relationships.some(
        (item) => item.id === "20000000-0000-4000-8000-000000000006",
      ),
    ).toBe(true);
    expect(
      projected.snapshot.relationships.some(
        (item) => item.id === "20000000-0000-4000-8000-000000000007",
      ),
    ).toBe(false);
  });

  it("does not expose unrelated formal knowledge or dangling relationships", () => {
    const projected = projectGraphSnapshot(snapshot(baseNodes, baseRelationships), {
      viewKey: "sphere",
    });
    expect(projected.snapshot.relationships.every((item) => item.kind === "self-string")).toBe(true);
    const visible = new Set(projected.snapshot.nodes.map((item) => item.id));
    expect(
      projected.snapshot.relationships.every((item) =>
        item.memberIds.every((id) => visible.has(id)),
      ),
    ).toBe(true);
  });
});

describe("FE-07 filters and Focus view", () => {
  const nodes = [
    node(SELF, "self-observation", "My note", { status: "draft", dimension: "physics", tags: ["perception", "optics"] }),
    node(A, "observation", "Light", { origin: "ai_generated", dimension: "physics", tags: ["optics"] }),
    node(B, "observation", "Music", { dimension: "arts", tags: ["music"], status: "draft" }),
    node(C, "observation", "Evolution", { dimension: "biology", tags: ["selection"] }),
  ];
  const relationships = [
    link(R1, "connection", [A, B]),
    link(R2, "self-string", [SELF, A]),
    link(R3, "connection", [B, C]),
  ];

  it("filters by safe metadata and omits relationships with a hidden endpoint", () => {
    const result = applyGraphFilters(nodes, relationships, {
      kinds: ["observation"],
      origins: ["ai_generated"],
      dimensions: ["PHYSICS"],
      tags: ["optics"],
      statuses: ["ready"],
    });
    expect(result.nodes.map((item) => item.id)).toEqual([A]);
    expect(result.relationships).toHaveLength(0);
  });

  it("filters by origin, relationship kind and cluster membership", () => {
    const clusters = [
      cluster("90000000-0000-4000-8000-000000000001", "Light thoughts", [
        { observationId: SELF, isPrimary: true },
        { observationId: A, isPrimary: true },
      ]),
    ];
    const byCluster = projectGraphSnapshot(snapshot(nodes, relationships), {
      viewKey: "canvas",
      filters: { clusterIds: [clusters[0]!.id] },
      clusters,
    });
    expect(byCluster.snapshot.nodes.map((item) => item.id).sort()).toEqual([SELF, A].sort());
    expect(byCluster.snapshot.relationships.map((item) => item.id)).toEqual([R2]);

    const onlySelfStrings = projectGraphSnapshot(snapshot(nodes, relationships), {
      viewKey: "canvas",
      filters: { relationshipKinds: ["self-string"] },
    });
    expect(onlySelfStrings.snapshot.relationships.map((item) => item.id)).toEqual([R2]);
    // Nodes survive relationship-kind filtering; endpoints of retained edges remain.
    expect(onlySelfStrings.snapshot.nodes).toHaveLength(4);
  });

  it("applies Focus as a one-hop neighbourhood by default and expands explicitly", () => {
    // B -> A and C gives one-hop {B,A,C}; D adds a two-hop chain C -> D.
    const chainNodes = [...nodes, node(D, "observation", "Deep thought")];
    const chainRelationships = [...relationships, link(R4, "connection", [C, D])];
    const oneHop = projectGraphSnapshot(snapshot(chainNodes, chainRelationships), {
      viewKey: "focus",
      focusId: B,
    });
    expect(oneHop.focusRootId).toBe(B);
    expect(oneHop.focusDepth).toBe(1);
    expect(oneHop.snapshot.nodes.map((item) => item.id).sort()).toEqual(
      [A, B, C].sort(),
    );
    expect(oneHop.snapshot.relationships.map((item) => item.id).sort()).toEqual(
      [R1, R3].sort(),
    );

    const twoHop = projectGraphSnapshot(snapshot(chainNodes, chainRelationships), {
      viewKey: "focus",
      focusId: B,
      focusDepth: 2,
    });
    expect(twoHop.snapshot.nodes.map((item) => item.id).sort()).toEqual(
      [SELF, A, B, C, D].sort(),
    );
    expect(twoHop.snapshot.relationships.map((item) => item.id).sort()).toEqual(
      [R1, R2, R3, R4].sort(),
    );
  });

  it("chooses a deterministic focus root when none is selected and clears an excluded focus", () => {
    const defaultFocus = projectGraphSnapshot(snapshot(nodes, relationships), {
      viewKey: "focus",
    });
    // A and B tie at degree 2; deterministic lowest canonical id (A) wins.
    expect(defaultFocus.focusRootId).toBe(A);

    const excludedFocus = projectGraphSnapshot(snapshot(nodes, relationships), {
      viewKey: "focus",
      focusId: A,
      filters: { dimensions: ["biology"] },
    });
    expect(excludedFocus.snapshot.nodes).toHaveLength(0);
    expect(excludedFocus.focusRootId).toBeNull();
  });
});

describe("FE-07 cluster collapse", () => {
  const nodes = [
    node(SELF, "self-observation", "Thought"),
    node(A, "observation", "Light"),
    node(B, "observation", "Music"),
    node(C, "observation", "Evolution"),
  ];
  const relationships = [link(R1, "connection", [A, B]), link(R2, "self-string", [SELF, B])];
  const clusters = [
    cluster("90000000-0000-4000-8000-000000000001", "Primary cluster", [
      { observationId: A, isPrimary: true },
      { observationId: B, isPrimary: true },
    ]),
    cluster("90000000-0000-4000-8000-000000000002", "Secondary cluster", [
      { observationId: B, isPrimary: false },
      { observationId: C, isPrimary: true },
    ]),
  ];

  it("hides members of collapsed primary clusters and preserves canonical data", () => {
    const projected = projectGraphSnapshot(snapshot(nodes, relationships), {
      viewKey: "cluster",
      clusters,
      collapsedClusterIds: ["90000000-0000-4000-8000-000000000001"],
    });
    expect(projected.snapshot.nodes.map((item) => item.id).sort()).toEqual(
      [SELF, C].sort(),
    );
    // Both relationships touched collapsed B, so no dangling rendered edges.
    expect(projected.snapshot.relationships).toHaveLength(0);
    // Persisted cluster data and membership were not mutated.
    expect(clusters[0]!.members).toHaveLength(2);
    expect(clusters[1]!.members).toHaveLength(2);
  });

  it("keeps a node visible when only a secondary cluster is collapsed", () => {
    const projected = projectGraphSnapshot(snapshot(nodes, relationships), {
      viewKey: "cluster",
      clusters,
      collapsedClusterIds: ["90000000-0000-4000-8000-000000000002"],
    });
    expect(projected.snapshot.nodes.map((item) => item.id).sort()).toEqual(
      [SELF, A, B].sort(),
    );
    expect(projected.snapshot.relationships.map((item) => item.id).sort()).toEqual(
      [R1, R2].sort(),
    );
    // B remains in both clusters' assignments; primary visual group is Primary.
    expect(projected.clusterAssignments.get(B)?.primaryClusterName).toBe("Primary cluster");
    expect(projected.clusterAssignments.get(B)?.clusterIds).toHaveLength(2);
  });

  it("provides deterministic orbital fallback positions for the Sphere", () => {
    const positions = buildSphereFallbackPositions(nodes);
    expect(positions.size).toBe(nodes.length);
    const first = positions.get(SELF)!;
    const second = buildSphereFallbackPositions(nodes).get(SELF)!;
    expect(first).toEqual(second);
    expect(Number.isFinite(first.x)).toBe(true);
    expect(Number.isFinite(first.y)).toBe(true);
  });
});
