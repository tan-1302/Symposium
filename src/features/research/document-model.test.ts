import { describe, expect, it } from "vitest";

import type { TipTapNode, RichDoc } from "@/domain/content";
import { parseRichDoc, isSafeDocumentLink } from "@/domain/content";

import {
  appendInlineMath,
  getInlineLink,
  replaceBlockAt,
  setInlineLink,
  stripEmptyTextInlines,
  blocksFromRichDoc,
  blocksToRichDoc,
  cloneBlocks,
  createHeadingNode,
  createListBlock,
  createMathBlock,
  createParagraphNode,
  createQuoteNode,
  createTableBlock,
  docContainsMath,
  draftSignature,
  getInlinesForBlock,
  replaceInlineText,
  setInlinesForBlock,
  toggleInlineMark,
  validateResearchDraft,
} from "@/features/research/document-model";

describe("research document model", () => {
  it("builds valid TipTap-compatible documents and strips empty editor text", () => {
    const blocks = [
      createHeadingNode(2, "A heading"),
      createParagraphNode("A paragraph"),
      createMathBlock("E = mc^2"),
    ];
    const doc = blocksToRichDoc(blocks);
    expect(doc.schemaVersion).toBe(1);
    expect(doc.doc.type).toBe("doc");
    expect(doc.doc.content).toHaveLength(3);
    expect(doc.doc.content?.[2]?.attrs?.latex).toBe("E = mc^2");

    const blank = blocksToRichDoc([createParagraphNode()]);
    expect(blank.doc.content?.[0]).toEqual({ type: "paragraph", content: [] });
  });

  it("round-trips personal LaTeX source exactly", () => {
    const latex = "F(\\omega)=\\int_{-\\infty}^{\\infty} f(t)e^{-i\\omega t}\\,dt";
    const doc = blocksToRichDoc([createMathBlock(latex)]);
    const restored = blocksFromRichDoc(doc);
    expect(restored[0]?.attrs?.latex).toBe(latex);
    const validation = validateResearchDraft("Transform", restored);
    expect(validation.ok).toBe(true);
    expect(validation.doc?.doc.content?.[0]?.attrs?.latex).toBe(latex);
  });

  it("validates title/content requirements and unsafe or blank math", () => {
    expect(validateResearchDraft("   ", [createParagraphNode(" ")]).ok).toBe(false);
    expect(validateResearchDraft("Title only", [createParagraphNode()]).ok).toBe(true);
    expect(validateResearchDraft("", [createParagraphNode("Body")]).ok).toBe(true);

    const blankMath = validateResearchDraft("Math", [createMathBlock("  ")]);
    expect(blankMath.ok).toBe(false);
    expect(blankMath.message).toContain("LaTeX");

    const unsafe = validateResearchDraft("Math", [createMathBlock("\\input{secret}")]);
    expect(unsafe.ok).toBe(false);
  });

  it("detects inline and block mathematics and edits inline nodes immutably", () => {
    const inline = appendInlineMath([{ type: "text", text: "Energy " }]);
    const paragraph = setInlinesForBlock(createParagraphNode(), inline);
    expect(getInlinesForBlock(paragraph)).toHaveLength(2);
    expect(docContainsMath(blocksToRichDoc([paragraph]))).toBe(true);

    const first: TipTapNode = { type: "text", text: "Draft" };
    const original: TipTapNode[] = [first];
    const marked = toggleInlineMark(original, 0, "bold");
    expect(original[0]?.marks).toBeUndefined();
    expect(marked[0]?.marks?.[0]?.type).toBe("bold");
    expect(toggleInlineMark(marked, 0, "bold")[0]?.marks).toEqual([]);
    expect(replaceInlineText(marked, 0, "Changed")[0]?.text).toBe("Changed");
    expect(replaceInlineText(marked, 0, "Changed")[0]?.marks?.[0]?.type).toBe(
      "bold",
    );
  });

  it("clones documents and keeps list, quote and table structures editable", () => {
    const blocks = [
      createQuoteNode("Quoted"),
      createListBlock(true, ["First", "Second"]),
      createTableBlock(2, 2),
    ];
    const cloned = cloneBlocks(blocks);
    expect(cloned).toEqual(blocks);
    expect(cloned).not.toBe(blocks);
    expect(cloned[0]?.type).toBe("blockquote");
    expect(cloned[1]?.type).toBe("orderedList");
    expect(cloned[2]?.type).toBe("table");
    expect(draftSignature("title", blocks)).toBe(draftSignature("title", cloned));
  });
});

describe("research document integrity regressions", () => {
  it("never lets a block-level inline edit rewrite every nested paragraph", () => {
    const quote: TipTapNode = {
      type: "blockquote",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Quote A" }] },
        { type: "paragraph", content: [{ type: "text", text: "Quote B" }] },
      ],
    };
    const untouched = setInlinesForBlock(quote, [
      { type: "text", text: "Should not apply" },
    ]);
    expect(untouched).toEqual(quote);
  });

  it("preserves distinct paragraphs in quotations, list items and table cells through save validation", () => {
    const doc: RichDoc = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "blockquote",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Quote one", marks: [{ type: "bold" }] }],
              },
              {
                type: "paragraph",
                content: [{ type: "text", text: "Quote two" }],
              },
            ],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "Item one" }] },
                  { type: "paragraph", content: [{ type: "text", text: "Item two" }] },
                ],
              },
            ],
          },
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: [
                  {
                    type: "tableCell",
                    content: [
                      { type: "paragraph", content: [{ type: "text", text: "Cell one" }] },
                      { type: "paragraph", content: [{ type: "text", text: "Cell two" }] },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    const stripped = stripEmptyTextInlines(doc.doc);
    expect(stripped).toEqual(doc.doc);
    const validation = validateResearchDraft("Integrity", blocksFromRichDoc(doc));
    expect(validation.ok).toBe(true);
    expect(JSON.stringify(validation.doc)).toContain("Quote two");
    expect(JSON.stringify(validation.doc)).toContain("Item two");
    expect(JSON.stringify(validation.doc)).toContain("Cell two");
  });

  it("preserves unsupported code-block marks instead of flattening them", () => {
    const doc: RichDoc = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "codeBlock",
            attrs: { language: "ts" },
            content: [{ type: "text", text: "const a = 1;" }],
          },
          {
            type: "codeBlock",
            attrs: { language: "ts" },
            content: [
              { type: "text", text: "const ", marks: [{ type: "bold" }] },
              { type: "text", text: "b = 2;" },
            ],
          },
        ],
      },
    });
    const stripped = stripEmptyTextInlines(doc.doc);
    expect(stripped).toEqual(doc.doc);
  });

  it("edits one paragraph node immutably without touching sibling paragraphs or marks", () => {
    const blocks: TipTapNode[] = [
      {
        type: "blockquote",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "First", marks: [{ type: "italic" }] }] },
          { type: "paragraph", content: [{ type: "text", text: "Second" }] },
        ],
      },
    ];
    const quote = blocks[0]!;
    const firstParagraph = quote.content![0]!;
    const updatedFirst = setInlinesForBlock(firstParagraph, [
      ...(firstParagraph.content ?? []),
      { type: "text", text: " edited" },
    ]);
    const nextBlocks = replaceBlockAt(blocks, 0, {
      ...quote,
      content: [updatedFirst, quote.content![1]!],
    });
    expect(JSON.stringify(nextBlocks)).toContain("First");
    expect(JSON.stringify(nextBlocks)).toContain(" edited");
    expect(JSON.stringify(nextBlocks)).toContain("Second");
    expect(nextBlocks[0]?.content?.[0]?.content?.[0]?.marks?.[0]?.type).toBe("italic");
    expect(JSON.stringify(blocks)).not.toContain(" edited");
  });

  it("adds, edits and removes safe link marks without dropping other marks", () => {
    const inlines: TipTapNode[] = [
      {
        type: "text",
        text: "Reference",
        marks: [{ type: "bold" }],
      },
    ];
    const linked = setInlineLink(inlines, 0, "https://example.org/source");
    expect(getInlineLink(linked, 0)).toBe("https://example.org/source");
    expect(linked[0]?.marks?.some((mark) => mark.type === "bold")).toBe(true);
    expect(linked[0]?.marks?.find((mark) => mark.type === "link")?.attrs?.target).toBe("_blank");

    const updated = setInlineLink(linked, 0, "mailto:research@example.org");
    expect(getInlineLink(updated, 0)).toBe("mailto:research@example.org");
    const removed = setInlineLink(updated, 0, null);
    expect(getInlineLink(removed, 0)).toBeNull();
    expect(removed[0]?.marks?.some((mark) => mark.type === "bold")).toBe(true);

    expect(isSafeDocumentLink("https://example.org")).toBe(true);
    expect(isSafeDocumentLink("mailto:research@example.org")).toBe(true);
    expect(isSafeDocumentLink("javascript:alert(1)")).toBe(false);
    expect(isSafeDocumentLink("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeDocumentLink("vbscript:msgbox(1)")).toBe(false);
  });
});
