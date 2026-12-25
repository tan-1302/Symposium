/**
 * AI-03 — Generation job detail endpoint.
 *
 * GET /api/v1/generation-jobs/:id
 * Returns safe JobDTO — never Stage 1/2 content, locked sources or stack traces.
 */

import { handleApiRoute, jsonData } from "@/server/http/responses";
import { createAccountRouteContext } from "@/server/account/route-support";
import { GenerationJobService } from "@/server/generation/job-service";

type RouteContext = { readonly params: Promise<Record<string, string>> };

export async function GET(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const params = await context.params;
    const { authorized, supabase } = await createAccountRouteContext(request, {
      mutating: false,
    });

    const jobId = params.id;
    if (!jobId) {
      throw new SymposiumError("invalid_request", "Job id is required.");
    }

    const jobService = new GenerationJobService({
      supabase,
      workspaceId: authorized.workspaceId,
    });

    const job = await jobService.getJob(jobId);
    if (!job) {
      throw new SymposiumError("not_found", "Generation job not found.");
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
      retryable: !["succeeded", "failed", "cancelled"].includes(job.state),
      updatedAt: job.updatedAt.toISOString(),
      cacheHit: false,
    });
  });
}

import { SymposiumError } from "@/domain/contracts";
