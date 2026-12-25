/**
 * AI-03 — Generation job creation endpoint.
 *
 * POST /api/v1/generation-jobs
 * Creates a durable generation job with idempotency, quota reservation and
 * queue insertion. Returns 202 with a safe JobDTO (no Stage 1/2 content).
 */

import { z } from "zod";

import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import { createAccountRouteContext } from "@/server/account/route-support";
import { GenerationJobService } from "@/server/generation/job-service";
import { QuotaService } from "@/server/generation/quota-service";
import { GenerationCacheService } from "@/server/generation/cache-service";
import { SymposiumError } from "@/domain/contracts";

const createJobInputSchema = z.object({
  operation: z.enum([
    "observation", "connection", "enrich_self",
    "analyze_string", "suggest_links", "refresh",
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

export async function POST(request: Request): Promise<Response> {
  return handleApiRoute(async () => {
    const { authorized, supabase } = await createAccountRouteContext(request, {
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

    // Compute request hash for idempotency
    const requestHash = await computeRequestHash(input);

    const jobService = new GenerationJobService({
      supabase,
      workspaceId: authorized.workspaceId,
    });

    // Check cache first
    const cacheService = new GenerationCacheService({
      supabase,
      workspaceId: authorized.workspaceId,
    });

    const cacheKey = computeCacheKey(input, requestHash);
    const cached = await cacheService.lookup(cacheKey);
    if (cached) {
      // Cache hit: return a succeeded job referencing the cached artifact
      return jsonData({
        id: crypto.randomUUID(),
        state: "succeeded",
        operation: input.operation,
        target: cached.artifactEntityId
          ? { type: cached.artifactEntityType, id: cached.artifactEntityId }
          : null,
        result: cached.artifactEntityId
          ? { type: cached.artifactEntityType, id: cached.artifactEntityId }
          : null,
        safeErrorCode: null,
        retryable: false,
        updatedAt: new Date().toISOString(),
        cacheHit: true,
      }, 202);
    }

    // Reserve quota (worst-case estimate)
    const quotaService = new QuotaService({
      supabase,
      userId: authorized.userId,
    });

    await quotaService.reserve({
      reservedUnits: 10, // worst-case estimate; settled after execution
      expiresInMinutes: 60,
    });

    const job = await jobService.createJob({
      requestedBy: authorized.userId,
      operation: input.operation,
      request: {
        model: input.model,
        prompt: input.prompt,
        targetEntityType: input.targetEntityType,
        targetEntityId: input.targetEntityId,
        expectedEntityVersion: input.expectedEntityVersion,
        language: input.language,
        providerMode: input.providerMode,
      },
      requestHash,
      idempotencyKey,
      targetEntityType: input.targetEntityType,
      targetEntityId: input.targetEntityId,
      maxAttempts: input.maxAttempts,
    });

    return jsonData({
      id: job.id,
      state: job.state,
      operation: job.operation,
      target: job.targetEntityId
        ? { type: job.targetEntityType, id: job.targetEntityId }
        : null,
      result: null,
      safeErrorCode: job.safeErrorCode,
      retryable: true,
      updatedAt: job.updatedAt.toISOString(),
      cacheHit: false,
    }, 202);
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
  });
  const encoder = new TextEncoder();
  const data = encoder.encode(canonical);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

function computeCacheKey(input: {
  operation: string;
  model: string;
  prompt: string;
  targetEntityType?: string | null;
  targetEntityId?: string | null;
  expectedEntityVersion?: number | null;
  language?: string | null;
  providerMode?: string;
}, requestHash: string): string {
  return `${input.operation}:${input.model}:${input.language ?? "en"}:${requestHash}`;
}
