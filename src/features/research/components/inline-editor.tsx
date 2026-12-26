"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";

import { isSafeDocumentLink, type TipTapNode } from "@/domain/content";

import { MathRenderer } from "@/components/content/math-renderer";
import {
  appendInlineMath,
  appendInlineText,
  getInlineLink,
  removeInlineAt,
  replaceInlineText,
  setInlineLink,
  toggleInlineMark,
  updateInlineMath,
} from "@/features/research/document-model";
import { cn } from "@/lib/utils";

const MARKS = [
  { type: "bold", label: "B", name: "Bold" },
  { type: "italic", label: "I", name: "Italic" },
  { type: "underline", label: "U", name: "Underline" },
  { type: "strike", label: "S", name: "Strikethrough" },
] as const;

function iconButtonClass() {
  return "pointer-lit relative inline-flex size-8 items-center justify-center rounded-full border border-transparent text-ui-sm text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40";
}

export function InlineEditor({
  inlines,
  onChange,
  disabled = false,
  label = "Text",
  compact = false,
}: {
  inlines: readonly TipTapNode[];
  onChange: (next: TipTapNode[]) => void;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
}) {
  const [linkEditor, setLinkEditor] = React.useState<{
    index: number;
    value: string;
    hadLink: boolean;
    error: string | null;
  } | null>(null);

  function openLinkEditor(index: number) {
    const existing = getInlineLink(inlines, index);
    setLinkEditor({
      index,
      value: existing ?? "",
      hadLink: existing !== null,
      error: null,
    });
  }

  function applyLink() {
    if (!linkEditor) return;
    const href = linkEditor.value.trim();
    if (!isSafeDocumentLink(href)) {
      setLinkEditor({
        ...linkEditor,
        error: "Enter a safe http, https or mailto link. Unsupported protocols are rejected.",
      });
      return;
    }
    onChange(setInlineLink(inlines, linkEditor.index, href));
    setLinkEditor(null);
  }

  function removeLink() {
    if (!linkEditor) return;
    onChange(setInlineLink(inlines, linkEditor.index, null));
    setLinkEditor(null);
  }

  return (
    <div className="flex flex-col gap-2" aria-label={label} role="group">
      {inlines.length === 0 ? (
        <p className="text-ui-sm text-subtle-foreground">
          No content yet. Add text or an inline equation.
        </p>
      ) : null}

      {inlines.map((node, index) => {
        if (node.type === "text") {
          const text = node.text ?? "";
          const rows = Math.min(10, Math.max(1, text.split("\n").length));
          const marks = node.marks ?? [];
          const existingLink = getInlineLink(inlines, index);
          const editingLink = linkEditor?.index === index;
          return (
            <div
              key={`${index}-${node.type}`}
              className="glass-inset rounded-xl p-2"
            >
              <div className="flex items-center gap-0.5 pb-1">
                {MARKS.map((mark) => {
                  const active = marks.some((item) => item.type === mark.type);
                  return (
                    <button data-pointer=""
                      key={mark.type}
                      type="button"
                      disabled={disabled}
                      aria-label={`${mark.name} text segment`}
                      aria-pressed={active}
                      title={mark.name}
                      onClick={() =>
                        onChange(toggleInlineMark(inlines, index, mark.type))
                      }
                      className={cn(
                        iconButtonClass(),
                        "size-7 text-caption font-semibold",
                        active && "border-hairline-strong bg-surface-active text-foreground",
                      )}
                    >
                      {mark.label}
                    </button>
                  );
                })}
                <button data-pointer=""
                  type="button"
                  disabled={disabled}
                  aria-label={
                    existingLink !== null
                      ? "Edit link on text segment"
                      : "Add link to text segment"
                  }
                  aria-pressed={existingLink !== null}
                  title={existingLink !== null ? "Edit link" : "Add link"}
                  onClick={() =>
                    editingLink ? setLinkEditor(null) : openLinkEditor(index)
                  }
                  className={cn(
                    iconButtonClass(),
                    "w-auto px-2 text-caption",
                    existingLink !== null &&
                      "border-hairline-strong bg-surface-active text-foreground",
                  )}
                >
                  Link
                </button>
                <button data-pointer=""
                  type="button"
                  disabled={disabled}
                  aria-label="Remove text segment"
                  title="Remove text segment"
                  onClick={() => onChange(removeInlineAt(inlines, index))}
                  className={cn(iconButtonClass(), "ml-auto size-7")}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <textarea
                value={text}
                disabled={disabled}
                rows={rows}
                placeholder="Write hereâ€¦"
                aria-label={`${label} text`}
                onChange={(event) =>
                  onChange(
                    replaceInlineText(inlines, index, event.target.value),
                  )
                }
                className={cn(
                  "w-full resize-y bg-transparent px-1 py-0.5 text-[16.5px] leading-[1.75] text-foreground outline-none placeholder:text-subtle-foreground focus-ring rounded-md",
                  compact && "text-ui-sm leading-relaxed",
                )}
              />
              {existingLink !== null && !editingLink ? (
                <p className="mt-1 truncate px-1 text-caption text-subtle-foreground">
                  Link: {existingLink}
                </p>
              ) : null}
              {editingLink && linkEditor ? (
                <div className="mt-2 rounded-lg border border-hairline bg-surface p-2.5">
                  <label
                    htmlFor={`${label}-link-${index}`}
                    className="label-mono block text-subtle-foreground"
                  >
                    Safe link URL
                  </label>
                  <input
                    id={`${label}-link-${index}`}
                    type="text"
                    value={linkEditor.value}
                    disabled={disabled}
                    aria-label="Link URL"
                    aria-invalid={Boolean(linkEditor.error)}
                    placeholder="https://example.org/reference"
                    spellCheck={false}
                    onChange={(event) =>
                      setLinkEditor({
                        ...linkEditor,
                        value: event.target.value,
                        error: null,
                      })
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        applyLink();
                      }
                    }}
                    className="mt-1.5 h-10 w-full rounded-lg border border-hairline bg-surface-recessed px-2.5 text-ui-sm text-foreground outline-none placeholder:text-subtle-foreground focus-ring focus-visible:border-hairline-strong"
                  />
                  {linkEditor.error ? (
                    <p role="alert" className="mt-1.5 text-caption text-foreground">
                      {linkEditor.error}
                    </p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button data-pointer=""
                      type="button"
                      disabled={disabled}
                      onClick={applyLink}
                      className="inline-flex h-8 items-center rounded-full border border-hairline-strong bg-surface-active px-3 text-caption text-foreground transition-colors hover:bg-surface-hover focus-ring disabled:pointer-events-none disabled:opacity-50"
                    >
                      Apply link
                    </button>
                    {linkEditor.hadLink ? (
                      <button data-pointer=""
                        type="button"
                        disabled={disabled}
                        onClick={removeLink}
                        className="inline-flex h-8 items-center rounded-full border border-hairline px-3 text-caption text-muted-foreground transition-colors hover:border-hairline-strong hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50"
                      >
                        Remove link
                      </button>
                    ) : null}
                    <button data-pointer=""
                      type="button"
                      disabled={disabled}
                      onClick={() => setLinkEditor(null)}
                      className="inline-flex h-8 items-center rounded-full px-3 text-caption text-muted-foreground transition-colors hover:text-foreground focus-ring"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        }

        if (node.type === "inlineMath") {
          const latex =
            typeof node.attrs?.latex === "string" ? node.attrs.latex : "";
          return (
            <div
              key={`${index}-${node.type}`}
              className="glass-inset rounded-xl px-3 py-2.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="label-mono text-subtle-foreground">
                  Inline math
                </span>
                <input
                  type="text"
                  value={latex}
                  disabled={disabled}
                  aria-label="Inline LaTeX"
                  placeholder="E = mc^2"
                  spellCheck={false}
                  onChange={(event) =>
                    onChange(updateInlineMath(inlines, index, event.target.value))
                  }
                  className="numeric min-w-0 flex-1 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-ui-sm text-foreground outline-none placeholder:text-subtle-foreground focus-ring focus-visible:border-hairline-strong"
                />
                <button data-pointer=""
                  type="button"
                  disabled={disabled}
                  aria-label="Remove inline math"
                  title="Remove inline math"
                  onClick={() => onChange(removeInlineAt(inlines, index))}
                  className={cn(iconButtonClass(), "size-7")}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-2 min-h-7 text-ui-sm">
                {latex.trim() ? (
                  <MathRenderer latex={latex} copyable={false} />
                ) : (
                  <span className="text-caption text-subtle-foreground">
                    Preview appears as you type valid LaTeX.
                  </span>
                )}
              </div>
            </div>
          );
        }

        if (node.type === "entityReference") {
          const labelText =
            typeof node.attrs?.label === "string" && node.attrs.label
              ? node.attrs.label
              : "Referenced entity";
          return (
            <div
              key={`${index}-${node.type}`}
              className="glass-inset flex items-center justify-between gap-2 rounded-xl px-3 py-2"
            >
              <span className="text-ui-sm text-foreground">{labelText}</span>
              <button data-pointer=""
                type="button"
                disabled={disabled}
                aria-label="Remove entity reference"
                onClick={() => onChange(removeInlineAt(inlines, index))}
                className={cn(iconButtonClass(), "size-7")}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        }

        if (node.type === "hardBreak") {
          return (
            <div
              key={`${index}-${node.type}`}
              className="glass-inset flex items-center justify-between gap-2 rounded-xl px-3 py-1.5"
            >
              <span className="label-mono text-subtle-foreground">Line break</span>
              <button data-pointer=""
                type="button"
                disabled={disabled}
                aria-label="Remove line break"
                onClick={() => onChange(removeInlineAt(inlines, index))}
                className={cn(iconButtonClass(), "size-7")}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        }

        return null;
      })}

      <div className="flex flex-wrap gap-1.5">
        <button data-pointer=""
          type="button"
          disabled={disabled}
          onClick={() => onChange(appendInlineText(inlines))}
          className="glass-inline-action inline-flex h-8 items-center gap-1 rounded-full border border-hairline px-2.5 text-caption text-muted-foreground transition-colors hover:border-hairline-strong hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Text
        </button>
        <button data-pointer=""
          type="button"
          disabled={disabled}
          onClick={() => onChange(appendInlineMath(inlines))}
          className="glass-inline-action inline-flex h-8 items-center gap-1 rounded-full border border-hairline px-2.5 text-caption text-muted-foreground transition-colors hover:border-hairline-strong hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Inline math
        </button>
      </div>
    </div>
  );
}
