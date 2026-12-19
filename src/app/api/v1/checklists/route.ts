import { parseContract } from "@/domain/contracts";
import {
  checklistListQuerySchema,
  createChecklistInputSchema,
} from "@/domain/checklist";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import {
  createWorkspaceRouteContext,
  queryObject,
  requireWorkspaceIdempotencyKey,
} from "@/server/workspace/route-support";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { checklists } = await createWorkspaceRouteContext(request);
    const query = parseContract(
      checklistListQuerySchema,
      queryObject(request.url),
      "checklist query",
    );
    return jsonData(await checklists.list(query));
  });
}

export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { checklists } = await createWorkspaceRouteContext(request, { mutating: true });
    const idempotencyKey = requireWorkspaceIdempotencyKey(request);
    const input = await parseJsonBody(request, createChecklistInputSchema);
    return jsonData(await checklists.create(input, { idempotencyKey }), 201);
  });
}
