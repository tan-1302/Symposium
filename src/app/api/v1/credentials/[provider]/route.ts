import { credentialInputSchema } from "@/domain/account";
import {
  createAccountRouteContext,
  parsePathProvider,
} from "@/server/account/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

type RouteContext = { readonly params: Promise<Record<string, string>> };

export async function PUT(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const params = await context.params;
    const provider = parsePathProvider(params.provider);
    const { credentials } = await createAccountRouteContext(request, {
      mutating: true,
    });
    const input = await parseJsonBody(request, credentialInputSchema);
    return jsonData(await credentials.put(provider, input));
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const params = await context.params;
    const provider = parsePathProvider(params.provider);
    const { credentials } = await createAccountRouteContext(request, {
      mutating: true,
    });
    return jsonData(await credentials.remove(provider));
  });
}
