import { settingsPatchSchema } from "@/domain/account";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import { createAccountRouteContext } from "@/server/account/route-support";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { profile } = await createAccountRouteContext(request);
    return jsonData(await profile.getSettings());
  });
}

export async function PATCH(request: Request) {
  return handleApiRoute(async () => {
    const { profile } = await createAccountRouteContext(request, {
      mutating: true,
    });
    const input = await parseJsonBody(request, settingsPatchSchema);
    return jsonData(await profile.updateSettings(input));
  });
}
