import {
  createResearchRouteContext,
  entityRefFromParams,
  type ResearchRouteArgs,
} from "@/server/research/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";

/** Safe revision history (no Stage 2 content, per-user reveal state only). */
export async function GET(request: Request, context: ResearchRouteArgs) {
  return handleApiRoute(async () => {
    const { learning } = await createResearchRouteContext(request);
    const entityRef = await entityRefFromParams(context);
    return jsonData(await learning.listRevisions(entityRef));
  });
}
