import { createSourceInputSchema } from "@/domain/research-sources";
import { createResearchRouteContext } from "@/server/research/route-support";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";

/** Workspace sources available to research revisions and manual links. */
export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { sources } = await createResearchRouteContext(request);
    return jsonData(await sources.list());
  });
}

/** Manual source creation (safe URL validation, workspace scoped). */
export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { sources } = await createResearchRouteContext(request, {
      mutating: true,
    });
    const input = await parseJsonBody(request, createSourceInputSchema);
    return jsonData(await sources.create(input), 201);
  });
}
