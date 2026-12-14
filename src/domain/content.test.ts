import { describe, expect, it } from "vitest";

import { LIMITS, parseContract } from "@/domain/contracts";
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

  it("accepts supported marks and safe links", () => {
    const doc = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Symposium",
                marks: [
                  { type: "bold" },
                  {
                    type: "link",
                    attrs: { href: "https://example.org/docs" },
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    expect(doc.doc.content?.[0]?.content?.[0]?.marks).toHaveLength(2);
  });

  it("rejects unsupported marks and unsafe URLs", () => {
    expect(() =>
      parseRichDoc({
        schemaVersion: 1,
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "x", marks: [{ type: "color" }] },
              ],
            },
          ],
        },
      }),
    ).toThrow(expect.objectContaining({ code: "validation" }));

    for (const href of [
      "javascript:alert(1)",
      "data:text/html;base64,PHNjcmlwdD4=",
      "vbscript:msgbox(1)",
    ]) {
      expect(() =>
        parseRichDoc({
          schemaVersion: 1,
          doc: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: "x",
                    marks: [{ type: "link", attrs: { href } }],
                  },
                ],
              },
            ],
          },
        }),
      ).toThrow(expect.objectContaining({ code: "validation" }));
    }
  });

  it("rejects malformed nesting and unsupported extension attributes", () => {
    expect(() =>
      parseRichDoc({
        schemaVersion: 1,
        doc: {
          type: "doc",
          content: [
            { type: "paragraph", content: [{ type: "paragraph" }] },
          ],
        },
      }),
    ).toThrow(expect.objectContaining({ code: "validation" }));

    expect(() =>
      parseRichDoc({
        schemaVersion: 1,
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              attrs: { onClick: "alert(1)" },
              content: [{ type: "text", text: "x" }],
            },
          ],
        },
      }),
    ).toThrow(expect.objectContaining({ code: "validation" }));
  });

  it("rejects oversized attributes and documents", () => {
    expect(() =>
      parseRichDoc({
        schemaVersion: 1,
        doc: {
          type: "doc",
          content: [
            {
              type: "image",
              attrs: {
                attachmentId: "10000000-0000-4000-8000-000000000001",
                alt: "x".repeat(501),
              },
            },
          ],
        },
      }),
    ).toThrow(expect.objectContaining({ code: "validation" }));

    const paragraphs = Array.from({ length: 2_100 }, () => ({
      type: "paragraph",
      content: [{ type: "text", text: "x" }],
    }));

    expect(() =>
      parseRichDoc({
        schemaVersion: 1,
        doc: { type: "doc", content: paragraphs },
      }),
    ).toThrow(expect.objectContaining({ code: "validation" }));
  });

  it("enforces the raw LaTeX boundary independently of serialized attr size", () => {
    const below = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "inlineMath",
                attrs: { latex: "x".repeat(LIMITS.latex - 1) },
              },
            ],
          },
        ],
      },
    });
    expect(
      below.doc.content?.[0]?.content?.[0]?.attrs?.latex,
    ).toHaveLength(LIMITS.latex - 1);

    const exactLatex = "x".repeat(LIMITS.latex);
    const exact = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [{ type: "blockMath", attrs: { latex: exactLatex } }],
      },
    });
    expect(exact.doc.content?.[0]?.attrs?.latex).toBe(exactLatex);
    // Proves the math allowance is separate: this serialized attr payload is
    // larger than the generic 4,000-character node-attribute limit.
    expect(
      JSON.stringify(exact.doc.content?.[0]?.attrs ?? {}).length,
    ).toBeGreaterThan(LIMITS.nodeAttributePayload);

    expect(() =>
      parseRichDoc({
        schemaVersion: 1,
        doc: {
          type: "doc",
          content: [
            {
              type: "blockMath",
              attrs: { latex: "x".repeat(LIMITS.latex + 1) },
            },
          ],
        },
      }),
    ).toThrow(expect.objectContaining({ code: "validation" }));

    const escapedFragment = "\\frac{x}{y}\n\\text{\"quoted\"}";
    const escapedLatex = escapedFragment
      .repeat(Math.ceil(LIMITS.latex / escapedFragment.length))
      .slice(0, LIMITS.latex);
    expect(escapedLatex).toHaveLength(LIMITS.latex);

    const escapedDoc = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [{ type: "blockMath", attrs: { latex: escapedLatex } }],
      },
    });
    expect(escapedDoc.doc.content?.[0]?.attrs?.latex).toBe(escapedLatex);
    expect(JSON.stringify(escapedDoc.doc.content?.[0]?.attrs)).toContain(
      "\\\\frac{x}{y}",
    );
  });

  it("derives a personal title fallback from the document", () => {
    expect(richDocFromPlainText("A raw thought").doc.type).toBe("doc");
  });
});
