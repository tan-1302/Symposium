/**
 * Shared route construction for BE-06 account and administration endpoints.
 * Reuses the BE-02 auth context (config fail-closed + exact-origin CSRF) and
 * derives the verified session actor/workspace. Admin routes additionally
 * verify global admin status inside the database via `admin_api`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  adminContextSchema,
  providerSchema,
  type Provider,
} from "@/domain/account";
import {
  parseContract,
  SymposiumError,
  uuidSchema,
  type UUID,
} from "@/domain/contracts";
import type { SessionContext } from "@/domain/identity";
import {
  createAuthorizedContext,
  requirePermission,
  type AuthorizedRequestContext,
} from "@/server/auth/authorization";
import { createAuthRouteContext } from "@/server/auth/route-support";
import { createSupabaseServerClient } from "@/server/auth/server-client";
import { assertServerOnly } from "@/server/config";

import { AdminService } from "./admin-service";
import { CredentialService } from "./credential-service";
import { ProfileService } from "./profile-service";
import { callAdminRpc } from "./rpc";

export interface AccountRouteContext {
  readonly supabase: SupabaseClient;
  readonly session: SessionContext;
  readonly authorized: AuthorizedRequestContext;
  readonly profile: ProfileService;
  readonly credentials: CredentialService;
}

export interface AdminRouteContext extends AccountRouteContext {
  readonly admin: AdminService;
}

export async function createAccountRouteContext(
  request: Request,
  options: { readonly mutating?: boolean } = {},
): Promise<AccountRouteContext> {
  assertServerOnly("createAccountRouteContext");
  const { service } = await createAuthRouteContext(request, {
    mutating: options.mutating,
  });
  const session = await service.requireSessionContext();
  const authorized = createAuthorizedContext(session);
  requirePermission(authorized, options.mutating ? "canWrite" : "canRead");

  const supabase = await createSupabaseServerClient();
  return {
    supabase,
    session,
    authorized,
    profile: new ProfileService({ supabase }),
    credentials: new CredentialService({
      supabase,
      userId: authorized.userId,
    }),
  };
}

export async function createAdminRouteContext(
  request: Request,
  options: { readonly mutating?: boolean } = {},
): Promise<AdminRouteContext> {
  assertServerOnly("createAdminRouteContext");
  const account = await createAccountRouteContext(request, options);
  const adminContext = await callAdminRpc(
    account.supabase,
    "get_admin_context",
    {},
    adminContextSchema,
    "admin context",
  );
  if (adminContext.userId !== account.authorized.userId) {
    throw new SymposiumError(
      "forbidden",
      "Administrative authorization is required.",
    );
  }
  return {
    ...account,
    admin: new AdminService({
      supabase: account.supabase,
      userId: account.authorized.userId,
    }),
  };
}

export function parsePathProvider(value: string | undefined): Provider {
  try {
    return parseContract(providerSchema, value, "provider");
  } catch {
    throw new SymposiumError(
      "invalid_request",
      "The provider in the request path is not valid.",
    );
  }
}

export function parsePathUuid(value: string | undefined, label: string): UUID {
  try {
    return parseContract(uuidSchema, value, label);
  } catch {
    throw new SymposiumError(
      "invalid_request",
      `The ${label} in the request path is not valid.`,
    );
  }
}

type RouteParams = Record<string, string>;
export type ProviderRouteArgs = { readonly params: Promise<RouteParams> };

export async function routeParams(
  context: ProviderRouteArgs,
): Promise<RouteParams> {
  return context.params;
}
