import { describe, expect, it } from "vitest";

import type { EntityRef } from "@/domain/contracts";
import type { RichDoc } from "@/domain/content";
import type { ResearchEntry } from "@/domain/research";
import type { StoredResearchDraft } from "@/features/research/draft-storage";
import { planDraftRecovery } from "@/features/research/draft-recovery";

const REF: EntityRef = {
  type: "observation",
  id: "10000000-0000-4000-8000-000000000011",
};
const OTHER_REF: EntityRef = {
  type: "observation",
  id: "10000000-0000-4000-8000-000000000012",
};
const ENTRY_ID = "30000000-0000-4000-8000-000000000001";

const doc: RichDoc = {
  schemaVersion: 1,
  doc: {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Body" }] }],
  },
};

function entry(overrides: Partial<ResearchEntry> = {}): ResearchEntry {
  return {
    id: ENTRY_ID,
    entityRef: REF,
    type: "hypothesis",
    content: doc,
    version: 1,
    createdAt: "2026-12-17T10:00:00.000Z",
    updatedAt: "2026-12-17T10:00:00.000Z",
    title: "Entry",
    ...overrides,
  };
}

function draft(overrides: Partial<StoredResearchDraft> = {}): StoredResearchDraft {
  return {
    schemaVersion: 3,
    draftId: "50000000-0000-4000-8000-000000000001",
    workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    userId: "11111111-1111-4111-8111-111111111111",
    entityRef: REF,
    entryId: ENTRY_ID,
    title: "Entry",
    type: "hypothesis",
    blocks: [{ type: "paragraph", content: [{ type: "text", text: "Body" }] }],
    savedAt: "2026-12-17T10:05:00.000Z",
    baseVersion: 1,
    createIdempotencyKey: "60000000-0000-4000-8000-000000000001",
    legacy: false,
    ...overrides,
  };
}

const baseFacts = {
  entityRef: REF,
  resolvedEntry: null as ResearchEntry | null,
  entryUnavailable: false,
  knownEntryId: ENTRY_ID as string | null,
  recoveredFromCreationKey: false,
  creationUnused: false,
};

describe("draft recovery planning", () => {
  it("resumes the original entry when persisted base and stored version match", () => {
    const plan = planDraftRecovery({
      ...baseFacts,
      draft: draft({ baseVersion: 2 }),
      resolvedEntry: entry({ version: 2 }),
    });
    expect(plan).toMatchObject({ kind: "resume", baseVersion: 2 });
    if (plan.kind === "resume") expect(plan.entry.id).toBe(ENTRY_ID);
  });

  it("requires explicit resolution for stale drafts and preserves newer stored content", () => {
    const latest = entry({ version: 3, title: "Newer" });
    const plan = planDraftRecovery({
      ...baseFacts,
      draft: draft({ baseVersion: 1 }),
      resolvedEntry: latest,
    });
    expect(plan).toEqual({
      kind: "conflict",
      conflict: {
        latest,
        draftBaseVersion: 1,
        legacy: false,
        reason: "stale",
      },
    });
  });

  it("treats missing base versions and legacy drafts as explicit conflicts", () => {
    const legacyPlan = planDraftRecovery({
      ...baseFacts,
      draft: draft({ baseVersion: null, legacy: true }),
      resolvedEntry: entry({ version: 1 }),
    });
    expect(legacyPlan).toMatchObject({
      kind: "conflict",
      conflict: { legacy: true, reason: "legacy" },
    });
    const missingBasePlan = planDraftRecovery({
      ...baseFacts,
      draft: draft({ baseVersion: null, legacy: false }),
      resolvedEntry: entry({ version: 1 }),
    });
    expect(missingBasePlan).toMatchObject({
      kind: "conflict",
      conflict: { legacy: true, reason: "legacy" },
    });
  });

  it("recovers a committed creation when no identity was persisted and version is still 1", () => {
    const created = entry({ version: 1 });
    const plan = planDraftRecovery({
      ...baseFacts,
      draft: draft({ entryId: null, baseVersion: null }),
      resolvedEntry: created,
      recoveredFromCreationKey: true,
      knownEntryId: ENTRY_ID,
    });
    expect(plan).toEqual({ kind: "resume", entry: created, baseVersion: 1 });
  });

  it("conflicts when a creation recovered by key has already advanced", () => {
    const latest = entry({ version: 2 });
    const plan = planDraftRecovery({
      ...baseFacts,
      draft: draft({ entryId: null, baseVersion: null }),
      resolvedEntry: latest,
      recoveredFromCreationKey: true,
      knownEntryId: ENTRY_ID,
    });
    expect(plan).toEqual({
      kind: "conflict",
      conflict: {
        latest,
        draftBaseVersion: 1,
        legacy: false,
        reason: "stale",
      },
    });
  });

  it("continues as a new entry when the creation key was never consumed", () => {
    expect(
      planDraftRecovery({
        ...baseFacts,
        draft: draft({ entryId: null, baseVersion: null }),
        resolvedEntry: null,
        knownEntryId: null,
        creationUnused: true,
      }),
    ).toEqual({ kind: "new_entry" });
  });

  it("never resurrects deleted or unavailable entries", () => {
    expect(
      planDraftRecovery({
        ...baseFacts,
        draft: draft(),
        resolvedEntry: null,
      }),
    ).toEqual({ kind: "deleted", entryId: ENTRY_ID });
    expect(
      planDraftRecovery({
        ...baseFacts,
        draft: draft(),
        resolvedEntry: null,
        entryUnavailable: true,
      }),
    ).toEqual({ kind: "unavailable", entryId: ENTRY_ID });
  });

  it("does not apply drafts across entities or entry types", () => {
    expect(
      planDraftRecovery({
        ...baseFacts,
        draft: draft({ entityRef: OTHER_REF }),
        resolvedEntry: entry({ entityRef: OTHER_REF }),
      }),
    ).toEqual({ kind: "identity_mismatch" });
    expect(
      planDraftRecovery({
        ...baseFacts,
        draft: draft({ type: "investigation" }),
        resolvedEntry: entry({ type: "hypothesis" }),
      }),
    ).toEqual({ kind: "identity_mismatch" });
  });

  it("presents an explicit unresolved state for legacy new drafts without identity or key", () => {
    expect(
      planDraftRecovery({
        ...baseFacts,
        draft: draft({
          entryId: null,
          baseVersion: null,
          createIdempotencyKey: null,
          legacy: true,
        }),
        resolvedEntry: null,
        knownEntryId: null,
      }),
    ).toEqual({
      kind: "conflict",
      conflict: {
        latest: null,
        draftBaseVersion: null,
        legacy: true,
        reason: "unresolved_new",
      },
    });
  });
});
