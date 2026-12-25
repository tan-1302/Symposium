import { parseContract } from "@/domain/contracts";
import { adminListQuerySchema, usagePolicyInputSchema } from "@/domain/account";
import { createAdminRouteContext } from "@/server/account/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import { queryObject } from "@/server/workspace/route-support";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { admin } = await createAdminRouteContext(request);
    const query = parseContract(
      adminListQuerySchema,
      queryObject(request.url),
      "usage policies query",
    );
    return jsonData(await admin.listUsagePolicies(query));
  });
}

export async function PUT(request: Request) {
  return handleApiRoute(async () => {
    const { admin } = await createAdminRouteContext(request, { mutating: true });
    const input = await parseJsonBody(request, usagePolicyInputSchema);
    return jsonData(await admin.upsertUsagePolicy(input));
  });
}
