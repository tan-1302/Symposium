/**
 * Shared construction for graph Route Handlers: reuses the BE-02 auth route
 * context (config fail-closed + exact-origin CSRF on mutations), resolves the
 * verified session context into an authorized workspace context and composes the
 * PostgreSQL-backed repository for that workspace.
 *
 * Client-supplied workspace / user ids are never read: the workspace always
 * comes from the verified session.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { parseContract, SymposiumError, idempotencyKeySchema } from "@/domain/contracts";
import {
  createAuthorizedContext,
  requirePermission,
  type AuthorizedRequestContext,
} from "@/server/auth/authorization";
import { createAuthRouteContext } from "@/server/auth/route-support";
import { createSupabaseServerClient } from "@/server/auth/server-client";
import { assertServerOnly } from "@/server/config";

import { PostgresGraphRepository } from "./postgres-graph-repository";

export interface GraphRouteContext {
  readonly supabase: SupabaseClient;
  readonly authorized: AuthorizedRequestContext;
  readonly repository: PostgresGraphRepository;
}

export interface GraphRouteOptions {
  readonly mutating?: boolean;
  readonly permission?: "canRead" | "canWrite" | "canArchive";
}

export async function createGraphRouteContext(
  request: Request,
  options: GraphRouteOptions = {},
): Promise<GraphRouteContext> {
  assertServerOnly("createGraphRouteContext");

  const { service } = await createAuthRouteContext(request, {
    mutating: options.mutating,
  });
  const session = await service.requireSessionContext();
  const authorized = createAuthorizedContext(session);
  requirePermission(authorized, options.permission ?? (options.mutating ? "canWrite" : "canRead"));

  const supabase = await createSupabaseServerClient();
  return {
    supabase,
    authorized,
    repository: new PostgresGraphRepository({
      supabase,
      workspaceId: authorized.workspaceId,
    }),
  };
}

/** Read and validate the `Idempotency-Key` header for create operations. */
export function requireIdempotencyKey(request: Request): string {
  const raw = request.headers.get("idempotency-key");
  if (!raw) {
    throw new SymposiumError(
      "invalid_request",
      "An Idempotency-Key header is required for this operation.",
    );
  }
  return parseContract(idempotencyKeySchema, raw, "Idempotency-Key header");
}

/** Route params for `[id]` segments (Next.js 16 passes a promise). */
export type EntityRouteContext = {
  readonly params: Promise<{ readonly id: string }>;
};

export type ViewRouteContext = {
  readonly params: Promise<{ readonly viewKey: string }>;
};
