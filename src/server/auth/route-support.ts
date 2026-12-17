/**
 * Shared construction for Route Handlers: validates the auth configuration
 * (demo mode fails closed), enforces same-origin CSRF on mutations, creates a
 * per-request Supabase SSR client and resolves the canonical app origin.
 */
import { SymposiumError } from "@/domain/contracts";
import {
  assertServerOnly,
  getServerAuthConfiguration,
} from "@/server/config";
import { assertSameOrigin } from "@/server/http/csrf";

import { resolveAppOrigin } from "./redirect";
import { createSupabaseServerClient } from "./server-client";
import { AuthService } from "./service";

export interface AuthRouteContext {
  readonly service: AuthService;
  readonly appOrigin: string;
  readonly secureCookies: boolean;
}

function authUnavailable(): SymposiumError {
  return new SymposiumError(
    "transient",
    "Authentication is not configured for this deployment.",
  );
}

export async function createAuthRouteContext(
  request: Request,
  options: { readonly mutating?: boolean } = {},
): Promise<AuthRouteContext> {
  assertServerOnly("createAuthRouteContext");

  let configuration;
  try {
    configuration = getServerAuthConfiguration();
  } catch {
    throw authUnavailable();
  }

  let appOrigin: string;
  try {
    appOrigin = resolveAppOrigin(request, configuration);
  } catch {
    throw authUnavailable();
  }

  if (options.mutating) {
    assertSameOrigin(request, configuration.appOrigin ?? appOrigin);
  }

  const supabase = await createSupabaseServerClient();
  return {
    service: new AuthService({ supabase, appOrigin }),
    appOrigin,
    secureCookies: configuration.secureCookies,
  };
}