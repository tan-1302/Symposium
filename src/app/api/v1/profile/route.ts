import { updateProfileInputSchema } from "@/domain/identity";
import { createAuthRouteContext } from "@/server/auth/route-support";
import {
  handleApiRoute,
  jsonData,
  parseJsonBody,
} from "@/server/http/responses";



export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { service } = await createAuthRouteContext(request);
    const profile = await service.getProfile();
    return jsonData(profile);
  });
}

export async function PATCH(request: Request) {
  return handleApiRoute(async () => {
    const { service } = await createAuthRouteContext(request, {
      mutating: true,
    });
    const input = await parseJsonBody(request, updateProfileInputSchema);
    const profile = await service.updateProfile(input);
    return jsonData(profile);
  });
}