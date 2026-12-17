import { knowledgeSearchQuerySchema } from "@/domain/graph";
import { parseContract } from "@/domain/contracts";
import { createGraphRouteContext } from "@/server/graph/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request);
    const url = new URL(request.url);
    const query = parseContract(
      knowledgeSearchQuerySchema,
      { text: url.searchParams.get("q") ?? "" },
      "search query",
    );
    return jsonData(await repository.search(query));
  });
}
