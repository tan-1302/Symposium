import { z } from "zod";

import { parseContract, uuidSchema } from "@/domain/contracts";
import { updateResearchEntryInputSchema } from "@/domain/research";
import {
  createResearchRouteContext,
  type ResearchRouteArgs,
} from "@/server/research/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

const deleteBodySchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    idempotencyKey: z.string().optional(),
  })
  .strict();

/** Versioned edit of a personal research entry (autosave-compatible). */
export async function PATCH(request: Request, context: ResearchRouteArgs) {
  return handleApiRoute(async () => {
    const { research } = await createResearchRouteContext(request, {
      mutating: true,
    });
    const params = await context.params;
    const id = parseContract(uuidSchema, params.id, "research entry id");
    const input = await parseJsonBody(request, updateResearchEntryInputSchema);
    return jsonData(await research.updateEntry(id, input));
  });
}

/** Versioned deletion: a stale expectedVersion never removes newer content. */
export async function DELETE(request: Request, context: ResearchRouteArgs) {
  return handleApiRoute(async () => {
    const { research } = await createResearchRouteContext(request, {
      mutating: true,
    });
    const params = await context.params;
    const id = parseContract(uuidSchema, params.id, "research entry id");
    const body = await parseJsonBody(request, deleteBodySchema);
    await research.deleteEntry(id, {
      expectedVersion: body.expectedVersion,
      ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}),
    });
    return jsonData({ id, deleted: true });
  });
}
