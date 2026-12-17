import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import {
  KnowledgeSphere,
  SPHERE_COORDINATE_PRECISION,
  normalizeSphereCoordinate,
} from "@/features/entry/components/knowledge-sphere";

const SVG_NUMBER = /^-?\d+(\.\d{1,3})?$/;

describe("KnowledgeSphere deterministic geometry", () => {
  it("normalizes server/client floating-point drift to identical coordinates", () => {
    const serverValue = 170.5572809000084;
    const clientValue = 170.55728090000838;
    expect(serverValue).not.toBe(clientValue);

    expect(SPHERE_COORDINATE_PRECISION).toBe(3);
    expect(normalizeSphereCoordinate(serverValue)).toBe(170.557);
    expect(normalizeSphereCoordinate(clientValue)).toBe(170.557);
    expect(normalizeSphereCoordinate(300.00000000000006)).toBe(300);
    expect(normalizeSphereCoordinate(-0)).toBe(0);
    expect(Object.is(normalizeSphereCoordinate(-0), -0)).toBe(false);
  });

  it("renders deterministic SVG markup with fixed-precision numeric attributes", () => {
    const first = renderToStaticMarkup(<KnowledgeSphere decorative />);
    const second = renderToStaticMarkup(<KnowledgeSphere decorative />);
    expect(second).toBe(first);

    const values = [
      ...first.matchAll(/\s(?:x1|y1|x2|y2|cx|cy|rx|ry|r)="([^"]+)"/g),
    ].map((match) => match[1]);
    expect(values.length).toBeGreaterThan(80);
    for (const value of values) {
      expect(value).toMatch(SVG_NUMBER);
      expect(value).not.toBe("-0");
    }

    expect(first).toContain('transform="rotate(16 300 300)"');
    expect(first).toContain('transform="rotate(-58 300 300)"');
    expect(first).toContain('transform="rotate(-30 300 300)"');
    expect(first).toContain('data-paused="false"');
    expect(first.match(/<line /g)).toHaveLength(19);
    expect(first.match(/<circle /g)).toHaveLength(22);
    expect(first.match(/<ellipse /g)).toHaveLength(3);
  });
});
