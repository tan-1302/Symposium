import { setCollectionMembersInputSchema } from "@/domain/collections";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import { createWorkspaceRouteContext, workspacePathUuid } from "@/server/workspace/route-support";

type RouteContext = { readonly params: Promise<Record<string, string>> };

/** Transactional replacement of collection membership (order = array order). */
export async function PUT(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "collection id");
    const { collections } = await createWorkspaceRouteContext(request, { mutating: true });
    const input = await parseJsonBody(request, setCollectionMembersInputSchema);
    return jsonData(await collections.setMembers(id, input));
  });
}
