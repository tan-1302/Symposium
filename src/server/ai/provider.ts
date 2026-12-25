/**
 * AI-01 provider abstraction for Symposium AI generation.
 *
 * Defines the boundary between Symposium's generation services and any
 * provider adapter (Groq, future providers). Provider adapters, private DB
 * access, credentials and worker code must never be imported into browser
 * modules.
 */

import { z } from "zod";
import { SymposiumError } from "@/domain/contracts";

export const aiProviderSchema = z.enum(["groq"]);
export type AIProviderName = z.infer<typeof aiProviderSchema>;

export const aiGenerationOperationSchema = z.enum([
  "observation",
  "connection",
  "enrich_self",
  "analyze_string",
  "suggest_links",
  "refresh",
]);
export type AIGenerationOperation = z.infer<typeof aiGenerationOperationSchema>;

export const aiGenerationRequestSchema = z.object({
  operation: aiGenerationOperationSchema,
  model: z.string().min(1, "Model is required."),
  prompt: z.string().min(1, "Prompt is required."),
  systemPrompt: z.string().optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().max(32768).optional(),
  responseFormat: z.enum(["text", "json_object"]).optional(),
  requestId: z.string().min(1, "Request id is required."),
});
export type AIGenerationRequest = z.infer<typeof aiGenerationRequestSchema>;

export const aiGenerationResponseSchema = z.object({
  content: z.string().min(1, "Generation content is required."),
  model: z.string().min(1),
  usage: z
    .object({
      promptTokens: z.number().int().nonnegative().optional(),
      completionTokens: z.number().int().nonnegative().optional(),
      totalTokens: z.number().int().nonnegative().optional(),
    })
    .optional(),
  finishReason: z.string().optional(),
});
export type AIGenerationResponse = z.infer<typeof aiGenerationResponseSchema>;

export const aiProviderErrorSchema = z.object({
  code: z.enum([
    "invalid_request",
    "unauthenticated",
    "rate_limited",
    "transient",
    "internal",
    "unsupported",
  ]),
  message: z.string().min(1),
  retryable: z.boolean(),
});
export type AIProviderError = z.infer<typeof aiProviderErrorSchema>;

export function normalizeProviderError(
  status: number,
): { code: AIProviderError["code"]; retryable: boolean } {
  let code: AIProviderError["code"] = "internal";
  let retryable = false;

  switch (status) {
    case 400:
      code = "invalid_request";
      break;
    case 401:
      code = "unauthenticated";
      break;
    case 429:
      code = "rate_limited";
      retryable = true;
      break;
    case 502:
    case 503:
    case 504:
      code = "transient";
      retryable = true;
      break;
    default:
      code = "internal";
  }

  return { code, retryable };
}

export function throwProviderError(
  status: number,
  message: string,
): never {
  const { code } = normalizeProviderError(status);
  throw new SymposiumError(code, message, {
    fieldErrors: { provider: [message] },
  }) as never;
}

export interface AIProvider {
  readonly name: AIProviderName;
  generate(
    request: AIGenerationRequest,
    signal?: AbortSignal,
  ): Promise<AIGenerationResponse>;
}
