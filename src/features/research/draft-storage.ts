import type { EntityRef } from "@/domain/contracts";
import type { TipTapNode } from "@/domain/content";

import type { ResearchEntryType } from "@/features/research/document-model";
import { RESEARCH_ENTRY_TYPES } from "@/features/research/document-model";

const DRAFT_PREFIX = "symposium.research.draft.v1";

export interface StoredResearchDraft {
  readonly schemaVersion: 1;
  readonly title: string;
  readonly type: ResearchEntryType;
  readonly blocks: readonly TipTapNode[];
  readonly savedAt: string;
}

export function researchDraftKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
  draftKey: string,
): string {
  return [
    DRAFT_PREFIX,
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
    draftKey,
  ].join(":");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseStoredResearchDraft(
  raw: string | null,
): StoredResearchDraft | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.schemaVersion !== 1) return null;
    if (typeof parsed.title !== "string") return null;
    if (typeof parsed.savedAt !== "string") return null;
    if (
      typeof parsed.type !== "string" ||
      !(RESEARCH_ENTRY_TYPES as readonly string[]).includes(parsed.type)
    ) {
      return null;
    }
    if (!Array.isArray(parsed.blocks)) return null;
    if (!parsed.blocks.every((block) => isRecord(block) && typeof block.type === "string")) {
      return null;
    }
    return {
      schemaVersion: 1,
      title: parsed.title,
      type: parsed.type as ResearchEntryType,
      blocks: parsed.blocks as TipTapNode[],
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function readResearchDraft(key: string): StoredResearchDraft | null {
  if (typeof window === "undefined") return null;
  try {
    return parseStoredResearchDraft(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function writeResearchDraft(key: string, draft: StoredResearchDraft): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Draft persistence is best-effort; in-memory state still preserves edits.
  }
}

export function clearResearchDraft(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}
