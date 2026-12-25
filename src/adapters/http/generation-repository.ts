"use client";

import type { GenerationRepository } from "@/application/ports/generation-repository";
import type { MutationOptions, UUID } from "@/domain/contracts";
import { parseContract, SymposiumError } from "@/domain/contracts";
import {
  DEFAULT_AI_MODEL,
  createGenerationJobInputSchema,
  type AiAvailabilityDTO,
  type CreateGenerationJobInput,
  type GenerationJobDTO,
  type GenerationJobFilter,
} from "@/domain/generation";
import type { GenerationQuotaDTO } from "@/domain/quota";
import {
  backendAiAvailabilitySchema,
  backendCreateGenerationJobBodySchema,
  backendGenerationJobListSchema,
  backendGenerationJobSchema,
} from "@/adapters/http/contracts";
import type { HttpClient } from "@/adapters/http/http-client";
import {
  toGenerationJobDto,
  unsupportedOperation,
} from "@/adapters/http/mappers";

/**
 * FE-12B live HTTP generation adapter backed by the AI-03 durable job
 * endpoints. It never talks to Groq directly and never receives prompts,
 * provider output or Stage 2 content in job responses.
 */
export class HttpGenerationRepository implements GenerationRepository {
  constructor(private readonly client: HttpClient) {}

  async createJob(
    input: CreateGenerationJobInput,
    options: MutationOptions,
  ): Promise<GenerationJobDTO> {
    const parsed = parseContract(
      createGenerationJobInputSchema,
      input,
      "generation request",
    );
    if (!parsed.prompt || parsed.prompt.trim().length === 0) {
      throw new SymposiumError(
        "validation",
        "A research topic is required for live generation.",
        { fieldErrors: { prompt: ["required"] } },
      );
    }
    if (parsed.providerMode === "sponsored") {
      throw new SymposiumError(
        "unsupported",
        "Sponsored generation is not available yet. Configure a personal Groq credential and use BYOK.",
      );
    }

    const body = parseContract(
      backendCreateGenerationJobBodySchema,
      {
        operation: parsed.operation,
        model: parsed.model ?? DEFAULT_AI_MODEL,
        prompt: parsed.prompt,
        targetEntityType: parsed.target.type,
        targetEntityId: parsed.target.id,
        ...(parsed.expectedEntityVersion !== undefined
          ? { expectedEntityVersion: parsed.expectedEntityVersion }
          : {}),
        language: parsed.language ?? "en",
        providerMode: parsed.providerMode ?? "byok",
      },
      "generation request",
    );

    const backendJob = await this.client.request("/generation-jobs", {
      method: "POST",
      body,
      bodySchema: backendCreateGenerationJobBodySchema,
      responseSchema: backendGenerationJobSchema,
      idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(),
      retry: "idempotent",
      signal: options.signal,
    });
    return toGenerationJobDto(backendJob);
  }

  async getJob(jobId: UUID, signal?: AbortSignal): Promise<GenerationJobDTO> {
    const backendJob = await this.client.get(
      `/generation-jobs/${encodeURIComponent(jobId)}`,
      backendGenerationJobSchema,
      { signal, retry: "safe" },
    );
    return toGenerationJobDto(backendJob);
  }

  async listJobs(
    filter: GenerationJobFilter = {},
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO[]> {
    const backendJobs = await this.client.get(
      "/generation-jobs",
      backendGenerationJobListSchema,
      {
        signal,
        retry: "safe",
        query: filter.target
          ? {
              targetType: filter.target.type,
              targetId: filter.target.id,
              limit: 20,
            }
          : { limit: 20 },
      },
    );
    return backendJobs.map((job) => toGenerationJobDto(job));
  }

  async cancelJob(
    jobId: UUID,
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO> {
    const backendJob = await this.client.request(
      `/generation-jobs/${encodeURIComponent(jobId)}/cancel`,
      {
        method: "POST",
        responseSchema: backendGenerationJobSchema,
        retry: "none",
        signal,
      },
    );
    return toGenerationJobDto(backendJob);
  }

  async retryJob(jobId: UUID, signal?: AbortSignal): Promise<GenerationJobDTO> {
    const backendJob = await this.client.request(
      `/generation-jobs/${encodeURIComponent(jobId)}/retry`,
      {
        method: "POST",
        responseSchema: backendGenerationJobSchema,
        retry: "none",
        signal,
      },
    );
    return toGenerationJobDto(backendJob);
  }

  async getQuota(signal?: AbortSignal): Promise<GenerationQuotaDTO> {
    void signal;
    throw unsupportedOperation(
      "Simulated generation quota",
      "API mode displays authoritative usage limits from /api/v1/ai/availability; the simulated allowance is not used.",
    );
  }

  async getAvailability(signal?: AbortSignal): Promise<AiAvailabilityDTO> {
    return this.client.get("/ai/availability", backendAiAvailabilitySchema, {
      signal,
      retry: "safe",
    });
  }
}
