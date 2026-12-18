import { describe, expect, it } from "vitest";

import { richDocFromPlainText } from "@/domain/content";
import type { GraphSnapshot } from "@/domain/graph";
import type { ResearchEntry, RevisionSummary } from "@/domain/research";
import { richDocSchema } from "@/domain/content";

import {
  buildRelatedRelationships,
  findRevision,
  formatIsoDate,
  groupResearchEntries,
  revisionStage1Label,
  revisionStage2Label,
  revealStateLabel,
} from "@/features/observations/workspace-model";

const T = "2026-12-15T09:00:00.000Z";
const LIGHT = "10000000-0000-4000-8000-000000000001";
const MUSIC = "10000000-0000-4000-8000-000000000002";
const SELF = "10000000-0000-4000-8000-000000000011";
const REL_A = "20000000-0000-4000-8000-000000000001";
const REL_B = "30000000-0000-4000-8000-000000000001";
const LAYOUT = "40000000-0000-4000-8000-000000000001";

const snapshot: GraphSnapshot = {
  nodes: [
    {
      id: LIGHT,
      kind: "observation",
      origin: "ai_generated",
      title: "Light",
      safeSummary: "Light summary",
      dimension: "physics",
      tags: ["optics"],
      linkCount: 2,
      status: "ready",
    },
    {
      id: MUSIC,
      kind: "observation",
      origin: "manual",
      title: "Music",
      safeSummary: "Music summary",
      dimension: "arts",
      tags: [],
      linkCount: 1,
      status: "ready",
    },
    {
      id: SELF,
      kind: "self-observation",
      origin: "self_observation",
      title: "A private thought",
      safeSummary: "Thought summary",
      dimension: "physics",
      tags: [],
      linkCount: 1,
      status: "draft",
    },
  ],
  relationships: [
    {
      id: REL_A,
      kind: "connection",
      title: "Shared wave mathematics",
      safeSummary: "Both use frequency.",
      memberIds: [LIGHT, MUSIC],
      status: "ready",
    },
    {
      id: REL_B,
      kind: "self-string",
      title: null,
      safeSummary: "A personal bridge.",
      memberIds: [SELF, LIGHT],
      status: "draft",
    },
  ],
  layout: {
    id: LAYOUT,
    viewKey: "canvas",
    positions: {},
    viewport: { x: 0, y: 0, zoom: 1 },
    version: 1,
    updatedAt: T,
  },
  counts: { nodes: 3, relationships: 2 },
  nextCursor: null,
};

function entry(
  id: string,
  type: ResearchEntry["type"],
  updatedAt: string,
  content: ResearchEntry["content"],
): ResearchEntry {
  return {
    id,
    entityRef: { type: "observation", id: LIGHT },
    type,
    content,
    version: 1,
    createdAt: T,
    updatedAt,
    title: `${type} ${id}`,
  };
}

describe("observation workspace model", () => {
  it("builds related relationship groups with other member entities", () => {
    const groups = buildRelatedRelationships(snapshot, LIGHT);
    expect(groups.map((group) => group.title)).toEqual([
      "Shared wave mathematics",
      "Untitled self-string",
    ]);
    expect(groups[0]?.relatedEntities[0]?.title).toBe("Music");
    expect(groups[0]?.relatedEntities[0]?.dimensionLabel).toBe("Arts");
    expect(groups[1]?.kindLabel).toBe("Self-String");
    expect(groups[1]?.relatedEntities[0]?.kindLabel).toBe("Self-Observation");
    expect(buildRelatedRelationships(null, LIGHT)).toEqual([]);
  });

  it("groups research entries by type and detects mathematical entries", () => {
    const mathDoc = richDocSchema.parse({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [{ type: "blockMath", attrs: { latex: "E = mc^2" } }],
      },
    });
    const entries = [
      entry(
        "70000000-0000-4000-8000-000000000001",
        "hypothesis",
        "2026-12-15T10:00:00.000Z",
        richDocFromPlainText("Hypothesis text"),
      ),
      entry(
        "70000000-0000-4000-8000-000000000002",
        "investigation",
        "2026-12-15T11:00:00.000Z",
        mathDoc,
      ),
      entry(
        "70000000-0000-4000-8000-000000000003",
        "raw_thought",
        "2026-12-15T09:00:00.000Z",
        richDocFromPlainText("Reflection"),
      ),
    ];

    const groups = groupResearchEntries(entries);
    expect(groups.hypotheses).toHaveLength(1);
    expect(groups.investigations).toHaveLength(1);
    expect(groups.reflections).toHaveLength(1);
    expect(groups.mathematical).toHaveLength(1);
    expect(groups.mathematical[0]?.type).toBe("investigation");
    expect(groups.all.map((item) => item.updatedAt)).toEqual([
      "2026-12-15T11:00:00.000Z",
      "2026-12-15T10:00:00.000Z",
      "2026-12-15T09:00:00.000Z",
    ]);
  });

  it("formats dates deterministically and labels safe revision metadata", () => {
    expect(formatIsoDate("2026-12-15T09:00:00.000Z")).toBe("Dec 15, 2026");
    expect(formatIsoDate(null)).toBe("Unknown");

    const revisions: RevisionSummary[] = [
      {
        id: LAYOUT,
        revisionNo: 2,
        schemaVersion: 1,
        createdAt: T,
        stage1Available: true,
        stage2State: "locked",
      },
    ];
    expect(findRevision(revisions, LAYOUT)?.revisionNo).toBe(2);
    expect(findRevision(revisions, null)).toBeUndefined();
    expect(revealStateLabel("locked")).toBe("Locked");
    expect(revealStateLabel("not_generated")).toBe("Not generated");
    expect(revisionStage1Label(true)).toBe("Stage 1 available");
    expect(revisionStage2Label("revealed")).toBe("Stage 2 revealed");
  });
});
