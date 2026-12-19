import { handleApiRoute, jsonData } from "@/server/http/responses";
import { createWorkspaceRouteContext, workspacePathUuid } from "@/server/workspace/route-support";

type RouteContext = { readonly params: Promise<Record<string, string>> };

/** Mark a pending upload intent as failed (never downgrades a ready row). */
export async function POST(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "attachment id");
    const { attachments } = await createWorkspaceRouteContext(request, { mutating: true });
    return jsonData(await attachments.fail(id));
  });
}
