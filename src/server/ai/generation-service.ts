/**
 * AI-01 generation service.
 *
 * Coordinates provider selection, credential resolution, and structured-output
 * generation for Symposium AI research. Server-only: never imports provider
 * credentials or private DB access into browser modules.
 */

import { assertServerOnly } from "@/server/config";
import { z } from "zod";

import { SymposiumError } from "@/domain/contracts";
import type { CredentialAvailability } from "@/domain/account";
import { CredentialService } from "@/server/account/credential-service";
import { GroqProvider, isSupportedGroqModel, type SupportedGroqModel } from "@/server/ai/groq-provider";
import type { AIProvider, AIGenerationRequest, AIGenerationResponse } from "@/server/ai/provider";

export const aiGenerationRequestEnvelopeSchema = z.object({
  operation: z.enum([
    "observation",
    "connection",
    "enrich_self",
    "analyze_string",
    "suggest_links",
    "refresh",
  ]),
  model: z.string().min(1),
  prompt: z.string().min(1),
  systemPrompt: z.string().optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().max(32768).optional(),
  responseFormat: z.enum(["text", "json_object"]).optional(),
  requestId: z.string().min(1),
});
export type AIGenerationRequestEnvelope = z.infer<
  typeof aiGenerationRequestEnvelopeSchema
>;

export interface AIProviderRegistry {
  resolve(): AIProvider;
}

export interface GenerationServiceOptions {
  readonly credentialService: CredentialService;
  readonly providerRegistry: AIProviderRegistry;
  readonly defaultModel?: string;
  readonly defaultMaxTokens?: number;
  readonly defaultTemperature?: number;
}

const GroqProviderSupportedModels = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "llama-3.2-3b-preview",
  "llama-3.2-11b-preview",
  "mixtral-8x7b-32768",
  "gemma-7b-it",
];

export class GenerationService {
  constructor(private readonly options: GenerationServiceOptions) {
    assertServerOnly("GenerationService");
  }

  private requireGroqProvider(): GroqProvider {
    const provider = this.options.providerRegistry.resolve();
    if (!(provider instanceof GroqProvider)) {
      throw new SymposiumError("unsupported", "Groq provider is not available.");
    }
    return provider;
  }

  async generate(
    request: AIGenerationRequestEnvelope,
    signal?: AbortSignal,
  ): Promise<AIGenerationResponse> {
    assertServerOnly("GenerationService.generate");

    const parsed = aiGenerationRequestEnvelopeSchema.parse(request);

    if (!isSupportedGroqModel(parsed.model)) {
      throw new SymposiumError(
        "unsupported",
        `Model "${parsed.model}" is not supported by the Groq provider.`,
        {
          fieldErrors: {
            model: [
              `Unsupported model. Supported models: ${GroqProviderSupportedModels.join(
                ", ",
              )}`,
            ],
          },
        },
      );
    }

    let apiKey: string;
    try {
      apiKey = await this.options.credentialService.resolveCredentialKey("groq");
    } catch (error) {
      if (error instanceof SymposiumError) {
        throw error;
      }
      throw new SymposiumError("internal", "Credential resolution failed.", {
        cause: error,
      });
    }

    const groqProvider = new GroqProvider(apiKey, {
      defaultModel: parsed.model as SupportedGroqModel,
      maxTokens: parsed.maxTokens ?? this.options.defaultMaxTokens,
      temperature: parsed.temperature ?? this.options.defaultTemperature,
    });

    const providerRequest: AIGenerationRequest = {
      operation: parsed.operation,
      model: parsed.model,
      prompt: parsed.prompt,
      systemPrompt: parsed.systemPrompt,
      temperature: parsed.temperature,
      maxTokens: parsed.maxTokens,
      responseFormat: parsed.responseFormat,
      requestId: parsed.requestId,
    };

    try {
      return await groqProvider.generate(providerRequest, signal);
    } catch (error) {
      if (error instanceof SymposiumError) {
        throw error;
      }
      throw new SymposiumError("internal", "Generation failed.", {
        cause: error,
      });
    }
  }

  async checkGroqAvailability(): Promise<CredentialAvailability> {
    assertServerOnly("GenerationService.checkGroqAvailability");
    return this.options.credentialService.resolveSource("groq");
  }
}
