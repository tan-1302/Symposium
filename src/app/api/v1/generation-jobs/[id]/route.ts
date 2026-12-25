/**
 * AI-03 — Generation job detail endpoint.
 *
 * GET /api/v1/generation-jobs/:id
 * Returns a safe JobDTO — never prompts, provider output, Stage 1/2 content,
 * locked sources or stack traces.
 */

import { parseContract, SymposiumError, uuidSchema } from "@/domain/contracts";
import { createAccountRouteContext } from "@/server/account/route-support";
import { toGenerationJobDto } from "@/server/generation/job-dto";
import { GenerationJobService } from "@/server/generation/job-service";
import { handleApiRoute, jsonData } from "@/server/http/responses";

type RouteContext = { readonly params: Promise<Record<string, string>> };

export async function GET(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const params = await context.params;
    const { authorized } = await createAccountRouteContext(request, {
      mutating: false,
    });

    const jobId = parseContract(uuidSchema, params.id, "job id");
    const jobService = new GenerationJobService({
      workspaceId: authorized.workspaceId,
    });
    const job = await jobService.getJob(jobId);
    if (!job) {
      throw new SymposiumError("not_found", "Generation job not found.");
    }
    return jsonData(toGenerationJobDto(job));
  });
}
