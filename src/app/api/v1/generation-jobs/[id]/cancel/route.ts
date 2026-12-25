/**
 * AI-03 — Generation job cancellation endpoint.
 *
 * POST /api/v1/generation-jobs/:id/cancel
 * Cooperative cancellation — checks before each provider call and publication.
 */

import { handleApiRoute, jsonData } from "@/server/http/responses";
import { createAccountRouteContext } from "@/server/account/route-support";
import { GenerationJobService } from "@/server/generation/job-service";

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

    const cancelled = await jobService.cancelJob(jobId, null);
    if (!cancelled) {
      throw new SymposiumError(
        "not_found",
        "Job not found or already in a terminal state.",
      );
    }

    return jsonData({ id: jobId, state: "cancelled" });
  });
}

import { SymposiumError } from "@/domain/contracts";
