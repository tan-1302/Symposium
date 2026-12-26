const WEB_POSITION_PREFIX = "symposium.web.positions.v1:";
const MAX_STORED_POSITIONS = 4000;
const COORDINATE_LIMIT = 100000;

export interface WebPositionPoint {
  readonly x: number;
  readonly y: number;
}

export type WebPositionMap = Readonly<Record<string, WebPositionPoint>>;

/**
 * Local, backward-compatible storage key for manually positioned Web spheres.
 * Scoped to workspace + account so one account never reads another account's
 * manual positions. Stored independently from Canvas/Sphere layout rows.
 */
export function webPositionKey(scopeKey: string): string {
  return `${WEB_POSITION_PREFIX}${scopeKey}`;
}

/** Defensive parser for persisted Web positions (pure, unit-testable). */
export function parseWebPositions(raw: string | null): WebPositionMap {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, WebPositionPoint> = {};
    let count = 0;
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (count >= MAX_STORED_POSITIONS) break;
      if (!id || !value || typeof value !== "object") continue;
      const record = value as Record<string, unknown>;
      const { x, y } = record;
      if (typeof x !== "number" || typeof y !== "number") continue;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (Math.abs(x) > COORDINATE_LIMIT || Math.abs(y) > COORDINATE_LIMIT) {
        continue;
      }
      result[id] = { x, y };
      count += 1;
    }
    return result;
  } catch {
    return {};
  }
}

export function readWebPositions(scopeKey: string | null): WebPositionMap {
  if (!scopeKey || typeof window === "undefined") return {};
  try {
    return parseWebPositions(window.localStorage.getItem(webPositionKey(scopeKey)));
  } catch {
    return {};
  }
}

export function writeWebPositions(
  scopeKey: string | null,
  positions: WebPositionMap,
): void {
  if (!scopeKey || typeof window === "undefined") return;
  try {
    if (Object.keys(positions).length === 0) {
      window.localStorage.removeItem(webPositionKey(scopeKey));
      return;
    }
    window.localStorage.setItem(
      webPositionKey(scopeKey),
      JSON.stringify(positions),
    );
  } catch {
    // Persisting manual sphere positions is a progressive enhancement.
  }
}

export function clearWebPositions(scopeKey: string | null): void {
  if (!scopeKey || typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(webPositionKey(scopeKey));
  } catch {
    // Storage may be unavailable (private mode / embedded webviews).
  }
}
