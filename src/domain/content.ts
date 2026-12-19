/**
 * C04 content contracts.
 *
 * AI research uses strict, versioned rich blocks; personal writing uses a
 * TipTap JSON wrapper. Both store original LaTeX, never rendered HTML. The
 * schemas below are the validation boundary for storage and rendering.
 */
import { z } from "zod";

import {
  LIMITS,
  SymposiumError,
  canonicalJson,
  entityRefSchema,
  parseContract,
  uuidSchema,
} from "@/domain/contracts";

/* ---------------------------------------------------------------------------
   LaTeX
   ------------------------------------------------------------------------- */

const UNSAFE_LATEX_COMMANDS =
  /\\(?:input|include|write18|openout|read|usepackage|documentclass|href|url|html|class|style|includegraphics|special|directlua|csname|catcode)\b/;

/**
 * Original LaTeX source. Length-bounded and command-screened, but never
 * rewritten: exact source round-trips through storage and KaTeX.
 */
export const latexSchema = z
  .string()
  .max(LIMITS.latex, `LaTeX must be at most ${LIMITS.latex} characters`)
  .refine((value) => value.trim().length > 0, "LaTeX cannot be blank")
  .refine(
    (value) => !UNSAFE_LATEX_COMMANDS.test(value),
    "Unsupported LaTeX command",
  );

export type Latex = z.infer<typeof latexSchema>;

export function parseLatex(value: unknown): Latex {
  return parseContract(latexSchema, value, "LaTeX");
}

export function isSafeLatex(value: string): boolean {
  return latexSchema.safeParse(value).success;
}

/* ---------------------------------------------------------------------------
   Inline nodes
   ------------------------------------------------------------------------- */

const textInlineSchema = z
  .object({
    type: z.literal("text"),
    text: z.string().max(LIMITS.inlineText),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
  })
  .strict();

const mathInlineSchema = z
  .object({
    type: z.literal("math_inline"),
    latex: latexSchema,
  })
  .strict();

const citationInlineSchema = z
  .object({
    type: z.literal("citation"),
    sourceId: uuidSchema,
  })
  .strict();

const entityReferenceInlineSchema = z
  .object({
    type: z.literal("entity_reference"),
    entityRef: entityRefSchema,
    label: z.string().min(1).max(LIMITS.title),
  })
  .strict();

export const inlineSchema = z.discriminatedUnion("type", [
  textInlineSchema,
  mathInlineSchema,
  citationInlineSchema,
  entityReferenceInlineSchema,
]);

export type RichInline = z.infer<typeof inlineSchema>;

/* ---------------------------------------------------------------------------
   AI rich blocks
   ------------------------------------------------------------------------- */

const headingBlockSchema = z
  .object({
    type: z.literal("heading"),
    level: z.union([z.literal(2), z.literal(3), z.literal(4)]),
    text: z.string().min(1).max(LIMITS.blockText),
  })
  .strict();

const paragraphBlockSchema = z
  .object({
    type: z.literal("paragraph"),
    inlines: z.array(inlineSchema).max(500),
  })
  .strict();

const listBlockSchema = z
  .object({
    type: z.literal("list"),
    ordered: z.boolean(),
    items: z.array(z.array(inlineSchema).max(500)).max(200),
  })
  .strict();

const mathBlockSchema = z
  .object({
    type: z.literal("math_block"),
    latex: latexSchema,
  })
  .strict();

const codeBlockSchema = z
  .object({
    type: z.literal("code"),
    language: z.string().max(40).nullable(),
    code: z.string().max(LIMITS.blockText),
  })
  .strict();

const quoteBlockSchema = z
  .object({
    type: z.literal("quote"),
    inlines: z.array(inlineSchema).max(500),
    sourceIds: z.array(uuidSchema).max(50),
  })
  .strict();

const definitionBlockSchema = z
  .object({
    type: z.literal("definition"),
    term: z.string().min(1).max(LIMITS.title),
    explanation: z.array(inlineSchema).max(500),
  })
  .strict();

const tableBlockSchema = z
  .object({
    type: z.literal("table"),
    headers: z.array(z.string().max(LIMITS.title)).max(12),
    /** rows -> cells -> inline nodes (documented in the FE-03A mapping notes). */
    rows: z.array(z.array(z.array(inlineSchema).max(200)).max(12)).max(200),
  })
  .strict();

const imageBlockSchema = z
  .object({
    type: z.literal("image"),
    attachmentId: uuidSchema,
    alt: z.string().max(500),
    caption: z.array(inlineSchema).max(200).optional(),
  })
  .strict();

const entityReferenceBlockSchema = z
  .object({
    type: z.literal("entity_reference"),
    entityRef: entityRefSchema,
    label: z.string().min(1).max(LIMITS.title),
  })
  .strict();

/** Blocks permitted inside a callout (prevents unbounded recursion). */
export const simpleBlockSchema = z.union([
  paragraphBlockSchema,
  listBlockSchema,
  mathBlockSchema,
  quoteBlockSchema,
  definitionBlockSchema,
]);

export type SimpleRichBlock = z.infer<typeof simpleBlockSchema>;

export interface CalloutBlock {
  readonly type: "callout";
  readonly label: string;
  readonly blocks: SimpleRichBlock[];
}

export interface RichBlockMap {
  heading: z.infer<typeof headingBlockSchema>;
  paragraph: z.infer<typeof paragraphBlockSchema>;
  list: z.infer<typeof listBlockSchema>;
  math_block: z.infer<typeof mathBlockSchema>;
  code: z.infer<typeof codeBlockSchema>;
  table: z.infer<typeof tableBlockSchema>;
  quote: z.infer<typeof quoteBlockSchema>;
  definition: z.infer<typeof definitionBlockSchema>;
  callout: CalloutBlock;
  image: z.infer<typeof imageBlockSchema>;
  entity_reference: z.infer<typeof entityReferenceBlockSchema>;
}

export type RichBlock = RichBlockMap[keyof RichBlockMap];

const calloutBlockSchema: z.ZodType<CalloutBlock> = z
  .object({
    type: z.literal("callout"),
    label: z.string().min(1).max(LIMITS.title),
    blocks: z.array(simpleBlockSchema).max(50),
  })
  .strict();

export const richBlockSchema: z.ZodType<RichBlock> = z.lazy(() =>
  z.union([
    headingBlockSchema,
    paragraphBlockSchema,
    listBlockSchema,
    mathBlockSchema,
    codeBlockSchema,
    tableBlockSchema,
    quoteBlockSchema,
    definitionBlockSchema,
    calloutBlockSchema,
    imageBlockSchema,
    entityReferenceBlockSchema,
  ]),
);

export const richBlocksSchema = z
  .object({
    schemaVersion: z.literal(1),
    blocks: z.array(richBlockSchema).max(LIMITS.blocks),
  })
  .strict();

export type RichBlocks = z.infer<typeof richBlocksSchema>;

export function parseRichBlocks(value: unknown): RichBlocks {
  const parsed = parseContract(richBlocksSchema, value, "rich blocks");
  if (JSON.stringify(parsed).length > 256_000) {
    throw new SymposiumError("validation", "Rich blocks exceed the size limit.");
  }
  return parsed;
}

/* ---------------------------------------------------------------------------
   TipTap personal documents
   ------------------------------------------------------------------------- */

export const TIPTAP_NODE_TYPES = [
  "doc",
  "paragraph",
  "text",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "codeBlock",
  "horizontalRule",
  "hardBreak",
  "table",
  "tableRow",
  "tableHeader",
  "tableCell",
  "image",
  "inlineMath",
  "blockMath",
  "entityReference",
] as const;

export type TipTapNodeType = (typeof TIPTAP_NODE_TYPES)[number];

export const TIPTAP_MARK_TYPES = [
  "bold",
  "italic",
  "underline",
  "strike",
  "code",
  "link",
] as const;

export type TipTapMarkType = (typeof TIPTAP_MARK_TYPES)[number];

export function isSafeDocumentLink(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^\s*(?:javascript|data|vbscript|file):/i.test(trimmed)) return false;

  try {
    const url = new URL(trimmed, "https://symposium.invalid");
    return ["http:", "https:", "mailto:"].includes(url.protocol);
  } catch {
    return false;
  }
}

const safeLinkHrefSchema = z
  .string()
  .max(LIMITS.linkHref, `Links must be at most ${LIMITS.linkHref} characters`)
  .refine(isSafeDocumentLink, "Unsafe or unsupported link protocol");

const markAttrsSchemas: Partial<Record<TipTapMarkType, z.ZodTypeAny>> = {
  link: z
    .object({
      href: safeLinkHrefSchema,
      target: z.enum(["_blank", "_self"]).optional(),
    })
    .strict(),
};

const headingAttrsSchema = z
  .object({
    level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  })
  .strict();

const orderedListAttrsSchema = z
  .object({ start: z.number().int().min(1).max(100_000) })
  .strict();

const codeBlockAttrsSchema = z
  .object({ language: z.string().max(40).nullable().optional() })
  .strict();

const tableCellAttrsSchema = z
  .object({
    colspan: z.number().int().min(1).max(20).optional(),
    rowspan: z.number().int().min(1).max(20).optional(),
  })
  .strict();

const imageAttrsSchema = z
  .object({
    attachmentId: uuidSchema,
    alt: z.string().max(500),
    width: z.number().int().min(1).max(5_000).optional(),
    height: z.number().int().min(1).max(5_000).optional(),
  })
  .strict();

const mathAttrsSchema = z.object({ latex: latexSchema }).strict();

const entityReferenceAttrsSchema = z
  .object({
    entityRef: entityRefSchema,
    label: z.string().min(1).max(LIMITS.title).optional(),
  })
  .strict();

const nodeAttrsSchemas: Partial<Record<TipTapNodeType, z.ZodTypeAny>> = {
  heading: headingAttrsSchema,
  orderedList: orderedListAttrsSchema,
  codeBlock: codeBlockAttrsSchema,
  tableCell: tableCellAttrsSchema,
  tableHeader: tableCellAttrsSchema,
  image: imageAttrsSchema,
  inlineMath: mathAttrsSchema,
  blockMath: mathAttrsSchema,
  entityReference: entityReferenceAttrsSchema,
};

const INLINE_NODE_TYPES = new Set<TipTapNodeType>([
  "text",
  "inlineMath",
  "entityReference",
  "hardBreak",
]);

const BLOCK_NODE_TYPES = new Set<TipTapNodeType>([
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "blockquote",
  "codeBlock",
  "horizontalRule",
  "table",
  "image",
  "blockMath",
]);

const allowedChildren: Record<
  TipTapNodeType,
  readonly TipTapNodeType[] | null
> = {
  doc: [...BLOCK_NODE_TYPES],
  paragraph: [...INLINE_NODE_TYPES],
  heading: [...INLINE_NODE_TYPES],
  bulletList: ["listItem"],
  orderedList: ["listItem"],
  listItem: [...BLOCK_NODE_TYPES],
  blockquote: [...BLOCK_NODE_TYPES],
  codeBlock: ["text"],
  horizontalRule: null,
  hardBreak: null,
  table: ["tableRow"],
  tableRow: ["tableHeader", "tableCell"],
  tableHeader: [...BLOCK_NODE_TYPES],
  tableCell: [...BLOCK_NODE_TYPES],
  image: null,
  inlineMath: null,
  blockMath: null,
  entityReference: null,
  text: null,
};

function validateTipTapStructure(
  node: TipTapNode,
  ctx: z.RefinementCtx,
): void {
  const attrs = node.attrs ?? {};
  const attrsSchema = nodeAttrsSchemas[node.type];

  if (attrsSchema) {
    const result = attrsSchema.safeParse(attrs);
    if (!result.success) {
      for (const issue of result.error.issues) {
        ctx.addIssue({
          code: "custom",
          message: issue.message,
          path: ["attrs", ...issue.path],
        });
      }
    }
  } else if (Object.keys(attrs).length > 0) {
    ctx.addIssue({
      code: "custom",
      message: `Node type '${node.type}' does not accept attributes.`,
      path: ["attrs"],
    });
  }

  const attributeLimit =
    node.type === "inlineMath" || node.type === "blockMath"
      ? LIMITS.mathNodeAttributePayload
      : LIMITS.nodeAttributePayload;

  if (JSON.stringify(attrs).length > attributeLimit) {
    ctx.addIssue({
      code: "custom",
      message: "Node attributes exceed the size limit.",
      path: ["attrs"],
    });
  }

  if (node.marks && node.marks.length > 0) {
    if (node.type !== "text") {
      ctx.addIssue({
        code: "custom",
        message: "Marks are only supported on text nodes.",
        path: ["marks"],
      });
    }
    if (node.marks.length > 10) {
      ctx.addIssue({
        code: "custom",
        message: "Too many marks on a text node.",
        path: ["marks"],
      });
    }
  }

  for (const [index, mark] of (node.marks ?? []).entries()) {
    if (!(TIPTAP_MARK_TYPES as readonly string[]).includes(mark.type)) {
      ctx.addIssue({
        code: "custom",
        message: `Unsupported mark type '${mark.type}'.`,
        path: ["marks", index, "type"],
      });
      continue;
    }

    const schema = markAttrsSchemas[mark.type as TipTapMarkType];
    if (schema) {
      const result = schema.safeParse(mark.attrs ?? {});
      if (!result.success) {
        for (const issue of result.error.issues) {
          ctx.addIssue({
            code: "custom",
            message: issue.message,
            path: ["marks", index, "attrs", ...issue.path],
          });
        }
      }
    } else if (Object.keys(mark.attrs ?? {}).length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `Mark '${mark.type}' does not accept attributes.`,
        path: ["marks", index, "attrs"],
      });
    }

    if (JSON.stringify(mark.attrs ?? {}).length > LIMITS.markAttributePayload) {
      ctx.addIssue({
        code: "custom",
        message: "Mark attributes exceed the size limit.",
        path: ["marks", index, "attrs"],
      });
    }
  }

  const allowed = allowedChildren[node.type];
  for (const [index, child] of (node.content ?? []).entries()) {
    if (!allowed || !allowed.includes(child.type)) {
      ctx.addIssue({
        code: "custom",
        message: `Node type '${child.type}' is not allowed inside '${node.type}'.`,
        path: ["content", index, "type"],
      });
    }
  }

  if (
    node.type !== "text" &&
    typeof node.text === "string" &&
    node.text.length > 0
  ) {
    ctx.addIssue({
      code: "custom",
      message: "Only text nodes may contain text content.",
      path: ["text"],
    });
  }
}

export interface TipTapMark {
  readonly type: string;
  readonly attrs?: Readonly<Record<string, unknown>>;
}

export interface TipTapNode {
  readonly type: TipTapNodeType;
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly content?: readonly TipTapNode[];
  readonly text?: string;
  readonly marks?: readonly TipTapMark[];
}

const tipTapMarkSchema = z
  .object({
    type: z.string().min(1).max(40),
    attrs: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const tipTapNodeSchema: z.ZodType<TipTapNode> = z.lazy(() =>
  z
    .object({
      type: z.enum(TIPTAP_NODE_TYPES),
      attrs: z.record(z.string(), z.unknown()).optional(),
      content: z.array(tipTapNodeSchema).optional(),
      text: z.string().max(LIMITS.blockText).optional(),
      marks: z.array(tipTapMarkSchema).max(10).optional(),
    })
    .strict()
    .superRefine((node, ctx) => {
      if (node.type === "text" && typeof node.text !== "string") {
        ctx.addIssue({ code: "custom", message: "Text nodes require text." });
      }

      if (node.type === "inlineMath" || node.type === "blockMath") {
        if (!latexSchema.safeParse(node.attrs?.latex).success) {
          ctx.addIssue({
            code: "custom",
            message: "Math nodes require a valid attrs.latex string.",
            path: ["attrs", "latex"],
          });
        }
      }

      if (node.type === "image") {
        if (!uuidSchema.safeParse(node.attrs?.attachmentId).success) {
          ctx.addIssue({
            code: "custom",
            message: "Image nodes require an attachment UUID.",
            path: ["attrs", "attachmentId"],
          });
        }
        if (typeof node.attrs?.alt !== "string") {
          ctx.addIssue({
            code: "custom",
            message: "Image nodes require alt text.",
            path: ["attrs", "alt"],
          });
        }
      }

      if (node.type === "entityReference") {
        if (!entityRefSchema.safeParse(node.attrs?.entityRef).success) {
          ctx.addIssue({
            code: "custom",
            message: "Entity references require attrs.entityRef.",
            path: ["attrs", "entityRef"],
          });
        }
      }

      validateTipTapStructure(node, ctx);
    }),
);

export const tipTapDocumentSchema = tipTapNodeSchema.refine(
  (node) => node.type === "doc",
  "A TipTap document root must be type 'doc'.",
);

export const richDocSchema = z
  .object({
    schemaVersion: z.literal(1),
    doc: tipTapDocumentSchema,
  })
  .strict();

export type RichDoc = z.infer<typeof richDocSchema>;

function assertTipTapBounds(root: TipTapNode): void {
  let nodes = 0;
  let textLength = 0;

  function visit(node: TipTapNode, depth: number): void {
    nodes += 1;
    textLength += node.text?.length ?? 0;

    if (depth > LIMITS.docDepth || nodes > LIMITS.docNodes) {
      throw new SymposiumError(
        "validation",
        "Personal document exceeds the supported depth or node limit.",
      );
    }

    for (const child of node.content ?? []) visit(child, depth + 1);
  }

  visit(root, 1);

  if (textLength > 512_000) {
    throw new SymposiumError(
      "validation",
      "Personal document exceeds the text size limit.",
    );
  }
}

export function parseRichDoc(value: unknown): RichDoc {
  const parsed = parseContract(richDocSchema, value, "personal document");
  if (JSON.stringify(parsed).length > LIMITS.docSerialized) {
    throw new SymposiumError(
      "validation",
      "Personal document exceeds the serialized size limit.",
    );
  }
  assertTipTapBounds(parsed.doc);
  return parsed;
}

export function isRichDoc(value: unknown): value is RichDoc {
  return richDocSchema.safeParse(value).success;
}

/* ---------------------------------------------------------------------------
   Personal document helpers
   ------------------------------------------------------------------------- */

export function richDocFromPlainText(text: string): RichDoc {
  const content = text
    ? [{ type: "text" as const, text: text.slice(0, LIMITS.blockText) }]
    : [];

  return {
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [{ type: "paragraph", content }],
    },
  };
}

export function plainTextFromRichDoc(doc: RichDoc): string {
  const parts: string[] = [];

  function visit(node: TipTapNode): void {
    if (node.type === "text" && node.text) parts.push(node.text);
    if (node.type === "inlineMath" || node.type === "blockMath") {
      const latex = node.attrs?.latex;
      if (typeof latex === "string") parts.push(latex);
    }
    for (const child of node.content ?? []) visit(child);
  }

  visit(doc.doc);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function firstLineOfRichDoc(doc: RichDoc): string {
  return plainTextFromRichDoc(doc).slice(0, LIMITS.title).trim();
}

/**
 * Exact source text for a document that `richDocFromPlainText` can reproduce
 * without loss: one paragraph containing zero or one unmarked text node.
 * Returns null for any structured document (multiple paragraphs, marks, math,
 * headings, tables, attachments, …).
 */
export function exactPlainTextFromRichDoc(doc: RichDoc): string | null {
  const content = doc.doc.content ?? [];
  if (content.length !== 1) return null;

  const paragraph = content[0];
  if (paragraph.type !== "paragraph") return null;

  const inline = paragraph.content ?? [];
  if (inline.length === 0) return "";
  if (inline.length !== 1) return null;

  const node = inline[0];
  if (node.type !== "text" || typeof node.text !== "string") return null;

  return node.text;
}

/**
 * True only when the stored canonical document is byte-for-byte reproducible
 * by the plain-text capture flow. A false result means the FE-03B textarea must
 * not edit or replace the document: metadata edits preserve it unchanged and
 * structured editing is deferred to the FE-04 editor.
 */
export function isPlainTextRichDoc(doc: RichDoc): boolean {
  const text = exactPlainTextFromRichDoc(doc);
  if (text === null) return false;
  return canonicalJson(doc) === canonicalJson(richDocFromPlainText(text));
}
