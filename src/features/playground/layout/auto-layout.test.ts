import { describe, expect, it } from "vitest";

import { computeArrangedPositions } from "@/features/playground/layout/auto-layout";

describe("arrange layout helper", () => {
  it("returns an empty map for an empty graph", () => {
    expect(computeArrangedPositions([])).toEqual({});
  });

  it("produces deterministic, centred, non-overlapping grid positions", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
    const positions = computeArrangedPositions(ids);
    expect(Object.keys(positions)).toEqual(ids);
    expect(computeArrangedPositions(ids)).toEqual(positions);

    const xs = [...new Set(ids.map((id) => positions[id].x))].sort((a, b) => a - b);
    const ys = [...new Set(ids.map((id) => positions[id].y))].sort((a, b) => a - b);
    expect(xs).toHaveLength(4);
    expect(ys).toHaveLength(3);
    expect(xs[0]).toBe(-720);
    expect(xs[3]).toBe(720);
    expect(ys[0]).toBe(-320);
    expect(ys[2]).toBe(320);

    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const left = positions[ids[i]];
        const right = positions[ids[j]];
        const separated =
          Math.abs(left.x - right.x) >= 480 || Math.abs(left.y - right.y) >= 320;
        expect(separated).toBe(true);
      }
    }
  });

  it("honours custom spacing options", () => {
    const positions = computeArrangedPositions(["a", "b"], {
      columnWidth: 600,
      rowHeight: 400,
      ratio: 0.6,
    });
    expect(positions.a).toEqual({ x: -300, y: 0 });
    expect(positions.b).toEqual({ x: 300, y: 0 });
  });
});
