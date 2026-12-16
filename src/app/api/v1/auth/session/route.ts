import { createAuthRouteContext } from "@/server/auth/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";



export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { service } = await createAuthRouteContext(request);
    const context = await service.requireSessionContext();
    return jsonData(context);
  });
}