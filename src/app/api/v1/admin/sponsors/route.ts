import { parseContract } from "@/domain/contracts";
import { adminSponsorListQuerySchema } from "@/domain/account";
import { createAdminRouteContext } from "@/server/account/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";
import { queryObject } from "@/server/workspace/route-support";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { admin } = await createAdminRouteContext(request);
    const query = parseContract(
      adminSponsorListQuerySchema,
      queryObject(request.url),
      "sponsors query",
    );
    return jsonData(await admin.listSponsors(query));
  });
}
