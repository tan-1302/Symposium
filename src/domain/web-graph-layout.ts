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

export type WebLabelAnchor = "start" | "end" | "middle";

export interface WebLabelRequest {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly text: string;
  readonly priority: number;
  readonly selected?: boolean;
}

export interface WebLabelPlacement {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly textAnchor: WebLabelAnchor;
}

export interface WebLabelBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const RING_MIN_GAP = 58;
const RING_PER_NODE = 14;
const COMPONENT_GAP = 30;
const COMPONENT_PADDING = 20;
const MAX_LAYER_RADIUS = 5200;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const SPIRAL_COMPONENT_LIMIT = 36;
const LABEL_CHAR_WIDTH = 6.35;
const LABEL_HEIGHT = 16;
const LABEL_BASELINE_OFFSET = 4.5;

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

function hashUnit(value: string, shift = 0): number {
  return ((hashString(value) >>> shift) & 0xffff) / 65535;
}

/**
 * Ordinary web-node radius at standard zoom (zoom = 1).
 * Degree 0 → 6px radius (12px diameter); hub → 9px radius (18px diameter).
 */
export function webNodeRadius(degree: number): number {
  const safe = Math.max(0, degree);
  return Math.min(9, 6 + Math.sqrt(safe) * 1.05);
}

/**
 * Hovered web-node radius at standard zoom. Always between 8.2px and 11px
 * (16.4–22px diameter), slightly larger than the ordinary sphere.
 */
export function webHoverRadius(degree: number): number {
  return Math.min(11, Math.max(8.2, webNodeRadius(degree) + 2.4));
}

/**
 * Selected web-node radius at standard zoom. Always between 9.2px and 12px
 * (18.4–24px diameter), slightly larger than the ordinary node.
 */
export function webSelectedRadius(degree: number): number {
  return Math.min(12, Math.max(9.2, webNodeRadius(degree) + 3.4));
}

/**
 * Bounding box of an arbitrary web position map (used when user-moved
 * positions override the deterministic layout).
 */
export function webLayoutBounds(
  positions: Readonly<Record<string, WebPoint>>,
): WebLayout["bounds"] {
  const bounds = boundsOf(Object.values(positions));
  return {
    minX: bounds.minX,
    minY: bounds.minY,
    maxX: bounds.maxX,
    maxY: bounds.maxY,
    width: Math.max(1, bounds.maxX - bounds.minX),
    height: Math.max(1, bounds.maxY - bounds.minY),
  };
}

/** Estimated world-space bounding box for a rendered Web label. */
export function webLabelBounds(
  x: number,
  baselineY: number,
  anchor: WebLabelAnchor,
  text: string,
): WebLabelBounds {
  const width = Math.max(18, text.length * LABEL_CHAR_WIDTH + 4);
  const y = baselineY - LABEL_BASELINE_OFFSET;
  const left = anchor === "start" ? x : anchor === "end" ? x - width : x - width / 2;
  const right = anchor === "start" ? x + width : anchor === "end" ? x : x + width / 2;
  return { left, right, top: y - LABEL_HEIGHT / 2, bottom: y + LABEL_HEIGHT / 2 };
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

interface ComponentDraft {
  readonly rootId: string;
  readonly members: readonly string[];
  readonly points: Map<string, WebPoint>;
  readonly radius: number;
}

interface PlacedCircle {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/**
 * Deterministic organic constellation layout for the Web graph view.
 *
 * Properties:
 * - Coordinates depend only on canonical node ids + edge endpoints, never on
 *   Canvas positions and never on persisted layout rows.
 * - Each connected component is a gently warped radial web: a highest-degree
 *   hub, BFS levels with branch-specific radial scale and angular drift, and
 *   per-node deterministic jitter. This reads as organic constellation lobes
 *   rather than a mechanical, perfectly symmetrical star.
 * - Components are packed with deterministic phyllotaxis/circle packing, so
 *   small constellations sit near the main body instead of in sparse shelf
 *   rows; very large populations of components fall back to an O(C) dust
 *   spiral after the first bounded set is packed.
 * - Stable: the same snapshot always yields identical coordinates regardless
 *   of input array ordering. Cost is O((V + E) + V log V) for normal graphs.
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

    // BFS spanning tree from the hub, tracking each node's first-level branch.
    const parent = new Map<string, string | null>([[root, null]]);
    const depth = new Map<string, number>([[root, 0]]);
    const branchOf = new Map<string, string>([[root, root]]);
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
        branchOf.set(
          next,
          current === root ? next : (branchOf.get(current) ?? root),
        );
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
    for (const [id, kids] of children) {
      kids.sort((a, b) => {
        const delta = (weight.get(b) ?? 1) - (weight.get(a) ?? 1);
        return delta !== 0 ? delta : a.localeCompare(b);
      });
      children.set(id, kids);
    }

    // Per-branch deterministic scale/drift breaks the single symmetrical ring
    // into organic lobes while keeping sibling sectors ordered by weight.
    const branchScale = new Map<string, number>();
    const branchPhase = new Map<string, number>();
    for (const child of children.get(root) ?? []) {
      const h = hashString(child);
      branchScale.set(child, 0.84 + (((h >>> 10) & 0x3ff) / 1023) * 0.32);
      branchPhase.set(child, (((h >>> 20) & 0xfff) / 4095) * Math.PI * 2);
    }

    // Angular sector per node: root spans the full circle with a hashed phase.
    const rootPhase = (hashString(root) % 4096) / 4096 * Math.PI * 2;
    const sectorStart = new Map<string, number>([[root, rootPhase]]);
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
      if (id === root) {
        points.set(id, { x: 0, y: 0 });
        continue;
      }
      const baseRadius = levelRadius.get(level) ?? 0;
      const branch = branchOf.get(id) ?? root;
      const scale = branchScale.get(branch) ?? 1;
      const phase = branchPhase.get(branch) ?? 0;
      const sectorCenter =
        (sectorStart.get(id) ?? 0) + (sectorSize.get(id) ?? 0) / 2;
      const angleJitter = (hashUnit(id, 0) - 0.5) * 0.22;
      const organicWarp = Math.sin(sectorCenter * 2 + phase) * 0.055;
      const spiralDrift =
        (scale - 1) * 0.55 * Math.min(1, level / Math.max(1, maxLevel));
      const angle = sectorCenter + angleJitter + organicWarp + spiralDrift;
      const radialJitter =
        (hashUnit(id, 16) - 0.5) * Math.min(26, baseRadius * 0.14);
      const nodeRadius = Math.max(
        26,
        Math.min(MAX_LAYER_RADIUS, baseRadius * scale + radialJitter),
      );
      points.set(id, {
        x: Math.cos(angle) * nodeRadius,
        y: Math.sin(angle) * nodeRadius,
      });
    }

    // Centre each component by its bounds and measure a packing circle.
    const localBounds = boundsOf(points.values());
    const centerX = (localBounds.minX + localBounds.maxX) / 2;
    const centerY = (localBounds.minY + localBounds.maxY) / 2;
    const centeredPoints = new Map<string, WebPoint>();
    let maxDistance = 0;
    for (const [id, point] of points) {
      const centered = { x: point.x - centerX, y: point.y - centerY };
      centeredPoints.set(id, centered);
      maxDistance = Math.max(
        maxDistance,
        Math.hypot(centered.x, centered.y),
      );
    }
    drafts.push({
      rootId: root,
      members: sortedMembers,
      points: centeredPoints,
      radius: maxDistance + COMPONENT_PADDING,
    });
  }

  drafts.sort((left, right) => {
    if (left.members.length !== right.members.length) {
      return right.members.length - left.members.length;
    }
    if (left.radius !== right.radius) return right.radius - left.radius;
    return left.rootId.localeCompare(right.rootId);
  });

  const positions: Record<string, WebPoint> = {};
  const placed: PlacedCircle[] = [];

  const placeDraft = (draft: ComponentDraft, centerX: number, centerY: number) => {
    for (const id of draft.members) {
      const point = draft.points.get(id);
      if (!point) continue;
      positions[id] = {
        x: point.x + centerX,
        y: point.y + centerY,
      };
    }
    placed.push({ x: centerX, y: centerY, radius: draft.radius });
  };

  const packedCount = Math.min(drafts.length, SPIRAL_COMPONENT_LIMIT);
  for (let index = 0; index < packedCount; index += 1) {
    const draft = drafts[index];
    if (placed.length === 0) {
      placeDraft(draft, 0, 0);
      continue;
    }
    const phase = ((hashString(draft.rootId) % 4096) / 4096) * Math.PI * 2;
    const step = Math.max(16, Math.min(42, draft.radius * 0.24));
    let chosen: WebPoint | null = null;
    for (let candidate = 0; candidate < 1600; candidate += 1) {
      const distance = step * Math.sqrt(candidate);
      const angle = candidate * GOLDEN_ANGLE + phase;
      const x = Math.cos(angle) * distance;
      const y = Math.sin(angle) * distance;
      const overlaps = placed.some(
        (circle) =>
          Math.hypot(circle.x - x, circle.y - y) <
          circle.radius + draft.radius + COMPONENT_GAP,
      );
      if (!overlaps) {
        chosen = { x, y };
        break;
      }
    }
    if (!chosen) {
      const extent = placed.reduce(
        (max, circle) => Math.max(max, Math.hypot(circle.x, circle.y) + circle.radius),
        0,
      );
      chosen = {
        x: Math.cos(phase) * (extent + draft.radius + COMPONENT_GAP),
        y: Math.sin(phase) * (extent + draft.radius + COMPONENT_GAP),
      };
    }
    placeDraft(draft, chosen.x, chosen.y);
  }

  const remaining = drafts.slice(packedCount);
  if (remaining.length > 0) {
    const extent = placed.reduce(
      (max, circle) => Math.max(max, Math.hypot(circle.x, circle.y) + circle.radius),
      0,
    );
    const maxSmallRadius = remaining.reduce(
      (max, draft) => Math.max(max, draft.radius),
      0,
    );
    const spacing = Math.max(40, maxSmallRadius * 1.72);
    const startRadius = placed.length
      ? extent + COMPONENT_GAP + spacing * 0.55
      : spacing * 0.5;
    const phase = (hashString(remaining[0].rootId) % 4096) / 4096 * Math.PI * 2;
    for (let index = 0; index < remaining.length; index += 1) {
      const draft = remaining[index];
      const distance = startRadius + spacing * Math.sqrt(index + 0.35);
      const angle = index * GOLDEN_ANGLE + phase;
      placeDraft(
        draft,
        Math.cos(angle) * distance,
        Math.sin(angle) * distance,
      );
    }
  }

  // Final centering on the complete graph bounds.
  const rawBounds = boundsOf(Object.values(positions));
  const centerX = (rawBounds.minX + rawBounds.maxX) / 2;
  const centerY = (rawBounds.minY + rawBounds.maxY) / 2;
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

/**
 * Deterministic collision-aware label placement. Labels stay outside their
 * node, avoid already placed labels and other nodes, prefer the outward side
 * of the constellation, and simply drop lower-priority labels when no clean
 * slot exists (selected labels always keep their preferred slot).
 */
export function placeWebLabels(
  requests: readonly WebLabelRequest[],
  nodes: readonly { readonly id: string; readonly x: number; readonly y: number }[],
  safeBounds?: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
  },
): Readonly<Record<string, WebLabelPlacement>> {
  const sorted = [...requests].sort((left, right) => {
    if (left.selected !== right.selected) return left.selected ? -1 : 1;
    const delta = right.priority - left.priority;
    return delta !== 0 ? delta : left.id.localeCompare(right.id);
  });
  const placed: WebLabelPlacement[] = [];
  const result: Record<string, WebLabelPlacement> = {};

  const overlaps = (candidate: WebLabelBounds, requestId: string) => {
    for (const other of placed) {
      const otherRequest = requests.find((item) => item.id === other.id);
      if (!otherRequest) continue;
      const bounds = webLabelBounds(
        other.x,
        other.y,
        other.textAnchor,
        otherRequest.text,
      );
      if (
        candidate.left < bounds.right + 6 &&
        candidate.right > bounds.left - 6 &&
        candidate.top < bounds.bottom + 5 &&
        candidate.bottom > bounds.top - 5
      ) {
        return true;
      }
    }
    for (const node of nodes) {
      if (node.id === requestId) continue;
      if (
        candidate.left < node.x + 11 &&
        candidate.right > node.x - 11 &&
        candidate.top < node.y + 11 &&
        candidate.bottom > node.y - 11
      ) {
        return true;
      }
    }
    return false;
  };

  for (const request of sorted) {
    const gap = request.radius + 8;
    const outward = request.x >= 0 ? "start" : "end";
    const inward = outward === "start" ? "end" : "start";
    const candidates: { dx: number; dy: number; anchor: WebLabelAnchor }[] = [
      { dx: outward === "start" ? gap : -gap, dy: LABEL_BASELINE_OFFSET, anchor: outward },
      { dx: inward === "start" ? gap : -gap, dy: LABEL_BASELINE_OFFSET, anchor: inward },
      { dx: 0, dy: -request.radius - 15, anchor: "middle" },
      { dx: 0, dy: request.radius + 25, anchor: "middle" },
      {
        dx: outward === "start" ? gap * 0.86 : -gap * 0.86,
        dy: -request.radius * 0.72 - 8,
        anchor: outward,
      },
      {
        dx: outward === "start" ? gap * 0.86 : -gap * 0.86,
        dy: request.radius * 0.8 + 14,
        anchor: outward,
      },
      {
        dx: inward === "start" ? gap * 0.86 : -gap * 0.86,
        dy: -request.radius * 0.72 - 8,
        anchor: inward,
      },
      {
        dx: inward === "start" ? gap * 0.86 : -gap * 0.86,
        dy: request.radius * 0.8 + 14,
        anchor: inward,
      },
    ];

    let chosen: WebLabelPlacement | null = null;
    let fallback: WebLabelPlacement | null = null;
    let overlapFreeFallback: WebLabelPlacement | null = null;
    for (const candidate of candidates) {
      const x = request.x + candidate.dx;
      const y = request.y + candidate.dy;
      const bounds = webLabelBounds(x, y, candidate.anchor, request.text);
      const placement = {
        id: request.id,
        x,
        y,
        textAnchor: candidate.anchor,
      };
      if (!fallback) fallback = placement;
      if (overlaps(bounds, request.id)) continue;
      if (!overlapFreeFallback) overlapFreeFallback = placement;
      const fitsSafeBounds =
        !safeBounds ||
        (bounds.left >= safeBounds.minX &&
          bounds.right <= safeBounds.maxX &&
          bounds.top >= safeBounds.minY &&
          bounds.bottom <= safeBounds.maxY);
      if (fitsSafeBounds) {
        chosen = placement;
        break;
      }
    }
    if (!chosen && request.selected && (overlapFreeFallback ?? fallback)) {
      // The selected label always remains visible; candidates that fit inside
      // the graph bounds and avoid other labels were preferred above.
      chosen = overlapFreeFallback ?? fallback;
    }
    if (!chosen) continue;
    result[request.id] = chosen;
    placed.push(chosen);
  }

  return result;
}
