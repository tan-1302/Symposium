import { z } from "zod";

import { entityRefSchema } from "@/domain/contracts";
import { linkSourceInputSchema } from "@/domain/research-sources";
import { createResearchRouteContext } from "@/server/research/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

const linkBodySchema = z
  .object({ entityRef: entityRefSchema, link: linkSourceInputSchema })
  .strict();

/** Attach a workspace source to an Observation/Connection (optionally to one revision). */
export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { sources } = await createResearchRouteContext(request, {
      mutating: true,
    });
    const body = await parseJsonBody(request, linkBodySchema);
    return jsonData(await sources.link(body.entityRef, body.link), 201);
  });
}
