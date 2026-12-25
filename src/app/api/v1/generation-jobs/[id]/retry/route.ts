/**
 * AI-03 — Generation job retry endpoint.
 *
 * POST /api/v1/generation-jobs/:id/retry
 * Requeues a failed or cancelled job after checking quota. The existing
 * reservation for the job is reused so the unique job reservation invariant is
 * preserved; failed reservations are released before retry.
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
    const existing = await jobService.getJob(jobId);
    if (!existing) {
      throw new SymposiumError("not_found", "Generation job not found.");
    }
    if (existing.state !== "failed" && existing.state !== "cancelled") {
      throw new SymposiumError(
        "conflict",
        "This job cannot be retried in its current state.",
      );
    }
    if (existing.attempt >= existing.maxAttempts) {
      throw new SymposiumError(
        "conflict",
        "Retry attempts are exhausted for this job.",
      );
    }

    const quotaService = new QuotaService({ userId: authorized.userId });
    try {
      // Clear a stale reserved/expired reservation from a crashed worker before
      // reusing the job's unique reservation row.
      await quotaService.release(jobId);
    } catch {
      // Releasing a non-reserved row is a no-op; reserve below is authoritative.
    }
    await quotaService.reserve({
      reservedUnits: 10,
      jobId,
      expiresInMinutes: 60,
    });

    let job;
    try {
      job = await jobService.retryJob(jobId);
    } catch (error) {
      try {
        await quotaService.release(jobId);
      } catch {
        // Preserve the original retry error.
      }
      throw error;
    }
    if (!job) {
      try {
        await quotaService.release(jobId);
      } catch {
        // Preserve the not-found response.
      }
      throw new SymposiumError(
        "not_found",
        "Job not found or not in a retryable state.",
      );
    }

    return jsonData(toGenerationJobDto(job));
  });
}
