import { parseContract } from "@/domain/contracts";
import {
  attachmentParentSchema,
  attachmentUploadIntentRequestSchema,
} from "@/domain/workspace-attachments";
import { handleApiRoute, jsonData, parseJsonBody } from "@/server/http/responses";
import { createWorkspaceRouteContext, queryObject } from "@/server/workspace/route-support";

/** List attachments for one authorized parent (`?type=&id=`). */
export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const query = queryObject(request.url);
    const parent = parseContract(
      attachmentParentSchema,
      { type: query.type, id: query.id },
      "attachment parent",
    );
    const { attachments } = await createWorkspaceRouteContext(request);
    return jsonData(await attachments.list(parent));
  });
}

/** Create an upload intent and return a short-lived signed upload ticket. */
export async function POST(request: Request) {
  return handleApiRoute(async () => {
    const { attachments } = await createWorkspaceRouteContext(request, { mutating: true });
    const input = await parseJsonBody(request, attachmentUploadIntentRequestSchema);
    return jsonData(await attachments.createUploadTicket(input), 201);
  });
}
