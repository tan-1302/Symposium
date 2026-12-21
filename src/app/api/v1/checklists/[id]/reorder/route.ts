import { reorderChecklistItemsInputSchema } from "@/domain/checklist";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import { createWorkspaceRouteContext, workspacePathUuid } from "@/server/workspace/route-support";

type RouteContext = { readonly params: Promise<Record<string, string>> };

/** Atomic task reorder with checklist expected-version check. */
export async function POST(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const checklistId = await workspacePathUuid(context, "id", "checklist id");
    const { checklists } = await createWorkspaceRouteContext(request, { mutating: true });
    const input = await parseJsonBody(request, reorderChecklistItemsInputSchema);
    return jsonData(await checklists.reorder(checklistId, input));
  });
}
