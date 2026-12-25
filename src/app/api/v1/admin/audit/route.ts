import { parseContract } from "@/domain/contracts";
import { adminAuditQuerySchema } from "@/domain/account";
import { createAdminRouteContext } from "@/server/account/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";
import { queryObject } from "@/server/workspace/route-support";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { admin } = await createAdminRouteContext(request);
    const query = parseContract(
      adminAuditQuerySchema,
      queryObject(request.url),
      "audit query",
    );
    return jsonData(await admin.listAudit(query));
  });
}
