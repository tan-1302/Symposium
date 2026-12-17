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

  it("accepts a valid stored draft and rejects unknown or malformed shapes", () => {
    const valid = {
      schemaVersion: 1,
      title: "Draft hypothesis",
      type: "hypothesis",
      blocks: [{ type: "paragraph", content: [{ type: "text", text: "Body" }] }],
      savedAt: "2026-12-17T10:00:00.000Z",
    };
    const parsed = parseStoredResearchDraft(JSON.stringify(valid));
    expect(parsed).toEqual(valid);

    expect(parseStoredResearchDraft(null)).toBeNull();
    expect(parseStoredResearchDraft("{broken")).toBeNull();
    expect(
      parseStoredResearchDraft(JSON.stringify({ ...valid, schemaVersion: 2 })),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(JSON.stringify({ ...valid, type: "note" })),
    ).toBeNull();
    expect(
      parseStoredResearchDraft(JSON.stringify({ ...valid, blocks: "no" })),
    ).toBeNull();
  });
});
