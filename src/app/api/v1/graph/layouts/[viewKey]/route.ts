import { z } from "zod";

import { parseContract } from "@/domain/contracts";
import { layoutPatchInputSchema } from "@/domain/graph";
import {
  createGraphRouteContext,
  type ViewRouteContext,
} from "@/server/graph/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

const viewKeySchema = z.enum(["canvas", "focus", "cluster", "sphere"]);

export async function GET(request: Request, context: ViewRouteContext) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request);
    const { viewKey } = await context.params;
    return jsonData(
      await repository.getLayout(parseContract(viewKeySchema, viewKey, "view key")),
    );
  });
}

export async function PATCH(request: Request, context: ViewRouteContext) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request, {
      mutating: true,
    });
    const { viewKey } = await context.params;
    const input = await parseJsonBody(request, layoutPatchInputSchema);
    return jsonData(
      await repository.patchLayout(
        parseContract(viewKeySchema, viewKey, "view key"),
        input,
      ),
    );
  });
}
