/**
 * AI-03 — Generation job creation endpoint.
 *
 * POST /api/v1/generation-jobs
 * Creates a durable generation job with idempotency, quota reservation and
 * queue insertion. Returns 202 with a safe JobDTO (no Stage 1/2 content).
 */

import { z } from "zod";

import { parseContract, SymposiumError, uuidSchema } from "@/domain/contracts";
import { createAccountRouteContext } from "@/server/account/route-support";
import { GenerationCacheService } from "@/server/generation/cache-service";
import { toGenerationJobDto } from "@/server/generation/job-dto";
import { GenerationJobService } from "@/server/generation/job-service";
import { QuotaService } from "@/server/generation/quota-service";
import { isSupportedGroqModel } from "@/server/ai/groq-provider";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

const SUPPORTED_OPERATIONS = new Set(["observation", "connection", "refresh"]);

const createJobInputSchema = z.object({
  operation: z.enum([
    "observation",
    "connection",
    "enrich_self",
    "analyze_string",
    "suggest_links",
    "refresh",
  ]),
  model: z.string().min(1).max(100),
  prompt: z.string().min(1).max(50_000),
  targetEntityType: z.enum(["observation", "connection"]).optional(),
  targetEntityId: z.string().uuid().optional(),
  expectedEntityVersion: z.number().int().positive().optional(),
  language: z.string().max(10).optional(),
  providerMode: z.enum(["byok", "sponsored"]).default("byok"),
  maxAttempts: z.number().int().min(1).max(5).default(3),
});

const idempotencyPattern = /^[A-Za-z0-9._:-]{8,128}$/;

export async function POST(request: Request): Promise<Response> {
  return handleApiRoute(async () => {
    const { authorized } = await createAccountRouteContext(request, {
      mutating: true,
    });

    const input = await parseJsonBody(request, createJobInputSchema);
    const idempotencyKey = request.headers.get("idempotency-key");

    if (!idempotencyKey) {
      throw new SymposiumError(
        "invalid_request",
        "An Idempotency-Key header is required for job creation.",
      );
    }
    if (!idempotencyPattern.test(idempotencyKey)) {
      throw new SymposiumError(
        "invalid_request",
        "The Idempotency-Key header format is invalid.",
      );
    }

    if (!SUPPORTED_OPERATIONS.has(input.operation)) {
      throw new SymposiumError(
        "unsupported",
        "This generation operation is not supported by the durable worker yet.",
      );
    }
    if (!input.targetEntityType || !input.targetEntityId) {
      throw new SymposiumError(
        "invalid_request",
        "A target observation or connection is required for this generation.",
        { fieldErrors: { target: ["target_required"] } },
      );
    }
    if (input.providerMode === "sponsored") {
      throw new SymposiumError(
        "unsupported",
        "Sponsored generation is not available yet. Configure a personal Groq credential and use BYOK.",
        { fieldErrors: { providerMode: ["sponsored_unavailable"] } },
      );
    }
    if (!isSupportedGroqModel(input.model)) {
      throw new SymposiumError(
        "validation",
        "The selected model is not supported.",
        { fieldErrors: { model: ["unsupported_model"] } },
      );
    }

    const targetEntityId = uuidSchema.parse(input.targetEntityId);
    const jobService = new GenerationJobService({
      workspaceId: authorized.workspaceId,
    });

    const target = await jobService.getTarget(input.targetEntityType, targetEntityId);
    if (!target) {
      throw new SymposiumError("not_found", "Generation target was not found.");
    }
    const expectedKind =
      input.targetEntityType === "observation" ? "standard" : "structured";
    if (target.kind !== expectedKind) {
      throw new SymposiumError(
        "invalid_request",
        "Generation is available only for formal Observations and structured Connections.",
      );
    }
    if (target.status === "archived") {
      throw new SymposiumError(
        "conflict",
        "Archived entities cannot start new research generation.",
      );
    }
    if (
      input.expectedEntityVersion !== undefined &&
      input.expectedEntityVersion !== target.version
    ) {
      throw new SymposiumError(
        "conflict",
        "The target changed before generation could start. Reload and try again.",
      );
    }

    const normalizedRequest = {
      operation: input.operation,
      model: input.model,
      prompt: input.prompt,
      targetEntityType: input.targetEntityType,
      targetEntityId: input.targetEntityId,
      expectedEntityVersion: input.expectedEntityVersion ?? target.version,
      language: input.language ?? "en",
      providerMode: input.providerMode,
      schemaVersion: 1,
    };
    const requestHash = await computeRequestHash(normalizedRequest);

    const cacheService = new GenerationCacheService({
      workspaceId: authorized.workspaceId,
    });
    const cacheKey = computeCacheKey(normalizedRequest, requestHash);

    if (input.operation === "refresh") {
      // Explicit regeneration must never reuse an earlier cached result.
      await cacheService.invalidate(cacheKey);
    } else {
      const cached = await cacheService.lookup(cacheKey);
      if (cached) {
        const now = new Date().toISOString();
        const targetRef = cached.artifactEntityId
          ? { type: input.targetEntityType, id: cached.artifactEntityId }
          : null;
        return jsonData(
          {
            id: crypto.randomUUID(),
            state: "succeeded",
            operation: input.operation,
            target: targetRef,
            result: targetRef,
            safeErrorCode: null,
            retryable: false,
            updatedAt: now,
            createdAt: now,
            attempt: 1,
            maxAttempts: 1,
            cacheHit: true,
          },
          202,
        );
      }
    }

    const job = await jobService.createJob({
      requestedBy: authorized.userId,
      operation: input.operation,
      request: normalizedRequest,
      requestHash,
      idempotencyKey,
      targetEntityType: input.targetEntityType,
      targetEntityId,
      maxAttempts: input.maxAttempts,
    });

    const quotaService = new QuotaService({ userId: authorized.userId });
    try {
      await quotaService.reserve({
        reservedUnits: 10,
        jobId: job.id,
        expiresInMinutes: 60,
      });
    } catch (error) {
      // Do not strand a queued job without a quota reservation.
      try {
        await jobService.cancelJob(job.id, null);
      } catch {
        // Cancellation is best-effort; the original quota error is returned.
      }
      throw error;
    }

    return jsonData(toGenerationJobDto(job), 202);
  });
}

async function computeRequestHash(input: {
  operation: string;
  model: string;
  prompt: string;
  targetEntityType?: string | null;
  targetEntityId?: string | null;
  expectedEntityVersion?: number | null;
  language?: string | null;
  providerMode?: string;
  schemaVersion?: number;
}): Promise<string> {
  const canonical = JSON.stringify({
    operation: input.operation,
    model: input.model,
    prompt: input.prompt,
    targetEntityType: input.targetEntityType,
    targetEntityId: input.targetEntityId,
    expectedEntityVersion: input.expectedEntityVersion,
    language: input.language,
    providerMode: input.providerMode,
    schemaVersion: input.schemaVersion ?? 1,
  });
  const encoder = new TextEncoder();
  const data = encoder.encode(canonical);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

function computeCacheKey(
  input: {
    operation: string;
    model: string;
    targetEntityId?: string | null;
    expectedEntityVersion?: number | null;
    language?: string | null;
  },
  requestHash: string,
): string {
  return `${input.operation}:${input.model}:${input.language ?? "en"}:${input.targetEntityId ?? "none"}:${input.expectedEntityVersion ?? 0}:${requestHash}`;
}

/**
 * GET /api/v1/generation-jobs?targetType=&targetId=&limit=
 * Lists recent safe job projections for the verified workspace, optionally
 * filtered by target entity. Enables refresh/navigation recovery of active jobs.
 */
export async function GET(request: Request): Promise<Response> {
  return handleApiRoute(async () => {
    const { authorized } = await createAccountRouteContext(request, {
      mutating: false,
    });
    const url = new URL(request.url);
    const targetType = url.searchParams.get("targetType");
    const targetId = url.searchParams.get("targetId");
    const limitParam = url.searchParams.get("limit");

    if ((targetType && !targetId) || (!targetType && targetId)) {
      throw new SymposiumError(
        "invalid_request",
        "Both targetType and targetId are required when filtering by target.",
      );
    }
    const targetEntityType =
      targetType === null
        ? undefined
        : targetType === "observation" || targetType === "connection"
          ? targetType
          : (() => {
              throw new SymposiumError(
                "invalid_request",
                "The targetType filter is invalid.",
              );
            })();
    const targetEntityId = targetId
      ? parseContract(uuidSchema, targetId, "targetId")
      : undefined;
    let limit = 20;
    if (limitParam !== null) {
      const parsedLimit = Number(limitParam);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
        throw new SymposiumError(
          "invalid_request",
          "The limit must be an integer between 1 and 100.",
        );
      }
      limit = parsedLimit;
    }

    const jobService = new GenerationJobService({
      workspaceId: authorized.workspaceId,
    });
    const jobs = await jobService.listJobs({
      targetEntityType,
      targetEntityId,
      limit,
    });
    return jsonData(jobs.map((job) => toGenerationJobDto(job)));
  });
}
