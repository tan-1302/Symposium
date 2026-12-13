import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { ContentRenderer } from "@/components/content/content-renderer";
import { MathRenderer, renderLatexToHtml } from "@/components/content/math-renderer";
import { copyLatex } from "@/lib/latex";

describe("math rendering", () => {
  it("renders a KaTeX expression", () => {
    const result = renderLatexToHtml("E=mc^2");
    expect(result.error).toBeNull();
    expect(result.html).toContain("katex");
  });

  it("renders a block within the content renderer", () => {
    const html = renderToStaticMarkup(
      <ContentRenderer
        content={{
          schemaVersion: 1,
          blocks: [
            { type: "math_block", latex: "\\int_0^1 x^2\\,dx" },
          ],
        }}
      />,
    );
    expect(html).toContain("katex");
  });

  it("falls back safely for invalid LaTeX", () => {
    expect(renderLatexToHtml("\\input{secret}").html).toBeNull();
    const html = renderToStaticMarkup(<MathRenderer latex="\\input{secret}" />);
    expect(html).toContain("Unsupported mathematical expression");
  });

  it("copies the original LaTeX", async () => {
    const writes: string[] = [];
    const ok = await copyLatex("E=mc^2", {
      writeText: async (value: string) => {
        writes.push(value);
      },
    });
    expect(ok).toBe(true);
    expect(writes).toEqual(["E=mc^2"]);
  });
});
