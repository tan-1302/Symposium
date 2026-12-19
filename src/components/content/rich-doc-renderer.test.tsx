import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { ContentRenderer } from "@/components/content/content-renderer";
import { RichDocRenderer } from "@/components/content/rich-doc-renderer";
import { richDocFromPlainText, parseRichDoc, type RichDoc } from "@/domain/content";
import type { SourceDTO } from "@/domain/research";

const SOURCE: SourceDTO = {
  id: "60000000-0000-4000-8000-000000000001",
  title: "Waves: a synthetic primer",
  url: "https://example.org/synthetic/waves",
  authors: ["Demo Fixture"],
  publisher: "Symposium Demo",
  publishedAt: "2026-12-15T09:00:00.000Z",
  retrievedAt: "2026-12-15T09:00:00.000Z",
  sourceType: "web",
  snippet: "A safe pre-reveal summary.",
  visibility: "pre_reveal",
  citationKey: "waves",
};

describe("structured content renderer", () => {
  it("renders every C04 block type without injecting HTML", () => {
    const html = renderToStaticMarkup(
      <ContentRenderer
        sources={[SOURCE]}
        content={{
          schemaVersion: 1,
          blocks: [
            { type: "heading", level: 2, text: "Historical context" },
            {
              type: "paragraph",
              inlines: [
                { type: "text", text: "Energy is related by ", bold: true },
                { type: "math_inline", latex: "E=mc^2" },
                { type: "citation", sourceId: SOURCE.id },
                {
                  type: "citation",
                  sourceId: "60000000-0000-4000-8000-000000000099",
                },
                {
                  type: "entity_reference",
                  entityRef: {
                    type: "observation",
                    id: "10000000-0000-4000-8000-000000000001",
                  },
                  label: "Light",
                },
              ],
            },
            {
              type: "list",
              ordered: true,
              items: [
                [{ type: "text", text: "First" }],
                [{ type: "text", text: "Second" }],
              ],
            },
            { type: "math_block", latex: "F(\\omega)=\\int f(t)e^{-i\\omega t}dt" },
            { type: "code", language: "ts", code: "const x = 1;" },
            {
              type: "quote",
              inlines: [{ type: "text", text: "Quoted claim" }],
              sourceIds: [SOURCE.id],
            },
            { type: "definition", term: "Photon", explanation: [{ type: "text", text: "A quantum of light." }] },
            {
              type: "table",
              headers: ["Quantity", "Symbol"],
              rows: [
                [
                  [{ type: "text", text: "Frequency" }],
                  [{ type: "math_inline", latex: "f" }],
                ],
              ],
            },
            {
              type: "callout",
              label: "Note",
              blocks: [
                { type: "paragraph", inlines: [{ type: "text", text: "Nested note" }] },
              ],
            },
            {
              type: "image",
              attachmentId: "90000000-0000-4000-8000-000000000001",
              alt: "Interference pattern",
              caption: [{ type: "text", text: "Figure caption" }],
            },
            {
              type: "entity_reference",
              entityRef: {
                type: "observation",
                id: "10000000-0000-4000-8000-000000000001",
              },
              label: "Light",
            },
          ],
        }}
      />,
    );

    expect(html).toContain("Historical context");
    expect(html).toContain("katex");
    expect(html).toContain("[waves]");
    expect(html).toContain("unresolved citation");
    expect(html).toContain('href="/observations/10000000-0000-4000-8000-000000000001"');
    expect(html).toContain("Interference pattern");
    expect(html).toContain("Figure caption");
    expect(html).toContain("Nested note");
    expect(html).toContain("const x = 1;");
    expect(html).toContain("A quantum of light.");
    expect(html).not.toContain("<script");
  });

  it("does not link unsafe source protocols or unresolved citations", () => {
    const unsafeSource: SourceDTO = {
      ...SOURCE,
      id: "60000000-0000-4000-8000-000000000002",
      url: "javascript:alert(1)",
      citationKey: "unsafe",
    };
    const html = renderToStaticMarkup(
      <ContentRenderer
        sources={[unsafeSource]}
        content={{
          schemaVersion: 1,
          blocks: [
            {
              type: "paragraph",
              inlines: [{ type: "citation", sourceId: unsafeSource.id }],
            },
          ],
        }}
      />,
    );
    expect(html).toContain("[unsafe]");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("href=");
  });
});

describe("personal rich document renderer", () => {
  it("preserves exact whitespace, formatting, marks and LaTeX", () => {
    const doc = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "  two  spaces\nsecond line  " },
            ],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Symposium",
                marks: [
                  { type: "bold" },
                  { type: "italic" },
                  { type: "link", attrs: { href: "https://example.org/docs" } },
                ],
              },
              { type: "inlineMath", attrs: { latex: "\\frac{d}{dx}x^2=2x" } },
            ],
          },
          {
            type: "blockMath",
            attrs: { latex: "F(\\omega)=\\int_{-\\infty}^{\\infty} f(t)e^{-i\\omega t}\\,dt" },
          },
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: [
                  {
                    type: "tableHeader",
                    content: [
                      {
                        type: "paragraph",
                        content: [{ type: "text", text: "Term" }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    });

    const html = renderToStaticMarkup(<RichDocRenderer doc={doc} />);
    expect(html).toContain("whitespace-pre-wrap");
    expect(html).toContain("  two  spaces\nsecond line  ");
    expect(html).toContain("Symposium");
    expect(html).toContain("<strong>");
    expect(html).toContain("<em>");
    expect(html).toContain('href="https://example.org/docs"');
    expect(html).toContain("katex");
    expect(html).toContain("F(\\omega)");
    expect(html).toContain("Term");
  });

  it("never renders an unsafe link mark as an anchor", () => {
    const unsafeDoc = {
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Do not execute",
                marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
              },
            ],
          },
        ],
      },
    } as unknown as RichDoc;
    const html = renderToStaticMarkup(<RichDocRenderer doc={unsafeDoc} />);
    expect(html).toContain("Do not execute");
    expect(html).not.toContain("javascript:");
  });

  it("renders plain self-observation documents", () => {
    const html = renderToStaticMarkup(
      <RichDocRenderer doc={richDocFromPlainText("A raw thought")} />,
    );
    expect(html).toContain("A raw thought");
  });
});
