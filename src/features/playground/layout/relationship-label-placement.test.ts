import { describe, expect, it } from "vitest";

import {
  HORIZONTAL_LABEL_OFFSET_Y,
  relationshipLabelOffsetY,
} from "@/features/playground/layout/relationship-label-placement";

describe("relationship label placement", () => {
  it("lifts labels above horizontal (left/right) connections", () => {
    expect(relationshipLabelOffsetY("right", "left")).toBe(
      HORIZONTAL_LABEL_OFFSET_Y,
    );
    expect(relationshipLabelOffsetY("left", "right")).toBe(
      HORIZONTAL_LABEL_OFFSET_Y,
    );
    expect(HORIZONTAL_LABEL_OFFSET_Y).toBeLessThan(-100);
  });

  it("keeps vertical connections centred in the row gap", () => {
    expect(relationshipLabelOffsetY("bottom", "top")).toBe(0);
    expect(relationshipLabelOffsetY("top", "bottom")).toBe(0);
    expect(relationshipLabelOffsetY("right", "top")).toBe(0);
  });
});
