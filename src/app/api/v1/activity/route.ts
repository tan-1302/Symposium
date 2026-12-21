import { parseContract } from "@/domain/contracts";
import { activityListQuerySchema } from "@/domain/collections";
import { handleApiRoute, jsonData } from "@/server/http/responses";
import { createWorkspaceRouteContext, queryObject } from "@/server/workspace/route-support";

/** Workspace activity feed (safe, server-derived metadata only). */
export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { activity } = await createWorkspaceRouteContext(request);
    const query = parseContract(
      activityListQuerySchema,
      queryObject(request.url),
      "activity query",
    );
    return jsonData(await activity.list(query));
  });
}
