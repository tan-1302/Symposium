"use client";

import * as React from "react";
import katex from "katex";
import { Check, Copy } from "lucide-react";
import "katex/dist/katex.min.css";

import { isSafeLatex, parseLatex } from "@/domain/content";
import { copyLatex } from "@/lib/latex";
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

function CopyLatexButton({
  latex,
  block,
}: {
  latex: string;
  block: boolean;
}) {
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<number | null>(null);

  React.useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    const ok = await copyLatex(latex);
    if (!ok) return;
    setCopied(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setCopied(false);
      timer.current = null;
    }, 1600);
  }

  return (
    <button
      type="button"
      data-glass=""
      data-testid="copy-latex"
      onClick={() => void copy()}
      aria-label={copied ? "LaTeX copied" : "Copy LaTeX"}
      title={copied ? "Copied" : "Copy original LaTeX"}
      className={cn(
        "glass glass-interactive inline-flex items-center justify-center rounded-full text-subtle-foreground hover:text-foreground",
        block ? "size-8" : "ml-1 size-6 align-middle opacity-60 hover:opacity-100",
      )}
    >
      {copied ? (
        <Check
          className={block ? "size-4" : "size-3"}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      ) : (
        <Copy
          className={block ? "size-4" : "size-3"}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      )}
    </button>
  );
}

export function MathRenderer({
  latex,
  display = "inline",
  className,
  copyable = true,
}: {
  latex: string;
  display?: "inline" | "block";
  className?: string;
  copyable?: boolean;
}) {
  const result = renderLatexToHtml(latex, display === "block");
  const block = display === "block";

  if (!result.html) {
    return (
      <span
        role="math"
        aria-label="Unsupported mathematical expression"
        title={result.error ?? undefined}
        data-math-error="true"
        className={cn(
          "numeric rounded bg-surface px-1 text-ui-sm text-muted-foreground",
          block && "my-3 block w-full overflow-x-auto px-3 py-2 text-left",
          className,
        )}
      >
        {latex}
        {copyable ? <CopyLatexButton latex={latex} block={block} /> : null}
      </span>
    );
  }

  if (block) {
    return (
      <div
        data-math-block="true"
        className={cn("group/math relative my-4", className)}
      >
        <div
          role="math"
          aria-label={latex}
          className="scrollbar-subtle overflow-x-auto px-1 py-3 text-center text-foreground"
          dangerouslySetInnerHTML={{ __html: result.html }}
        />
        {copyable ? (
          <span className="absolute top-0 right-0">
            <CopyLatexButton latex={latex} block />
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <span
      className={cn(
        "group/math-inline inline-flex max-w-full items-baseline align-baseline",
        className,
      )}
    >
      <span
        role="math"
        aria-label={latex}
        className="inline-block max-w-full overflow-x-auto align-baseline text-foreground"
        dangerouslySetInnerHTML={{ __html: result.html }}
      />
      {copyable ? <CopyLatexButton latex={latex} block={false} /> : null}
    </span>
  );
}
