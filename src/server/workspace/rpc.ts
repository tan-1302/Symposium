/**
 * Server-only shared helper for the narrow `workspace_api` RPC surface (BE-05).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";

import { parseContract, SymposiumError } from "@/domain/contracts";
import { assertServerOnly } from "@/server/config";
import { toSymposiumError } from "@/server/database/errors";

export async function callWorkspaceRpc<T>(
  supabase: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
  label: string,
): Promise<T> {
  assertServerOnly("callWorkspaceRpc");
  const { data, error } = await supabase.schema("workspace_api").rpc(name, args);
  if (error) throw toSymposiumError(error);
  if (data === null || data === undefined) {
    throw new SymposiumError("not_found", "The requested record was not found.");
  }
  return parseContract(schema, data, label);
}

export function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new SymposiumError("transient", "The request was cancelled.");
  }
}
