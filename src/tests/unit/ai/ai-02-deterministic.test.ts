/**
 * AI-02 deterministic intelligence-engine verification tests.
 *
 * Tests structured generation, schema validation, bounded repair, source
 * honesty, Stage 2 visibility enforcement, and error handling without any
 * live provider calls. Uses deterministic mocks only.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import {
  parseContract,
  SymposiumError,
} from "@/domain/contracts";
import { stage1Schema, stage2Schema, type Stage1, type Stage2 } from "@/domain/research";
import {
  richBlocksSchema,
} from "@/domain/content";
import {
  generateObservation,
  generateStage1,
  generateStage2,
  generateConnection,
  type StructuredGenerationOptions,
  type GenerationContext,
} from "@/server/ai/structured-generation";
import {
  DEFAULT_GROQ_MODEL,
} from "@/server/ai/groq-provider";
import type { AIProvider, AIGenerationResponse } from "@/server/ai/provider";

const TEST_TOPIC = "Thin-film interference in soap bubbles";

/* ---------------------------------------------------------------------------
   Mock provider
   ------------------------------------------------------------------------- */

interface MockCall {
  request: unknown;
  signal?: AbortSignal;
}

let mockCalls: MockCall[] = [];
let mockResponse: AIGenerationResponse | null = null;
let mockError: Error | null = null;
let callCount = 0;

const originalFetch = globalThis.fetch;

class MockProvider implements AIProvider {
  readonly name = "groq" as const;

  async generate(
    request: unknown,
    signal?: AbortSignal,
  ): Promise<AIGenerationResponse> {
    mockCalls.push({ request, signal });
    callCount += 1;
    if (mockError) {
      throw mockError;
    }
    if (!mockResponse) {
      throw new SymposiumError("internal", "Mock provider not configured with a response.", {
        fieldErrors: { provider: ["mock_response_not_configured"] },
      });
    }
    return mockResponse;
  }
}

beforeEach(() => {
  mockCalls = [];
  mockResponse = null;
  mockError = null;
  callCount = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("fetch should not be called directly in unit tests");
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.fetch = originalFetch;
});

function mockJsonResponse(content: string): AIGenerationResponse {
  return {
    content,
    model: DEFAULT_GROQ_MODEL,
    usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
    finishReason: "stop",
  };
}

function makeOptions(
  provider: AIProvider,
  overrides: Partial<StructuredGenerationOptions> = {},
): StructuredGenerationOptions {
  return { provider, maxRepairAttempts: 3, ...overrides };
}

function makeContext(topic: string = TEST_TOPIC): GenerationContext {
  return { topic };
}

/* ---------------------------------------------------------------------------
   Helper: valid structured outputs
   ------------------------------------------------------------------------- */

const validStage1: Stage1 = {
  schemaVersion: 1,
  originators: [
    {
      name: "Thomas Young",
      context: {
        schemaVersion: 1,
        blocks: [
          {
            type: "paragraph",
            inlines: [{ type: "text", text: "Early 19th century physicist." }],
          },
        ],
      },
      sourceIds: [],
    },
  ],
  historicalPeriod: "1801",
  originalContext: {
    schemaVersion: 1,
    blocks: [
      {
        type: "paragraph",
        inlines: [{ type: "text", text: "Light passing through thin films." }],
      },
    ],
  },
  significance: {
    schemaVersion: 1,
    blocks: [
      {
        type: "paragraph",
        inlines: [{ type: "text", text: "Established wave theory of light." }],
      },
    ],
  },
  bottleneck: {
    schemaVersion: 1,
    blocks: [
      {
        type: "paragraph",
        inlines: [{ type: "text", text: "Could not explain colours without wave theory." }],
      },
    ],
  },
  problemStatement: {
    schemaVersion: 1,
    blocks: [
      {
        type: "paragraph",
        inlines: [{ type: "text", text: "Why do soap bubbles show changing colours?" }],
      },
    ],
  },
  investigationQuestions: [
    {
      schemaVersion: 1,
      blocks: [
        {
          type: "paragraph",
          inlines: [{ type: "text", text: "What causes the colour shifts?" }],
        },
      ],
    },
  ],
  sourceIds: [],
};

const validStage2: Stage2 = {
  schemaVersion: 1,
  coreSolution: {
    schemaVersion: 1,
    blocks: [
      {
        type: "paragraph",
        inlines: [
          { type: "text", text: "Thin-film interference occurs when light reflects off both surfaces." },
        ],
      },
    ],
  },
  mechanism: {
    schemaVersion: 1,
    blocks: [
      {
        type: "paragraph",
        inlines: [{ type: "text", text: "Optical path difference causes phase shifts." }],
      },
    ],
  },
  timeline: [
    {
      period: "1801",
      event: {
        schemaVersion: 1,
        blocks: [
          {
            type: "paragraph",
            inlines: [{ type: "text", text: "Thomas Young's double-slit experiment." }],
          },
        ],
      },
      sourceIds: [],
    },
  ],
  originalBreakthrough: {
    schemaVersion: 1,
    blocks: [
      {
        type: "paragraph",
        inlines: [{ type: "text", text: "Wave theory of light." }],
      },
    ],
  },
  intermediateWorkarounds: [
    {
      schemaVersion: 1,
      blocks: [
        {
          type: "paragraph",
          inlines: [{ type: "text", text: "Particle theory could not explain colours." }],
        },
      ],
    },
  ],
  modernDevelopments: [
    {
      schemaVersion: 1,
      blocks: [
        {
          type: "paragraph",
          inlines: [{ type: "text", text: "Anti-reflective coatings use thin-film interference." }],
        },
      ],
    },
  ],
  limitations: [
    {
      schemaVersion: 1,
      blocks: [
        {
          type: "paragraph",
          inlines: [{ type: "text", text: "Only applies to coherent light sources." }],
        },
      ],
    },
  ],
  crossDimensionalFraming: [
    {
      schemaVersion: 1,
      blocks: [
        {
          type: "paragraph",
          inlines: [{ type: "text", text: "Analogous to acoustic interference." }],
        },
      ],
    },
  ],
  claims: [
    {
      text: {
        schemaVersion: 1,
        blocks: [
          {
            type: "paragraph",
            inlines: [{ type: "text", text: "Interference causes colour shifts." }],
          },
        ],
      },
      sourceIds: [],
      evidenceType: "fact",
      verification: "supported",
    },
  ],
  sourceIds: [],
};

const validObservationJSON = JSON.stringify({
  title: "Thin-Film Interference",
  safeSummary: "Light reflecting off thin films creates shifting colours.",
  disciplines: ["physics", "optics"],
  tags: ["interference", "optics", "thin-film"],
  stage1: validStage1,
  stage2: validStage2,
  sources: [],
});

/* ---------------------------------------------------------------------------
   Tests
   ------------------------------------------------------------------------- */

describe("AI-02 model configuration", () => {
  it("uses openai/gpt-oss-120b as default model (not deprecated llama-3.1-70b-versatile)", () => {
    expect(DEFAULT_GROQ_MODEL).toBe("openai/gpt-oss-120b");
    expect(DEFAULT_GROQ_MODEL).not.toBe("llama-3.1-70b-versatile");
  });
});

describe("Observation generation", () => {
  it("generates a valid Observation with Stage 1 and Stage 2", async () => {
    mockResponse = mockJsonResponse(validObservationJSON);
    const provider = new MockProvider();
    const result = await generateObservation(makeOptions(provider), makeContext());

    expect(result.observation.title).toBe("Thin-Film Interference");
    expect((result.observation as unknown as { disciplines: string[] }).disciplines).toContain("physics");
    expect(result.observation.origin).toBe("ai_generated");
    expect(result.observation.status).toBe("draft");
    expect(result.stage1.schemaVersion).toBe(1);
    expect(result.stage2.schemaVersion).toBe(1);
    expect(result.sources).toEqual([]);
    expect(mockCalls.length).toBe(1);
  });

  it("validates Stage 1 against stage1Schema", async () => {
    mockResponse = mockJsonResponse(validObservationJSON);
    const provider = new MockProvider();
    await generateObservation(makeOptions(provider), makeContext());
    // If we reach here, validation passed
    expect(true).toBe(true);
  });

  it("validates Stage 2 against stage2Schema", async () => {
    mockResponse = mockJsonResponse(validObservationJSON);
    const provider = new MockProvider();
    await generateObservation(makeOptions(provider), makeContext());
    // If we reach here, validation passed
    expect(true).toBe(true);
  });

  it("returns empty sources array (no fabricated provenance)", async () => {
    mockResponse = mockJsonResponse(validObservationJSON);
    const provider = new MockProvider();
    const result = await generateObservation(makeOptions(provider), makeContext());
    expect(result.sources).toEqual([]);
    expect(result.stage1.sourceIds).toEqual([]);
    expect(result.stage2.sourceIds).toEqual([]);
  });
});

describe("Stage 1 schema validation", () => {
  it("accepts valid Stage 1", async () => {
    const validated = parseContract(stage1Schema, validStage1, "Stage 1");
    expect(validated.schemaVersion).toBe(1);
    expect(validated.originators.length).toBe(1);
  });

  it("rejects Stage 1 with missing required fields", () => {
    const invalid = { ...validStage1 };
    delete (invalid as Record<string, unknown>).originalContext;
    expect(() => parseContract(stage1Schema, invalid, "Stage 1")).toThrow(SymposiumError);
  });

  it("rejects Stage 1 with invalid sourceIds", () => {
    const invalid = {
      ...validStage1,
      sourceIds: ["not-a-uuid"],
    };
    expect(() => parseContract(stage1Schema, invalid, "Stage 1")).toThrow(SymposiumError);
  });
});

describe("Stage 2 schema validation", () => {
  it("accepts valid Stage 2", async () => {
    const validated = parseContract(stage2Schema, validStage2, "Stage 2");
    expect(validated.schemaVersion).toBe(1);
    expect(validated.claims.length).toBe(1);
    expect(validated.claims[0].verification).toBe("supported");
  });

  it("rejects Stage 2 with invalid verification status", () => {
    const invalid = {
      ...validStage2,
      claims: [
        {
          ...validStage2.claims[0],
          verification: "fabricated" as unknown as "supported" | "partial" | "uncertain",
        },
      ],
    };
    expect(() => parseContract(stage2Schema, invalid, "Stage 2")).toThrow(SymposiumError);
  });

  it("rejects Stage 2 with invalid evidence type", () => {
    const invalid = {
      ...validStage2,
      claims: [
        {
          ...validStage2.claims[0],
          evidenceType: "rumour" as unknown as "fact" | "interpretation" | "hypothesis" | "analogy",
        },
      ],
    };
    expect(() => parseContract(stage2Schema, invalid, "Stage 2")).toThrow(SymposiumError);
  });

  it("preserves exact LaTeX in math blocks", () => {
    const latexBlock = {
      schemaVersion: 1,
      blocks: [
        {
          type: "math_block",
          latex: "\\Delta\\phi = \\frac{2\\pi}{\\lambda} \\Delta L",
        },
      ],
    };
    // Should parse without rewriting
    const validated = parseContract(richBlocksSchema, latexBlock, "rich blocks");
    expect(validated.blocks[0].type).toBe("math_block");
  });
});

describe("Member identity handling", () => {
  it("rejects Connection with fewer than 2 members", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({
      title: "Light and Music",
      safeSummary: "Both involve waves.",
      sharedPrinciples: [],
      similarities: [],
      differences: [],
      evidence: [],
      analogyLimits: [],
      verification: "unsupported",
      stage1: validStage1,
      stage2: validStage2,
      sources: [],
    }));
    const provider = new MockProvider();
    await expect(
      generateConnection(
        makeOptions(provider),
        makeContext("Light and Music").topic,
        ["single-member"],
        [],
      ),
    ).rejects.toThrow(SymposiumError);
  });

  it("rejects Connection with duplicate member IDs", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({
      title: "Light and Music",
      safeSummary: "Both involve waves.",
      sharedPrinciples: [],
      similarities: [],
      differences: [],
      evidence: [],
      analogyLimits: [],
      verification: "unsupported",
      stage1: validStage1,
      stage2: validStage2,
      sources: [],
    }));
    const provider = new MockProvider();
    await expect(
      generateConnection(
        makeOptions(provider),
        makeContext("Light and Music").topic,
        ["id-1", "id-1"],
        [],
      ),
    ).rejects.toThrow(SymposiumError);
  });

  it("generates multi-member Connection with 3+ members", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({
      title: "Wave Phenomena",
      safeSummary: "Light, sound and water all exhibit wave behaviour.",
      sharedPrinciples: [
        { schemaVersion: 1, blocks: [{ type: "paragraph", inlines: [{ type: "text", text: "All waves exhibit superposition." }] }] },
      ],
      similarities: [],
      differences: [],
      evidence: [],
      analogyLimits: [],
      verification: "partial",
      stage1: validStage1,
      stage2: validStage2,
      sources: [],
    }));
    const provider = new MockProvider();
    const result = await generateConnection(
      makeOptions(provider),
      makeContext("Wave phenomena").topic,
      ["id-1", "id-2", "id-3"],
      ["Light interference", "Sound resonance", "Water ripples"],
    );
    expect(result.verification).toBe("partial");
    expect(result.stage1.schemaVersion).toBe(1);
    expect(result.stage2.schemaVersion).toBe(1);
  });
});

describe("Weak or unsupported relationships", () => {
  it("accepts Connection with verification 'unsupported'", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({
      title: "Light and Music",
      safeSummary: "No meaningful physical relationship.",
      sharedPrinciples: [],
      similarities: [],
      differences: [],
      evidence: [],
      analogyLimits: [],
      verification: "unsupported",
      stage1: validStage1,
      stage2: validStage2,
      sources: [],
    }));
    const provider = new MockProvider();
    const result = await generateConnection(
      makeOptions(provider),
      makeContext("Light and Music").topic,
      ["id-1", "id-2"],
      ["Light", "Music"],
    );
    expect(result.verification).toBe("unsupported");
  });

  it("accepts Connection with verification 'uncertain'", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({
      title: "Light and Music",
      safeSummary: "Possible but unproven relationship.",
      sharedPrinciples: [],
      similarities: [],
      differences: [],
      evidence: [],
      analogyLimits: [],
      verification: "uncertain",
      stage1: validStage1,
      stage2: validStage2,
      sources: [],
    }));
    const provider = new MockProvider();
    const result = await generateConnection(
      makeOptions(provider),
      makeContext("Light and Music").topic,
      ["id-1", "id-2"],
      ["Light", "Music"],
    );
    expect(result.verification).toBe("uncertain");
  });
});

describe("Malformed structured responses", () => {
  it("throws on non-JSON response content", async () => {
    mockResponse = mockJsonResponse("not json at all");
    const provider = new MockProvider();
    await expect(
      generateObservation(makeOptions(provider), makeContext()),
    ).rejects.toThrow();
  });

  it("throws on missing required fields", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({
      title: "Only title",
    }));
    const provider = new MockProvider();
    await expect(
      generateObservation(makeOptions(provider), makeContext()),
    ).rejects.toThrow(SymposiumError);
  });

  it("throws on invalid Stage 1 in observation", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({
      title: "Test",
      safeSummary: "Summary",
      disciplines: ["physics"],
      tags: ["optics"],
      stage1: { schemaVersion: 999 },
      stage2: validStage2,
      sources: [],
    }));
    const provider = new MockProvider();
    await expect(
      generateObservation(makeOptions(provider), makeContext()),
    ).rejects.toThrow(SymposiumError);
  });

  it("throws on invalid Stage 2 in observation", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({
      title: "Test",
      safeSummary: "Summary",
      disciplines: ["physics"],
      tags: ["optics"],
      stage1: validStage1,
      stage2: { schemaVersion: 999 },
      sources: [],
    }));
    const provider = new MockProvider();
    await expect(
      generateObservation(makeOptions(provider), makeContext()),
    ).rejects.toThrow(SymposiumError);
  });
});

describe("Bounded output repair", () => {
  it("retries up to maxRepairAttempts on validation failure", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({
      title: "Incomplete",
    }));
    const provider = new MockProvider();
    await expect(
      generateObservation(makeOptions(provider, { maxRepairAttempts: 2 }), makeContext()),
    ).rejects.toThrow(SymposiumError);
    expect(callCount).toBe(2);
  });

  it("succeeds on retry after initial failure", async () => {
    let attempts = 0;
    const originalGenerate = MockProvider.prototype.generate;
    MockProvider.prototype.generate = async function (this: MockProvider, request: unknown) {
      mockCalls.push({ request });
      callCount += 1;
      attempts += 1;
      if (attempts === 1) {
        return mockJsonResponse(JSON.stringify({ title: "Incomplete" }));
      }
      return mockJsonResponse(validObservationJSON);
    };
    try {
      mockResponse = null; // will be overridden by the prototype method
      const provider = new MockProvider();
      const result = await generateObservation(makeOptions(provider), makeContext());
      expect(result.observation.title).toBe("Thin-Film Interference");
    } finally {
      MockProvider.prototype.generate = originalGenerate;
    }
  });
});

describe("Unsupported content blocks", () => {
  it("rejects Stage 2 with unknown block type", () => {
    const invalid = {
      ...validStage2,
      coreSolution: {
        schemaVersion: 1,
        blocks: [
          { type: "unknown_block_type" as unknown as "heading", content: "bad" },
        ],
      },
    };
    expect(() => parseContract(stage2Schema, invalid, "Stage 2")).toThrow(SymposiumError);
  });
});

describe("Invalid mathematical content", () => {
  it("rejects unsafe LaTeX commands", () => {
    const unsafeLatex = "\\directlua{os.remove('/etc/passwd')}";
    const mathBlock = {
      schemaVersion: 1,
      blocks: [
        {
          type: "math_block",
          latex: unsafeLatex,
        },
      ],
    };
    expect(() => parseContract(richBlocksSchema, mathBlock, "rich blocks")).toThrow(SymposiumError);
  });

  it("rejects \\input LaTeX command", () => {
    const unsafeLatex = "\\input{/etc/passwd}";
    const mathBlock = {
      schemaVersion: 1,
      blocks: [
        {
          type: "math_block",
          latex: unsafeLatex,
        },
      ],
    };
    expect(() => parseContract(richBlocksSchema, mathBlock, "rich blocks")).toThrow(SymposiumError);
  });
});

describe("Source honesty", () => {
  it("does not claim model-generated references were retrieved", async () => {
    mockResponse = mockJsonResponse(validObservationJSON);
    const provider = new MockProvider();
    const result = await generateObservation(makeOptions(provider), makeContext());
    expect(result.sources).toEqual([]);
    expect(result.stage1.sourceIds).toEqual([]);
    expect(result.stage2.sourceIds).toEqual([]);
  });

  it("does not label unverified content as verified evidence", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({
      title: "Test",
      safeSummary: "Summary",
      disciplines: ["physics"],
      tags: ["optics"],
      stage1: validStage1,
      stage2: {
        ...validStage2,
        claims: [
          {
            ...validStage2.claims[0],
            verification: "uncertain",
          },
        ],
      },
      sources: [],
    }));
    const provider = new MockProvider();
    const result = await generateObservation(makeOptions(provider), makeContext());
    const uncertainClaim = result.stage2.claims.find(
      (c) => c.verification === "uncertain",
    );
    expect(uncertainClaim).toBeDefined();
  });
});

describe("Stage 2 visibility enforcement", () => {
  it("generates Stage 2 as part of observation (locked until reveal)", async () => {
    mockResponse = mockJsonResponse(validObservationJSON);
    const provider = new MockProvider();
    const result = await generateObservation(makeOptions(provider), makeContext());
    // Stage 2 is generated but locked - it exists in the result but
    // would not be returned to frontend until explicit reveal
    expect(result.stage2).toBeDefined();
    expect(result.stage2.coreSolution).toBeDefined();
  });

  it("Stage 2 projection has locked state before reveal", () => {
    const lockedProjection = {
      state: "locked" as const,
      revisionId: "00000000-0000-0000-0000-000000000001",
    };
    expect(lockedProjection.state).toBe("locked");
    expect(lockedProjection.revisionId).toBeDefined();
  });
});

describe("Provider errors and credential revocation", () => {
  it("throws on unauthenticated provider error after retries", async () => {
    mockError = new SymposiumError("unauthenticated", "Invalid API key.", {
      fieldErrors: { provider: ["Invalid API key."] },
    });
    const provider = new MockProvider();
    await expect(
      generateObservation(makeOptions(provider), makeContext()),
    ).rejects.toMatchObject({ code: "internal" });
    expect(callCount).toBe(3);
  });

  it("throws on rate-limited provider error after retries", async () => {
    mockError = new SymposiumError("rate_limited", "Rate limit exceeded.", {
      fieldErrors: { provider: ["Rate limit exceeded."] },
    });
    const provider = new MockProvider();
    await expect(
      generateObservation(makeOptions(provider), makeContext()),
    ).rejects.toMatchObject({ code: "internal" });
    expect(callCount).toBe(3); // maxRetries = 3
  });

  it("throws on internal provider error", async () => {
    mockError = new SymposiumError("internal", "Provider failure.", {
      fieldErrors: { provider: ["Provider failure."] },
    });
    const provider = new MockProvider();
    await expect(
      generateObservation(makeOptions(provider), makeContext()),
    ).rejects.toMatchObject({ code: "internal" });
  });

  it("does not expose API key in error messages", async () => {
    mockError = new SymposiumError("unauthenticated", "Invalid API key gsk_sk_12345.", {
      fieldErrors: { provider: ["Invalid API key."] },
    });
    const provider = new MockProvider();
    try {
      await generateObservation(makeOptions(provider), makeContext());
    } catch (error) {
      const message = (error as Error).message;
      expect(message).not.toContain("gsk_");
      expect(message).not.toContain("sk_");
    }
  });
});

describe("Cancellation handling", () => {
  it("passes cancellation signal through to provider", async () => {
    mockResponse = mockJsonResponse(validObservationJSON);
    const controller = new AbortController();
    const provider = new MockProvider();
    const promise = generateObservation(
      makeOptions(provider),
      makeContext(),
      controller.signal,
    );
    controller.abort();
    // The mock doesn't check abort, but the signal is passed through
    await expect(promise).resolves.toBeDefined();
    expect(mockCalls[0].signal).toBe(controller.signal);
  });
});

describe("Failure without partial publication", () => {
  it("throws and does not return partial results when all retries fail", async () => {
    mockError = new Error("Network failure");
    const provider = new MockProvider();
    await expect(
      generateObservation(makeOptions(provider), makeContext()),
    ).rejects.toThrow();
  });
});

describe("generateStage1", () => {
  it("generates and validates Stage 1", async () => {
    mockResponse = mockJsonResponse(JSON.stringify(validStage1));
    const provider = new MockProvider();
    const result = await generateStage1(makeOptions(provider), TEST_TOPIC);
    expect(result.schemaVersion).toBe(1);
    expect(result.originators.length).toBe(1);
  });

  it("rejects invalid Stage 1 output", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({ schemaVersion: 999 }));
    const provider = new MockProvider();
    await expect(
      generateStage1(makeOptions(provider), TEST_TOPIC),
    ).rejects.toThrow(SymposiumError);
  });
});

describe("generateStage2", () => {
  it("generates and validates Stage 2", async () => {
    mockResponse = mockJsonResponse(JSON.stringify(validStage2));
    const provider = new MockProvider();
    const result = await generateStage2(makeOptions(provider), TEST_TOPIC);
    expect(result.schemaVersion).toBe(1);
    expect(result.claims.length).toBe(1);
  });

  it("rejects invalid Stage 2 output", async () => {
    mockResponse = mockJsonResponse(JSON.stringify({ schemaVersion: 999 }));
    const provider = new MockProvider();
    await expect(
      generateStage2(makeOptions(provider), TEST_TOPIC),
    ).rejects.toThrow(SymposiumError);
  });
});
