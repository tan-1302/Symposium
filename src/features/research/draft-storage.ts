import type { EntityRef } from "@/domain/contracts";
import type { TipTapNode } from "@/domain/content";

import type { ResearchEntryType } from "@/features/research/document-model";
import { RESEARCH_ENTRY_TYPES } from "@/features/research/document-model";

const DRAFT_PREFIX = "symposium.research.draft.v1";

export interface StoredResearchDraft {
  readonly schemaVersion: 2;
  readonly draftId: string;
  readonly title: string;
  readonly type: ResearchEntryType;
  readonly blocks: readonly TipTapNode[];
  readonly savedAt: string;
  /** Version the draft edits were based on; null for new entries or legacy drafts. */
  readonly baseVersion: number | null;
  /** Stable idempotency key for repository autosave/save of a new entry. */
  readonly createIdempotencyKey: string | null;
  /** True when parsed from a legacy v1 draft without base/concurrency metadata. */
  readonly legacy: boolean;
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

function validBlocks(value: unknown): value is readonly TipTapNode[] {
  return (
    Array.isArray(value) &&
    value.every((block) => isRecord(block) && typeof block.type === "string")
  );
}

/**
 * Parses both current v2 drafts and legacy v1 drafts. Legacy drafts never
 * claim a base version: the editor must treat them as unverified conflicts for
 * existing entries instead of silently applying them to the latest record.
 */
export function parseStoredResearchDraft(
  raw: string | null,
): StoredResearchDraft | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (typeof parsed.title !== "string") return null;
    if (typeof parsed.savedAt !== "string") return null;
    if (
      typeof parsed.type !== "string" ||
      !(RESEARCH_ENTRY_TYPES as readonly string[]).includes(parsed.type)
    ) {
      return null;
    }
    if (!validBlocks(parsed.blocks)) return null;

    if (parsed.schemaVersion === 1) {
      return {
        schemaVersion: 2,
        draftId: "",
        title: parsed.title,
        type: parsed.type as ResearchEntryType,
        blocks: parsed.blocks,
        savedAt: parsed.savedAt,
        baseVersion: null,
        createIdempotencyKey: null,
        legacy: true,
      };
    }

    if (parsed.schemaVersion !== 2) return null;

    const baseVersion =
      parsed.baseVersion === null
        ? null
        : typeof parsed.baseVersion === "number" &&
            Number.isInteger(parsed.baseVersion) &&
            parsed.baseVersion > 0
          ? parsed.baseVersion
          : undefined;
    if (baseVersion === undefined) return null;

    const createIdempotencyKey =
      parsed.createIdempotencyKey === null ||
      parsed.createIdempotencyKey === undefined
        ? null
        : typeof parsed.createIdempotencyKey === "string" &&
            parsed.createIdempotencyKey.length > 0
          ? parsed.createIdempotencyKey
          : undefined;
    if (createIdempotencyKey === undefined) return null;

    return {
      schemaVersion: 2,
      draftId: typeof parsed.draftId === "string" ? parsed.draftId : "",
      title: parsed.title,
      type: parsed.type as ResearchEntryType,
      blocks: parsed.blocks,
      savedAt: parsed.savedAt,
      baseVersion,
      createIdempotencyKey,
      legacy: parsed.legacy === true,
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
