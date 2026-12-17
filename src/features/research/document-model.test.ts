import { describe, expect, it } from "vitest";

import type { TipTapNode } from "@/domain/content";

import {
  appendInlineMath,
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
