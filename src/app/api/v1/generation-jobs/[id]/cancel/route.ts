/**
 * AI-03 — Generation job cancellation endpoint.
 *
 * POST /api/v1/generation-jobs/:id/cancel
 * Cooperative cancellation — the worker checks cancellation before provider
 * calls and publication is lease-fenced inside the database, so a cancelled
 * job can never publish a revision or overwrite the terminal state.
 */

import { parseContract, SymposiumError, uuidSchema } from "@/domain/contracts";
import { createAccountRouteContext } from "@/server/account/route-support";
import { toGenerationJobDto } from "@/server/generation/job-dto";
import { GenerationJobService } from "@/server/generation/job-service";
import { QuotaService } from "@/server/generation/quota-service";
import { handleApiRoute, jsonData } from "@/server/http/responses";

type RouteContext = { readonly params: Promise<Record<string, string>> };

export async function POST(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const params = await context.params;
    const { authorized } = await createAccountRouteContext(request, {
      mutating: true,
    });

    const jobId = parseContract(uuidSchema, params.id, "job id");
    const jobService = new GenerationJobService({
      workspaceId: authorized.workspaceId,
    });

    const cancelled = await jobService.cancelJob(jobId, null);
    if (!cancelled) {
      throw new SymposiumError(
        "not_found",
        "Job not found or already in a terminal state.",
      );
    }

    const quotaService = new QuotaService({ userId: authorized.userId });
    try {
      await quotaService.release(jobId);
    } catch {
      // Quota release is idempotent and retriable; cancellation remains valid.
    }

    const job = await jobService.getJob(jobId);
    if (!job) {
      throw new SymposiumError("not_found", "Generation job not found.");
    }
    return jsonData(toGenerationJobDto(job));
  });
}
