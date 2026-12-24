/**
 * AI-01 deterministic Groq provider tests.
 *
 * Uses mocked fetch to simulate Groq API responses. No network calls, no
 * real credentials, no API costs.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import { GroqProvider, isSupportedGroqModel, DEFAULT_GROQ_MODEL } from "@/server/ai/groq-provider";
import type { AIGenerationRequest } from "@/server/ai/provider";

const TEST_API_KEY = "gsk_test_key_1234567890abcdef";

interface MockFetchCall {
  url: string;
  init: RequestInit;
}

let mockFetchCalls: MockFetchCall[] = [];
let mockResponse: Response | null = null;
let mockError: Error | null = null;

const originalFetch = globalThis.fetch;

beforeEach(() => {
  mockFetchCalls = [];
  mockResponse = null;
  mockError = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      mockFetchCalls.push({ url: String(input), init: init ?? {} });
      if (mockError) {
        throw mockError;
      }
      return mockResponse!;
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.fetch = originalFetch;
});

function mockJsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function successfulGroqResponse(content: string, model?: string): Response {
  return mockJsonResponse(200, {
    choices: [{ message: { content }, finish_reason: "stop" }],
    model: model ?? DEFAULT_GROQ_MODEL,
    usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
  });
}

function rateLimitedResponse(): Response {
  return mockJsonResponse(429, {
    error: { message: "Rate limit exceeded", type: "rate_limit_error" },
  });
}

function unauthenticatedResponse(): Response {
  return mockJsonResponse(401, {
    error: { message: "Invalid API key", type: "auth_error" },
  });
}

function malformedResponse(): Response {
  return mockJsonResponse(200, { not: "choices" });
}

function makeRequest(overrides: Partial<AIGenerationRequest> = {}): AIGenerationRequest {
  return {
    operation: "observation",
    model: "llama-3.1-70b-versatile",
    prompt: "Generate an observation about thin-film interference.",
    systemPrompt: "You are a research assistant.",
    temperature: 0.3,
    maxTokens: 2048,
    responseFormat: "json_object",
    requestId: "test-request-1",
    ...overrides,
  };
}

describe("GroqProvider model validation", () => {
  it("supports known Groq models", () => {
    expect(isSupportedGroqModel("llama-3.1-70b-versatile")).toBe(true);
    expect(isSupportedGroqModel("llama-3.1-8b-instant")).toBe(true);
    expect(isSupportedGroqModel("mixtral-8x7b-32768")).toBe(true);
    expect(isSupportedGroqModel("gemma-7b-it")).toBe(true);
  });

  it("rejects unsupported models", () => {
    expect(isSupportedGroqModel("gpt-4")).toBe(false);
    expect(isSupportedGroqModel("claude-3")).toBe(false);
    expect(isSupportedGroqModel("")).toBe(false);
  });

  it("uses default model when request model is unsupported", async () => {
    mockResponse = successfulGroqResponse("ok");
    const provider = new GroqProvider(TEST_API_KEY, {
      defaultModel: "llama-3.1-8b-instant",
    });
    const result = await provider.generate(makeRequest({ model: "unsupported-model" }));
    expect(result.content).toBe("ok");
    const body = JSON.parse(mockFetchCalls[0].init.body as string);
    expect(body.model).toBe("llama-3.1-8b-instant");
  });

  it("uses the DEFAULT_GROQ_MODEL constant", () => {
    expect(DEFAULT_GROQ_MODEL).toBe("llama-3.1-70b-versatile");
  });
});

describe("GroqProvider successful generation", () => {
  it("returns content, model, usage and finish reason", async () => {
    mockResponse = successfulGroqResponse("Generated observation content.", "llama-3.1-70b-versatile");
    const provider = new GroqProvider(TEST_API_KEY);
    const result = await provider.generate(makeRequest());

    expect(result.content).toBe("Generated observation content.");
    expect(result.model).toBe("llama-3.1-70b-versatile");
    expect(result.usage).toEqual({
      promptTokens: 100,
      completionTokens: 50,
      totalTokens: 150,
    });
    expect(result.finishReason).toBe("stop");

    // Verify authorization header contains the key but body doesn't
    const headers = mockFetchCalls[0].init.headers as Record<string, string>;
    const authHeader = headers.Authorization;
    expect(authHeader).toBe(`Bearer ${TEST_API_KEY}`);
    const body = JSON.parse(mockFetchCalls[0].init.body as string);
    expect(body.apiKey).toBeUndefined();
    expect(body.messages[1].content).toContain("thin-film interference");
  });

  it("sends correct request payload", async () => {
    mockResponse = successfulGroqResponse("ok");
    const provider = new GroqProvider(TEST_API_KEY);
    await provider.generate(
      makeRequest({
        systemPrompt: "Custom system prompt",
        temperature: 0.7,
        maxTokens: 4096,
        responseFormat: "json_object",
      }),
    );

    const body = JSON.parse(mockFetchCalls[0].init.body as string);
    expect(body.model).toBe("llama-3.1-70b-versatile");
    expect(body.messages[0].role).toBe("system");
    expect(body.messages[0].content).toBe("Custom system prompt");
    expect(body.messages[1].role).toBe("user");
    expect(body.temperature).toBe(0.7);
    expect(body.max_tokens).toBe(4096);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.stream).toBe(false);
  });
});

describe("GroqProvider error handling", () => {
  it("normalizes 401 as unauthenticated error", async () => {
    mockResponse = unauthenticatedResponse();
    const provider = new GroqProvider(TEST_API_KEY);
    await expect(provider.generate(makeRequest())).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("normalizes 429 as rate_limited error and retries", async () => {
    mockResponse = rateLimitedResponse();
    const provider = new GroqProvider(TEST_API_KEY, { maxRetries: 2 });
    await expect(provider.generate(makeRequest())).rejects.toMatchObject({
      code: "rate_limited",
    });
    expect(mockFetchCalls.length).toBe(2); // initial + 1 retry
  });

  it("throws internal error for malformed response", async () => {
    mockResponse = malformedResponse();
    const provider = new GroqProvider(TEST_API_KEY);
    await expect(provider.generate(makeRequest())).rejects.toMatchObject({
      code: "internal",
    });
  });

  it("does not expose API key in error messages", async () => {
    mockResponse = unauthenticatedResponse();
    const provider = new GroqProvider(TEST_API_KEY);
    try {
      await provider.generate(makeRequest());
    } catch (error) {
      const message = (error as Error).message;
      expect(message).not.toContain(TEST_API_KEY);
      expect(message).not.toContain("gsk_");
    }
  });

  it("propagates non-Symposium errors on final attempt", async () => {
    mockError = new Error("Network failure");
    const provider = new GroqProvider(TEST_API_KEY, { maxRetries: 1 });
    await expect(provider.generate(makeRequest())).rejects.toThrow(
      "Network failure",
    );
  });
});

describe("GroqProvider cancellation", () => {
  it("respects AbortSignal", async () => {
    mockResponse = successfulGroqResponse("ok");
    const controller = new AbortController();
    controller.abort();
    const provider = new GroqProvider(TEST_API_KEY);
    await expect(
      provider.generate(makeRequest(), controller.signal),
    ).rejects.toMatchObject({ code: "transient" });
  });
});

describe("GroqProvider request idempotency", () => {
  it("includes requestId in request metadata but not in provider payload", async () => {
    mockResponse = successfulGroqResponse("ok");
    const provider = new GroqProvider(TEST_API_KEY);
    await provider.generate(makeRequest({ requestId: "idempotent-key-123" }));
    const body = JSON.parse(mockFetchCalls[0].init.body as string);
    expect(body.requestId).toBeUndefined();
  });
});
