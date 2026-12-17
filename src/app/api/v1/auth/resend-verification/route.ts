import { resendVerificationInputSchema } from "@/domain/identity";
import { createAuthRouteContext } from "@/server/auth/route-support";
import {
  handleApiRoute,
  jsonData,
  parseJsonBody,
} from "@/server/http/responses";



export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { service } = await createAuthRouteContext(request, {
      mutating: true,
    });
    const input = await parseJsonBody(request, resendVerificationInputSchema);
    await service.resendVerification(input.email);
    return jsonData({ status: "accepted" }, 202);
  });
}