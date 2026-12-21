import { handleApiRoute, jsonData } from "@/server/http/responses";
import { createWorkspaceRouteContext, workspacePathUuid } from "@/server/workspace/route-support";

type RouteContext = { readonly params: Promise<Record<string, string>> };

/** Authorized metadata + short-lived signed download URL for a ready attachment. */
export async function GET(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "attachment id");
    const { attachments } = await createWorkspaceRouteContext(request);
    return jsonData(await attachments.content(id));
  });
}

/** Remove an attachment (durable cleanup is scheduled for its storage object). */
export async function DELETE(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "attachment id");
    const { attachments } = await createWorkspaceRouteContext(request, { mutating: true });
    await attachments.remove(id);
    return jsonData({ id, deleted: true });
  });
}
