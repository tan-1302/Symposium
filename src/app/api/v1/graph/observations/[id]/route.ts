import { updateObservationInputSchema } from "@/domain/graph";
import {
  createGraphRouteContext,
  type EntityRouteContext,
} from "@/server/graph/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

export async function GET(request: Request, context: EntityRouteContext) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request);
    const { id } = await context.params;
    return jsonData(await repository.getObservation(id));
  });
}

export async function PATCH(request: Request, context: EntityRouteContext) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request, {
      mutating: true,
    });
    const { id } = await context.params;
    const input = await parseJsonBody(request, updateObservationInputSchema);
    return jsonData(await repository.updateObservation(id, input));
  });
}
