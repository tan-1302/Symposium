import type { EntityRef } from "@/domain/contracts";
import type { ResearchEntry } from "@/domain/research";

import type { StoredResearchDraft } from "@/features/research/draft-storage";

export type DraftRecoveryConflictReason =
  | "stale"
  | "legacy"
  | "unresolved_new"
  | "identity_mismatch";

export interface DraftRecoveryConflict {
  readonly latest: ResearchEntry | null;
  readonly draftBaseVersion: number | null;
  readonly legacy: boolean;
  readonly reason: DraftRecoveryConflictReason;
}

export interface DraftRecoveryFacts {
  readonly draft: StoredResearchDraft;
  readonly entityRef: EntityRef;
  /** Authorized current stored entry matching the draft identity, if present. */
  readonly resolvedEntry: ResearchEntry | null;
  /** True when the identified row exists but cannot be safely displayed. */
  readonly entryUnavailable: boolean;
  /** Entry id known from the draft or from creation-key resolution. */
  readonly knownEntryId: string | null;
  /** The draft had no entry id and its creation key resolved to a committed entry. */
  readonly recoveredFromCreationKey: boolean;
  /** The draft had no entry id and its creation key was never consumed. */
  readonly creationUnused: boolean;
}

export type DraftRecoveryPlan =
  | { readonly kind: "new_entry" }
  | {
      readonly kind: "resume";
      readonly entry: ResearchEntry;
      readonly baseVersion: number;
    }
  | { readonly kind: "conflict"; readonly conflict: DraftRecoveryConflict }
  | { readonly kind: "deleted"; readonly entryId: string }
  | { readonly kind: "unavailable"; readonly entryId: string }
  | { readonly kind: "identity_mismatch" };

/**
 * Pure recovery decision for a stored draft. Never creates, deletes or rotates
 * anything: the editor applies explicit actions only after this classification.
 */
export function planDraftRecovery(
  facts: DraftRecoveryFacts,
): DraftRecoveryPlan {
  const { draft, entityRef, resolvedEntry } = facts;

  if (facts.creationUnused) {
    return { kind: "new_entry" };
  }

  if (facts.knownEntryId) {
    if (facts.entryUnavailable) {
      return { kind: "unavailable", entryId: facts.knownEntryId };
    }
    if (!resolvedEntry) {
      return { kind: "deleted", entryId: facts.knownEntryId };
    }
    const sameEntity =
      resolvedEntry.entityRef.type === entityRef.type &&
      resolvedEntry.entityRef.id === entityRef.id;
    if (!sameEntity || resolvedEntry.type !== draft.type) {
      return { kind: "identity_mismatch" };
    }

    const baseVersion = draft.baseVersion;
    if (baseVersion !== null && baseVersion === resolvedEntry.version) {
      return {
        kind: "resume",
        entry: resolvedEntry,
        baseVersion: resolvedEntry.version,
      };
    }
    if (
      draft.entryId === null &&
      facts.recoveredFromCreationKey &&
      resolvedEntry.version === 1
    ) {
      return { kind: "resume", entry: resolvedEntry, baseVersion: 1 };
    }

    if (
      draft.entryId === null &&
      facts.recoveredFromCreationKey &&
      baseVersion === null
    ) {
      return {
        kind: "conflict",
        conflict: {
          latest: resolvedEntry,
          draftBaseVersion: 1,
          legacy: false,
          reason: "stale",
        },
      };
    }

    return {
      kind: "conflict",
      conflict: {
        latest: resolvedEntry,
        draftBaseVersion: baseVersion,
        legacy: draft.legacy || baseVersion === null,
        reason: draft.legacy || baseVersion === null ? "legacy" : "stale",
      },
    };
  }

  return {
    kind: "conflict",
    conflict: {
      latest: null,
      draftBaseVersion: draft.baseVersion,
      legacy: true,
      reason: "unresolved_new",
    },
  };
}
