import { parseContract } from "@/domain/contracts";
import {
  collectionListQuerySchema,
  createCollectionInputSchema,
} from "@/domain/collections";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import {
  createWorkspaceRouteContext,
  queryObject,
  requireWorkspaceIdempotencyKey,
} from "@/server/workspace/route-support";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { collections } = await createWorkspaceRouteContext(request);
    const query = parseContract(
      collectionListQuerySchema,
      queryObject(request.url),
      "collection query",
    );
    return jsonData(await collections.list(query));
  });
}

export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { collections } = await createWorkspaceRouteContext(request, { mutating: true });
    const idempotencyKey = requireWorkspaceIdempotencyKey(request);
    const input = await parseJsonBody(request, createCollectionInputSchema);
    return jsonData(await collections.create(input, { idempotencyKey }), 201);
  });
}
