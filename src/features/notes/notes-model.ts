import { z } from "zod";

import {
  isSymposiumError,
  parseContract,
  type EntityRef,
  type UUID,
} from "@/domain/contracts";
import {
  parseRichDoc,
  plainTextFromRichDoc,
  type RichBlock,
  type RichBlocks,
  type RichDoc,
  type RichInline,
  type TipTapMark,
  type TipTapNode,
} from "@/domain/content";
import type { SourceDTO, Stage2 } from "@/domain/research";
import type { Note } from "@/domain/notes";
import {
  blocksFromRichDoc,
  blocksToRichDoc,
  createDefaultBlocks,
} from "@/features/research/document-model";

export function emptyRichDoc(): RichDoc {
  return blocksToRichDoc(createDefaultBlocks());
}

export function noteDocFromBlocks(blocks: readonly TipTapNode[]): RichDoc {
  return parseRichDoc(blocksToRichDoc(blocks));
}

export function notePlainText(doc: RichDoc): string {
  return plainTextFromRichDoc(doc);
}

export function noteBlocks(doc: RichDoc): TipTapNode[] {
  return blocksFromRichDoc(doc);
}

export function parseTagsInput(value: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of value.split(",")) {
    const tag = raw.trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag.slice(0, 48));
    if (tags.length >= 12) break;
  }
  return tags;
}

export function formatTagsInput(tags: readonly string[]): string {
  return tags.join(", ");
}

export function noteDraftStorageKey(
  workspaceId: UUID,
  userId: UUID,
  noteId: UUID,
): string {
  return `symposium.notes.draft.v1:${workspaceId}:${userId}:${noteId}`;
}

export const localNoteDraftSchema = z
  .object({
    baseVersion: z.number().int().min(1),
    title: z.string().max(160),
    content: z.unknown(),
    tags: z.array(z.string().max(48)).max(12),
    entities: z
      .array(z.object({ type: z.enum(["observation", "connection"]), id: z.string() }))
      .max(24)
      .optional(),
    savedAt: z.string(),
  })
  .strict();

export interface LocalNoteDraft {
  readonly baseVersion: number;
  readonly title: string;
  readonly content: RichDoc;
  readonly tags: readonly string[];
  readonly entities?: readonly EntityRef[];
  readonly savedAt: string;
}

export function serializeNoteDraft(draft: LocalNoteDraft): string {
  return JSON.stringify(draft);
}

export function parseNoteDraft(raw: string | null): LocalNoteDraft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    const parsed = parseContract(localNoteDraftSchema, value, "note draft");
    return {
      baseVersion: parsed.baseVersion,
      title: parsed.title,
      content: parseRichDoc(parsed.content),
      tags: parsed.tags,
      entities: parsed.entities as EntityRef[] | undefined,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function saveLocalNoteDraft(
  storage: Pick<Storage, "setItem"> | null | undefined,
  noteId: UUID,
  draft: LocalNoteDraft,
): void {
  if (!storage) return;
  try {
    storage.setItem(noteId, serializeNoteDraft(draft));
  } catch {
    // Local draft recovery is a progressive enhancement.
  }
}

export function loadLocalNoteDraft(
  storage: Pick<Storage, "getItem"> | null | undefined,
  noteId: UUID,
): LocalNoteDraft | null {
  if (!storage) return null;
  try {
    return parseNoteDraft(storage.getItem(noteId));
  } catch {
    return null;
  }
}

export function clearLocalNoteDraft(
  storage: Pick<Storage, "removeItem"> | null | undefined,
  noteId: UUID,
): void {
  if (!storage) return;
  try {
    storage.removeItem(noteId);
  } catch {
    // Ignore storage availability failures.
  }
}

export function noteUpdatedLabel(updatedAt: string): string {
  const date = new Date(updatedAt);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function isConflictError(error: unknown): boolean {
  return isSymposiumError(error) && error.code === "conflict";
}

export function noteErrorMessage(error: unknown): string {
  if (isSymposiumError(error)) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Please try again.";
}

/* ---------------------------------------------------------------------------
   Copy revealed Stage 2 research into a note with attribution
   ------------------------------------------------------------------------- */

function safeLinkHref(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return url;
  } catch {
    return null;
  }
}

function inlinesToTipTap(
  inlines: readonly RichInline[],
  sources: readonly SourceDTO[],
  sourceIds: readonly UUID[] = [],
): TipTapNode[] {
  const nodes: TipTapNode[] = [];
  for (const inline of inlines) {
    if (inline.type === "text") {
      const marks: TipTapMark[] = [];
      if (inline.bold) marks.push({ type: "bold" });
      if (inline.italic) marks.push({ type: "italic" });
      nodes.push({
        type: "text",
        text: inline.text,
        ...(marks.length > 0 ? { marks } : {}),
      });
    } else if (inline.type === "math_inline") {
      nodes.push({ type: "inlineMath", attrs: { latex: inline.latex } });
    } else if (inline.type === "entity_reference") {
      nodes.push({
        type: "entityReference",
        attrs: { entityRef: inline.entityRef, label: inline.label },
      });
    } else {
      const source = sources.find((candidate) => candidate.id === inline.sourceId);
      if (source) {
        const label = source.citationKey ?? source.title;
        const href = safeLinkHref(source.url);
        nodes.push({
          type: "text",
          text: `[${label}]`,
          ...(href
            ? {
                marks: [
                  { type: "link", attrs: { href, target: "_blank" } } as TipTapMark,
                ],
              }
            : {}),
        });
      }
    }
  }
  if (nodes.length === 0 && sourceIds.length > 0) {
    return citationInlines(sourceIds, sources);
  }
  return nodes;
}

function citationInlines(
  sourceIds: readonly UUID[],
  sources: readonly SourceDTO[],
): TipTapNode[] {
  const nodes: TipTapNode[] = [];
  for (const sourceId of sourceIds) {
    const source = sources.find((candidate) => candidate.id === sourceId);
    if (!source) continue;
    const label = source.citationKey ?? source.title;
    const href = safeLinkHref(source.url);
    nodes.push({
      type: "text",
      text: `[${label}]`,
      ...(href
        ? {
            marks: [
              { type: "link", attrs: { href, target: "_blank" } } as TipTapMark,
            ],
          }
        : {}),
    });
  }
  return nodes;
}

function paragraphNode(inlines: readonly TipTapNode[]): TipTapNode {
  return {
    type: "paragraph",
    ...(inlines.length > 0 ? { content: [...inlines] } : {}),
  };
}

function blocksToTipTap(
  content: RichBlocks,
  sources: readonly SourceDTO[],
): TipTapNode[] {
  const nodes: TipTapNode[] = [];
  for (const block of content.blocks) {
    nodes.push(...richBlockToTipTap(block, sources));
  }
  return nodes;
}

function richBlockToTipTap(
  block: RichBlock,
  sources: readonly SourceDTO[],
): TipTapNode[] {
  switch (block.type) {
    case "heading":
      return [
        {
          type: "heading",
          attrs: { level: block.level },
          content: [{ type: "text", text: block.text }],
        },
      ];
    case "paragraph": {
      const inlines = inlinesToTipTap(block.inlines, sources);
      return [paragraphNode(inlines)];
    }
    case "list":
      return [
        {
          type: block.ordered ? "orderedList" : "bulletList",
          ...(block.ordered ? { attrs: { start: 1 } } : {}),
          content: block.items.map((item) => ({
            type: "listItem",
            content: [paragraphNode(inlinesToTipTap(item, sources))],
          })),
        },
      ];
    case "math_block":
      return [{ type: "blockMath", attrs: { latex: block.latex } }];
    case "code":
      return [
        {
          type: "codeBlock",
          attrs: { language: block.language },
          ...(block.code
            ? { content: [{ type: "text", text: block.code }] }
            : {}),
        },
      ];
    case "table": {
      const rows: TipTapNode[] = [];
      if (block.headers.length > 0) {
        rows.push({
          type: "tableRow",
          content: block.headers.map((header) => ({
            type: "tableHeader",
            content: [paragraphNode([{ type: "text", text: header }])],
          })),
        });
      }
      for (const row of block.rows) {
        rows.push({
          type: "tableRow",
          content: row.map((cell) => ({
            type: "tableCell",
            content: [paragraphNode(inlinesToTipTap(cell, sources))],
          })),
        });
      }
      return rows.length > 0 ? [{ type: "table", content: rows }] : [paragraphNode([])];
    }
    case "quote": {
      const quoteNodes: TipTapNode[] = [
        {
          type: "blockquote",
          content: [paragraphNode(inlinesToTipTap(block.inlines, sources))],
        },
      ];
      if (block.sourceIds.length > 0) {
        quoteNodes.push(
          paragraphNode(citationInlines(block.sourceIds, sources)),
        );
      }
      return quoteNodes;
    }
    case "definition":
      return [
        paragraphNode([
          { type: "text", text: block.term, marks: [{ type: "bold" }] },
          { type: "text", text: ": " },
          ...inlinesToTipTap(block.explanation, sources),
        ]),
      ];
    case "callout":
      return [
        {
          type: "blockquote",
          content: [
            paragraphNode([
              { type: "text", text: block.label, marks: [{ type: "bold" }] },
            ]),
            ...block.blocks.flatMap((inner) => richBlockToTipTap(inner, sources)),
          ],
        },
      ];
    case "image":
      return [
        paragraphNode([
          { type: "text", text: `[Image: ${block.alt || "untitled"}]` },
        ]),
      ];
    case "entity_reference":
      return [
        paragraphNode([
          {
            type: "entityReference",
            attrs: { entityRef: block.entityRef, label: block.label },
          },
        ]),
      ];
  }
}

export interface Stage2NoteDraft {
  readonly title: string;
  readonly content: RichDoc;
  readonly tags: readonly string[];
  readonly entities: readonly EntityRef[];
  readonly plainText: string;
}

function truncateTitle(value: string): string {
  return value.length <= 160 ? value : `${value.slice(0, 157)}...`;
}

export function stage2ToNoteDraft(input: {
  readonly stage2: Stage2;
  readonly sources: readonly SourceDTO[];
  readonly entityRef: EntityRef;
  readonly entityTitle: string;
  readonly revisionNo: number | null;
  readonly copiedAt?: string;
}): Stage2NoteDraft {
  const { stage2, sources, entityRef, entityTitle, revisionNo } = input;
  const blocks: TipTapNode[] = [
    {
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: "Copied from revealed Stage 2 research" }],
    },
    paragraphNode([
      {
        type: "text",
        text: `Attribution: ${entityTitle} (${entityRef.type === "observation" ? "Observation" : "Connection"})`,
      },
    ]),
    paragraphNode([
      {
        type: "text",
        text: `Source revision: ${revisionNo !== null ? `#${revisionNo}` : "current revealed revision"}`,
      },
    ]),
  ];
  if (input.copiedAt) {
    blocks.push(
      paragraphNode([
        {
          type: "text",
          text: `Copied at: ${input.copiedAt}`,
        },
      ]),
    );
  }
  blocks.push(...blocksToTipTap(stage2.coreSolution, sources));
  blocks.push(...blocksToTipTap(stage2.mechanism, sources));
  for (const item of stage2.timeline) {
    blocks.push(
      {
        type: "heading",
        attrs: { level: 3 },
        content: [{ type: "text", text: item.period }],
      },
      ...blocksToTipTap(item.event, sources),
    );
  }
  if (stage2.originalBreakthrough) {
    blocks.push(...blocksToTipTap(stage2.originalBreakthrough, sources));
  }
  for (const content of [
    ...stage2.intermediateWorkarounds,
    ...stage2.modernDevelopments,
    ...stage2.limitations,
    ...stage2.crossDimensionalFraming,
  ]) {
    blocks.push(...blocksToTipTap(content, sources));
  }
  for (const claim of stage2.claims) {
    blocks.push(
      paragraphNode([
        {
          type: "text",
          text: `Claim (${claim.evidenceType.replace(/_/g, " ")} / ${claim.verification})`,
          marks: [{ type: "bold" }],
        },
      ]),
      ...blocksToTipTap(claim.text, sources),
    );
    if (claim.sourceIds.length > 0) {
      blocks.push(paragraphNode(citationInlines(claim.sourceIds, sources)));
    }
  }
  if (stage2.relationshipDetails) {
    for (const content of [
      ...stage2.relationshipDetails.sharedPrinciples,
      ...stage2.relationshipDetails.similarities,
      ...stage2.relationshipDetails.differences,
      ...stage2.relationshipDetails.analogyLimits,
    ]) {
      blocks.push(...blocksToTipTap(content, sources));
    }
    for (const evidence of stage2.relationshipDetails.evidence) {
      blocks.push(
        paragraphNode([
          { type: "text", text: "Evidence", marks: [{ type: "bold" }] },
        ]),
        ...blocksToTipTap(evidence.claim, sources),
      );
      if (evidence.sourceIds.length > 0) {
        blocks.push(paragraphNode(citationInlines(evidence.sourceIds, sources)));
      }
      if (evidence.caveat) {
        blocks.push(...blocksToTipTap(evidence.caveat, sources));
      }
    }
  }
  if (sources.length > 0) {
    blocks.push({
      type: "heading",
      attrs: { level: 3 },
      content: [{ type: "text", text: "Attributed sources" }],
    });
    blocks.push({
      type: "bulletList",
      content: sources.slice(0, 50).map((source) => {
        const href = safeLinkHref(source.url);
        const label = source.citationKey
          ? `${source.citationKey} — ${source.title}`
          : source.title;
        return {
          type: "listItem",
          content: [
            paragraphNode([
              {
                type: "text",
                text: label,
                ...(href
                  ? {
                      marks: [
                        {
                          type: "link",
                          attrs: { href, target: "_blank" },
                        } as TipTapMark,
                      ],
                    }
                  : {}),
              },
            ]),
          ],
        };
      }),
    });
  }
  const content = parseRichDoc(blocksToRichDoc(blocks));
  return {
    title: truncateTitle(`${entityTitle} — Stage 2 notes`),
    content,
    tags: ["stage-2-copy"],
    entities: [entityRef],
    plainText: plainTextFromRichDoc(content),
  };
}

export function noteToDraftPayload(note: Note) {
  return {
    baseVersion: note.version,
    title: note.title,
    content: note.content,
    tags: note.tags,
    entities: note.entities,
  };
}
