import type { GraphViewport } from "@/domain/graph";

export interface LayoutPositionWrite {
  x: number;
  y: number;
  pinned?: boolean;
}

export interface LayoutWrite {
  positions: Map<string, LayoutPositionWrite>;
  viewport?: GraphViewport;
}

export type LayoutFailureKind = "conflict" | "retryable";

export interface LayoutWriteFailure {
  readonly write: LayoutWrite;
  /** Layout version the failed write was attempted against. */
  readonly baseVersion: number;
  readonly kind: LayoutFailureKind;
  readonly error: unknown;
}

export function emptyLayoutWrite(): LayoutWrite {
  return { positions: new Map() };
}

export function isEmptyLayoutWrite(write: LayoutWrite): boolean {
  return write.positions.size === 0 && !write.viewport;
}

/** Merges writes with the newer one taking precedence for equal keys. */
export function mergeLayoutWrites(
  base: LayoutWrite,
  next: LayoutWrite,
): LayoutWrite {
  const positions = new Map(base.positions);
  for (const [id, position] of next.positions) {
    positions.set(id, position);
  }
  return {
    positions,
    viewport: next.viewport ?? base.viewport,
  };
}

/**
 * Serial layout write queue for one workspace + actor + view scope.
 *
 * Failed retryable writes are retained for an explicit user retry. A retry is
 * only allowed while the layout is still at the version that failed, so a stale
 * retry can never overwrite a newer committed layout. Version conflicts are
 * discarded because the caller must reload first. Newer queued writes always
 * take precedence over the retained failed write.
 */
export class LayoutWriteQueue {
  private pending: LayoutWrite = emptyLayoutWrite();
  private failed: LayoutWriteFailure | null = null;

  constructor(readonly scope: string) {}

  enqueue(write: LayoutWrite): void {
    this.pending = mergeLayoutWrites(this.pending, write);
  }

  hasPending(): boolean {
    return !isEmptyLayoutWrite(this.pending);
  }

  takePending(): LayoutWrite | null {
    if (!this.hasPending()) return null;
    const write = this.pending;
    this.pending = emptyLayoutWrite();
    return write;
  }

  recordFailure(
    write: LayoutWrite,
    baseVersion: number,
    kind: LayoutFailureKind,
    error: unknown,
  ): void {
    if (kind === "conflict") {
      // A stale patch must never be replayed on top of newer data.
      this.failed = null;
      return;
    }

    this.failed = {
      write: this.failed
        ? mergeLayoutWrites(this.failed.write, write)
        : write,
      baseVersion,
      kind,
      error,
    };
  }

  failure(): LayoutWriteFailure | null {
    return this.failed;
  }

  canRetry(currentVersion: number): boolean {
    return Boolean(
      this.failed &&
        this.failed.kind === "retryable" &&
        this.failed.baseVersion === currentVersion,
    );
  }

  /**
   * Returns the failed write merged beneath any newer queued changes, or null
   * when the layout advanced past the failed version.
   */
  takeRetry(currentVersion: number): LayoutWrite | null {
    if (!this.failed) return null;
    if (!this.canRetry(currentVersion)) {
      this.failed = null;
      return null;
    }

    const retry = mergeLayoutWrites(this.failed.write, this.pending);
    this.failed = null;
    this.pending = emptyLayoutWrite();
    return retry;
  }

  discardFailure(): void {
    this.failed = null;
  }
}
