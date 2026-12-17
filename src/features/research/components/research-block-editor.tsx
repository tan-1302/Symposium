"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import type { TipTapNode } from "@/domain/content";

import { MathRenderer } from "@/components/content/math-renderer";
import { Button } from "@/components/ui/button";
import {
  addTableColumn,
  addTableRow,
  createCodeBlock,
  createHeadingNode,
  createHorizontalRule,
  createListBlock,
  createMathBlock,
  createParagraphNode,
  createQuoteNode,
  createTableBlock,
  getInlinesForBlock,
  insertBlockAt,
  listItemInlines,
  moveBlock,
  removeBlockAt,
  removeLastTableColumn,
  removeLastTableRow,
  replaceBlockAt,
  setInlinesForBlock,
  setListItemInlines,
  setTableCellInlines,
  tableCellInlines,
} from "@/features/research/document-model";
import { InlineEditor } from "@/features/research/components/inline-editor";
import { cn } from "@/lib/utils";

function blockLabel(block: TipTapNode): string {
  switch (block.type) {
    case "paragraph":
      return "Paragraph";
    case "heading": {
      const level = typeof block.attrs?.level === "number" ? block.attrs.level : 2;
      return `Heading ${level}`;
    }
    case "blockquote":
      return "Quotation";
    case "bulletList":
      return "Bullet list";
    case "orderedList":
      return "Numbered list";
    case "codeBlock":
      return "Code block";
    case "blockMath":
      return "Mathematics";
    case "table":
      return "Table";
    case "horizontalRule":
      return "Divider";
    case "image":
      return "Image attachment";
    case "entityReference":
      return "Entity reference";
    default:
      return "Block";
  }
}

function codeText(block: TipTapNode): string {
  return (block.content ?? []).map((child) => child.text ?? "").join("");
}

function setCodeText(block: TipTapNode, code: string): TipTapNode {
  return {
    ...block,
    attrs: {
      language:
        typeof block.attrs?.language === "string" ? block.attrs.language : null,
    },
    content: code ? [{ type: "text", text: code }] : [],
  };
}

function moveButtonClass() {
  return "inline-flex size-8 items-center justify-center rounded-full text-subtle-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-35";
}

function AddBlockButton({
  label,
  ariaLabel,
  onClick,
  disabled,
}: {
  label: string;
  ariaLabel: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-8 items-center rounded-full border border-hairline px-3 text-caption text-muted-foreground transition-colors hover:border-hairline-strong hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50"
    >
      {label}
    </button>
  );
}

export function ResearchBlockEditor({
  blocks,
  onChange,
  disabled = false,
}: {
  blocks: readonly TipTapNode[];
  onChange: (next: TipTapNode[]) => void;
  disabled?: boolean;
}) {
  function updateBlock(index: number, next: TipTapNode) {
    onChange(replaceBlockAt(blocks, index, next));
  }

  function append(block: TipTapNode) {
    onChange(insertBlockAt(blocks, blocks.length, block));
  }

  return (
    <div className="flex flex-col gap-3">
      {blocks.map((block, index) => {
        const inlines = getInlinesForBlock(block);
        return (
          <section
            key={`${index}-${block.type}`}
            aria-label={`${blockLabel(block)} block ${index + 1}`}
            className="surface-card rounded-2xl px-3.5 py-3"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="label-mono text-subtle-foreground">
                {blockLabel(block)}
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={disabled || index === 0}
                  aria-label={`Move block ${index + 1} up`}
                  title="Move block up"
                  onClick={() => onChange(moveBlock(blocks, index, -1))}
                  className={moveButtonClass()}
                >
                  <ArrowUp className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={disabled || index === blocks.length - 1}
                  aria-label={`Move block ${index + 1} down`}
                  title="Move block down"
                  onClick={() => onChange(moveBlock(blocks, index, 1))}
                  className={moveButtonClass()}
                >
                  <ArrowDown className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Delete block ${index + 1}`}
                  title="Delete block"
                  onClick={() => onChange(removeBlockAt(blocks, index))}
                  className={moveButtonClass()}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {block.type === "paragraph" ? (
              <InlineEditor
                label={`Paragraph ${index + 1}`}
                inlines={inlines ?? []}
                disabled={disabled}
                onChange={(next) => updateBlock(index, setInlinesForBlock(block, next))}
              />
            ) : null}

            {block.type === "heading" ? (
              <div className="flex flex-col gap-2">
                <label className="flex items-center gap-2 text-caption text-subtle-foreground">
                  Level
                  <select
                    value={
                      typeof block.attrs?.level === "number"
                        ? block.attrs.level
                        : 2
                    }
                    disabled={disabled}
                    aria-label="Heading level"
                    onChange={(event) =>
                      updateBlock(index, {
                        ...block,
                        attrs: { level: Number(event.target.value) },
                      })
                    }
                    className="glass-inset h-8 rounded-full px-2.5 text-ui-sm text-foreground outline-none focus-ring"
                  >
                    <option value={2}>Heading 2</option>
                    <option value={3}>Heading 3</option>
                    <option value={4}>Heading 4</option>
                  </select>
                </label>
                <InlineEditor
                  label={`Heading ${index + 1}`}
                  inlines={inlines ?? []}
                  disabled={disabled}
                  onChange={(next) =>
                    updateBlock(index, setInlinesForBlock(block, next))
                  }
                />
              </div>
            ) : null}

            {block.type === "blockquote" ? (
              <InlineEditor
                label={`Quotation ${index + 1}`}
                inlines={inlines ?? []}
                disabled={disabled}
                onChange={(next) => updateBlock(index, setInlinesForBlock(block, next))}
              />
            ) : null}

            {block.type === "bulletList" || block.type === "orderedList" ? (
              <div className="flex flex-col gap-2">
                {(block.content ?? []).map((item, itemIndex) => (
                  <div
                    key={itemIndex}
                    className="flex items-start gap-2"
                  >
                    <span className="pt-2 text-ui-sm text-subtle-foreground">
                      {block.type === "orderedList"
                        ? `${(Number(block.attrs?.start) || 1) + itemIndex}.`
                        : "•"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <InlineEditor
                        compact
                        label={`List item ${itemIndex + 1}`}
                        inlines={listItemInlines(item)}
                        disabled={disabled}
                        onChange={(next) =>
                          updateBlock(index, {
                            ...block,
                            content: (block.content ?? []).map((child, childIndex) =>
                              childIndex === itemIndex
                                ? setListItemInlines(child, next)
                                : child,
                            ),
                          })
                        }
                      />
                    </div>
                    <button
                      type="button"
                      disabled={disabled || (block.content?.length ?? 0) <= 1}
                      aria-label={`Remove list item ${itemIndex + 1}`}
                      onClick={() =>
                        updateBlock(index, {
                          ...block,
                          content: (block.content ?? []).filter(
                            (_, childIndex) => childIndex !== itemIndex,
                          ),
                        })
                      }
                      className={cn(moveButtonClass(), "size-7")}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() =>
                      updateBlock(index, {
                        ...block,
                        content: [
                          ...(block.content ?? []),
                          {
                            type: "listItem",
                            content: [createParagraphNode()],
                          },
                        ],
                      })
                    }
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    Add item
                  </Button>
                </div>
              </div>
            ) : null}

            {block.type === "codeBlock" ? (
              <div className="flex flex-col gap-2">
                <input
                  type="text"
                  value={
                    typeof block.attrs?.language === "string"
                      ? block.attrs.language
                      : ""
                  }
                  disabled={disabled}
                  aria-label="Code language"
                  placeholder="Language (optional)"
                  onChange={(event) =>
                    updateBlock(index, {
                      ...block,
                      attrs: { language: event.target.value || null },
                    })
                  }
                  className="glass-inset h-9 w-48 rounded-full px-3 text-ui-sm text-foreground outline-none placeholder:text-subtle-foreground focus-ring"
                />
                <textarea
                  value={codeText(block)}
                  disabled={disabled}
                  rows={5}
                  aria-label={`Code content ${index + 1}`}
                  spellCheck={false}
                  onChange={(event) =>
                    updateBlock(index, setCodeText(block, event.target.value))
                  }
                  className="glass-inset scrollbar-subtle w-full resize-y rounded-xl px-3 py-2 font-mono text-ui-sm leading-relaxed text-foreground outline-none focus-ring"
                />
              </div>
            ) : null}

            {block.type === "blockMath" ? (
              <div className="flex flex-col gap-2">
                <textarea
                  value={
                    typeof block.attrs?.latex === "string"
                      ? block.attrs.latex
                      : ""
                  }
                  disabled={disabled}
                  rows={2}
                  aria-label={`LaTeX expression ${index + 1}`}
                  spellCheck={false}
                  placeholder="\\frac{d}{dx} x^2 = 2x"
                  onChange={(event) =>
                    updateBlock(index, {
                      ...block,
                      attrs: { latex: event.target.value },
                    })
                  }
                  className="glass-inset numeric w-full resize-y rounded-xl px-3 py-2 font-mono text-ui-sm leading-relaxed text-foreground outline-none placeholder:text-subtle-foreground focus-ring"
                />
                <div className="glass-inset rounded-xl px-3 py-2">
                  {typeof block.attrs?.latex === "string" &&
                  block.attrs.latex.trim() ? (
                    <MathRenderer latex={block.attrs.latex} display="block" />
                  ) : (
                    <p className="text-caption text-subtle-foreground">
                      Preview appears as you type valid LaTeX. Exact source is
                      stored and copied unchanged.
                    </p>
                  )}
                </div>
              </div>
            ) : null}

            {block.type === "table" ? (
              <div className="flex flex-col gap-2">
                <div className="scrollbar-subtle overflow-x-auto rounded-xl border border-hairline">
                  <table className="w-full border-collapse">
                    <tbody>
                      {(block.content ?? []).map((row, rowIndex) => (
                        <tr
                          key={rowIndex}
                          className="border-b border-hairline last:border-b-0"
                        >
                          {(row.content ?? []).map((cell, cellIndex) => (
                            <td
                              key={cellIndex}
                              className={cn(
                                "min-w-44 border-r border-hairline p-1.5 align-top last:border-r-0",
                                cell.type === "tableHeader" && "bg-surface-recessed",
                              )}
                            >
                              <InlineEditor
                                compact
                                label={`Table cell ${rowIndex + 1},${cellIndex + 1}`}
                                inlines={tableCellInlines(cell)}
                                disabled={disabled}
                                onChange={(next) =>
                                  updateBlock(index, {
                                    ...block,
                                    content: (block.content ?? []).map(
                                      (rowChild, childRowIndex) =>
                                        childRowIndex === rowIndex
                                          ? {
                                              ...rowChild,
                                              content: (rowChild.content ?? []).map(
                                                (cellChild, childCellIndex) =>
                                                  childCellIndex === cellIndex
                                                    ? setTableCellInlines(cellChild, next)
                                                    : cellChild,
                                              ),
                                            }
                                          : rowChild,
                                    ),
                                  })
                                }
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => updateBlock(index, addTableRow(block))}
                  >
                    Add row
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => updateBlock(index, addTableColumn(block))}
                  >
                    Add column
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => updateBlock(index, removeLastTableRow(block))}
                  >
                    Remove row
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => updateBlock(index, removeLastTableColumn(block))}
                  >
                    Remove column
                  </Button>
                </div>
              </div>
            ) : null}

            {block.type === "horizontalRule" ? (
              <hr className="my-2 border-hairline" />
            ) : null}

            {block.type === "image" ? (
              <p className="text-ui-sm leading-relaxed text-muted-foreground">
                Image attachment preserved:{" "}
                <span className="text-foreground">
                  {typeof block.attrs?.alt === "string" && block.attrs.alt
                    ? block.attrs.alt
                    : "Untitled image"}
                </span>
                . Attachment upload and replacement arrive with the attachment
                port.
              </p>
            ) : null}

            {block.type === "entityReference" ? (
              <p className="text-ui-sm text-muted-foreground">
                Entity reference preserved:{" "}
                <span className="text-foreground">
                  {typeof block.attrs?.label === "string" && block.attrs.label
                    ? block.attrs.label
                    : "Referenced entity"}
                </span>
              </p>
            ) : null}
          </section>
        );
      })}

      <div>
        <p className="label-mono mb-2 text-subtle-foreground">Add a block</p>
        <div className="flex flex-wrap gap-1.5">
          <AddBlockButton
            label="Paragraph"
            ariaLabel="Add paragraph block"
            disabled={disabled}
            onClick={() => append(createParagraphNode())}
          />
          <AddBlockButton
            label="Heading"
            ariaLabel="Add heading block"
            disabled={disabled}
            onClick={() => append(createHeadingNode(2))}
          />
          <AddBlockButton
            label="Quote"
            ariaLabel="Add quote block"
            disabled={disabled}
            onClick={() => append(createQuoteNode())}
          />
          <AddBlockButton
            label="Bullet list"
            ariaLabel="Add bullet list block"
            disabled={disabled}
            onClick={() => append(createListBlock(false))}
          />
          <AddBlockButton
            label="Numbered list"
            ariaLabel="Add numbered list block"
            disabled={disabled}
            onClick={() => append(createListBlock(true))}
          />
          <AddBlockButton
            label="Code"
            ariaLabel="Add code block"
            disabled={disabled}
            onClick={() => append(createCodeBlock())}
          />
          <AddBlockButton
            label="Math"
            ariaLabel="Add math block"
            disabled={disabled}
            onClick={() => append(createMathBlock())}
          />
          <AddBlockButton
            label="Table"
            ariaLabel="Add table block"
            disabled={disabled}
            onClick={() => append(createTableBlock())}
          />
          <AddBlockButton
            label="Divider"
            ariaLabel="Add divider block"
            disabled={disabled}
            onClick={() => append(createHorizontalRule())}
          />
        </div>
      </div>
    </div>
  );
}
