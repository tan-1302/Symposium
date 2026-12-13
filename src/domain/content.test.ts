import { describe, expect, it } from "vitest";

import {
  parseRichBlocks,
  parseRichDoc,
  richDocFromPlainText,
} from "@/domain/content";

describe("content contracts", () => {
  it("accepts typed math blocks and preserves LaTeX source", () => {
    const latex = "F(\\omega)=\\int_{-\\infty}^{\\infty}f(t)e^{-i\\omega t}\\,dt";
    const blocks = parseRichBlocks({
      schemaVersion: 1,
      blocks: [
        { type: "paragraph", inlines: [{ type: "text", text: "Transform: " }] },
        { type: "math_block", latex },
      ],
    });
    expect(blocks.blocks[1]).toEqual({ type: "math_block", latex });
  });

  it("rejects unknown blocks and unsafe LaTeX", () => {
    expect(() =>
      parseRichBlocks({ schemaVersion: 1, blocks: [{ type: "html", value: "<script>" }] }),
    ).toThrow();
    expect(() =>
      parseRichBlocks({ schemaVersion: 1, blocks: [{ type: "math_block", latex: "\\input{secret}" }] }),
    ).toThrow();
  });

  it("round-trips TipTap math attributes exactly", () => {
    const latex = "\\frac{d}{dx}x^2=2x";
    const doc = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [{ type: "blockMath", attrs: { latex } }],
      },
    });
    expect(doc.doc.content?.[0]?.attrs?.latex).toBe(latex);
  });

  it("derives a personal title fallback from the document", () => {
    expect(richDocFromPlainText("A raw thought").doc.type).toBe("doc");
  });
});
