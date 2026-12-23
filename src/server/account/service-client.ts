/**
 * Server-only helper for privileged database RPCs (service_role).
 * Every caller must have already verified the authenticated session actor; the
 * service-role key never reaches the browser and is never logged.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { SymposiumError } from "@/domain/contracts";
import { assertServerOnly, getServerConfiguration } from "@/server/config";

export function createServerServiceRoleClient(): SupabaseClient {
  assertServerOnly("createServerServiceRoleClient");
  const configuration = getServerConfiguration();
  const url =
    configuration.database?.supabaseUrl ?? configuration.auth?.supabaseUrl ?? null;
  const key = configuration.database?.serviceRoleKey ?? null;
  if (!url || !key) {
    throw new SymposiumError(
      "transient",
      "Server privileged database access is not configured for this deployment.",
    );
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
