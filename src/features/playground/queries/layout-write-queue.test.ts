import { describe, expect, it } from "vitest";

import {
  LayoutWriteQueue,
  emptyLayoutWrite,
  mergeLayoutWrites,
  type LayoutWrite,
} from "@/features/playground/queries/layout-write-queue";

function positionWrite(
  id: string,
  x: number,
  y: number,
): LayoutWrite {
  return { positions: new Map([[id, { x, y }]]) };
}

describe("layout write queue recovery", () => {
  it("merges writes with newer values taking precedence", () => {
    const merged = mergeLayoutWrites(
      {
        positions: new Map([
          ["a", { x: 1, y: 1 }],
          ["b", { x: 2, y: 2 }],
        ]),
        viewport: { x: 0, y: 0, zoom: 1 },
      },
      {
        positions: new Map([["a", { x: 10, y: 10 }]]),
        viewport: { x: 5, y: 6, zoom: 1.5 },
      },
    );

    expect(merged.positions.get("a")).toEqual({ x: 10, y: 10 });
    expect(merged.positions.get("b")).toEqual({ x: 2, y: 2 });
    expect(merged.viewport).toEqual({ x: 5, y: 6, zoom: 1.5 });
  });

  it("retains a retryable failure for an explicit retry on the same version", () => {
    const queue = new LayoutWriteQueue("ws:user:canvas");
    const write = positionWrite("a", 42, 43);

    queue.recordFailure(write, 7, "retryable", new Error("offline"));

    expect(queue.failure()?.kind).toBe("retryable");
    expect(queue.canRetry(7)).toBe(true);
    expect(queue.canRetry(8)).toBe(false);
    expect(queue.takeRetry(7)?.positions.get("a")).toEqual({ x: 42, y: 43 });
    expect(queue.failure()).toBeNull();
  });

  it("merges newer queued changes beneath an explicit retry without losing them", () => {
    const queue = new LayoutWriteQueue("ws:user:canvas");
    queue.recordFailure(positionWrite("a", 10, 10), 3, "retryable", new Error("x"));
    queue.enqueue(positionWrite("a", 99, 99));
    queue.enqueue(positionWrite("b", 5, 5));

    const retry = queue.takeRetry(3);
    expect(retry?.positions.get("a")).toEqual({ x: 99, y: 99 });
    expect(retry?.positions.get("b")).toEqual({ x: 5, y: 5 });
    expect(queue.hasPending()).toBe(false);
  });

  it("refuses a stale retry after the layout version advances", () => {
    const queue = new LayoutWriteQueue("ws:user:canvas");
    queue.recordFailure(positionWrite("a", 10, 10), 1, "retryable", new Error("x"));

    expect(queue.takeRetry(2)).toBeNull();
    expect(queue.failure()).toBeNull();
  });

  it("drops a version conflict instead of replaying a stale patch", () => {
    const queue = new LayoutWriteQueue("ws:user:canvas");
    queue.recordFailure(positionWrite("a", 10, 10), 4, "conflict", new Error("409"));

    expect(queue.failure()).toBeNull();
    expect(queue.canRetry(4)).toBe(false);
    expect(queue.takeRetry(4)).toBeNull();
  });

  it("keeps multiple retryable failures as one newest-wins write", () => {
    const queue = new LayoutWriteQueue("ws:user:canvas");
    queue.recordFailure(positionWrite("a", 1, 1), 2, "retryable", new Error("first"));
    queue.recordFailure(positionWrite("a", 9, 9), 3, "retryable", new Error("second"));

    expect(queue.failure()?.baseVersion).toBe(3);
    expect(queue.canRetry(2)).toBe(false);
    expect(queue.takeRetry(3)?.positions.get("a")).toEqual({ x: 9, y: 9 });
  });

  it("keeps queues isolated by scope and empty writes inert", () => {
    const canvas = new LayoutWriteQueue("ws:user:canvas");
    const sphere = new LayoutWriteQueue("ws:user:sphere");
    canvas.enqueue(positionWrite("a", 1, 1));

    expect(canvas.hasPending()).toBe(true);
    expect(sphere.hasPending()).toBe(false);
    expect(canvas.takePending()).not.toBeNull();
    expect(canvas.takePending()).toBeNull();
    expect(emptyLayoutWrite().positions.size).toBe(0);
  });
});
