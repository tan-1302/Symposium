import { parseContract, uuidSchema } from "@/domain/contracts";
import {
  createResearchRouteContext,
  entityRefFromParams,
  type ResearchRouteArgs,
} from "@/server/research/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";

/** Authorized historical revision projection (reveal rules apply per revision). */
export async function GET(request: Request, context: ResearchRouteArgs) {
  return handleApiRoute(async () => {
    const { learning } = await createResearchRouteContext(request);
    const entityRef = await entityRefFromParams(context);
    const params = await context.params;
    const revisionId = parseContract(uuidSchema, params.revisionId, "revision id");
    return jsonData(await learning.getRevisionLearning(entityRef, revisionId));
  });
}
