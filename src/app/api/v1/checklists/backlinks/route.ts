import { parseContract } from "@/domain/contracts";
import { checklistItemBacklinkQuerySchema } from "@/domain/checklist";
import { handleApiRoute, jsonData } from "@/server/http/responses";
import {
  createWorkspaceRouteContext,
  queryObject,
} from "@/server/workspace/route-support";

/** Authoritative entity-scoped checklist item backlinks (BE-07). */
export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { checklists } = await createWorkspaceRouteContext(request);
    const query = parseContract(
      checklistItemBacklinkQuerySchema,
      queryObject(request.url),
      "checklist item backlink query",
    );
    return jsonData(await checklists.listItemBacklinkPage(query));
  });
}
