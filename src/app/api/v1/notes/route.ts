import { parseContract } from "@/domain/contracts";
import { createNoteInputSchema, noteListQuerySchema } from "@/domain/notes";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import {
  createWorkspaceRouteContext,
  queryObject,
  requireWorkspaceIdempotencyKey,
} from "@/server/workspace/route-support";

/** Search / filter workspace notes. */
export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { notes } = await createWorkspaceRouteContext(request);
    const query = parseContract(noteListQuerySchema, queryObject(request.url), "note query");
    return jsonData(await notes.list(query));
  });
}

/** Idempotent creation of a personal note. */
export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { notes } = await createWorkspaceRouteContext(request, { mutating: true });
    const idempotencyKey = requireWorkspaceIdempotencyKey(request);
    const input = await parseJsonBody(request, createNoteInputSchema);
    return jsonData(await notes.create(input, { idempotencyKey }), 201);
  });
}
