"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import type { EntityRef } from "@/domain/contracts";
import type { TipTapNode } from "@/domain/content";

export interface EditorImageAttachment {
  readonly id: string;
  readonly filename: string;
  readonly state: string;
  readonly mime: string;
}

export interface EditorEntityReferenceOption {
  readonly entityRef: EntityRef;
  readonly label: string;
}

import { MathRenderer } from "@/components/content/math-renderer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  moveBlock,
  removeLastTableColumn,
  removeLastTableRow,
  replaceBlockAt,
  setInlinesForBlock,
} from "@/features/research/document-model";
import { InlineEditor } from "@/features/research/components/inline-editor";
import { cn } from "@/lib/utils";

type NodeArray = readonly TipTapNode[];
type NodesChange = (next: NodeArray) => void;

function blockLabel(block: TipTapNode): string {
  switch (block.type) {
    case "paragraph":
      return "Paragraph";
    case "heading": {
      const level =
        typeof block.attrs?.level === "number" ? block.attrs.level : 2;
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
    case "listItem":
      return "List item";
    case "tableRow":
      return "Table row";
    case "tableHeader":
      return "Table header";
    case "tableCell":
      return "Table cell";
    default:
      return "Block";
  }
}

function nodeLabel(
  block: TipTapNode,
  index: number,
  prefix: string | undefined,
): string {
  const base = block.type === "heading" ? "Heading" : blockLabel(block);
  return prefix ? `${prefix} ${base.toLowerCase()} ${index + 1}` : `${base} ${index + 1}`;
}

function codeText(block: TipTapNode): string {
  return (block.content ?? []).map((child) => child.text ?? "").join("");
}

function codeBlockIsSafelyEditable(block: TipTapNode): boolean {
  const content = block.content ?? [];
  return content.every(
    (child) =>
      child.type === "text" && (!child.marks || child.marks.length === 0),
  );
}

function setCodeText(block: TipTapNode, code: string): TipTapNode {
  return {
    ...block,
    attrs: {
      ...(block.attrs ?? {}),
      language:
        typeof block.attrs?.language === "string" ? block.attrs.language : null,
    },
    content: code ? [{ type: "text", text: code }] : [],
  };
}

function moveButtonClass() {
  return "pointer-lit relative inline-flex size-8 items-center justify-center rounded-full border border-transparent text-subtle-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-35";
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
    <button data-pointer=""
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

function appendNode(nodes: NodeArray, node: TipTapNode): TipTapNode[] {
  return [...nodes, node];
}

function replaceNode(nodes: NodeArray, index: number, next: TipTapNode): TipTapNode[] {
  return replaceBlockAt(nodes, index, next);
}

function moveNode(nodes: NodeArray, index: number, direction: -1 | 1): TipTapNode[] {
  return moveBlock(nodes, index, direction);
}

function removeNode(
  nodes: NodeArray,
  index: number,
  ensureNonEmpty: boolean,
): TipTapNode[] {
  const next = nodes.filter((_, nodeIndex) => nodeIndex !== index);
  if (next.length > 0) return next;
  return ensureNonEmpty ? createDefaultParagraphs() : [];
}

function createDefaultParagraphs(): TipTapNode[] {
  return [createParagraphNode()];
}

function NodeMoveControls({
  label,
  canMoveUp,
  canMoveDown,
  disabled,
  onMoveUp,
  onMoveDown,
  onDelete,
}: {
  label: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  disabled: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-0.5">
      <button data-pointer=""
        type="button"
        disabled={disabled || !canMoveUp}
        aria-label={`Move ${label} up`}
        title="Move up"
        onClick={onMoveUp}
        className={moveButtonClass()}
      >
        <ArrowUp className="size-4" aria-hidden="true" />
      </button>
      <button data-pointer=""
        type="button"
        disabled={disabled || !canMoveDown}
        aria-label={`Move ${label} down`}
        title="Move down"
        onClick={onMoveDown}
        className={moveButtonClass()}
      >
        <ArrowDown className="size-4" aria-hidden="true" />
      </button>
      <button data-pointer=""
        type="button"
        disabled={disabled}
        aria-label={`Delete ${label}`}
        title="Delete"
        onClick={onDelete}
        className={moveButtonClass()}
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function NestedParagraphList({
  nodes,
  onChange,
  disabled,
  depth,
  labelPrefix,
  ensureNonEmpty,
}: {
  nodes: NodeArray;
  onChange: NodesChange;
  disabled: boolean;
  depth: number;
  labelPrefix: string;
  ensureNonEmpty: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      {nodes.length === 0 ? (
        <p className="text-caption text-subtle-foreground">
          No blocks inside this container yet.
        </p>
      ) : (
        nodes.map((child, index) => (
          <BlockNodeEditor
            key={`${labelPrefix}-${index}-${child.type}`}
            block={child}
            index={index}
            nodes={nodes}
            onChangeNodes={onChange}
            disabled={disabled}
            depth={depth}
            labelPrefix={labelPrefix}
            ensureNonEmpty={ensureNonEmpty}
          />
        ))
      )}
      <div>
        <button data-pointer=""
          type="button"
          disabled={disabled}
          aria-label={`Add paragraph to ${labelPrefix}`}
          onClick={() => onChange(appendNode(nodes, createParagraphNode()))}
          className="inline-flex h-8 items-center gap-1 rounded-full border border-hairline px-2.5 text-caption text-muted-foreground transition-colors hover:border-hairline-strong hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Paragraph
        </button>
      </div>
    </div>
  );
}

function BlockNodeEditor({
  block,
  index,
  nodes,
  onChangeNodes,
  disabled,
  depth,
  labelPrefix,
  ensureNonEmpty,
}: {
  block: TipTapNode;
  index: number;
  nodes: NodeArray;
  onChangeNodes: NodesChange;
  disabled: boolean;
  depth: number;
  labelPrefix: string | undefined;
  ensureNonEmpty: boolean;
}) {
  const label = nodeLabel(block, index, labelPrefix);
  const inlines = getInlinesForBlock(block);

  function updateSelf(next: TipTapNode) {
    onChangeNodes(replaceNode(nodes, index, next));
  }

  function updateContent(children: NodeArray) {
    updateSelf({ ...block, content: [...children] });
  }

  const ariaBase = depth === 0 ? `block ${index + 1}` : label;

  return (
    <section
      data-node-type={block.type}
      data-node-label={label}
      aria-label={
        depth === 0 ? `${blockLabel(block)} block ${index + 1}` : `${label} block`
      }
      className={cn(
        "rounded-2xl px-3.5 py-3",
        depth === 0 ? "surface-card" : "border border-hairline bg-surface-recessed/60",
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="label-mono truncate text-subtle-foreground">
          {blockLabel(block)}
        </span>
        <NodeMoveControls
          label={ariaBase}
          canMoveUp={index > 0}
          canMoveDown={index < nodes.length - 1}
          disabled={disabled}
          onMoveUp={() => onChangeNodes(moveNode(nodes, index, -1))}
          onMoveDown={() => onChangeNodes(moveNode(nodes, index, 1))}
          onDelete={() =>
            onChangeNodes(removeNode(nodes, index, ensureNonEmpty))
          }
        />
      </div>

      {block.type === "paragraph" ? (
        <InlineEditor
          label={label}
          inlines={inlines ?? []}
          disabled={disabled}
          onChange={(next) => updateSelf(setInlinesForBlock(block, next))}
        />
      ) : null}

      {block.type === "heading" ? (
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-caption text-subtle-foreground">
            Level
            <select
              value={
                typeof block.attrs?.level === "number" ? block.attrs.level : 2
              }
              disabled={disabled}
              aria-label={
                depth === 0 ? "Heading level" : `Heading level for ${label}`
              }
              onChange={(event) =>
                updateSelf({
                  ...block,
                  attrs: { ...(block.attrs ?? {}), level: Number(event.target.value) },
                })
              }
              className="glass-inset h-8 rounded-full px-2.5 text-ui-sm text-foreground outline-none focus-ring"
            >
              <option value={1}>Heading 1</option>
              <option value={2}>Heading 2</option>
              <option value={3}>Heading 3</option>
              <option value={4}>Heading 4</option>
            </select>
          </label>
          <InlineEditor
            label={label}
            inlines={inlines ?? []}
            disabled={disabled}
            onChange={(next) => updateSelf(setInlinesForBlock(block, next))}
          />
        </div>
      ) : null}

      {block.type === "blockquote" ? (
        <blockquote className="border-l-2 border-hairline-strong pl-3">
          <NestedParagraphList
            nodes={block.content ?? []}
            onChange={updateContent}
            disabled={disabled}
            depth={depth + 1}
            labelPrefix={label}
            ensureNonEmpty={false}
          />
        </blockquote>
      ) : null}

      {block.type === "bulletList" || block.type === "orderedList" ? (
        <div className="flex flex-col gap-2">
          {(block.content ?? []).map((item, itemIndex) => {
            if (item.type !== "listItem") {
              return (
                <p
                  key={itemIndex}
                  className="rounded-lg border border-dashed border-hairline px-2 py-1.5 text-caption text-subtle-foreground"
                >
                  Unsupported list child preserved unchanged.
                </p>
              );
            }
            const itemLabel = `${label} item ${itemIndex + 1}`;
            return (
              <div
                key={itemIndex}
                className="flex items-start gap-2"
                data-list-item={itemIndex + 1}
              >
                <span className="pt-2 text-ui-sm text-subtle-foreground">
                  {block.type === "orderedList"
                    ? `${(Number(block.attrs?.start) || 1) + itemIndex}.`
                    : "â€¢"}
                </span>
                <div className="min-w-0 flex-1">
                  <NestedParagraphList
                    nodes={item.content ?? []}
                    onChange={(children) =>
                      updateContent(
                        (block.content ?? []).map((child, childIndex) =>
                          childIndex === itemIndex
                            ? { ...child, content: [...children] }
                            : child,
                        ),
                      )
                    }
                    disabled={disabled}
                    depth={depth + 1}
                    labelPrefix={itemLabel}
                    ensureNonEmpty={false}
                  />
                </div>
                <button data-pointer=""
                  type="button"
                  disabled={disabled || (block.content?.length ?? 0) <= 1}
                  aria-label={`Remove ${itemLabel}`}
                  title="Remove list item"
                  onClick={() =>
                    updateContent(
                      (block.content ?? []).filter(
                        (_, childIndex) => childIndex !== itemIndex,
                      ),
                    )
                  }
                  className={cn(moveButtonClass(), "size-7")}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() =>
                updateContent([
                  ...(block.content ?? []),
                  {
                    type: "listItem",
                    content: [createParagraphNode()],
                  },
                ])
              }
            >
              <Plus className="size-4" aria-hidden="true" />
              Add item
            </Button>
          </div>
        </div>
      ) : null}

      {block.type === "codeBlock" ? (
        codeBlockIsSafelyEditable(block) ? (
          <div className="flex flex-col gap-2">
            <input
              type="text"
              value={
                typeof block.attrs?.language === "string"
                  ? block.attrs.language
                  : ""
              }
              disabled={disabled}
              aria-label={
                depth === 0 ? "Code language" : `Code language for ${label}`
              }
              placeholder="Language (optional)"
              onChange={(event) =>
                updateSelf({
                  ...block,
                  attrs: {
                    ...(block.attrs ?? {}),
                    language: event.target.value || null,
                  },
                })
              }
              className="glass-inset h-9 w-48 rounded-full px-3 text-ui-sm text-foreground outline-none placeholder:text-subtle-foreground focus-ring"
            />
            <textarea
              value={codeText(block)}
              disabled={disabled}
              rows={5}
              aria-label={
                depth === 0
                  ? `Code content ${index + 1}`
                  : `Code content for ${label}`
              }
              spellCheck={false}
              onChange={(event) =>
                updateSelf(setCodeText(block, event.target.value))
              }
              className="glass-inset scrollbar-subtle w-full resize-y rounded-xl px-3 py-2 font-mono text-ui-sm leading-relaxed text-foreground outline-none focus-ring"
            />
          </div>
        ) : (
          <div className="glass-inset rounded-xl px-3 py-2.5">
            <p className="text-caption leading-relaxed text-muted-foreground">
              This code block contains marks or multiple text segments that
              cannot be edited without losing formatting. It is preserved
              unchanged.
            </p>
            <pre className="scrollbar-subtle mt-2 overflow-x-auto font-mono text-ui-sm text-foreground">
              <code>{codeText(block)}</code>
            </pre>
          </div>
        )
      ) : null}

      {block.type === "blockMath" ? (
        <div className="flex flex-col gap-2">
          <textarea
            value={
              typeof block.attrs?.latex === "string" ? block.attrs.latex : ""
            }
            disabled={disabled}
            rows={2}
            aria-label={
              depth === 0
                ? `LaTeX expression ${index + 1}`
                : `LaTeX expression for ${label}`
            }
            spellCheck={false}
            placeholder="\\frac{d}{dx} x^2 = 2x"
            onChange={(event) =>
              updateSelf({
                ...block,
                attrs: { ...(block.attrs ?? {}), latex: event.target.value },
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
                Preview appears as you type valid LaTeX. Exact source is stored
                and copied unchanged.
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
                {(block.content ?? []).map((row, rowIndex) =>
                  row.type === "tableRow" ? (
                    <tr
                      key={rowIndex}
                      className="border-b border-hairline last:border-b-0"
                    >
                      {(row.content ?? []).map((cell, cellIndex) => {
                        if (
                          cell.type !== "tableCell" &&
                          cell.type !== "tableHeader"
                        ) {
                          return (
                            <td
                              key={cellIndex}
                              className="border-r border-hairline p-2 align-top last:border-r-0"
                            >
                              <p className="text-caption text-subtle-foreground">
                                Unsupported table child preserved unchanged.
                              </p>
                            </td>
                          );
                        }
                        const cellLabel = `${label} cell ${rowIndex + 1},${cellIndex + 1}`;
                        const colSpan =
                          typeof cell.attrs?.colspan === "number"
                            ? cell.attrs.colspan
                            : undefined;
                        const rowSpan =
                          typeof cell.attrs?.rowspan === "number"
                            ? cell.attrs.rowspan
                            : undefined;
                        const CellTag =
                          cell.type === "tableHeader" ? "th" : "td";
                        return (
                          <CellTag
                            key={cellIndex}
                            colSpan={colSpan}
                            rowSpan={rowSpan}
                            scope={cell.type === "tableHeader" ? "col" : undefined}
                            className={cn(
                              "min-w-56 border-r border-hairline p-1.5 align-top last:border-r-0",
                              cell.type === "tableHeader" &&
                                "bg-surface-recessed text-left",
                            )}
                          >
                            <NestedParagraphList
                              nodes={cell.content ?? []}
                              onChange={(children) =>
                                updateContent(
                                  (block.content ?? []).map(
                                    (rowChild, childRowIndex) =>
                                      childRowIndex === rowIndex && rowChild.type === "tableRow"
                                        ? {
                                            ...rowChild,
                                            content: (rowChild.content ?? []).map(
                                              (cellChild, childCellIndex) =>
                                                childCellIndex === cellIndex
                                                  ? { ...cellChild, content: [...children] }
                                                  : cellChild,
                                            ),
                                          }
                                        : rowChild,
                                  ),
                                )
                              }
                              disabled={disabled}
                              depth={depth + 1}
                              labelPrefix={cellLabel}
                              ensureNonEmpty={false}
                            />
                          </CellTag>
                        );
                      })}
                    </tr>
                  ) : (
                    <tr key={rowIndex}>
                      <td className="p-2 text-caption text-subtle-foreground">
                        Unsupported table row preserved unchanged.
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => updateSelf(addTableRow(block))}
            >
              Add row
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => updateSelf(addTableColumn(block))}
            >
              Add column
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => updateSelf(removeLastTableRow(block))}
            >
              Remove row
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => updateSelf(removeLastTableColumn(block))}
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
        <div className="flex flex-col gap-2">
          <label className="label-mono text-subtle-foreground">
            Alt text
            <Input
              value={typeof block.attrs?.alt === "string" ? block.attrs.alt : ""}
              disabled={disabled}
              aria-label={
                depth === 0
                  ? `Image alt text ${index + 1}`
                  : `Image alt text for ${label}`
              }
              className="mt-1.5"
              onChange={(event) =>
                updateSelf({
                  ...block,
                  attrs: { ...(block.attrs ?? {}), alt: event.target.value },
                })
              }
            />
          </label>
          <p className="text-caption text-subtle-foreground">
            Attachment ID preserved:{" "}
            <span className="numeric">
              {typeof block.attrs?.attachmentId === "string"
                ? block.attrs.attachmentId
                : "unknown"}
            </span>
          </p>
        </div>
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

      {!(
        [
          "paragraph",
          "heading",
          "blockquote",
          "bulletList",
          "orderedList",
          "codeBlock",
          "blockMath",
          "table",
          "horizontalRule",
          "image",
          "entityReference",
        ] as readonly string[]
      ).includes(block.type) ? (
        <p className="text-caption text-subtle-foreground">
          Unsupported document structure preserved read-only.
        </p>
      ) : null}
    </section>
  );
}

export function ResearchBlockEditor({
  blocks,
  onChange,
  disabled = false,
  imageAttachments = [],
  entityReferenceOptions = [],
}: {
  blocks: readonly TipTapNode[];
  onChange: (next: TipTapNode[]) => void;
  disabled?: boolean;
  imageAttachments?: readonly EditorImageAttachment[];
  entityReferenceOptions?: readonly EditorEntityReferenceOption[];
}) {
  const [selectedImageId, setSelectedImageId] = React.useState("");
  const [selectedEntityKey, setSelectedEntityKey] = React.useState("");
  const readyImages = imageAttachments.filter(
    (item) => item.state === "ready" && item.mime.startsWith("image/"),
  );

  function append(block: TipTapNode) {
    onChange(insertBlockAt(blocks, blocks.length, block));
  }

  return (
    <div className="flex flex-col gap-3">
      {blocks.map((block, index) => (
        <BlockNodeEditor
          key={`${index}-${block.type}`}
          block={block}
          index={index}
          nodes={blocks}
          onChangeNodes={(next) => onChange([...next])}
          disabled={disabled}
          depth={0}
          labelPrefix={undefined}
          ensureNonEmpty
        />
      ))}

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
        {readyImages.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Attachment for image block"
              value={selectedImageId}
              disabled={disabled}
              onChange={(event) => setSelectedImageId(event.target.value)}
              className="glass-inset h-8 max-w-64 rounded-full px-3 text-caption text-foreground outline-none focus-ring"
            >
              <option value="">Choose uploaded imageâ€¦</option>
              {readyImages.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.filename}
                </option>
              ))}
            </select>
            <AddBlockButton
              label="Image"
              ariaLabel="Add image block"
              disabled={disabled || !selectedImageId}
              onClick={() => {
                const attachment = readyImages.find(
                  (item) => item.id === selectedImageId,
                );
                if (!attachment) return;
                append({
                  type: "image",
                  attrs: {
                    attachmentId: attachment.id,
                    alt: attachment.filename,
                  },
                });
                setSelectedImageId("");
              }}
            />
          </div>
        ) : null}
        {entityReferenceOptions.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Entity for reference block"
              value={selectedEntityKey}
              disabled={disabled}
              onChange={(event) => setSelectedEntityKey(event.target.value)}
              className="glass-inset h-8 max-w-64 rounded-full px-3 text-caption text-foreground outline-none focus-ring"
            >
              <option value="">Choose entity referenceâ€¦</option>
              {entityReferenceOptions.map((option) => {
                const key = `${option.entityRef.type}:${option.entityRef.id}`;
                return (
                  <option key={key} value={key}>
                    {option.label}
                  </option>
                );
              })}
            </select>
            <AddBlockButton
              label="Reference"
              ariaLabel="Add entity reference block"
              disabled={disabled || !selectedEntityKey}
              onClick={() => {
                const option = entityReferenceOptions.find(
                  ({ entityRef }) =>
                    `${entityRef.type}:${entityRef.id}` === selectedEntityKey,
                );
                if (!option) return;
                append({
                  type: "paragraph",
                  content: [
                    {
                      type: "entityReference",
                      attrs: {
                        entityRef: option.entityRef,
                        label: option.label,
                      },
                    },
                  ],
                });
                setSelectedEntityKey("");
              }}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
