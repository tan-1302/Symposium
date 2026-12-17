import { loginInputSchema } from "@/domain/identity";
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
    const input = await parseJsonBody(request, loginInputSchema);
    const context = await service.login(input);
    return jsonData(context);
  });
}