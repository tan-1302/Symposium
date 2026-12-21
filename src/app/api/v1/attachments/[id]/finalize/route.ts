import { handleApiRoute, jsonData } from "@/server/http/responses";
import { createWorkspaceRouteContext, workspacePathUuid } from "@/server/workspace/route-support";

type RouteContext = { readonly params: Promise<Record<string, string>> };

/**
 * Finalize an uploaded attachment: preflight + external binary inspection by
 * the server, then the authoritative conditional database transition. A
 * removed/expired intent fails with a typed error and can never be recreated.
 */
export async function POST(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "attachment id");
    const { attachments } = await createWorkspaceRouteContext(request, { mutating: true });
    return jsonData(await attachments.finalize(id));
  });
}
