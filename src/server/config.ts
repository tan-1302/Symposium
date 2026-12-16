/**
 * Server-only runtime configuration.
 *
 * BE-01 establishes the boundary only: no route handler, no session, no client
 * library. The rules here are the ones the milestone must guarantee:
 *
 *   * this module may never be imported into browser code (checked at runtime,
 *     because the pure frontend build must not start pulling server modules);
 *   * `api` mode requires an explicit database configuration and fails closed —
 *     there is no fallback to the IndexedDB demo or to synthetic fixtures;
 *   * a production deployment may not run in demo mode;
 *   * secrets live only in the process environment. Nothing is logged, written
 *     to a DTO or included in an error message.
 */
import {
  resolveRuntimeConfiguration,
  type RuntimeConfiguration,
} from "@/config/runtime";

export interface ServerEnvironment {
  readonly NEXT_PUBLIC_SYMPOSIUM_DATA_MODE?: string;
  readonly NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL?: string;
  readonly SYMPOSIUM_DEPLOYMENT?: string;
  readonly SYMPOSIUM_DATABASE_URL?: string;
  readonly SYMPOSIUM_SUPABASE_URL?: string;
  readonly SYMPOSIUM_SERVICE_ROLE_KEY?: string;
}

export interface ServerDatabaseConfiguration {
  /** Connection string or Supabase REST URL used by the server adapter. */
  readonly databaseUrl: string;
  readonly supabaseUrl: string | null;
  /** Server-only. Never sent to the browser and never serialized. */
  readonly serviceRoleKey: string | null;
}

export interface ServerConfiguration {
  readonly runtime: RuntimeConfiguration;
  /** Null only in demo mode: the frontend demo has no database. */
  readonly database: ServerDatabaseConfiguration | null;
}

/**
 * Guards the server boundary at runtime. A browser bundle that accidentally
 * imports this module fails loudly instead of shipping a connection string.
 */
export function assertServerOnly(context = "server module"): void {
  if (typeof window !== "undefined") {
    throw new Error(
      `${context} is server-only and must never be imported by browser code.`,
    );
  }
}

function readOptional(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function resolveServerConfiguration(
  env: ServerEnvironment,
): ServerConfiguration {
  const runtime = resolveRuntimeConfiguration({
    mode: env.NEXT_PUBLIC_SYMPOSIUM_DATA_MODE,
    apiBaseUrl: env.NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL,
    deployment: env.SYMPOSIUM_DEPLOYMENT,
  });

  const databaseUrl = readOptional(env.SYMPOSIUM_DATABASE_URL);

  if (runtime.mode === "api" && !databaseUrl) {
    throw new Error(
      "API mode requires SYMPOSIUM_DATABASE_URL. Refusing to fall back to demo data or synthetic fixtures.",
    );
  }

  if (runtime.deployment === "production" && runtime.mode === "demo") {
    throw new Error(
      "Refusing to start a production deployment in demo data mode.",
    );
  }

  return {
    runtime,
    database: databaseUrl
      ? {
          databaseUrl,
          supabaseUrl: readOptional(env.SYMPOSIUM_SUPABASE_URL),
          serviceRoleKey: readOptional(env.SYMPOSIUM_SERVICE_ROLE_KEY),
        }
      : null,
  };
}

export function getServerConfiguration(): ServerConfiguration {
  assertServerOnly("getServerConfiguration");
  return resolveServerConfiguration({
    NEXT_PUBLIC_SYMPOSIUM_DATA_MODE: process.env.NEXT_PUBLIC_SYMPOSIUM_DATA_MODE,
    NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL:
      process.env.NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL,
    SYMPOSIUM_DEPLOYMENT: process.env.SYMPOSIUM_DEPLOYMENT,
    SYMPOSIUM_DATABASE_URL: process.env.SYMPOSIUM_DATABASE_URL,
    SYMPOSIUM_SUPABASE_URL: process.env.SYMPOSIUM_SUPABASE_URL,
    SYMPOSIUM_SERVICE_ROLE_KEY: process.env.SYMPOSIUM_SERVICE_ROLE_KEY,
  });
}
