/**
 * Shared construction for BE-05 workspace Route Handlers (notes, checklists,
 * collections, activity, attachments). Reuses the BE-02 auth context
 * (config fail-closed + exact-origin CSRF) and resolves the verified session
 * into an authorized workspace context. Client-supplied workspace/user ids are
 * never read.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { idempotencyKeySchema, parseContract, SymposiumError, uuidSchema } from "@/domain/contracts";
import type { UUID } from "@/domain/contracts";
import {
  createAuthorizedContext,
  requirePermission,
  type AuthorizedRequestContext,
} from "@/server/auth/authorization";
import { createAuthRouteContext } from "@/server/auth/route-support";
import { createSupabaseServerClient } from "@/server/auth/server-client";
import { assertServerOnly } from "@/server/config";

import { PostgresAttachmentService } from "./attachment-service";
import { PostgresChecklistRepository } from "./checklist-repository";
import { PostgresActivityRepository, PostgresCollectionRepository } from "./collection-repository";
import { PostgresNotesRepository } from "./notes-repository";

export interface WorkspaceRouteContext {
  readonly supabase: SupabaseClient;
  readonly authorized: AuthorizedRequestContext;
  readonly notes: PostgresNotesRepository;
  readonly checklists: PostgresChecklistRepository;
  readonly collections: PostgresCollectionRepository;
  readonly activity: PostgresActivityRepository;
  readonly attachments: PostgresAttachmentService;
}

export async function createWorkspaceRouteContext(
  request: Request,
  options: { readonly mutating?: boolean } = {},
): Promise<WorkspaceRouteContext> {
  assertServerOnly("createWorkspaceRouteContext");

  const { service } = await createAuthRouteContext(request, {
    mutating: options.mutating,
  });
  const session = await service.requireSessionContext();
  const authorized = createAuthorizedContext(session);
  requirePermission(authorized, options.mutating ? "canWrite" : "canRead");

  const supabase = await createSupabaseServerClient();
  const shared = { supabase, workspaceId: authorized.workspaceId, userId: authorized.userId };
  return {
    supabase,
    authorized,
    notes: new PostgresNotesRepository(shared),
    checklists: new PostgresChecklistRepository(shared),
    collections: new PostgresCollectionRepository(shared),
    activity: new PostgresActivityRepository(shared),
    attachments: new PostgresAttachmentService(shared),
  };
}

/** Read and validate the Idempotency-Key header for create operations. */
export function requireWorkspaceIdempotencyKey(request: Request): string {
  const raw = request.headers.get("idempotency-key");
  if (!raw) {
    throw new SymposiumError(
      "invalid_request",
      "An Idempotency-Key header is required for this operation.",
    );
  }
  return parseContract(idempotencyKeySchema, raw, "Idempotency-Key header");
}

type RouteParams = Record<string, string>;
export type WorkspaceRouteArgs = { readonly params: Promise<RouteParams> };

/** Parse a UUID path segment; malformed path ids are 400 `invalid_request`. */
export function parseWorkspacePathUuid(value: string | undefined, label: string): UUID {
  try {
    return parseContract(uuidSchema, value, label);
  } catch {
    throw new SymposiumError("invalid_request", `The ${label} in the request path is not valid.`);
  }
}

export async function workspacePathUuid(
  context: WorkspaceRouteArgs,
  key = "id",
  label = "record id",
): Promise<UUID> {
  const params = await context.params;
  return parseWorkspacePathUuid(params[key], label);
}

/** Collect the first value of each query-string parameter. */
export function queryObject(url: string): Record<string, string> {
  const params = new URL(url).searchParams;
  const out: Record<string, string> = {};
  for (const key of new Set(params.keys())) {
    const value = params.get(key);
    if (value !== null) out[key] = value;
  }
  return out;
}
