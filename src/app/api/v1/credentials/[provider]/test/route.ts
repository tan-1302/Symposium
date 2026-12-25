import { credentialTestInputSchema } from "@/domain/account";
import {
  createAccountRouteContext,
  parsePathProvider,
} from "@/server/account/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

type RouteContext = { readonly params: Promise<Record<string, string>> };

export async function POST(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const params = await context.params;
    const provider = parsePathProvider(params.provider);
    const { credentials } = await createAccountRouteContext(request, {
      mutating: true,
    });
    const input = await parseJsonBody(request, credentialTestInputSchema);
    return jsonData(await credentials.test(provider, input));
  });
}
