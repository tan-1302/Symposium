import { z } from "zod";

import { parseContract, uuidSchema } from "@/domain/contracts";
import {
  createResearchRouteContext,
  parsePathUuid,
  type ResearchRouteArgs,
} from "@/server/research/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";

const unlinkQuerySchema = z.object({
  entityType: z.enum(["observation", "connection"]),
  entityId: uuidSchema,
});

/** Remove a manual source link (links on published revisions are immutable). */
export async function DELETE(request: Request, context: ResearchRouteArgs) {
  return handleApiRoute(async () => {
    const { sources } = await createResearchRouteContext(request, {
      mutating: true,
    });
    const params = await context.params;
    const linkId = parsePathUuid(params.linkId, "source link id");
    const url = new URL(request.url);
    const query = parseContract(
      unlinkQuerySchema,
      {
        entityType: url.searchParams.get("entityType") ?? "",
        entityId: url.searchParams.get("entityId") ?? "",
      },
      "entity query",
    );
    await sources.unlink({ type: query.entityType, id: query.entityId }, linkId);
    return jsonData({ id: linkId, deleted: true });
  });
}
