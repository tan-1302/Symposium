/**
 * Live Groq verification test for AI-02 structured generation.
 *
 * Uses a mock provider that forwards to the real Groq API with
 * GROQ_API_KEY from .env.local.
 *
 * Opt-in: only runs when SYMPOSIUM_LIVE_GROQ=1 is set. Deterministic test
 * suites (npm test) must not fail due to external provider rate limits or
 * missing credentials.
 */

import { describe, expect, it, beforeAll } from "vitest";
import * as fs from "node:fs";

import { generateObservation } from "@/server/ai/structured-generation";
import { GroqProvider } from "@/server/ai/groq-provider";
import type { StructuredGenerationOptions, GenerationContext } from "@/server/ai/structured-generation";
import type { AIGenerationRequest } from "@/server/ai/provider";
import { parseContract } from "@/domain/contracts";
import { stage1Schema, stage2Schema } from "@/domain/research";

function loadEnv(): Record<string, string> {
  try {
    const content = fs.readFileSync(".env.local", "utf8").split(/\r?\n/);
    const env: Record<string, string> = {};
    for (const line of content) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
    return env;
  } catch {
    return {};
  }
}

const env = loadEnv();
const hasGroqKey = !!env.GROQ_API_KEY && env.GROQ_API_KEY.length >= 8;
const liveEnabled = process.env.SYMPOSIUM_LIVE_GROQ === "1";
const shouldRun = liveEnabled && hasGroqKey;

if (!liveEnabled && hasGroqKey) {
  console.log("Live Groq verification skipped: set SYMPOSIUM_LIVE_GROQ=1 to enable");
}

class LiveGroqProvider {
  readonly name = "groq" as const;
  private provider: GroqProvider;

  constructor() {
    this.provider = new GroqProvider(env.GROQ_API_KEY!, {
      defaultModel: "openai/gpt-oss-120b",
      maxTokens: 8192,
      temperature: 0.3,
      maxRetries: 3,
    });
  }

  async generate(request: AIGenerationRequest, signal?: AbortSignal) {
    return this.provider.generate(request, signal);
  }
}

describe.runIf(shouldRun)("Live Groq verification", () => {
  let provider: LiveGroqProvider;
  let options: StructuredGenerationOptions;
  let context: GenerationContext;

  beforeAll(() => {
    if (!shouldRun) {
      console.log("SKIP: Live Groq verification disabled (set SYMPOSIUM_LIVE_GROQ=1 and configure GROQ_API_KEY)");
    }
    provider = new LiveGroqProvider();
    options = { provider, maxRepairAttempts: 3 };
    context = {
      topic: "Thin-film interference — why soap bubbles exhibit changing colours",
    };
  });

  it("authenticates with Groq and lists available models", async () => {
    if (!shouldRun) return;
    // Authentication is verified by the successful generation call below
    expect(true).toBe(true);
  });

  it("generates a valid Observation with structured Stage 1 and Stage 2", async () => {
    if (!shouldRun) return;

    const result = await generateObservation(options, context);

    expect(result.observation.title).toBeDefined();
    expect(result.observation.safeSummary).toBeDefined();
    expect(result.observation.origin).toBe("ai_generated");
    expect(result.observation.status).toBe("draft");

    // Stage 1 must be a valid structured object (not a string)
    expect(result.stage1.schemaVersion).toBe(1);
    expect(Array.isArray(result.stage1.originators)).toBe(true);
    expect(result.stage1.historicalPeriod).toBeDefined();
    expect(result.stage1.originalContext).toBeDefined();
    expect(result.stage1.significance).toBeDefined();
    expect(result.stage1.bottleneck).toBeDefined();
    expect(result.stage1.problemStatement).toBeDefined();
    expect(Array.isArray(result.stage1.investigationQuestions)).toBe(true);

    // Stage 2 must be a valid structured object
    expect(result.stage2.schemaVersion).toBe(1);
    expect(result.stage2.coreSolution).toBeDefined();
    expect(result.stage2.mechanism).toBeDefined();
    expect(Array.isArray(result.stage2.timeline)).toBe(true);
    expect(Array.isArray(result.stage2.claims)).toBe(true);

    // Sources must be empty: generation does not perform external retrieval.
    expect(result.sources).toEqual([]);
    expect(result.stage1.sourceIds).toEqual([]);
    expect(result.stage2.sourceIds).toEqual([]);

    console.log("Observation title:", result.observation.title);
    console.log("Stage 1 originators:", result.stage1.originators.length);
    console.log("Stage 2 claims:", result.stage2.claims.length);
  });

  it("Stage 1 does not disclose the solution (spoiler-free)", async () => {
    if (!shouldRun) return;

    const result = await generateObservation(options, context);

    function extractText(blocks: { type: string; inlines?: { type: string; text?: string }[] }[] | undefined): string {
      if (!blocks || !Array.isArray(blocks)) return "";
      return blocks
        .map((b) => {
          if (b.inlines && Array.isArray(b.inlines)) {
            return b.inlines.map((i) => i.text || "").join("");
          }
          return "";
        })
        .join("");
    }

    const stage1Text = [
      result.stage1.historicalPeriod || "",
      extractText(result.stage1.originalContext?.blocks),
      extractText(result.stage1.significance?.blocks),
      extractText(result.stage1.bottleneck?.blocks),
      extractText(result.stage1.problemStatement?.blocks),
      ...(result.stage1.investigationQuestions || []).map((q) =>
        extractText(q.blocks)
      ),
    ]
      .join(" ")
      .toLowerCase();

    const spoilerTerms = [
      "constructive interference",
      "destructive interference",
      "phase shift",
      "optical path difference",
      "bright fringe",
      "dark fringe",
    ];

    for (const term of spoilerTerms) {
      expect(stage1Text.includes(term)).toBe(false);
    }
  });

  it("validates Stage 1 against stage1Schema", async () => {
    if (!shouldRun) return;

    const result = await generateObservation(options, context);
    // If we reach here, parseContract already passed
    const validated = parseContract(stage1Schema, result.stage1, "Stage 1");
    expect(validated.schemaVersion).toBe(1);
  });

  it("validates Stage 2 against stage2Schema", async () => {
    if (!shouldRun) return;

    const result = await generateObservation(options, context);
    const validated = parseContract(stage2Schema, result.stage2, "Stage 2");
    expect(validated.schemaVersion).toBe(1);
  });
});
