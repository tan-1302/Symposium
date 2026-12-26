import { describe, expect, it } from "vitest";

import {
  parseSphere3DPositions,
  sphere3DPositionKey,
} from "@/features/playground/state/sphere3d-position-store";

describe("3D sphere position persistence", () => {
  it("scopes storage keys to workspace + account independently from Canvas/Web", () => {
    expect(sphere3DPositionKey("workspace-a:user-a")).toBe(
      "symposium.sphere3d.positions.v1:workspace-a:user-a",
    );
    expect(sphere3DPositionKey("workspace-a:user-a")).not.toContain("layout");
    expect(sphere3DPositionKey("workspace-a:user-a")).not.toContain(
      "web.positions",
    );
    expect(sphere3DPositionKey("workspace-a:user-b")).not.toBe(
      sphere3DPositionKey("workspace-a:user-a"),
    );
  });

  it("normalizes valid unit vectors and rejects corrupt payloads", () => {
    const parsed = parseSphere3DPositions(
      JSON.stringify({
        "node-1": { x: 0, y: 3, z: 4 },
        "node-2": { x: 0, y: 0, z: 0 },
        "node-3": { x: "a", y: 1, z: 0 },
        "node-4": { x: 500, y: 0, z: 0 },
        "node-5": { x: 1, y: 0 },
        "node-6": null,
        "": { x: 1, y: 0, z: 0 },
      }),
    );
    expect(parsed).toEqual({ "node-1": { x: 0, y: 0.6, z: 0.8 } });
    expect(parseSphere3DPositions(null)).toEqual({});
    expect(parseSphere3DPositions("not json")).toEqual({});
    expect(parseSphere3DPositions("[]")).toEqual({});
    expect(parseSphere3DPositions('"x"')).toEqual({});
  });
});
