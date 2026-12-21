import { z } from "zod";

import { updateChecklistInputSchema } from "@/domain/checklist";
import { versionSchema } from "@/domain/contracts";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import { createWorkspaceRouteContext, workspacePathUuid } from "@/server/workspace/route-support";

type RouteContext = { readonly params: Promise<Record<string, string>> };
const archiveInputSchema = z.object({ expectedVersion: versionSchema }).strict();

export async function GET(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "checklist id");
    const { checklists } = await createWorkspaceRouteContext(request);
    return jsonData(await checklists.get(id));
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "checklist id");
    const { checklists } = await createWorkspaceRouteContext(request, { mutating: true });
    const input = await parseJsonBody(request, updateChecklistInputSchema);
    return jsonData(await checklists.update(id, input));
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "checklist id");
    const { checklists } = await createWorkspaceRouteContext(request, { mutating: true });
    const input = await parseJsonBody(request, archiveInputSchema);
    return jsonData(await checklists.archive(id, input.expectedVersion));
  });
}
