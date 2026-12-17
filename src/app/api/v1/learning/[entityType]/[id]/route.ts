import {
  createResearchRouteContext,
  entityRefFromParams,
  type ResearchRouteArgs,
} from "@/server/research/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";

/** Locked/revealed Stage 1+2 projection for an Observation or Connection. */
export async function GET(request: Request, context: ResearchRouteArgs) {
  return handleApiRoute(async () => {
    const { learning } = await createResearchRouteContext(request);
    const entityRef = await entityRefFromParams(context);
    return jsonData(await learning.getLearning(entityRef));
  });
}
