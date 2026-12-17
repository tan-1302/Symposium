import {
  parseRichDoc,
  type RichDoc,
  type TipTapMark,
  type TipTapNode,
  type TipTapNodeType,
} from "@/domain/content";
import { isSymposiumError } from "@/domain/contracts";

export const RESEARCH_ENTRY_TYPES = [
  "hypothesis",
  "raw_thought",
  "investigation",
] as const;

export type ResearchEntryType = (typeof RESEARCH_ENTRY_TYPES)[number];

export const researchEntryTypeLabels: Record<ResearchEntryType, string> = {
  hypothesis: "Hypothesis",
  raw_thought: "Reflection",
  investigation: "Investigation",
};

export function researchEntryTypeLabel(type: ResearchEntryType): string {
  return researchEntryTypeLabels[type];
}

export function cloneNode(node: TipTapNode): TipTapNode {
  const copy: {
    type: TipTapNodeType;
    attrs?: Record<string, unknown>;
    content?: TipTapNode[];
    text?: string;
    marks?: TipTapMark[];
  } = { type: node.type };
  if (node.attrs !== undefined) {
    copy.attrs = JSON.parse(JSON.stringify(node.attrs)) as Record<string, unknown>;
  }
  if (node.content !== undefined) copy.content = node.content.map(cloneNode);
  if (node.text !== undefined) copy.text = node.text;
  if (node.marks !== undefined) {
    copy.marks = node.marks.map((mark) => ({
      type: mark.type,
      ...(mark.attrs !== undefined
        ? {
            attrs: JSON.parse(JSON.stringify(mark.attrs)) as Record<
              string,
              unknown
            >,
          }
        : {}),
    }));
  }
  return copy;
}

export function cloneBlocks(blocks: readonly TipTapNode[]): TipTapNode[] {
  return blocks.map(cloneNode);
}

export function textInlines(text = ""): TipTapNode[] {
  return [{ type: "text", text }];
}

export function createParagraphNode(text = ""): TipTapNode {
  return { type: "paragraph", content: textInlines(text) };
}

export function createHeadingNode(
  level: 2 | 3 | 4 = 2,
  text = "",
): TipTapNode {
  return { type: "heading", attrs: { level }, content: textInlines(text) };
}

export function createQuoteNode(text = ""): TipTapNode {
  return {
    type: "blockquote",
    content: [createParagraphNode(text)],
  };
}

export function createListBlock(
  ordered: boolean,
  items: readonly string[] = [""],
): TipTapNode {
  const values = items.length > 0 ? items : [""];
  return {
    type: ordered ? "orderedList" : "bulletList",
    ...(ordered ? { attrs: { start: 1 } } : {}),
    content: values.map((item) => ({
      type: "listItem" as const,
      content: [createParagraphNode(item)],
    })),
  };
}

export function createCodeBlock(
  code = "",
  language: string | null = null,
): TipTapNode {
  return {
    type: "codeBlock",
    attrs: { language },
    content: code ? [{ type: "text", text: code }] : [],
  };
}

export function createMathBlock(latex = ""): TipTapNode {
  return { type: "blockMath", attrs: { latex } };
}

export function createTableBlock(rows = 2, columns = 2): TipTapNode {
  const safeRows = Math.max(1, Math.min(20, rows));
  const safeColumns = Math.max(1, Math.min(8, columns));
  return {
    type: "table",
    content: Array.from({ length: safeRows }, (_, rowIndex) => ({
      type: "tableRow" as const,
      content: Array.from({ length: safeColumns }, () => ({
        type: rowIndex === 0 ? ("tableHeader" as const) : ("tableCell" as const),
        content: [createParagraphNode()],
      })),
    })),
  };
}

export function createHorizontalRule(): TipTapNode {
  return { type: "horizontalRule" };
}

export function createDefaultBlocks(): TipTapNode[] {
  return [createParagraphNode()];
}

/** Inline-level text content for display in compact editor controls. */
export function plainInlineText(inlines: readonly TipTapNode[]): string {
  return inlines
    .map((node) => {
      if (node.type === "text") return node.text ?? "";
      if (node.type === "inlineMath") {
        const latex = node.attrs?.latex;
        return typeof latex === "string" ? `$${latex}$` : "$…$";
      }
      if (node.type === "hardBreak") return "\n";
      if (node.type === "entityReference") {
        const label = node.attrs?.label;
        return typeof label === "string" ? `@${label}` : "@reference";
      }
      return "";
    })
    .join("");
}

export function replaceInlineText(
  inlines: readonly TipTapNode[],
  index: number,
  text: string,
): TipTapNode[] {
  return inlines.map((node, nodeIndex) =>
    nodeIndex === index && node.type === "text"
      ? { ...node, text }
      : node,
  );
}

export function updateInlineMath(
  inlines: readonly TipTapNode[],
  index: number,
  latex: string,
): TipTapNode[] {
  return inlines.map((node, nodeIndex) =>
    nodeIndex === index && node.type === "inlineMath"
      ? { ...node, attrs: { latex } }
      : node,
  );
}

export function toggleInlineMark(
  inlines: readonly TipTapNode[],
  index: number,
  mark: "bold" | "italic" | "underline" | "strike",
): TipTapNode[] {
  return inlines.map((node, nodeIndex) => {
    if (nodeIndex !== index || node.type !== "text") return node;
    const marks = node.marks ?? [];
    const exists = marks.some((item) => item.type === mark);
    return {
      ...node,
      marks: exists
        ? marks.filter((item) => item.type !== mark)
        : [...marks, { type: mark }],
    };
  });
}

export function appendInlineText(inlines: readonly TipTapNode[]): TipTapNode[] {
  return [...inlines, { type: "text", text: "" }];
}

export function appendInlineMath(inlines: readonly TipTapNode[]): TipTapNode[] {
  return [...inlines, { type: "inlineMath", attrs: { latex: "" } }];
}

export function removeInlineAt(
  inlines: readonly TipTapNode[],
  index: number,
): TipTapNode[] {
  return inlines.filter((_, nodeIndex) => nodeIndex !== index);
}

export function getInlinesForBlock(block: TipTapNode): TipTapNode[] | null {
  if (block.type === "paragraph" || block.type === "heading") {
    return [...(block.content ?? [])];
  }
  if (block.type === "blockquote") {
    const paragraph = block.content?.find((node) => node.type === "paragraph");
    return paragraph ? [...(paragraph.content ?? [])] : [];
  }
  return null;
}

export function setInlinesForBlock(
  block: TipTapNode,
  inlines: readonly TipTapNode[],
): TipTapNode {
  if (block.type === "paragraph" || block.type === "heading") {
    return { ...block, content: [...inlines] };
  }
  if (block.type === "blockquote") {
    const existing = block.content ?? [];
    const hasParagraph = existing.some((node) => node.type === "paragraph");
    const content = hasParagraph
      ? existing.map((node) =>
          node.type === "paragraph" ? { ...node, content: [...inlines] } : node,
        )
      : [{ type: "paragraph" as const, content: [...inlines] }, ...existing];
    return { ...block, content };
  }
  return block;
}

export function listItemInlines(item: TipTapNode): TipTapNode[] {
  const paragraph = item.content?.find((node) => node.type === "paragraph");
  return paragraph ? [...(paragraph.content ?? [])] : [];
}

export function setListItemInlines(
  item: TipTapNode,
  inlines: readonly TipTapNode[],
): TipTapNode {
  const existing = item.content ?? [];
  const hasParagraph = existing.some((node) => node.type === "paragraph");
  const content = hasParagraph
    ? existing.map((node) =>
        node.type === "paragraph" ? { ...node, content: [...inlines] } : node,
      )
    : [{ type: "paragraph" as const, content: [...inlines] }, ...existing];
  return { ...item, content };
}

export function tableCellInlines(cell: TipTapNode): TipTapNode[] {
  const paragraph = cell.content?.find((node) => node.type === "paragraph");
  return paragraph ? [...(paragraph.content ?? [])] : [];
}

export function setTableCellInlines(
  cell: TipTapNode,
  inlines: readonly TipTapNode[],
): TipTapNode {
  const existing = cell.content ?? [];
  const hasParagraph = existing.some((node) => node.type === "paragraph");
  const content = hasParagraph
    ? existing.map((node) =>
        node.type === "paragraph" ? { ...node, content: [...inlines] } : node,
      )
    : [{ type: "paragraph" as const, content: [...inlines] }, ...existing];
  return { ...cell, content };
}

export function addTableRow(block: TipTapNode): TipTapNode {
  if (block.type !== "table") return block;
  const rows = block.content ?? [];
  const columns = rows[0]?.content?.length ?? 2;
  return {
    ...block,
    content: [
      ...rows,
      {
        type: "tableRow",
        content: Array.from({ length: columns }, () => ({
          type: "tableCell" as const,
          content: [createParagraphNode()],
        })),
      },
    ],
  };
}

export function addTableColumn(block: TipTapNode): TipTapNode {
  if (block.type !== "table" || (block.content?.length ?? 0) >= 12) return block;
  return {
    ...block,
    content: (block.content ?? []).map((row, rowIndex) => ({
      ...row,
      content: [
        ...(row.content ?? []),
        {
          type: rowIndex === 0 ? ("tableHeader" as const) : ("tableCell" as const),
          content: [createParagraphNode()],
        },
      ],
    })),
  };
}

export function removeLastTableColumn(block: TipTapNode): TipTapNode {
  if (block.type !== "table") return block;
  const columns = block.content?.[0]?.content?.length ?? 0;
  if (columns <= 1) return block;
  return {
    ...block,
    content: (block.content ?? []).map((row) => ({
      ...row,
      content: (row.content ?? []).slice(0, -1),
    })),
  };
}

export function removeLastTableRow(block: TipTapNode): TipTapNode {
  if (block.type !== "table") return block;
  const rows = block.content ?? [];
  if (rows.length <= 1) return block;
  return { ...block, content: rows.slice(0, -1) };
}

export function moveBlock(
  blocks: readonly TipTapNode[],
  index: number,
  direction: -1 | 1,
): TipTapNode[] {
  const target = index + direction;
  if (target < 0 || target >= blocks.length) return [...blocks];
  const next = [...blocks];
  const [item] = next.splice(index, 1);
  if (!item) return [...blocks];
  next.splice(target, 0, item);
  return next;
}

export function replaceBlockAt(
  blocks: readonly TipTapNode[],
  index: number,
  next: TipTapNode,
): TipTapNode[] {
  return blocks.map((block, blockIndex) =>
    blockIndex === index ? next : block,
  );
}

export function insertBlockAt(
  blocks: readonly TipTapNode[],
  index: number,
  block: TipTapNode,
): TipTapNode[] {
  const clamped = Math.max(0, Math.min(blocks.length, index));
  return [...blocks.slice(0, clamped), block, ...blocks.slice(clamped)];
}

export function removeBlockAt(
  blocks: readonly TipTapNode[],
  index: number,
): TipTapNode[] {
  const next = blocks.filter((_, blockIndex) => blockIndex !== index);
  return next.length > 0 ? next : createDefaultBlocks();
}

export function stripEmptyTextInlines(node: TipTapNode): TipTapNode {
  if (node.type === "paragraph" || node.type === "heading") {
    return {
      ...node,
      content: (node.content ?? []).filter(
        (child) => child.type !== "text" || Boolean(child.text),
      ),
    };
  }
  if (node.type === "blockquote" || node.type === "listItem" || node.type === "tableCell" || node.type === "tableHeader" || node.type === "tableRow" || node.type === "table" || node.type === "bulletList" || node.type === "orderedList") {
    return {
      ...node,
      content: (node.content ?? []).map(stripEmptyTextInlines),
    };
  }
  if (node.type === "codeBlock") {
    const text = (node.content ?? []).map((child) => child.text ?? "").join("");
    return {
      ...node,
      attrs: { language: typeof node.attrs?.language === "string" ? node.attrs.language : null },
      content: text ? [{ type: "text", text }] : [],
    };
  }
  return node;
}

export function blocksToRichDoc(blocks: readonly TipTapNode[]): RichDoc {
  const cleaned = blocks.map(stripEmptyTextInlines);
  return {
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: cleaned.length > 0 ? cleaned : createDefaultBlocks(),
    },
  };
}

export function blocksFromRichDoc(doc: RichDoc): TipTapNode[] {
  const content = doc.doc.content ?? [];
  return content.length > 0 ? cloneBlocks(content) : createDefaultBlocks();
}

export function docContainsMath(doc: RichDoc): boolean {
  const visit = (node: TipTapNode): boolean => {
    if (node.type === "inlineMath" || node.type === "blockMath") return true;
    return (node.content ?? []).some(visit);
  };
  return visit(doc.doc);
}

export function docHasMeaningfulContent(doc: RichDoc): boolean {
  const visit = (node: TipTapNode): boolean => {
    if (node.type === "text") return (node.text ?? "").trim().length > 0;
    if (node.type === "inlineMath" || node.type === "blockMath") {
      return typeof node.attrs?.latex === "string" && node.attrs.latex.trim().length > 0;
    }
    if (node.type === "image" || node.type === "entityReference" || node.type === "horizontalRule") {
      return true;
    }
    return (node.content ?? []).some(visit);
  };
  return visit(doc.doc);
}

export interface ResearchDraftValidation {
  readonly ok: boolean;
  readonly doc: RichDoc | null;
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

export function validateResearchDraft(
  title: string,
  blocks: readonly TipTapNode[],
): ResearchDraftValidation {
  const trimmedTitle = title.trim();
  const doc = blocksToRichDoc(blocks);

  const math = findInvalidMath(blocks);
  if (math) {
    return {
      ok: false,
      doc: null,
      message: math,
      fieldErrors: { content: math },
    };
  }

  if (!trimmedTitle && !docHasMeaningfulContent(doc)) {
    const message = "Write some content or add a title before saving.";
    return {
      ok: false,
      doc: null,
      message,
      fieldErrors: { content: message, title: message },
    };
  }

  try {
    const parsed = parseRichDoc(doc);
    return { ok: true, doc: parsed, message: null, fieldErrors: {} };
  } catch (error) {
    if (isSymposiumError(error)) {
      const fieldErrors: Record<string, string> = {};
      for (const [field, messages] of Object.entries(error.fieldErrors ?? {})) {
        if (messages[0]) fieldErrors[field] = messages[0];
      }
      const first = Object.values(fieldErrors)[0] ?? error.message;
      return {
        ok: false,
        doc: null,
        message: first,
        fieldErrors,
      };
    }
    return {
      ok: false,
      doc: null,
      message: "The document could not be validated.",
      fieldErrors: {},
    };
  }
}

function findInvalidMath(blocks: readonly TipTapNode[]): string | null {
  const visit = (node: TipTapNode): string | null => {
    if (node.type === "inlineMath" || node.type === "blockMath") {
      const latex = node.attrs?.latex;
      if (typeof latex !== "string" || latex.trim().length === 0) {
        return "Enter a LaTeX expression for every mathematics node.";
      }
      return null;
    }
    for (const child of node.content ?? []) {
      const problem = visit(child);
      if (problem) return problem;
    }
    return null;
  };
  for (const block of blocks) {
    const problem = visit(block);
    if (problem) return problem;
  }
  return null;
}

export function draftSignature(
  title: string,
  blocks: readonly TipTapNode[],
): string {
  return JSON.stringify({ title, blocks });
}
