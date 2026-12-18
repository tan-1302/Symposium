import type { EntityRef } from "@/domain/contracts";
import { UUID_PATTERN } from "@/domain/contracts";
import type { TipTapNode } from "@/domain/content";

import type { ResearchEntryType } from "@/features/research/document-model";
import { RESEARCH_ENTRY_TYPES } from "@/features/research/document-model";

const DRAFT_PREFIX = "symposium.research.draft.v1";

export interface ResearchDraftScope {
  readonly workspaceId: string;
  readonly userId: string;
  readonly entityRef: EntityRef;
  /** `new:<type>` or `edit:<entryId>` — the editor-local draft slot. */
  readonly draftStorageKey: string;
}

export interface StoredResearchDraft {
  readonly schemaVersion: 3;
  readonly draftId: string;
  /** Original workspace/actor/entity scope; validated against the draft key. */
  readonly workspaceId: string;
  readonly userId: string;
  readonly entityRef: EntityRef;
  /** Persisted research entry UUID once a creation has committed. */
  readonly entryId: string | null;
  readonly title: string;
  /** Research entry type. */
  readonly type: ResearchEntryType;
  readonly blocks: readonly TipTapNode[];
  readonly savedAt: string;
  /**
   * Last successfully committed record version. Null while no entry has been
   * created or when a legacy draft never recorded one.
   */
  readonly baseVersion: number | null;
  /**
   * Stable creation idempotency key retained across retries, reloads and the
   * create-to-edit identity transition.
   */
  readonly createIdempotencyKey: string | null;
  /** True when migrated from a legacy draft without concurrency metadata. */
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

function validEntityRef(value: unknown): value is EntityRef {
  return (
    isRecord(value) &&
    (value.type === "observation" || value.type === "connection") &&
    typeof value.id === "string" &&
    UUID_PATTERN.test(value.id)
  );
}

function sameEntityRef(a: EntityRef, b: EntityRef): boolean {
  return a.type === b.type && a.id === b.id;
}

function parseBaseVersion(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return value;
  }
  return undefined;
}

function parseCreateKey(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.length > 0) return value;
  return undefined;
}

function entryIdFromDraftStorageKey(draftStorageKey: string): string | null {
  if (!draftStorageKey.startsWith("edit:")) return null;
  const candidate = draftStorageKey.slice("edit:".length);
  return UUID_PATTERN.test(candidate) ? candidate : null;
}

/**
 * Parses current v3 drafts and migrates legacy v1/v2 drafts. Legacy drafts
 * derive workspace/actor/entity identity from their scoped key and never gain
 * an unverified base version; the editor must require explicit resolution
 * before applying them to an existing entry.
 */
export function parseStoredResearchDraft(
  raw: string | null,
  scope?: ResearchDraftScope,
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
      if (!scope) return null;
      return {
        schemaVersion: 3,
        draftId: "",
        workspaceId: scope.workspaceId,
        userId: scope.userId,
        entityRef: scope.entityRef,
        entryId: entryIdFromDraftStorageKey(scope.draftStorageKey),
        title: parsed.title,
        type: parsed.type as ResearchEntryType,
        blocks: parsed.blocks,
        savedAt: parsed.savedAt,
        baseVersion: null,
        createIdempotencyKey: null,
        legacy: true,
      };
    }

    if (parsed.schemaVersion === 2) {
      if (!scope) return null;
      const baseVersion = parseBaseVersion(parsed.baseVersion);
      if (baseVersion === undefined) return null;
      const createIdempotencyKey = parseCreateKey(parsed.createIdempotencyKey);
      if (createIdempotencyKey === undefined) return null;
      const entryId = entryIdFromDraftStorageKey(scope.draftStorageKey);
      return {
        schemaVersion: 3,
        draftId: typeof parsed.draftId === "string" ? parsed.draftId : "",
        workspaceId: scope.workspaceId,
        userId: scope.userId,
        entityRef: scope.entityRef,
        entryId,
        title: parsed.title,
        type: parsed.type as ResearchEntryType,
        blocks: parsed.blocks,
        savedAt: parsed.savedAt,
        baseVersion,
        createIdempotencyKey,
        legacy: parsed.legacy === true,
      };
    }

    if (parsed.schemaVersion !== 3) return null;

    if (
      typeof parsed.workspaceId !== "string" ||
      parsed.workspaceId.length === 0 ||
      typeof parsed.userId !== "string" ||
      parsed.userId.length === 0 ||
      !validEntityRef(parsed.entityRef)
    ) {
      return null;
    }
    if (
      scope &&
      (parsed.workspaceId !== scope.workspaceId ||
        parsed.userId !== scope.userId ||
        !sameEntityRef(parsed.entityRef, scope.entityRef))
    ) {
      return null;
    }

    let entryId: string | null = null;
    if (parsed.entryId !== null && parsed.entryId !== undefined) {
      if (typeof parsed.entryId !== "string" || !UUID_PATTERN.test(parsed.entryId)) {
        return null;
      }
      entryId = parsed.entryId;
    }
    const scopedEntryId = scope
      ? entryIdFromDraftStorageKey(scope.draftStorageKey)
      : null;
    if (scopedEntryId && entryId !== null && scopedEntryId !== entryId) {
      return null;
    }

    const baseVersion = parseBaseVersion(parsed.baseVersion);
    if (baseVersion === undefined) return null;
    const createIdempotencyKey = parseCreateKey(parsed.createIdempotencyKey);
    if (createIdempotencyKey === undefined) return null;

    return {
      schemaVersion: 3,
      draftId: typeof parsed.draftId === "string" ? parsed.draftId : "",
      workspaceId: parsed.workspaceId,
      userId: parsed.userId,
      entityRef: parsed.entityRef,
      entryId,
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

export function readResearchDraft(
  key: string,
  scope: ResearchDraftScope,
): StoredResearchDraft | null {
  if (typeof window === "undefined") return null;
  const expectedKey = researchDraftKey(
    scope.workspaceId,
    scope.userId,
    scope.entityRef,
    scope.draftStorageKey,
  );
  if (key !== expectedKey) return null;
  try {
    return parseStoredResearchDraft(window.localStorage.getItem(key), scope);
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
