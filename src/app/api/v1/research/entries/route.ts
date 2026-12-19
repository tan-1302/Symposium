import { z } from "zod";

import { parseContract, uuidSchema } from "@/domain/contracts";
import {
  createResearchEntryInputSchema,
  type CreateResearchEntryInput,
} from "@/domain/research";
import {
  createResearchRouteContext,
  requireResearchIdempotencyKey,
} from "@/server/research/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

const entityQuerySchema = z.object({
  entityType: z.enum(["observation", "connection"]),
  entityId: uuidSchema,
});

/** Personal research entries attached to one entity. */
export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { research } = await createResearchRouteContext(request);
    const url = new URL(request.url);
    const query = parseContract(
      entityQuerySchema,
      {
        entityType: url.searchParams.get("entityType") ?? "",
        entityId: url.searchParams.get("entityId") ?? "",
      },
      "entity query",
    );
    return jsonData(
      await research.listEntries({ type: query.entityType, id: query.entityId }),
    );
  });
}

/** Idempotent creation of a personal hypothesis / investigation / raw thought. */
export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { research } = await createResearchRouteContext(request, {
      mutating: true,
    });
    const idempotencyKey = requireResearchIdempotencyKey(request);
    const input = (await parseJsonBody(
      request,
      createResearchEntryInputSchema,
    )) as CreateResearchEntryInput;
    return jsonData(await research.createEntry(input, { idempotencyKey }), 201);
  });
}
