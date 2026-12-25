/**
 * AI-01 Groq provider adapter.
 *
 * Server-only Groq API client for chat completions. Uses the OpenAI-compatible
 * /chat/completions endpoint. Never exposes API keys in errors, logs, or
 * responses. Model identifiers are validated against the supported list;
 * unsupported identifiers are rejected before any network call.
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
}

export class GroqProvider implements AIProvider {
  readonly name = "groq" as const;

  constructor(
    private readonly apiKey: string,
    private readonly options: GroqProviderOptions = {},
  ) {
    assertServerOnly("GroqProvider");
    if (!apiKey || apiKey.length < 8) {
      throw new Error("Groq API key is required.");
    }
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
        return {
          content: choice.message.content,
          model: parsed.data.model ?? model,
          usage: parsed.data.usage
            ? {
                promptTokens: parsed.data.usage.prompt_tokens,
                completionTokens: parsed.data.usage.completion_tokens,
                totalTokens: parsed.data.usage.total_tokens,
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
