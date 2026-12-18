import { updateConnectionInputSchema } from "@/domain/graph";
import {
  createGraphRouteContext,
  type EntityRouteContext,
} from "@/server/graph/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

export async function GET(request: Request, context: EntityRouteContext) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request);
    const { id } = await context.params;
    return jsonData(await repository.getConnection(id));
  });
}

export async function PATCH(request: Request, context: EntityRouteContext) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request, {
      mutating: true,
    });
    const { id } = await context.params;
    const input = await parseJsonBody(request, updateConnectionInputSchema);
    return jsonData(await repository.updateConnection(id, input));
  });
}
