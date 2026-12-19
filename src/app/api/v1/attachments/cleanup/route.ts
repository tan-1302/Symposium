import { z } from "zod";

import { parseContract } from "@/domain/contracts";
import { handleApiRoute, jsonData } from "@/server/http/responses";
import { createWorkspaceRouteContext, queryObject } from "@/server/workspace/route-support";

const cleanupQuerySchema = z
  .object({ limit: z.coerce.number().int().min(1).max(100).optional() })
  .strict();

/**
 * Reconcile attachment storage for the workspace: expands expired/failed
 * intents into the durable cleanup queue, deletes objects, then completes rows.
 */
export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const query = parseContract(cleanupQuerySchema, queryObject(request.url), "cleanup query");
    const { attachments } = await createWorkspaceRouteContext(request, { mutating: true });
    return jsonData(await attachments.cleanup(query.limit ?? 20));
  });
}
