import { graphViewKeys } from "@/domain/graph";
import { createGraphRouteContext } from "@/server/graph/route-support";
import { handleApiRoute, jsonData } from "@/server/http/responses";
import { parseContract } from "@/domain/contracts";
import { z } from "zod";

const viewQuerySchema = z.enum(graphViewKeys);

export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { repository } = await createGraphRouteContext(request);
    const url = new URL(request.url);
    const viewParam = url.searchParams.get("view");
    const viewKey = viewParam
      ? parseContract(viewQuerySchema, viewParam, "view key")
      : "canvas";
    const snapshot = await repository.getGraph({ viewKey });
    return jsonData(snapshot);
  });
}
