/**
 * AI-03 — Generation job retry endpoint.
 *
 * POST /api/v1/generation-jobs/:id/retry
 * Requeues a failed or cancelled job. Rechecks credential and quota.
 */

import { handleApiRoute, jsonData } from "@/server/http/responses";
import { createAccountRouteContext } from "@/server/account/route-support";
import { GenerationJobService } from "@/server/generation/job-service";
import { QuotaService } from "@/server/generation/quota-service";

type RouteContext = { readonly params: Promise<Record<string, string>> };

export async function POST(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const params = await context.params;
    const { authorized, supabase } = await createAccountRouteContext(request, {
      mutating: true,
    });

    const jobId = params.id;
    if (!jobId) {
      throw new SymposiumError("invalid_request", "Job id is required.");
    }

    const jobService = new GenerationJobService({
      supabase,
      workspaceId: authorized.workspaceId,
    });

    // Recheck quota before retrying
    const quotaService = new QuotaService({
      supabase,
      userId: authorized.userId,
    });

    await quotaService.reserve({
      reservedUnits: 10,
      expiresInMinutes: 60,
    });

    const job = await jobService.retryJob(jobId);
    if (!job) {
      throw new SymposiumError(
        "not_found",
        "Job not found or not in a retryable state.",
      );
    }

    return jsonData({
      id: job.id,
      state: job.state,
      operation: job.operation,
      target: job.targetEntityId
        ? { type: job.targetEntityType, id: job.targetEntityId }
        : null,
      result: job.resultEntityId
        ? { type: job.resultEntityType, id: job.resultEntityId }
        : null,
      safeErrorCode: job.safeErrorCode,
      retryable: true,
      updatedAt: job.updatedAt.toISOString(),
      cacheHit: false,
    });
  });
}

import { SymposiumError } from "@/domain/contracts";
