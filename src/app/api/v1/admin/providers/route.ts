import { createAdminRouteContext } from "@/server/account/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { admin } = await createAdminRouteContext(request);
    return jsonData(await admin.listProviders());
  });
}
