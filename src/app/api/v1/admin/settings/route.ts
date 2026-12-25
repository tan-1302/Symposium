import { adminSettingsPatchSchema } from "@/domain/account";
import { createAdminRouteContext } from "@/server/account/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { admin } = await createAdminRouteContext(request);
    return jsonData(await admin.getSettings());
  });
}

export async function PATCH(request: Request) {
  return handleApiRoute(async () => {
    const { admin } = await createAdminRouteContext(request, { mutating: true });
    const input = await parseJsonBody(request, adminSettingsPatchSchema);
    return jsonData(await admin.updateSettings(input));
  });
}
