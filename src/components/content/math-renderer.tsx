"use client";

import katex from "katex";
import "katex/dist/katex.min.css";

import { isSafeLatex, parseLatex } from "@/domain/content";
import { cn } from "@/lib/utils";

export interface LatexRenderResult {
  readonly html: string | null;
  readonly error: string | null;
}

/** Trust-disabled KaTeX rendering; source LaTeX is never rewritten. */
export function renderLatexToHtml(
  latex: string,
  displayMode = false,
): LatexRenderResult {
  if (!isSafeLatex(latex)) {
    return { html: null, error: "Unsupported LaTeX expression." };
  }

  try {
    return {
      html: katex.renderToString(parseLatex(latex), {
        displayMode,
        throwOnError: false,
        trust: false,
        strict: "warn",
        maxExpand: 1000,
        output: "htmlAndMathml",
      }),
      error: null,
    };
  } catch {
    return { html: null, error: "This expression could not be rendered." };
  }
}

export function MathRenderer({
  latex,
  display = "inline",
  className,
}: {
  latex: string;
  display?: "inline" | "block";
  className?: string;
}) {
  const result = renderLatexToHtml(latex, display === "block");

  if (!result.html) {
    return (
      <span
        role="math"
        aria-label="Unsupported mathematical expression"
        title={result.error ?? undefined}
        className={cn("numeric rounded bg-surface px-1 text-[12px]", className)}
      >
        {latex}
      </span>
    );
  }

  return (
    <span
      role="math"
      aria-label={latex}
      className={cn(
        display === "block" && "block overflow-x-auto py-2 text-center",
        className,
      )}
      dangerouslySetInnerHTML={{ __html: result.html }}
    />
  );
}
