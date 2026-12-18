import { describe, expect, it } from "vitest";

import type { EntityRef } from "@/domain/contracts";
import type { TipTapNode } from "@/domain/content";

import {
  parseStoredResearchDraft,
  researchDraftKey,
  type ResearchDraftScope,
  type StoredResearchDraft,
} from "@/features/research/draft-storage";

const WORKSPACE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER = "11111111-1111-4111-8111-111111111111";
const ENTRY_ID = "30000000-0000-4000-8000-000000000001";
const REF: EntityRef = {
  type: "observation",
  id: "10000000-0000-4000-8000-000000000011",
};
const NEW_SCOPE: ResearchDraftScope = {
  workspaceId: WORKSPACE,
  userId: USER,
  entityRef: REF,
  draftStorageKey: "new:hypothesis",
};
const EDIT_SCOPE: ResearchDraftScope = {
  workspaceId: WORKSPACE,
  userId: USER,
  entityRef: REF,
  draftStorageKey: `edit:${ENTRY_ID}`,
};

const BLOCKS: readonly TipTapNode[] = [
  { type: "paragraph", content: [{ type: "text", text: "Body" }] },
];

describe("research draft storage", () => {
  it("builds workspace, actor and entity scoped keys", () => {
    const key = researchDraftKey(WORKSPACE, USER, REF, "new:hypothesis");
    expect(key).toContain(WORKSPACE);
    expect(key).toContain(USER);
    expect(key).toContain("observation");
    expect(key).toContain(REF.id);
    expect(key.endsWith("new:hypothesis")).toBe(true);
  });

  it("round-trips a v3 draft with full creation and entry identity", () => {
    const valid: StoredResearchDraft = {
      schemaVersion: 3,
      draftId: "50000000-0000-4000-8000-000000000001",
      workspaceId: WORKSPACE,
      userId: USER,
      entityRef: REF,
      entryId: ENTRY_ID,
      title: "Draft hypothesis",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
      baseVersion: 3,
      createIdempotencyKey: "60000000-0000-4000-8000-000000000001",
      legacy: false,
    };
    expect(parseStoredResearchDraft(JSON.stringify(valid), NEW_SCOPE)).toEqual(
      valid,
    );
    expect(parseStoredResearchDraft(JSON.stringify(valid))).toEqual(valid);
    // A v3 edit-slot draft may explicitly carry no entry identity (for example
    // an explicitly confirmed Save-as-new draft) and must not be re-associated.
    expect(
      parseStoredResearchDraft(
        JSON.stringify({ ...valid, entryId: null }),
        EDIT_SCOPE,
      ),
    ).toEqual({ ...valid, entryId: null });
  });

  it("migrates v2 drafts without deleting content and preserves creation key", () => {
    const v2New = {
      schemaVersion: 2,
      draftId: "50000000-0000-4000-8000-000000000001",
      title: "New draft",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
      baseVersion: null,
      createIdempotencyKey: "60000000-0000-4000-8000-000000000001",
      legacy: false,
    };
    expect(parseStoredResearchDraft(JSON.stringify(v2New), NEW_SCOPE)).toEqual({
      schemaVersion: 3,
      draftId: "50000000-0000-4000-8000-000000000001",
      workspaceId: WORKSPACE,
      userId: USER,
      entityRef: REF,
      entryId: null,
      title: "New draft",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
      baseVersion: null,
      createIdempotencyKey: "60000000-0000-4000-8000-000000000001",
      legacy: false,
    });

    const v2Edit = {
      ...v2New,
      baseVersion: 4,
      createIdempotencyKey: null,
    };
    expect(parseStoredResearchDraft(JSON.stringify(v2Edit), EDIT_SCOPE)).toEqual({
      schemaVersion: 3,
      draftId: "50000000-0000-4000-8000-000000000001",
      workspaceId: WORKSPACE,
      userId: USER,
      entityRef: REF,
      entryId: ENTRY_ID,
      title: "New draft",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
      baseVersion: 4,
      createIdempotencyKey: null,
      legacy: false,
    });
  });

  it("migrates legacy v1 drafts as unverified conflict candidates", () => {
    const legacy = {
      schemaVersion: 1,
      title: "Legacy draft",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
    };
    expect(parseStoredResearchDraft(JSON.stringify(legacy), NEW_SCOPE)).toEqual({
      schemaVersion: 3,
      draftId: "",
      workspaceId: WORKSPACE,
      userId: USER,
      entityRef: REF,
      entryId: null,
      title: "Legacy draft",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
      baseVersion: null,
      createIdempotencyKey: null,
      legacy: true,
    });
    expect(parseStoredResearchDraft(JSON.stringify(legacy), EDIT_SCOPE)).toEqual({
      schemaVersion: 3,
      draftId: "",
      workspaceId: WORKSPACE,
      userId: USER,
      entityRef: REF,
      entryId: ENTRY_ID,
      title: "Legacy draft",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
      baseVersion: null,
      createIdempotencyKey: null,
      legacy: true,
    });
  });

  it("rejects unknown, malformed or cross-scope shapes without exposing drafts", () => {
    const valid: StoredResearchDraft = {
      schemaVersion: 3,
      draftId: "50000000-0000-4000-8000-000000000001",
      workspaceId: WORKSPACE,
      userId: USER,
      entityRef: REF,
      entryId: null,
      title: "Draft",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
      baseVersion: 1,
      createIdempotencyKey: "60000000-0000-4000-8000-000000000001",
      legacy: false,
    };
    expect(parseStoredResearchDraft(null)).toBeNull();
    expect(parseStoredResearchDraft("{broken")).toBeNull();
    expect(
      parseStoredResearchDraft(JSON.stringify({ ...valid, schemaVersion: 4 })),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(JSON.stringify({ ...valid, type: "note" })),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(JSON.stringify({ ...valid, blocks: "no" })),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(JSON.stringify({ ...valid, baseVersion: -1 })),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(
        JSON.stringify({ ...valid, createIdempotencyKey: 123 }),
      ),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(
        JSON.stringify({ ...valid, entryId: "not-a-uuid" }),
      ),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(
        JSON.stringify({ ...valid, workspaceId: "other-workspace" }),
        NEW_SCOPE,
      ),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(
        JSON.stringify({ ...valid, entityRef: { type: "observation", id: "10000000-0000-4000-8000-000000000099" } }),
        NEW_SCOPE,
      ),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(
        JSON.stringify({
          ...valid,
          entryId: "30000000-0000-4000-8000-000000000099",
        }),
        EDIT_SCOPE,
      ),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(
        JSON.stringify({
          schemaVersion: 2,
          title: "No scope",
          type: "hypothesis",
          blocks: BLOCKS,
          savedAt: "2026-12-17T10:00:00.000Z",
          baseVersion: null,
          createIdempotencyKey: null,
          legacy: false,
        }),
      ),
    ).toBeNull();
  });
});
