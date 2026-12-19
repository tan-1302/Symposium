import { createChecklistItemInputSchema } from "@/domain/checklist";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import {
  createWorkspaceRouteContext,
  requireWorkspaceIdempotencyKey,
  workspacePathUuid,
} from "@/server/workspace/route-support";

type RouteContext = { readonly params: Promise<Record<string, string>> };

/** Idempotent creation of a task appended to the checklist. */
export async function POST(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const checklistId = await workspacePathUuid(context, "id", "checklist id");
    const { checklists } = await createWorkspaceRouteContext(request, { mutating: true });
    const idempotencyKey = requireWorkspaceIdempotencyKey(request);
    const input = await parseJsonBody(request, createChecklistItemInputSchema);
    return jsonData(await checklists.createItem(checklistId, input, { idempotencyKey }), 201);
  });
}
