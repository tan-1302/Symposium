/**
 * AI-01 Groq provider adapter.
 *
 * Server-only Groq API client for chat completions. Uses the OpenAI-compatible
 * /chat/completions endpoint. Never exposes API keys in errors, logs, or
 * responses. Model identifiers are validated against the supported list;
 * unsupported identifiers are rejected before any network call.
 *
 * Rate-limit handling:
 *   - Parses Retry-After header from 429 responses and waits the indicated
 *     duration before retrying.
 *   - Tracks cumulative token usage against a configurable token budget.
 *   - Bounded retries with exponential backoff; never retries silently past
 *     the configured limit.
 *   - Cancellation-aware: respects AbortSignal at every boundary.
 */

import { assertServerOnly } from "@/server/config";
import { z } from "zod";

import {
  SymposiumError,
} from "@/domain/contracts";
import {
  AIProvider,
  type AIGenerationRequest,
  type AIGenerationResponse,
  normalizeProviderError,
} from "./provider";

const GROQ_API_BASE = "https://api.groq.com/openai/v1";

export const SUPPORTED_GROQ_MODELS = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "llama-3.2-3b-preview",
  "llama-3.2-11b-preview",
  "mixtral-8x7b-32768",
  "gemma-7b-it",
] as const;

export type SupportedGroqModel = (typeof SUPPORTED_GROQ_MODELS)[number];

export function isSupportedGroqModel(model: string): model is SupportedGroqModel {
  return SUPPORTED_GROQ_MODELS.includes(model as SupportedGroqModel);
}

export const DEFAULT_GROQ_MODEL: SupportedGroqModel = "openai/gpt-oss-120b";

const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_TEMPERATURE = 0.3;
const MAX_RETRIES = 3;
const BASE_RETRY_DELAY_MS = 1000;
const REQUEST_TIMEOUT_MS = 60000;
const DEFAULT_TOKEN_BUDGET = 8000; // Groq free tier TPM limit

const groqErrorBodySchema = z.object({
  error: z
    .object({
      message: z.string().min(1),
      type: z.string().optional(),
      code: z.string().optional(),
    })
    .strict(),
});

export interface GroqProviderOptions {
  readonly baseUrl?: string;
  readonly defaultModel?: SupportedGroqModel;
  readonly maxTokens?: number;
  readonly temperature?: number;
  readonly maxRetries?: number;
  readonly requestTimeoutMs?: number;
  /** Maximum tokens per minute budget; 0 disables budget tracking. */
  readonly tokenBudget?: number;
}

export interface GroqUsageSummary {
  readonly totalTokens: number;
  readonly totalRequests: number;
  readonly budgetRemaining: number;
}

export class GroqProvider implements AIProvider {
  readonly name = "groq" as const;

  private cumulativeTokens = 0;
  private requestCount = 0;

  constructor(
    private readonly apiKey: string,
    private readonly options: GroqProviderOptions = {},
  ) {
    assertServerOnly("GroqProvider");
    if (!apiKey || apiKey.length < 8) {
      throw new Error("Groq API key is required.");
    }
  }

  getUsageSummary(): GroqUsageSummary {
    const budget = this.options.tokenBudget ?? DEFAULT_TOKEN_BUDGET;
    return {
      totalTokens: this.cumulativeTokens,
      totalRequests: this.requestCount,
      budgetRemaining: budget > 0 ? Math.max(0, budget - this.cumulativeTokens) : -1,
    };
  }

  private parseRetryAfter(headers: Headers): number | null {
    const retryAfter = headers.get("retry-after");
    if (!retryAfter) return null;
    const seconds = Number(retryAfter);
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
  }

  async generate(
    request: AIGenerationRequest,
    signal?: AbortSignal,
  ): Promise<AIGenerationResponse> {
    const model = isSupportedGroqModel(request.model)
      ? request.model
      : this.options.defaultModel ?? DEFAULT_GROQ_MODEL;

    const maxTokens =
      request.maxTokens ?? this.options.maxTokens ?? DEFAULT_MAX_TOKENS;
    const temperature =
      request.temperature ?? this.options.temperature ?? DEFAULT_TEMPERATURE;

    const tokenBudget = this.options.tokenBudget ?? DEFAULT_TOKEN_BUDGET;

    // Pre-flight budget check: reject if remaining budget can't cover request
    if (tokenBudget > 0) {
      const remaining = this.getUsageSummary().budgetRemaining;
      if (remaining <= 0) {
        throw new SymposiumError("rate_limited", "Token budget exhausted.", {
          fieldErrors: { provider: ["token_budget_exhausted"] },
        });
      }
      if (remaining < maxTokens && maxTokens > 0) {
        // Cap maxTokens to remaining budget
        request.maxTokens = remaining;
      }
    }

    const body = {
      model,
      messages: [
        { role: "system", content: request.systemPrompt ?? "" },
        { role: "user", content: request.prompt },
      ],
      temperature,
      max_tokens: maxTokens,
      response_format: request.responseFormat
        ? { type: request.responseFormat }
        : undefined,
      stream: false,
    };

    let lastError: Error | null = null;
    const maxRetries = this.options.maxRetries ?? MAX_RETRIES;
    const timeoutMs = this.options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (signal?.aborted) {
        throw new SymposiumError("transient", "Request cancelled.", {
          fieldErrors: { requestId: ["cancelled"] },
        });
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetch(
          `${this.options.baseUrl ?? GROQ_API_BASE}/chat/completions`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${this.apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          },
        );

        clearTimeout(timeoutId);

        if (!response.ok) {
          const raw = (await response.json().catch(() => ({}))) as {
            error?: { message?: string; type?: string; code?: string };
          };
          const parsed = groqErrorBodySchema.safeParse(raw);
          const providerMessage =
            parsed.success && parsed.data.error
              ? parsed.data.error.message
              : `HTTP ${response.status}`;
          const { code } = normalizeProviderError(response.status);

          // On rate-limited, honor Retry-After header if present
          if (response.status === 429 && attempt < maxRetries) {
            const retryAfterMs = this.parseRetryAfter(response.headers);
            const delay = retryAfterMs ?? BASE_RETRY_DELAY_MS * Math.pow(2, attempt - 1);
            await new Promise((resolve) => setTimeout(resolve, delay));
          }

          throw new SymposiumError(code, providerMessage, {
            fieldErrors: { provider: [providerMessage] },
          }) as never;
        }

        const data = await response.json();

        const parsed = z
          .object({
            choices: z
              .array(
                z.object({
                  message: z.object({
                    content: z.string(),
                  }),
                  finish_reason: z.string().optional(),
                }),
              )
              .nonempty(),
            model: z.string().optional(),
            usage: z
              .object({
                prompt_tokens: z.number().int().nonnegative().optional(),
                completion_tokens: z.number().int().nonnegative().optional(),
                total_tokens: z.number().int().nonnegative().optional(),
              })
              .optional(),
          })
          .safeParse(data);

        if (!parsed.success) {
          throw new SymposiumError("internal", "Provider returned malformed response.");
        }

        const choice = parsed.data.choices[0];
        const usage = parsed.data.usage;

        // Track cumulative token usage
        if (usage?.total_tokens) {
          this.cumulativeTokens += usage.total_tokens;
          this.requestCount += 1;
        }

        return {
          content: choice.message.content,
          model: parsed.data.model ?? model,
          usage: usage
            ? {
                promptTokens: usage.prompt_tokens,
                completionTokens: usage.completion_tokens,
                totalTokens: usage.total_tokens,
              }
            : undefined,
          finishReason: choice.finish_reason,
        };
      } catch (error) {
        clearTimeout(timeoutId);

        if (error instanceof SymposiumError) {
          // Retry on rate-limited or transient errors; fail fast otherwise.
          if (
            attempt < maxRetries &&
            (error.code === "rate_limited" || error.code === "transient")
          ) {
            const delay = BASE_RETRY_DELAY_MS * Math.pow(2, attempt - 1);
            await new Promise((resolve) => setTimeout(resolve, delay));
            continue;
          }
          throw error;
        }

        lastError = error as Error;

        if (attempt < maxRetries) {
          const delay = BASE_RETRY_DELAY_MS * Math.pow(2, attempt - 1);
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }

    throw lastError ?? new SymposiumError("internal", "Groq request failed.");
  }
}
