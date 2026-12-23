import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";

import { parseContract, SymposiumError } from "@/domain/contracts";
import { assertServerOnly } from "@/server/config";
import { toSymposiumError } from "@/server/database/errors";

export async function callAccountRpc<T>(
  supabase: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
  label: string,
): Promise<T> {
  assertServerOnly("callAccountRpc");
  const { data, error } = await supabase.schema("account_api").rpc(name, args);
  if (error) throw toSymposiumError(error);
  if (data === null || data === undefined) {
    throw new SymposiumError("not_found", "The requested record was not found.");
  }
  return parseContract(schema, data, label);
}

export async function callAccountRpcNullable<T>(
  supabase: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
  label: string,
): Promise<T | null> {
  assertServerOnly("callAccountRpcNullable");
  const { data, error } = await supabase.schema("account_api").rpc(name, args);
  if (error) throw toSymposiumError(error);
  if (data === null || data === undefined) return null;
  return parseContract(schema, data, label);
}

export async function callAdminRpc<T>(
  supabase: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
  label: string,
): Promise<T> {
  assertServerOnly("callAdminRpc");
  const { data, error } = await supabase.schema("admin_api").rpc(name, args);
  if (error) throw toSymposiumError(error);
  if (data === null || data === undefined) {
    throw new SymposiumError("not_found", "The requested record was not found.");
  }
  return parseContract(schema, data, label);
}

export async function callAdminRpcNullable<T>(
  supabase: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
  label: string,
): Promise<T | null> {
  assertServerOnly("callAdminRpcNullable");
  const { data, error } = await supabase.schema("admin_api").rpc(name, args);
  if (error) throw toSymposiumError(error);
  if (data === null || data === undefined) return null;
  return parseContract(schema, data, label);
}
