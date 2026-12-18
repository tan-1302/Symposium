import { z } from "zod";

import { parseContract } from "@/domain/contracts";
import {
  createGraphRouteContext,
  type EntityRouteContext,
} from "@/server/graph/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

const archiveBodySchema = z.object({ expectedVersion: z.number().int().positive() }).strict();

export async function POST(request: Request, context: EntityRouteContext) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request, {
      mutating: true,
      permission: "canArchive",
    });
    const { id } = await context.params;
    const body = await parseJsonBody(request, archiveBodySchema);
    const result = await repository.archiveObservation(id, {
      expectedVersion: parseContract(z.number().int().positive(), body.expectedVersion, "expectedVersion"),
    });
    return jsonData(result);
  });
}
