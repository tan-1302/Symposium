import { describe, expect, it } from "vitest";

import {
  exactPlainTextFromRichDoc,
  isPlainTextRichDoc,
  parseRichDoc,
  richDocFromPlainText,
} from "@/domain/content";

describe("plain-document preservation helpers", () => {
  it("round-trips multiline text and consecutive spaces exactly", () => {
    const text = "Line one\n\nLine   two\n  indented   tail ";
    const doc = richDocFromPlainText(text);
    expect(isPlainTextRichDoc(doc)).toBe(true);
    expect(exactPlainTextFromRichDoc(doc)).toBe(text);
  });

  it("treats empty plain documents as exactly editable", () => {
    const doc = richDocFromPlainText("");
    expect(isPlainTextRichDoc(doc)).toBe(true);
    expect(exactPlainTextFromRichDoc(doc)).toBe("");
  });

  it("rejects structured documents that plain text cannot reproduce", () => {
    const blockMath = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Before" }] },
          { type: "blockMath", attrs: { latex: "E = mc^2" } },
        ],
      },
    });
    expect(exactPlainTextFromRichDoc(blockMath)).toBeNull();
    expect(isPlainTextRichDoc(blockMath)).toBe(false);

    const inlineMath = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Energy " },
              { type: "inlineMath", attrs: { latex: "E=mc^2" } },
            ],
          },
        ],
      },
    });
    expect(isPlainTextRichDoc(inlineMath)).toBe(false);

    const twoParagraphs = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "One" }] },
          { type: "paragraph", content: [{ type: "text", text: "Two" }] },
        ],
      },
    });
    expect(isPlainTextRichDoc(twoParagraphs)).toBe(false);

    const marked = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Bold",
                marks: [{ type: "bold" }],
              },
            ],
          },
        ],
      },
    });
    expect(isPlainTextRichDoc(marked)).toBe(false);
  });
});
