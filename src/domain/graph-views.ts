/**
 * FE-07 pure graph views and filtering over safe GraphSnapshot DTOs.
 *
 * No React, React Flow, IndexedDB or fixture imports. Views are lenses over the
 * same canonical graph: they never clone entities, never invent UUIDs and never
 * modify persisted data. Edge projection omits every relationship whose member
 * endpoints are excluded, so the renderer can never receive dangling segments.
 */
import {
  buildClusterAssignments,
  type Cluster,
  type ClusterAssignment,
} from "@/domain/clusters";
import type {
  GraphFilters,
  GraphLinkDTO,
  GraphNodeDTO,
  GraphPosition,
  GraphSnapshot,
  GraphViewKey,
} from "@/domain/graph";

export interface GraphViewProjectionOptions {
  readonly viewKey: GraphViewKey;
  readonly filters?: GraphFilters;
  /** Selected/focused node for one-hop Focus projection. */
  readonly focusId?: string | null;
  /** Focus depth: 1 by default, explicit expansion up to 3. */
  readonly focusDepth?: number;
  /** Opt-in one-hop formal neighbourhood expansion in the Sphere. */
  readonly sphereExpandFormal?: boolean;
  readonly clusters?: readonly Cluster[];
  /** Collapsed cluster ids (primary visual group members are hidden). */
  readonly collapsedClusterIds?: readonly string[];
}

export interface ProjectedGraphView {
  readonly snapshot: GraphSnapshot;
  readonly clusterAssignments: ReadonlyMap<string, ClusterAssignment>;
  readonly totalCounts: {
    readonly nodes: number;
    readonly relationships: number;
  };
  /** True when the view/filter shows fewer nodes than the loaded snapshot. */
  readonly isPartial: boolean;
  readonly focusRootId: string | null;
  readonly focusDepth: number;
  readonly sphereExpanded: boolean;
  readonly hiddenByCollapsedClusterIds: readonly string[];
}

function emptySnapshot(snapshot: GraphSnapshot): GraphSnapshot {
  return {
    ...snapshot,
    nodes: [],
    relationships: [],
    layout: {
      ...snapshot.layout,
      positions: {},
    },
    counts: { nodes: 0, relationships: 0 },
  };
}

function withProjectedContent(
  snapshot: GraphSnapshot,
  nodes: readonly GraphNodeDTO[],
  relationships: readonly GraphLinkDTO[],
): GraphSnapshot {
  const positions: GraphSnapshot["layout"]["positions"] = {};
  for (const node of nodes) {
    const position = snapshot.layout.positions[node.id];
    if (position) positions[node.id] = position;
  }

  return {
    ...snapshot,
    nodes: [...nodes],
    relationships: [...relationships],
    layout: { ...snapshot.layout, positions },
    counts: { nodes: nodes.length, relationships: relationships.length },
  };
}

function normalizedSet(values: readonly string[] | undefined): Set<string> {
  return new Set(
    (values ?? []).map((value) => value.trim().toLocaleLowerCase()),
  );
}

/**
 * Applies safe metadata filters. A relationship is retained only when both its
 * kind is permitted and every member endpoint survived the node filters.
 */
export function applyGraphFilters(
  nodes: readonly GraphNodeDTO[],
  relationships: readonly GraphLinkDTO[],
  filters: GraphFilters = {},
  clusters: readonly Cluster[] = [],
): { nodes: GraphNodeDTO[]; relationships: GraphLinkDTO[] } {
  const kinds = new Set(filters.kinds ?? []);
  const origins = new Set(filters.origins ?? []);
  const dimensions = normalizedSet(filters.dimensions);
  const tags = normalizedSet(filters.tags);
  const statuses = new Set(filters.statuses ?? []);
  const relationshipKinds = new Set(filters.relationshipKinds ?? []);
  const clusterIds = new Set(filters.clusterIds ?? []);

  let clusterMembers: Set<string> | null = null;
  if (clusterIds.size > 0) {
    clusterMembers = new Set<string>();
    for (const cluster of clusters) {
      if (!clusterIds.has(cluster.id)) continue;
      for (const member of cluster.members) {
        clusterMembers.add(member.observationId);
      }
    }
  }

  const filteredNodes = nodes.filter((node) => {
    if (kinds.size > 0 && !kinds.has(node.kind)) return false;
    if (origins.size > 0 && !origins.has(node.origin)) return false;
    if (statuses.size > 0 && !statuses.has(node.status)) return false;
    if (
      dimensions.size > 0 &&
      (!node.dimension ||
        !dimensions.has(node.dimension.trim().toLocaleLowerCase()))
    ) {
      return false;
    }
    if (
      tags.size > 0 &&
      !node.tags.some((tag) => tags.has(tag.trim().toLocaleLowerCase()))
    ) {
      return false;
    }
    if (clusterMembers && !clusterMembers.has(node.id)) return false;
    return true;
  });

  const includedIds = new Set(filteredNodes.map((node) => node.id));
  const filteredRelationships = relationships.filter((relationship) => {
    if (
      relationshipKinds.size > 0 &&
      !relationshipKinds.has(relationship.kind)
    ) {
      return false;
    }
    // No dangling segments: every endpoint must be in the visible node set.
    return relationship.memberIds.every((memberId) =>
      includedIds.has(memberId),
    );
  });

  return { nodes: filteredNodes, relationships: filteredRelationships };
}

/**
 * Personal Thinking Sphere inclusion rules (FE-07/D06):
 *
 * Base sphere:
 * - Nodes: every active Self-Observation, plus every active formal Observation
 *   that is an endpoint of an active Self-String whose other endpoint is a
 *   Self-Observation (including personal-to-personal Self-Strings).
 * - Relationships: those incident Self-Strings whose endpoints are included.
 *
 * Opt-in formal expansion (`sphereExpandFormal`):
 * - Adds at most one extra formal hop from the directly bridged formal nodes
 *   through active relationships whose other endpoints are formal Observations
 *   (Connections and Self-Strings). Self-Observations never expand, recursion
 *   never exceeds one extra hop, and unrelated formal knowledge is excluded.
 */
export function projectSphere(
  nodes: readonly GraphNodeDTO[],
  relationships: readonly GraphLinkDTO[],
  expandFormal: boolean,
): { nodes: GraphNodeDTO[]; relationships: GraphLinkDTO[] } {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const selfIds = new Set(
    nodes
      .filter((node) => node.kind === "self-observation")
      .map((node) => node.id),
  );
  const baseNodeIds = new Set(selfIds);
  const baseRelationships: GraphLinkDTO[] = [];

  for (const relationship of relationships) {
    if (relationship.kind !== "self-string") continue;
    if (!relationship.memberIds.some((memberId) => selfIds.has(memberId))) {
      continue;
    }
    if (!relationship.memberIds.every((memberId) => nodeById.has(memberId))) {
      continue;
    }
    baseRelationships.push(relationship);
    for (const memberId of relationship.memberIds) {
      baseNodeIds.add(memberId);
    }
  }

  const baseRelationshipIds = new Set(
    baseRelationships.map((relationship) => relationship.id),
  );

  if (!expandFormal) {
    return {
      nodes: nodes.filter((node) => baseNodeIds.has(node.id)),
      relationships: baseRelationships,
    };
  }

  const baseFormalIds = new Set(
    [...baseNodeIds].filter((id) => nodeById.get(id)?.kind === "observation"),
  );
  const expandedNodeIds = new Set(baseNodeIds);
  const expandedRelationships = new Map<string, GraphLinkDTO>();

  for (const relationship of baseRelationships) {
    expandedRelationships.set(relationship.id, relationship);
  }

  for (const relationship of relationships) {
    if (baseRelationshipIds.has(relationship.id)) continue;
    if (!relationship.memberIds.every((memberId) => nodeById.has(memberId))) {
      continue;
    }
    const touchesBaseFormal = relationship.memberIds.some((memberId) =>
      baseFormalIds.has(memberId),
    );
    if (!touchesBaseFormal) continue;

    const outsideMembers = relationship.memberIds.filter(
      (memberId) => !baseNodeIds.has(memberId),
    );
    if (outsideMembers.length === 0) {
      // Additional formal-to-formal context among the directly bridged formal
      // nodes is useful and bounded, never recursive.
      expandedRelationships.set(relationship.id, relationship);
      continue;
    }

    const allOutsideAreFormal = outsideMembers.every(
      (memberId) => nodeById.get(memberId)?.kind === "observation",
    );
    if (!allOutsideAreFormal) continue;

    for (const memberId of relationship.memberIds) {
      expandedNodeIds.add(memberId);
    }
    expandedRelationships.set(relationship.id, relationship);
  }

  return {
    nodes: nodes.filter((node) => expandedNodeIds.has(node.id)),
    relationships: [...expandedRelationships.values()].filter((relationship) =>
      relationship.memberIds.every((memberId) => expandedNodeIds.has(memberId)),
    ),
  };
}

/** Deterministic Focus default: highest visible degree, then lowest id. */
function chooseDefaultFocusNode(
  nodes: readonly GraphNodeDTO[],
  relationships: readonly GraphLinkDTO[],
): string | null {
  if (nodes.length === 0) return null;
  const degree = new Map<string, number>();
  for (const node of nodes) degree.set(node.id, 0);
  for (const relationship of relationships) {
    for (const memberId of relationship.memberIds) {
      if (degree.has(memberId)) {
        degree.set(memberId, (degree.get(memberId) ?? 0) + 1);
      }
    }
  }
  return [...nodes]
    .sort(
      (left, right) =>
        (degree.get(right.id) ?? 0) - (degree.get(left.id) ?? 0) ||
        left.id.localeCompare(right.id),
    )[0]!.id;
}

export function clampFocusDepth(depth: number | undefined): number {
  if (!Number.isFinite(depth ?? 1)) return 1;
  return Math.max(1, Math.min(3, Math.floor(depth ?? 1)));
}

/**
 * One-hop neighbourhood by default; explicit expansion increases the depth up
 * to three hops. An explicitly requested focus id that is excluded returns an
 * empty projection (the UI clears the invalid focus rather than silently
 * substituting unrelated knowledge).
 */
export function projectFocus(
  nodes: readonly GraphNodeDTO[],
  relationships: readonly GraphLinkDTO[],
  focusId: string | null | undefined,
  depth: number | undefined,
): {
  nodes: GraphNodeDTO[];
  relationships: GraphLinkDTO[];
  focusRootId: string | null;
  focusDepth: number;
} {
  const clampedDepth = clampFocusDepth(depth);
  if (nodes.length === 0) {
    return { nodes: [], relationships: [], focusRootId: null, focusDepth: clampedDepth };
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  let rootId: string | null;
  if (focusId) {
    if (!nodeById.has(focusId)) {
      return {
        nodes: [],
        relationships: [],
        focusRootId: null,
        focusDepth: clampedDepth,
      };
    }
    rootId = focusId;
  } else {
    rootId = chooseDefaultFocusNode(nodes, relationships);
  }
  if (!rootId) {
    return { nodes: [], relationships: [], focusRootId: null, focusDepth: clampedDepth };
  }

  const adjacency = new Map<string, Set<string>>();
  for (const node of nodes) adjacency.set(node.id, new Set());
  for (const relationship of relationships) {
    for (let index = 0; index < relationship.memberIds.length; index += 1) {
      const source = relationship.memberIds[index]!;
      for (let other = index + 1; other < relationship.memberIds.length; other += 1) {
        const target = relationship.memberIds[other]!;
        if (!adjacency.has(source) || !adjacency.has(target)) continue;
        adjacency.get(source)!.add(target);
        adjacency.get(target)!.add(source);
      }
    }
  }

  const distances = new Map<string, number>([[rootId, 0]]);
  const queue: string[] = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentDistance = distances.get(current) ?? 0;
    if (currentDistance >= clampedDepth) continue;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (distances.has(neighbor)) continue;
      distances.set(neighbor, currentDistance + 1);
      queue.push(neighbor);
    }
  }

  const includedIds = new Set(distances.keys());
  return {
    nodes: nodes.filter((node) => includedIds.has(node.id)),
    relationships: relationships.filter((relationship) =>
      relationship.memberIds.every((memberId) => includedIds.has(memberId)),
    ),
    focusRootId: rootId,
    focusDepth: clampedDepth,
  };
}

/**
 * Cluster collapse hides observations whose primary visual cluster is
 * collapsed. Memberships and relationships are never deleted or modified; all
 * other memberships remain intact. Collapsing an empty cluster is a no-op.
 */
export function projectClusterCollapse(
  nodes: readonly GraphNodeDTO[],
  relationships: readonly GraphLinkDTO[],
  assignments: ReadonlyMap<string, ClusterAssignment>,
  collapsedClusterIds: readonly string[] | undefined,
): {
  nodes: GraphNodeDTO[];
  relationships: GraphLinkDTO[];
  hiddenByCollapsedClusterIds: string[];
} {
  const collapsed = new Set(collapsedClusterIds ?? []);
  if (collapsed.size === 0) {
    return {
      nodes: [...nodes],
      relationships: [...relationships],
      hiddenByCollapsedClusterIds: [],
    };
  }

  const hiddenByCollapsedClusterIds = [...collapsed].sort();
  const visibleNodes = nodes.filter((node) => {
    const assignment = assignments.get(node.id);
    if (!assignment?.primaryClusterId) return true;
    return !collapsed.has(assignment.primaryClusterId);
  });
  const visibleIds = new Set(visibleNodes.map((node) => node.id));
  return {
    nodes: visibleNodes,
    relationships: relationships.filter((relationship) =>
      relationship.memberIds.every((memberId) => visibleIds.has(memberId)),
    ),
    hiddenByCollapsedClusterIds,
  };
}

/**
 * Single entry point used by the Playground and tests. Filters run first, then
 * the view lens, then Cluster collapse. Layout identity/viewport are preserved;
 * positions for hidden nodes are omitted from the projected snapshot without
 * ever touching persisted layout rows.
 */
function isLoadedPartial(snapshot: GraphSnapshot): boolean {
  return (
    Boolean(snapshot.page?.partial) ||
    snapshot.nextCursor !== null ||
    snapshot.nodes.length < snapshot.counts.nodes ||
    snapshot.relationships.length < snapshot.counts.relationships
  );
}

export function projectGraphSnapshot(
  snapshot: GraphSnapshot,
  options: GraphViewProjectionOptions,
): ProjectedGraphView {
  const clusters = options.clusters ?? [];
  const clusterAssignments = buildClusterAssignments(clusters);
  const filtered = applyGraphFilters(
    snapshot.nodes,
    snapshot.relationships,
    options.filters,
    clusters,
  );

  // Authorized workspace totals from the repository page contract. Never
  // replace these with the loaded page size: a partial page must not look like
  // a complete workspace result.
  const totalCounts = {
    nodes: snapshot.counts.nodes,
    relationships: snapshot.counts.relationships,
  };
  const loadedPartial = isLoadedPartial(snapshot);

  if (options.viewKey === "sphere") {
    const sphere = projectSphere(
      filtered.nodes,
      filtered.relationships,
      Boolean(options.sphereExpandFormal),
    );
    return {
      snapshot: withProjectedContent(snapshot, sphere.nodes, sphere.relationships),
      clusterAssignments,
      totalCounts,
      isPartial:
        loadedPartial ||
        sphere.nodes.length !== snapshot.nodes.length ||
        sphere.relationships.length !== snapshot.relationships.length,
      focusRootId: null,
      focusDepth: 1,
      sphereExpanded: Boolean(options.sphereExpandFormal),
      hiddenByCollapsedClusterIds: [],
    };
  }

  if (options.viewKey === "focus") {
    const focus = projectFocus(
      filtered.nodes,
      filtered.relationships,
      options.focusId,
      options.focusDepth,
    );
    return {
      snapshot: withProjectedContent(snapshot, focus.nodes, focus.relationships),
      clusterAssignments,
      totalCounts,
      isPartial:
        loadedPartial ||
        focus.nodes.length !== snapshot.nodes.length ||
        focus.relationships.length !== snapshot.relationships.length,
      focusRootId: focus.focusRootId,
      focusDepth: focus.focusDepth,
      sphereExpanded: false,
      hiddenByCollapsedClusterIds: [],
    };
  }

  if (options.viewKey === "cluster") {
    const collapsed = projectClusterCollapse(
      filtered.nodes,
      filtered.relationships,
      clusterAssignments,
      options.collapsedClusterIds,
    );
    return {
      snapshot: withProjectedContent(snapshot, collapsed.nodes, collapsed.relationships),
      clusterAssignments,
      totalCounts,
      isPartial:
        loadedPartial ||
        collapsed.nodes.length !== snapshot.nodes.length ||
        collapsed.relationships.length !== snapshot.relationships.length,
      focusRootId: null,
      focusDepth: 1,
      sphereExpanded: false,
      hiddenByCollapsedClusterIds: collapsed.hiddenByCollapsedClusterIds,
    };
  }

  return {
    snapshot: withProjectedContent(snapshot, filtered.nodes, filtered.relationships),
    clusterAssignments,
    totalCounts,
    isPartial:
      loadedPartial ||
      filtered.nodes.length !== snapshot.nodes.length ||
      filtered.relationships.length !== snapshot.relationships.length,
    focusRootId: null,
    focusDepth: 1,
    sphereExpanded: false,
    hiddenByCollapsedClusterIds: [],
  };
}

/**
 * Deterministic orbital fallback positions for the Personal Thinking Sphere.
 * Self-Observations orbit on the intimate inner ring and formal Observations on
 * the bridging outer ring. Used only when the persisted Sphere layout has no
 * saved position for a node; animation never mutates these coordinates.
 */
export function buildSphereFallbackPositions(
  nodes: readonly GraphNodeDTO[],
): Map<string, GraphPosition> {
  const positions = new Map<string, GraphPosition>();
  const selfNodes = nodes.filter((node) => node.kind === "self-observation");
  const formalNodes = nodes.filter((node) => node.kind !== "self-observation");

  const place = (
    list: readonly GraphNodeDTO[],
    baseRx: number,
    baseRy: number,
  ) => {
    const count = list.length;
    if (count === 0) return;
    const growth = Math.min(720, count * 6);
    const rx = baseRx + growth;
    const ry = baseRy + growth * 0.62;
    for (const [index, node] of list.entries()) {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / count;
      const x = Math.round(Math.cos(angle) * rx * 10) / 10;
      const y = Math.round(Math.sin(angle) * ry * 10) / 10;
      positions.set(node.id, { x, y });
    }
  };

  place(selfNodes, 360, 230);
  place(formalNodes, 700, 420);
  return positions;
}

export function emptyProjectedView(snapshot: GraphSnapshot): ProjectedGraphView {
  return {
    snapshot: emptySnapshot(snapshot),
    clusterAssignments: new Map(),
    totalCounts: {
      nodes: snapshot.counts.nodes,
      relationships: snapshot.counts.relationships,
    },
    isPartial:
      isLoadedPartial(snapshot) ||
      snapshot.nodes.length > 0 ||
      snapshot.relationships.length > 0,
    focusRootId: null,
    focusDepth: 1,
    sphereExpanded: false,
    hiddenByCollapsedClusterIds: [],
  };
}
