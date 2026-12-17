import {
  createGraphRouteContext,
  type EntityRouteContext,
} from "@/server/graph/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";

export async function GET(request: Request, context: EntityRouteContext) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request);
    const { id } = await context.params;
    return jsonData(await repository.previewObservationArchive(id));
  });
}
