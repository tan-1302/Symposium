import { registerInputSchema } from "@/domain/identity";
import { createAuthRouteContext } from "@/server/auth/route-support";
import {
  handleApiRoute,
  jsonData,
  parseJsonBody,
} from "@/server/http/responses";



export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { service } = await createAuthRouteContext(request, {
      mutating: true,
    });
    const input = await parseJsonBody(request, registerInputSchema);
    const outcome = await service.register(input);
    if (outcome.status === "authenticated") {
      return jsonData(outcome.context, 201);
    }
    return jsonData({ status: outcome.status }, 202);
  });
}