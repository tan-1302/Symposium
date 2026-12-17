import { z } from "zod";

import { parseContract, uuidSchema } from "@/domain/contracts";
import {
  createResearchRouteContext,
  entityRefFromParams,
  type ResearchRouteArgs,
} from "@/server/research/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

const revealBodySchema = z.object({ revisionId: uuidSchema }).strict();

/** Explicitly reveal Stage 2 for one user, one entity, one exact revision. */
export async function POST(request: Request, context: ResearchRouteArgs) {
  return handleApiRoute(async () => {
    const { learning } = await createResearchRouteContext(request, {
      mutating: true,
    });
    const entityRef = await entityRefFromParams(context);
    const body = await parseJsonBody(request, revealBodySchema);
    const revisionId = parseContract(uuidSchema, body.revisionId, "revision id");
    return jsonData(await learning.reveal(entityRef, revisionId));
  });
}
