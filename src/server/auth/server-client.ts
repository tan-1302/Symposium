/**
 * Server-only Supabase SSR client for Route Handlers and future server
 * services. The browser never imports this module and never receives tokens in
 * a response body; the session lives in HttpOnly, SameSite=Lax cookies.
 */
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

import {
  assertServerOnly,
  getServerAuthConfiguration,
  type ServerAuthConfiguration,
} from "@/server/config";

export const AUTH_COOKIE_BASE_OPTIONS = {
  path: "/",
  sameSite: "lax",
  httpOnly: true,
} as const;

export function buildAuthCookieOptions(configuration: ServerAuthConfiguration) {
  return {
    ...AUTH_COOKIE_BASE_OPTIONS,
    secure: configuration.secureCookies,
  };
}

export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  assertServerOnly("createSupabaseServerClient");
  const configuration = getServerAuthConfiguration();
  const cookieStore = await cookies();

  return createServerClient(
    configuration.supabaseUrl,
    configuration.publishableKey,
    {
      cookieOptions: buildAuthCookieOptions(configuration),
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Server Components cannot write cookies. Route handlers and a
            // future FE-11 proxy refresh cookies; no token is ever logged here.
          }
        },
      },
      auth: {
        flowType: "pkce",
        detectSessionInUrl: false,
        persistSession: true,
        autoRefreshToken: true,
      },
    },
  );
}