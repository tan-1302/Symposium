import { handleApiRoute, jsonData } from "@/server/http/responses";
import { createAccountRouteContext } from "@/server/account/route-support";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { credentials } = await createAccountRouteContext(request);
    return jsonData(await credentials.availability());
  });
}
