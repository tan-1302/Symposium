import { archiveNoteInputSchema, updateNoteInputSchema } from "@/domain/notes";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import { createWorkspaceRouteContext, workspacePathUuid } from "@/server/workspace/route-support";

type RouteContext = { readonly params: Promise<Record<string, string>> };

export async function GET(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "note id");
    const { notes } = await createWorkspaceRouteContext(request);
    return jsonData(await notes.get(id));
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "note id");
    const { notes } = await createWorkspaceRouteContext(request, { mutating: true });
    const input = await parseJsonBody(request, updateNoteInputSchema);
    return jsonData(await notes.update(id, input));
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return handleApiRoute(async () => {
    const id = await workspacePathUuid(context, "id", "note id");
    const { notes } = await createWorkspaceRouteContext(request, { mutating: true });
    const input = await parseJsonBody(request, archiveNoteInputSchema);
    return jsonData(await notes.archive(id, input));
  });
}
