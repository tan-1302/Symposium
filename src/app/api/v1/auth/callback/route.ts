import { SymposiumError } from "@/domain/contracts";
import { safeNextPath } from "@/server/auth/redirect";
import { createAuthRouteContext } from "@/server/auth/route-support";
import {
  handleApiRoute,
  jsonData,
  redirectResponse,
} from "@/server/http/responses";



function verifyType(value: string | null): "signup" | "recovery" | "email" | null {
  return value === "signup" || value === "recovery" || value === "email"
    ? value
    : null;
}

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { service, appOrigin } = await createAuthRouteContext(request);
    const url = new URL(request.url);
    const formatJson =
      url.searchParams.get("format") === "json" ||
      (request.headers.get("accept") ?? "").includes("application/json");
    const nextPath = safeNextPath(url.searchParams.get("next"), "/");

    try {
      const code = url.searchParams.get("code");
      const tokenHash = url.searchParams.get("token_hash");
      const type = verifyType(url.searchParams.get("type"));

      let context;
      if (code) {
        context = await service.exchangeCode(code);
      } else if (tokenHash && type) {
        context = await service.verifyTokenHash(tokenHash, type);
      } else {
        throw new SymposiumError(
          "invalid_request",
          "The authentication link is incomplete or invalid.",
        );
      }

      if (formatJson) return jsonData(context);
      return redirectResponse(new URL(nextPath, appOrigin));
    } catch (error) {
      if (formatJson) throw error;
      const target = new URL(nextPath, appOrigin);
      target.searchParams.set("auth_error", "invalid_or_expired");
      return redirectResponse(target);
    }
  });
}