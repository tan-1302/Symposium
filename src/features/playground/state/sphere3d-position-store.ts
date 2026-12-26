import {
  normalizeSphere3DPoint,
  type Sphere3DPoint,
  type Sphere3DPositionMap,
} from "@/domain/sphere-3d-layout";

const SPHERE3D_POSITION_PREFIX = "symposium.sphere3d.positions.v1:";
const MAX_STORED_POSITIONS = 4000;

/**
 * Local, backward-compatible storage key for manually positioned 3D spheres.
 * Scoped to workspace + account and stored independently from Canvas layout
 * rows and Web position overrides.
 */
export function sphere3DPositionKey(scopeKey: string): string {
  return `${SPHERE3D_POSITION_PREFIX}${scopeKey}`;
}

/** Defensive parser for persisted 3D sphere positions (unit vectors). */
export function parseSphere3DPositions(raw: string | null): Sphere3DPositionMap {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, Sphere3DPoint> = {};
    let count = 0;
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (count >= MAX_STORED_POSITIONS) break;
      if (!id || !value || typeof value !== "object") continue;
      const record = value as Record<string, unknown>;
      const { x, y, z } = record;
      if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") {
        continue;
      }
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        continue;
      }
      if (Math.abs(x) > 100 || Math.abs(y) > 100 || Math.abs(z) > 100) continue;
      const normalized = normalizeSphere3DPoint({ x, y, z });
      if (!normalized) continue;
      result[id] = normalized;
      count += 1;
    }
    return result;
  } catch {
    return {};
  }
}

export function readSphere3DPositions(scopeKey: string | null): Sphere3DPositionMap {
  if (!scopeKey || typeof window === "undefined") return {};
  try {
    return parseSphere3DPositions(
      window.localStorage.getItem(sphere3DPositionKey(scopeKey)),
    );
  } catch {
    return {};
  }
}

/**
 * Removes stored manual 3D positions for permanently deleted observations so
 * stale layout overrides never survive a refresh.
 */
export function pruneSphere3DPositions(
  scopeKey: string | null,
  removedIds: readonly string[],
): void {
  if (!scopeKey || removedIds.length === 0 || typeof window === "undefined") {
    return;
  }
  const current = readSphere3DPositions(scopeKey);
  const next: Record<string, Sphere3DPoint> = { ...current };
  let changed = false;
  for (const id of removedIds) {
    if (id in next) {
      delete next[id];
      changed = true;
    }
  }
  if (changed) writeSphere3DPositions(scopeKey, next);
}

export function writeSphere3DPositions(
  scopeKey: string | null,
  positions: Sphere3DPositionMap,
): void {
  if (!scopeKey || typeof window === "undefined") return;
  try {
    if (Object.keys(positions).length === 0) {
      window.localStorage.removeItem(sphere3DPositionKey(scopeKey));
      return;
    }
    window.localStorage.setItem(
      sphere3DPositionKey(scopeKey),
      JSON.stringify(positions),
    );
  } catch {
    // Persisting manual sphere positions is a progressive enhancement.
  }
}

export function clearSphere3DPositions(scopeKey: string | null): void {
  if (!scopeKey || typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(sphere3DPositionKey(scopeKey));
  } catch {
    // Storage may be unavailable (private mode / embedded webviews).
  }
}
