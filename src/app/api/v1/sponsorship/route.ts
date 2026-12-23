import { handleApiRoute, jsonData } from "@/server/http/responses";
import { createAccountRouteContext } from "@/server/account/route-support";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { profile } = await createAccountRouteContext(request);
    return jsonData(await profile.getSponsorship());
  });
}
