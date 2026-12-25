import { sponsorGrantInputSchema } from "@/domain/account";
import {
  createAdminRouteContext,
  parsePathUuid,
} from "@/server/account/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

type RouteContext = { readonly params: Promise<Record<string, string>> };

export async function PATCH(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const params = await context.params;
    const userId = parsePathUuid(params.userId, "user id");
    const { admin } = await createAdminRouteContext(request, { mutating: true });
    const input = await parseJsonBody(request, sponsorGrantInputSchema);
    return jsonData(await admin.upsertSponsorGrant(userId, input));
  });
}
