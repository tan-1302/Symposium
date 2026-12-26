import { describe, expect, it } from "vitest";

import {
  DEFAULT_PLAYGROUND_BACKGROUND,
  PLAYGROUND_BACKGROUND_STORAGE_KEY,
  isPlaygroundBackground,
  parseStoredBackground,
} from "@/features/playground/state/playground-background-store";

describe("Playground background preference", () => {
  it("defaults to the atmospheric Grid for missing or unknown values", () => {
    expect(DEFAULT_PLAYGROUND_BACKGROUND).toBe("grid");
    expect(parseStoredBackground(null)).toBe("grid");
    expect(parseStoredBackground("")).toBe("grid");
    expect(parseStoredBackground("solid")).toBe("grid");
    expect(parseStoredBackground("GRID")).toBe("grid");
  });

  it("accepts the two supported atmospheric backgrounds", () => {
    expect(parseStoredBackground("grid")).toBe("grid");
    expect(parseStoredBackground("dotted")).toBe("dotted");
    expect(isPlaygroundBackground("grid")).toBe(true);
    expect(isPlaygroundBackground("dotted")).toBe(true);
    expect(isPlaygroundBackground("stars")).toBe(false);
  });

  it("uses a versioned device-local preference key", () => {
    expect(PLAYGROUND_BACKGROUND_STORAGE_KEY).toBe(
      "symposium.playground.background.v1",
    );
  });
});
