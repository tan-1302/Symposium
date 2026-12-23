import { describe, expect, it } from "vitest";

import type { SourceDTO, Stage2 } from "@/domain/research";
import {
  parseNoteDraft,
  parseTagsInput,
  serializeNoteDraft,
  stage2ToNoteDraft,
} from "@/features/notes/notes-model";

const entityRef = {
  type: "observation" as const,
  id: "10000000-0000-4000-8000-000000000005",
};

const sources: SourceDTO[] = [
  {
    id: "60000000-0000-4000-8000-000000000003",
    title: "Fourier analysis reference",
    url: "https://example.org/fourier",
    authors: ["A. Author"],
    publisher: "Demo Press",
    publishedAt: "2026-01-01T00:00:00.000Z",
    retrievedAt: "2026-01-02T00:00:00.000Z",
    sourceType: "web",
    snippet: "Safe source snippet.",
    visibility: "post_reveal",
    citationKey: "fourier-ref",
  },
];

const stage2: Stage2 = {
  schemaVersion: 1,
  coreSolution: {
    schemaVersion: 1,
    blocks: [
      { type: "heading", level: 2, text: "Core solution" },
      {
        type: "paragraph",
        inlines: [
          { type: "text", text: "The transform decomposes a signal. " },
          { type: "math_inline", latex: "\\hat{f}(\\xi)=\\int f(x)e^{-2\\pi i x\\xi}dx" },
          { type: "citation", sourceId: sources[0]!.id },
        ],
      },
    ],
  },
  mechanism: {
    schemaVersion: 1,
    blocks: [
      {
        type: "math_block",
        latex: "\\frac{d}{dx}x^2 = 2x + \\alpha_\\beta",
      },
      {
        type: "table",
        headers: ["Term", "Meaning"],
        rows: [[[{ type: "text", text: "\\omega" }], [{ type: "text", text: "frequency" }]]],
      },
    ],
  },
  timeline: [
    {
      period: "1822",
      event: {
        schemaVersion: 1,
        blocks: [
          {
            type: "paragraph",
            inlines: [{ type: "text", text: "Fourier published the heat treatise." }],
          },
        ],
      },
      sourceIds: [sources[0]!.id],
    },
  ],
  originalBreakthrough: null,
  intermediateWorkarounds: [
    {
      schemaVersion: 1,
      blocks: [
        {
          type: "code",
          language: "python",
          code: "def dft(x):\n    return x  # exact code preserved",
        },
      ],
    },
  ],
  modernDevelopments: [],
  limitations: [
    {
      schemaVersion: 1,
      blocks: [
        {
          type: "quote",
          inlines: [{ type: "text", text: "Convergence needs conditions." }],
          sourceIds: [sources[0]!.id],
        },
      ],
    },
  ],
  crossDimensionalFraming: [],
  claims: [
    {
      text: {
        schemaVersion: 1,
        blocks: [
          {
            type: "paragraph",
            inlines: [{ type: "text", text: "Linearity follows from the integral." }],
          },
        ],
      },
      sourceIds: [sources[0]!.id],
      evidenceType: "fact",
      verification: "supported",
    },
  ],
  sourceIds: [sources[0]!.id],
  relationshipDetails: {
    sharedPrinciples: [],
    similarities: [],
    differences: [],
    analogyLimits: [],
    evidence: [
      {
        claim: {
          schemaVersion: 1,
          blocks: [
            {
              type: "paragraph",
              inlines: [{ type: "text", text: "Frequency correspondence" }],
            },
          ],
        },
        sourceIds: [sources[0]!.id],
        caveat: {
          schemaVersion: 1,
          blocks: [
            {
              type: "paragraph",
              inlines: [{ type: "text", text: "Analogy limit caveat" }],
            },
          ],
        },
      },
    ],
  },
};

describe("FE-08 notes model and Stage 2 copy", () => {
  it("converts revealed Stage 2 content with attribution, exact LaTeX, source links and graph association", () => {
    const draft = stage2ToNoteDraft({
      stage2,
      sources,
      entityRef,
      entityTitle: "Fourier transform",
      revisionNo: 2,
      copiedAt: "2026-12-23T10:00:00.000Z",
    });
    expect(draft.title).toBe("Fourier transform — Stage 2 notes");
    expect(draft.tags).toEqual(["stage-2-copy"]);
    expect(draft.entities).toEqual([entityRef]);
    expect(draft.content.schemaVersion).toBe(1);
    type WalkNode = {
      type?: string;
      attrs?: Record<string, unknown>;
      text?: string;
      marks?: Array<{ type?: string; attrs?: Record<string, unknown> }>;
      content?: readonly WalkNode[];
    };
    const nodes: WalkNode[] = [];
    const walk = (node: WalkNode) => {
      nodes.push(node);
      for (const child of node.content ?? []) {
        walk(child);
      }
    };
    walk(draft.content.doc as WalkNode);
    const serialized = JSON.stringify(draft.content);
    expect(serialized).toContain("Copied from revealed Stage 2 research");
    expect(serialized).toContain("Attribution: Fourier transform (Observation)");
    expect(serialized).toContain("Source revision: #2");
    expect(
      nodes.some(
        (node) =>
          node.type === "inlineMath" &&
          node.attrs?.latex === "\\hat{f}(\\xi)=\\int f(x)e^{-2\\pi i x\\xi}dx",
      ),
    ).toBe(true);
    expect(
      nodes.some(
        (node) =>
          node.type === "blockMath" &&
          node.attrs?.latex === "\\frac{d}{dx}x^2 = 2x + \\alpha_\\beta",
      ),
    ).toBe(true);
    expect(
      nodes.some(
        (node) =>
          node.type === "text" &&
          node.text === "def dft(x):\n    return x  # exact code preserved",
      ),
    ).toBe(true);
    expect(
      nodes.some(
        (node) =>
          node.type === "text" &&
          node.marks?.some(
            (mark) =>
              mark.type === "link" &&
              mark.attrs?.href === "https://example.org/fourier",
          ),
      ),
    ).toBe(true);
    expect(serialized).toContain("fourier-ref");
    expect(serialized).not.toContain("<p>");
    // Entity references remain structured inline nodes.
    expect(serialized).not.toContain("\"type\":\"entityReference\"");
  });

  it("tracks entity reference nodes inside copied rich content", () => {
    const withEntity: Stage2 = {
      ...stage2,
      modernDevelopments: [
        {
          schemaVersion: 1,
          blocks: [
            {
              type: "entity_reference",
              entityRef,
              label: "Linked observation",
            },
          ],
        },
      ],
    };
    const draft = stage2ToNoteDraft({
      stage2: withEntity,
      sources,
      entityRef,
      entityTitle: "Fourier transform",
      revisionNo: null,
    });
    expect(JSON.stringify(draft.content)).toContain("\"type\":\"entityReference\"");
    expect(JSON.stringify(draft.content)).toContain("Linked observation");
  });

  it("normalizes tags and round-trips local draft payloads", () => {
    expect(parseTagsInput(" Analysis, analysis , math,,  ")).toEqual([
      "Analysis",
      "math",
    ]);
    const draft = {
      baseVersion: 3,
      title: "Draft title",
      content: {
        schemaVersion: 1 as const,
        doc: {
          type: "doc" as const,
          content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: "body" }] }],
        },
      },
      tags: ["analysis"],
      entities: [entityRef],
      savedAt: "2026-12-23T10:00:00.000Z",
    };
    const parsed = parseNoteDraft(serializeNoteDraft(draft));
    expect(parsed).toEqual(draft);
    expect(parseNoteDraft("{broken")).toBeNull();
  });
});
