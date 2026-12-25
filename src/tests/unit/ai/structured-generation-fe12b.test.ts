import { describe, expect, it } from "vitest";

import { generateConnection, generateObservation } from "@/server/ai/structured-generation";

const blocks = {
  schemaVersion: 1,
  blocks: [
    {
      type: "paragraph",
      inlines: [{ type: "text", text: "Test research paragraph." }],
    },
  ],
};

const stage1 = {
  schemaVersion: 1,
  originators: [{ name: "Ada Lovelace", context: blocks, sourceIds: [] }],
  historicalPeriod: null,
  originalContext: blocks,
  significance: blocks,
  bottleneck: blocks,
  problemStatement: blocks,
  investigationQuestions: [blocks],
  sourceIds: [],
};

const stage2 = {
  schemaVersion: 1,
  coreSolution: blocks,
  mechanism: blocks,
  timeline: [{ period: "1843", event: blocks, sourceIds: [] }],
  originalBreakthrough: blocks,
  intermediateWorkarounds: [blocks],
  modernDevelopments: [blocks],
  limitations: [blocks],
  crossDimensionalFraming: [blocks],
  claims: [],
  sourceIds: [],
};

describe("FE-12B AI-02 worker-facing normalization", () => {
  it("propagates the selected model and strips relationshipDetails from observations", async () => {
    const requests: { model: string }[] = [];
    const provider = {
      name: "groq" as const,
      async generate(request: { model: string }) {
        requests.push({ model: request.model });
        return {
          content: JSON.stringify({
            title: "Observation",
            safeSummary: "Summary",
            verification: "supported",
            stage1,
            stage2: { ...stage2, relationshipDetails: null },
            sources: [],
          }),
          model: request.model,
          usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
        };
      },
    };

    const result = await generateObservation(
      { provider, model: "openai/gpt-oss-20b", maxRepairAttempts: 1 },
      { topic: "Thin-film interference" },
    );
    expect(requests).toEqual([{ model: "openai/gpt-oss-20b" }]);
    expect(result.stage2).not.toHaveProperty("relationshipDetails");
  });

  it("attaches complete relationshipDetails for connection research", async () => {
    const provider = {
      name: "groq" as const,
      async generate(request: { model: string }) {
        return {
          content: JSON.stringify({
            title: "Connection",
            safeSummary: "Summary",
            sharedPrinciples: [blocks],
            similarities: ["Shared math"],
            differences: [blocks],
            evidence: [
              {
                claim: "A claim",
                sourceIds: [],
                caveat: "Context matters",
              },
            ],
            analogyLimits: [blocks],
            verification: "partial",
            stage1,
            stage2: { ...stage2, relationshipDetails: null },
            sources: [],
          }),
          model: request.model,
          usage: { promptTokens: 120, completionTokens: 60, totalTokens: 180 },
        };
      },
    };

    const result = await generateConnection(
      { provider, model: "openai/gpt-oss-120b", maxRepairAttempts: 1 },
      "Connect two observations",
      ["20000000-0000-4000-8000-000000000001", "20000000-0000-4000-8000-000000000002"],
      ["Observation A", "Observation B"],
    );
    const details = result.stage2.relationshipDetails;
    expect(details).toBeDefined();
    expect(details?.sharedPrinciples).toHaveLength(1);
    expect(details?.similarities).toHaveLength(1);
    expect(details?.similarities[0]).toMatchObject({ schemaVersion: 1 });
    expect(details?.evidence).toHaveLength(1);
    expect(details?.evidence[0]?.claim).toMatchObject({ schemaVersion: 1 });
    expect(details?.evidence[0]?.caveat).toMatchObject({ schemaVersion: 1 });
  });
});
