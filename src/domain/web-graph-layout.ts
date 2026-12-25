import type { GraphEdge, GraphNode } from "@/domain/graph";

export interface WebPoint {
  readonly x: number;
  readonly y: number;
}

export interface WebLayout {
  /** World-space coordinates for every node id. Independent of Canvas layout. */
  readonly positions: Readonly<Record<string, WebPoint>>;
  readonly bounds: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
    readonly width: number;
    readonly height: number;
  };
  readonly componentCount: number;
}

const RING_MIN_GAP = 62;
const RING_PER_NODE = 15;
const COMPONENT_GAP = 82;
const COMPONENT_PADDING = 30;
const MAX_LAYER_RADIUS = 5400;

/**
 * Small deterministic string hash (FNV-1a) used only for organic jitter so a
 * layout is stable across reloads, tabs and render passes without randomness.
 */
function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Ordinary web-node radius at standard zoom (zoom = 1).
 * Degree 0 → 5px radius (10px diameter); hub → 9px radius (18px diameter).
 */
export function webNodeRadius(degree: number): number {
  const safe = Math.max(0, degree);
  return Math.min(9, 5 + Math.sqrt(safe) * 1.15);
}

/**
 * Selected web-node radius at standard zoom. Always between 9px and 12px
 * (18–24px diameter), slightly larger than the ordinary node.
 */
export function webSelectedRadius(degree: number): number {
  return Math.min(12, Math.max(9, webNodeRadius(degree) + 3.4));
}

interface ComponentDraft {
  readonly rootId: string;
  readonly members: readonly string[];
  readonly points: Map<string, WebPoint>;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

function boundsOf(points: Iterable<WebPoint>) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Deterministic organic constellation layout for the Web graph view.
 *
 * Properties:
 * - Coordinates depend only on canonical node ids + edge endpoints, never on
 *   Canvas positions and never on persisted layout rows.
 * - Every connected component is laid out as a radial web: a highest-degree
 *   root, level rings spaced by the width of the previous ring, and angular
 *   sectors allocated by BFS subtree weight. This yields a spiderweb-like
 *   silhouette without running an iterative force simulation.
 * - Components are packed with a single deterministic shelf pass, so render
 *   cost is O((V + E) + V log V) and never quadratic in graph size.
 * - Stable: the same snapshot always yields identical coordinates regardless
 *   of input array ordering.
 */
export function computeWebLayout(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
): WebLayout {
  if (nodes.length === 0) {
    return {
      positions: {},
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
      componentCount: 0,
    };
  }

  const ids = nodes.map((node) => node.id).sort((a, b) => a.localeCompare(b));
  const idSet = new Set(ids);
  const adjacency = new Map<string, Set<string>>();
  for (const id of ids) adjacency.set(id, new Set());

  for (const edge of edges) {
    if (!idSet.has(edge.source) || !idSet.has(edge.target)) continue;
    if (edge.source === edge.target) continue;
    adjacency.get(edge.source)?.add(edge.target);
    adjacency.get(edge.target)?.add(edge.source);
  }

  const neighbours = new Map<string, readonly string[]>();
  for (const id of ids) {
    const list = [...(adjacency.get(id) ?? [])].sort((a, b) =>
      a.localeCompare(b),
    );
    neighbours.set(id, list);
  }
  const degree = (id: string) => neighbours.get(id)?.length ?? 0;

  // Connected components in deterministic order (largest first, then by id).
  const visited = new Set<string>();
  const components: string[][] = [];
  for (const start of ids) {
    if (visited.has(start)) continue;
    const queue = [start];
    visited.add(start);
    const members: string[] = [];
    let head = 0;
    while (head < queue.length) {
      const current = queue[head];
      head += 1;
      members.push(current);
      for (const next of neighbours.get(current) ?? []) {
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }
    components.push(members);
  }
  components.sort((left, right) => {
    if (left.length !== right.length) return right.length - left.length;
    return left[0].localeCompare(right[0]);
  });

  const drafts: ComponentDraft[] = [];

  for (const members of components) {
    const sortedMembers = [...members].sort((a, b) => a.localeCompare(b));
    const root = [...sortedMembers].sort((a, b) => {
      const delta = degree(b) - degree(a);
      return delta !== 0 ? delta : a.localeCompare(b);
    })[0];

    // BFS spanning tree from the root.
    const parent = new Map<string, string | null>([[root, null]]);
    const depth = new Map<string, number>([[root, 0]]);
    const order: string[] = [root];
    const children = new Map<string, string[]>();
    let head = 0;
    while (head < order.length) {
      const current = order[head];
      head += 1;
      const nextDepth = (depth.get(current) ?? 0) + 1;
      const list: string[] = [];
      for (const next of neighbours.get(current) ?? []) {
        if (parent.has(next)) continue;
        parent.set(next, current);
        depth.set(next, nextDepth);
        children.set(next, []);
        list.push(next);
        order.push(next);
      }
      list.sort((a, b) => a.localeCompare(b));
      children.set(current, list);
    }

    // Subtree weights for proportional angular sectors.
    const weight = new Map<string, number>();
    for (let index = order.length - 1; index >= 0; index -= 1) {
      const id = order[index];
      const kids = children.get(id) ?? [];
      let total = 1;
      for (const kid of kids) total += weight.get(kid) ?? 1;
      weight.set(id, total);
    }
    // Order children by subtree weight so heavy branches keep generous sectors.
    for (const [id, kids] of children) {
      kids.sort((a, b) => {
        const delta = (weight.get(b) ?? 1) - (weight.get(a) ?? 1);
        return delta !== 0 ? delta : a.localeCompare(b);
      });
      children.set(id, kids);
    }

    // Angular sector per node: root spans the full circle.
    const sectorStart = new Map<string, number>([[root, 0]]);
    const sectorSize = new Map<string, number>([[root, Math.PI * 2]]);
    for (const id of order) {
      const kids = children.get(id) ?? [];
      if (kids.length === 0) continue;
      const start = sectorStart.get(id) ?? 0;
      const size = sectorSize.get(id) ?? Math.PI * 2;
      const totalWeight = kids.reduce(
        (sum, kid) => sum + (weight.get(kid) ?? 1),
        0,
      );
      // Leave small gaps between sibling sectors for a less mechanical web.
      const usable = size * (kids.length > 1 ? 0.9 : 1);
      let cursor = start + (size - usable) / 2;
      for (const kid of kids) {
        const share = ((weight.get(kid) ?? 1) / totalWeight) * usable;
        sectorStart.set(kid, cursor);
        sectorSize.set(kid, share);
        cursor += share;
      }
    }

    // Level counts and cumulative ring radii (wider levels receive more room).
    const levelCounts = new Map<number, number>();
    for (const id of order) {
      const level = depth.get(id) ?? 0;
      levelCounts.set(level, (levelCounts.get(level) ?? 0) + 1);
    }
    const maxLevel = Math.max(...levelCounts.keys());
    const levelRadius = new Map<number, number>([[0, 0]]);
    let radius = 0;
    for (let level = 1; level <= maxLevel; level += 1) {
      const previousCount = levelCounts.get(level - 1) ?? 1;
      const count = levelCounts.get(level) ?? 0;
      const gap = Math.max(
        RING_MIN_GAP,
        (previousCount + count) * RING_PER_NODE * 0.5,
      );
      radius = Math.min(MAX_LAYER_RADIUS, radius + gap);
      levelRadius.set(level, radius);
    }

    const points = new Map<string, WebPoint>();
    for (const id of order) {
      const level = depth.get(id) ?? 0;
      const nodeRadius = levelRadius.get(level) ?? 0;
      if (id === root) {
        points.set(id, { x: 0, y: 0 });
        continue;
      }
      const hash = hashString(id);
      const angleJitter = ((hash & 0xffff) / 65535 - 0.5) * 0.16;
      const radiusJitter = (((hash >>> 16) & 0xffff) / 65535 - 0.5) * 14;
      const angle =
        (sectorStart.get(id) ?? 0) +
        (sectorSize.get(id) ?? 0) / 2 +
        angleJitter;
      const nodeRadiusWithJitter = Math.max(24, nodeRadius + radiusJitter);
      points.set(id, {
        x: Math.cos(angle) * nodeRadiusWithJitter,
        y: Math.sin(angle) * nodeRadiusWithJitter,
      });
    }

    const localBounds = boundsOf(points.values());
    const width =
      localBounds.maxX - localBounds.minX + COMPONENT_PADDING * 2;
    const height =
      localBounds.maxY - localBounds.minY + COMPONENT_PADDING * 2;
    drafts.push({
      rootId: root,
      members: sortedMembers,
      points,
      minX: localBounds.minX,
      minY: localBounds.minY,
      maxX: localBounds.maxX,
      maxY: localBounds.maxY,
      width,
      height,
    });
  }

  // Deterministic shelf packing of components.
  drafts.sort((left, right) => {
    if (left.height !== right.height) return right.height - left.height;
    if (left.width !== right.width) return right.width - left.width;
    return left.rootId.localeCompare(right.rootId);
  });
  const totalArea = drafts.reduce(
    (sum, draft) =>
      sum + (draft.width + COMPONENT_GAP) * (draft.height + COMPONENT_GAP),
    0,
  );
  const widest = drafts.reduce((max, draft) => Math.max(max, draft.width), 0);
  const targetWidth = Math.max(
    widest,
    Math.sqrt(Math.max(1, totalArea)) * 1.45,
  );

  const positions: Record<string, WebPoint> = {};
  let cursorX = 0;
  let cursorY = 0;
  let rowHeight = 0;

  for (const draft of drafts) {
    if (cursorX > 0 && cursorX + draft.width > targetWidth) {
      cursorY += rowHeight + COMPONENT_GAP;
      cursorX = 0;
      rowHeight = 0;
    }
    const offsetX = cursorX - draft.minX + COMPONENT_PADDING;
    const offsetY = cursorY - draft.minY + COMPONENT_PADDING;
    for (const id of draft.members) {
      const point = draft.points.get(id);
      if (!point) continue;
      positions[id] = {
        x: Math.round((point.x + offsetX) * 100) / 100,
        y: Math.round((point.y + offsetY) * 100) / 100,
      };
    }
    cursorX += draft.width + COMPONENT_GAP;
    rowHeight = Math.max(rowHeight, draft.height);
  }

  const bounds = boundsOf(Object.values(positions));
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const centered: Record<string, WebPoint> = {};
  for (const [id, point] of Object.entries(positions)) {
    centered[id] = {
      x: Math.round((point.x - centerX) * 100) / 100,
      y: Math.round((point.y - centerY) * 100) / 100,
    };
  }
  const finalBounds = boundsOf(Object.values(centered));

  return {
    positions: centered,
    bounds: {
      minX: finalBounds.minX,
      minY: finalBounds.minY,
      maxX: finalBounds.maxX,
      maxY: finalBounds.maxY,
      width: Math.max(1, finalBounds.maxX - finalBounds.minX),
      height: Math.max(1, finalBounds.maxY - finalBounds.minY),
    },
    componentCount: components.length,
  };
}
