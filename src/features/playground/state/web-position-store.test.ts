import { describe, expect, it } from "vitest";

import {
  parseWebPositions,
  webPositionKey,
} from "@/features/playground/state/web-position-store";

describe("Web sphere position persistence", () => {
  it("scopes storage keys to workspace + account separately from Canvas", () => {
    expect(webPositionKey("workspace-a:user-a")).toBe(
      "symposium.web.positions.v1:workspace-a:user-a",
    );
    expect(webPositionKey("workspace-a:user-b")).not.toBe(
      webPositionKey("workspace-a:user-a"),
    );
    expect(webPositionKey("workspace-a:user-a")).not.toContain("layout");
  });

  it("parses valid stored positions defensively", () => {
    const parsed = parseWebPositions(
      JSON.stringify({
        "node-1": { x: 12.5, y: -40 },
        "node-2": { x: "nope", y: 4 },
        "node-3": { x: 1e12, y: 0 },
        "node-4": { x: Number.NaN, y: 3 },
        "": { x: 1, y: 1 },
        "node-5": null,
      }),
    );
    expect(parsed).toEqual({ "node-1": { x: 12.5, y: -40 } });
  });

  it("returns an empty map for corrupt or missing payloads", () => {
    expect(parseWebPositions(null)).toEqual({});
    expect(parseWebPositions("")).toEqual({});
    expect(parseWebPositions("not json")).toEqual({});
    expect(parseWebPositions("[1,2,3]")).toEqual({});
    expect(parseWebPositions('"text"')).toEqual({});
  });
});
