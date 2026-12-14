import { describe, expect, it } from "vitest";

import { parseContract } from "@/domain/contracts";
import {
  parseRichBlocks,
  parseRichDoc,
  richDocFromPlainText,
  richDocSchema,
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

  it("rejects unknown AI blocks and unsafe LaTeX with typed errors", () => {
    expect(() =>
      parseRichBlocks({ schemaVersion: 1, blocks: [{ type: "html", value: "<script>" }] }),
    ).toThrow(expect.objectContaining({ code: "validation" }));
    expect(() =>
      parseRichBlocks({ schemaVersion: 1, blocks: [{ type: "math_block", latex: "\\input{secret}" }] }),
    ).toThrow(expect.objectContaining({ code: "validation" }));
    expect(() =>
      parseRichBlocks({ schemaVersion: 1, blocks: [{ type: "math_block", latex: "x".repeat(4_001) }] }),
    ).toThrow(expect.objectContaining({ code: "validation" }));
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

  it("rejects malformed personal documents at the schema boundary", () => {
    expect(() =>
      parseContract(
        richDocSchema,
        { schemaVersion: 1, doc: { type: "doc", content: [{ type: "text" }] } },
        "personal document",
      ),
    ).toThrow(expect.objectContaining({ code: "validation" }));

    expect(() =>
      parseRichDoc({
        schemaVersion: 1,
        doc: {
          type: "doc",
          content: [{ type: "inlineMath", attrs: { latex: "\\href{javascript:alert(1)}{x}" } }],
        },
      }),
    ).toThrow(expect.objectContaining({ code: "validation" }));
  });

  it("enforces document depth restrictions", () => {
    let content: Record<string, unknown>[] = [{ type: "text", text: "leaf" }];
    for (let index = 0; index < 70; index += 1) {
      content = [{ type: "blockquote", content }];
    }

    expect(() =>
      parseRichDoc({
        schemaVersion: 1,
        doc: { type: "doc", content },
      }),
    ).toThrow(expect.objectContaining({ code: "validation" }));
  });

  it("derives a personal title fallback from the document", () => {
    expect(richDocFromPlainText("A raw thought").doc.type).toBe("doc");
  });
});
