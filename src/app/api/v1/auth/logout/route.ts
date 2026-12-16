import { createAuthRouteContext } from "@/server/auth/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";



export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { service } = await createAuthRouteContext(request, {
      mutating: true,
    });
    await service.logout();
    return jsonData({ signedOut: true });
  });
}