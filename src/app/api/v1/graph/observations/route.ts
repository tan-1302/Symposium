import { createObservationInputSchema } from "@/domain/graph";
import { createGraphRouteContext, requireIdempotencyKey } from "@/server/graph/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request, {
      mutating: true,
    });
    const idempotencyKey = requireIdempotencyKey(request);
    const input = await parseJsonBody(request, createObservationInputSchema);
    const observation = await repository.createObservation(input, {
      idempotencyKey,
    });
    return jsonData(observation, 201);
  });
}
