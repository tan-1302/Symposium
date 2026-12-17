/**
 * Shared construction for BE-04 research/learning Route Handlers: reuses the
 * BE-02 auth route context (config fail-closed + exact-origin CSRF), resolves the
 * verified session into an authorized workspace context and composes the
 * PostgreSQL research, learning and source services for that workspace.
 *
 * The workspace always comes from the verified session; client-supplied
 * workspace/user identifiers are never read.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { parseContract, SymposiumError, idempotencyKeySchema } from "@/domain/contracts";
import { entityRefSchema } from "@/domain/contracts";
import {
  createAuthorizedContext,
  requirePermission,
  type AuthorizedRequestContext,
} from "@/server/auth/authorization";
import { createAuthRouteContext } from "@/server/auth/route-support";
import { createSupabaseServerClient } from "@/server/auth/server-client";
import { assertServerOnly } from "@/server/config";

import {
  PostgresLearningRepository,
  PostgresSourceService,
} from "./postgres-learning-repository";
import { PostgresResearchRepository } from "./postgres-research-repository";

export interface ResearchRouteContext {
  readonly supabase: SupabaseClient;
  readonly authorized: AuthorizedRequestContext;
  readonly research: PostgresResearchRepository;
  readonly learning: PostgresLearningRepository;
  readonly sources: PostgresSourceService;
}

export async function createResearchRouteContext(
  request: Request,
  options: { readonly mutating?: boolean } = {},
): Promise<ResearchRouteContext> {
  assertServerOnly("createResearchRouteContext");

  const { service } = await createAuthRouteContext(request, {
    mutating: options.mutating,
  });
  const session = await service.requireSessionContext();
  const authorized = createAuthorizedContext(session);
  requirePermission(authorized, options.mutating ? "canWrite" : "canRead");

  const supabase = await createSupabaseServerClient();
  const shared = { supabase, workspaceId: authorized.workspaceId };
  return {
    supabase,
    authorized,
    research: new PostgresResearchRepository(shared),
    learning: new PostgresLearningRepository(shared),
    sources: new PostgresSourceService(shared),
  };
}

/** Read and validate the Idempotency-Key header for create operations. */
export function requireResearchIdempotencyKey(request: Request): string {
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
export type ResearchRouteArgs = { readonly params: Promise<RouteParams> };

/** Resolve `{type, id}` from `/learning/[entityType]/[id]` path segments. */
export async function entityRefFromParams(
  context: ResearchRouteArgs,
  typeKey = "entityType",
  idKey = "id",
) {
  const params = await context.params;
  return parseContract(
    entityRefSchema,
    { type: params[typeKey], id: params[idKey] },
    "entity reference",
  );
}
