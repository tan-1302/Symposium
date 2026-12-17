import { describe, expect, it } from "vitest";

import type { EntityRef } from "@/domain/contracts";

import {
  parseStoredResearchDraft,
  researchDraftKey,
} from "@/features/research/draft-storage";

const REF: EntityRef = {
  type: "observation",
  id: "10000000-0000-4000-8000-000000000011",
};

const BLOCKS = [
  { type: "paragraph", content: [{ type: "text", text: "Body" }] },
];

describe("research draft storage", () => {
  it("builds workspace, actor and entity scoped keys", () => {
    const key = researchDraftKey(
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "11111111-1111-4111-8111-111111111111",
      REF,
      "new:hypothesis",
    );
    expect(key).toContain("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    expect(key).toContain("11111111-1111-4111-8111-111111111111");
    expect(key).toContain("observation");
    expect(key).toContain("10000000-0000-4000-8000-000000000011");
    expect(key.endsWith("new:hypothesis")).toBe(true);
  });

  it("round-trips a v2 draft with base version and creation idempotency key", () => {
    const valid = {
      schemaVersion: 2,
      draftId: "50000000-0000-4000-8000-000000000001",
      title: "Draft hypothesis",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
      baseVersion: 3,
      createIdempotencyKey: null,
      legacy: false,
    };
    expect(parseStoredResearchDraft(JSON.stringify(valid))).toEqual(valid);

    const createDraft = {
      ...valid,
      baseVersion: null,
      createIdempotencyKey: "60000000-0000-4000-8000-000000000001",
    };
    expect(parseStoredResearchDraft(JSON.stringify(createDraft))).toEqual(
      createDraft,
    );
  });

  it("safely parses legacy v1 drafts without a base version as conflict candidates", () => {
    const legacy = {
      schemaVersion: 1,
      title: "Legacy draft",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
    };
    expect(parseStoredResearchDraft(JSON.stringify(legacy))).toEqual({
      schemaVersion: 2,
      draftId: "",
      title: "Legacy draft",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
      baseVersion: null,
      createIdempotencyKey: null,
      legacy: true,
    });
  });

  it("rejects unknown or malformed shapes", () => {
    const valid = {
      schemaVersion: 2,
      draftId: "50000000-0000-4000-8000-000000000001",
      title: "Draft",
      type: "hypothesis",
      blocks: BLOCKS,
      savedAt: "2026-12-17T10:00:00.000Z",
      baseVersion: 1,
      createIdempotencyKey: null,
      legacy: false,
    };
    expect(parseStoredResearchDraft(null)).toBeNull();
    expect(parseStoredResearchDraft("{broken")).toBeNull();
    expect(
      parseStoredResearchDraft(JSON.stringify({ ...valid, schemaVersion: 3 })),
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
  });
});
