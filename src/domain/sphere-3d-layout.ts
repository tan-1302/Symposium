import type { GraphEdge, GraphNode } from "@/domain/graph";

/** Point on the unit sphere (normalized, length 1). */
export interface Sphere3DPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type Sphere3DPositionMap = Readonly<Record<string, Sphere3DPoint>>;

export interface Sphere3DLayout {
  readonly positions: Sphere3DPositionMap;
  /** Deterministic node order (also used for keyboard traversal). */
  readonly order: readonly string[];
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function normalizeSphere3DPoint(
  point: Sphere3DPoint,
): Sphere3DPoint | null {
  const { x, y, z } = point;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return null;
  }
  const length = Math.hypot(x, y, z);
  if (!Number.isFinite(length) || length < 1e-6) return null;
  return { x: x / length, y: y / length, z: z / length };
}

/** Deterministic point on the unit sphere via the Fibonacci lattice. */
export function fibonacciSpherePoint(index: number, total: number): Sphere3DPoint {
  if (total <= 1) return { x: 0, y: 0, z: 1 };
  const clampedIndex = Math.max(0, Math.min(total - 1, index));
  const y = 1 - (2 * (clampedIndex + 0.5)) / total;
  const ring = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = GOLDEN_ANGLE * clampedIndex;
  return { x: Math.cos(theta) * ring, y, z: Math.sin(theta) * ring };
}

export function sphericalDistance(
  left: Sphere3DPoint,
  right: Sphere3DPoint,
): number {
  const dot = Math.min(
    1,
    Math.max(-1, left.x * right.x + left.y * right.y + left.z * right.z),
  );
  return Math.acos(dot);
}

/**
 * Deterministic, balanced three-dimensional distribution of the eligible
 * knowledge entities across the surface of the unit sphere.
 *
 * Connected components keep contiguous slices of the Fibonacci sequence so
 * related entities stay near each other (clustering where practical) while the
 * whole surface remains evenly populated. Nodes are never fabricated: only the
 * provided nodes and canonical edges are considered. The layout is pure and
 * stable, so manual overrides are layered independently by the caller.
 */
export function computeSphere3DLayout(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
): Sphere3DLayout {
  const eligible = new Map<string, GraphNode>();
  for (const node of nodes) eligible.set(node.id, node);

  const adjacency = new Map<string, Set<string>>();
  for (const id of eligible.keys()) adjacency.set(id, new Set());
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    if (!eligible.has(edge.source) || !eligible.has(edge.target)) continue;
    adjacency.get(edge.source)?.add(edge.target);
    adjacency.get(edge.target)?.add(edge.source);
  }

  const sortedIds = [...eligible.keys()].sort((a, b) => a.localeCompare(b));
  const seen = new Set<string>();
  const components: string[][] = [];

  for (const start of sortedIds) {
    if (seen.has(start)) continue;
    const stack = [start];
    const component: string[] = [];
    seen.add(start);
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) break;
      component.push(current);
      const neighbours = [...(adjacency.get(current) ?? [])].sort((a, b) =>
        a.localeCompare(b),
      );
      for (const neighbour of neighbours) {
        if (seen.has(neighbour)) continue;
        seen.add(neighbour);
        stack.push(neighbour);
      }
    }
    component.sort((a, b) => {
      const degreeDiff =
        (adjacency.get(b)?.size ?? 0) - (adjacency.get(a)?.size ?? 0);
      if (degreeDiff !== 0) return degreeDiff;
      const titleDiff = (eligible.get(a)?.title ?? "").localeCompare(
        eligible.get(b)?.title ?? "",
      );
      if (titleDiff !== 0) return titleDiff;
      return a.localeCompare(b);
    });
    components.push(component);
  }

  components.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    return (a[0] ?? "").localeCompare(b[0] ?? "");
  });

  const order: string[] = [];
  for (const component of components) order.push(...component);
  const total = order.length;
  const positions: Record<string, Sphere3DPoint> = {};

  if (components.length <= 1) {
    // A single connected universe: pure Fibonacci sphere for balanced coverage.
    for (let index = 0; index < total; index += 1) {
      positions[order[index]] = fibonacciSpherePoint(index, total);
    }
    return { positions, order };
  }

  // Multiple components: each receives an area-proportional spherical cap
  // centred on a deterministic Fibonacci anchor. Nodes spiral inside their cap
  // with the golden angle, so related entities cluster while the entire globe
  // stays evenly populated.
  const componentCount = components.length;
  components.forEach((component, componentIndex) => {
    const anchor = fibonacciSpherePoint(componentIndex, componentCount);
    const size = component.length;
    const areaFraction = size / total;
    const areaCap = Math.acos(Math.max(-1, Math.min(1, 1 - 2 * areaFraction)));
    // Compress caps slightly below their area-equivalent radius: components
    // read as genuine constellations while anchors keep the globe balanced.
    const capRadius = Math.min(Math.PI, areaCap * 0.78);
    // Orthonormal tangent basis (u, v) around the anchor.
    const basis = Math.abs(anchor.y) > 0.92
      ? { x: 1, y: 0, z: 0 }
      : { x: 0, y: 1, z: 0 };
    let ux = basis.y * anchor.z - basis.z * anchor.y;
    let uy = basis.z * anchor.x - basis.x * anchor.z;
    let uz = basis.x * anchor.y - basis.y * anchor.x;
    const uLength = Math.hypot(ux, uy, uz) || 1;
    ux /= uLength;
    uy /= uLength;
    uz /= uLength;
    const vx = anchor.y * uz - anchor.z * uy;
    const vy = anchor.z * ux - anchor.x * uz;
    const vz = anchor.x * uy - anchor.y * ux;
    const phase = componentIndex * GOLDEN_ANGLE;

    component.forEach((id, localIndex) => {
      const radial =
        size === 1
          ? 0
          : capRadius * Math.sqrt((localIndex + 0.5) / size);
      const theta = phase + GOLDEN_ANGLE * localIndex;
      const cosR = Math.cos(radial);
      const sinR = Math.sin(radial);
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const tx = ux * cosT + vx * sinT;
      const ty = uy * cosT + vy * sinT;
      const tz = uz * cosT + vz * sinT;
      positions[id] =
        normalizeSphere3DPoint({
          x: anchor.x * cosR + tx * sinR,
          y: anchor.y * cosR + ty * sinR,
          z: anchor.z * cosR + tz * sinR,
        }) ?? anchor;
    });
  });

  return { positions, order };
}

/** Applies manually positioned unit vectors over a deterministic layout. */
export function mergeSphere3DPositions(
  base: Sphere3DPositionMap,
  manual: Sphere3DPositionMap,
  eligibleIds: ReadonlySet<string>,
): Sphere3DPositionMap {
  let changed = false;
  const merged: Record<string, Sphere3DPoint> = { ...base };
  for (const [id, point] of Object.entries(manual)) {
    if (!eligibleIds.has(id) || !merged[id]) continue;
    const normalized = normalizeSphere3DPoint(point);
    if (!normalized) continue;
    const current = merged[id];
    if (
      Math.abs(current.x - normalized.x) > 1e-9 ||
      Math.abs(current.y - normalized.y) > 1e-9 ||
      Math.abs(current.z - normalized.z) > 1e-9
    ) {
      merged[id] = normalized;
      changed = true;
    }
  }
  return changed ? merged : base;
}
