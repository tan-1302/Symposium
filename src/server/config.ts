/**
 * Server-only runtime configuration.
 *
 * BE-01 establishes the database boundary; BE-02 adds the Supabase Auth
 * configuration. The rules guarantee:
 *
 *   * this module may never be imported into browser code (checked at runtime,
 *     because the pure frontend build must not start pulling server modules);
 *   * `api` mode requires explicit database *and* Auth configuration and fails
 *     closed — there is no fallback to IndexedDB demo users or synthetic auth;
 *   * a production deployment may not run in demo mode and requires an explicit
 *     `APP_ORIGIN` for safe auth redirects;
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
  readonly NEXT_PUBLIC_SUPABASE_URL?: string;
  readonly NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly SUPABASE_SECRET_KEY?: string;
  readonly APP_ORIGIN?: string;
}

export interface ServerDatabaseConfiguration {
  /** Connection string or Supabase REST URL used by the server adapter. */
  readonly databaseUrl: string;
  readonly supabaseUrl: string | null;
  /** Server-only. Never sent to the browser and never serialized. */
  readonly serviceRoleKey: string | null;
}

export interface ServerAuthConfiguration {
  readonly supabaseUrl: string;
  /** Public publishable key; safe for the browser only through explicit config. */
  readonly publishableKey: string;
  /** Canonical application origin used for email links and redirect validation. */
  readonly appOrigin: string | null;
  /** Secure cookies are required for a real production deployment. */
  readonly secureCookies: boolean;
}

export interface ServerConfiguration {
  readonly runtime: RuntimeConfiguration;
  /** Null only in demo mode: the frontend demo has no database. */
  readonly database: ServerDatabaseConfiguration | null;
  /** Null in demo mode or when Supabase Auth is not configured. */
  readonly auth: ServerAuthConfiguration | null;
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

function requireHttpUrl(value: string, name: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid absolute URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${name} must use http or https.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${name} must not contain embedded credentials.`);
  }
  return parsed;
}

function resolveAppOrigin(value: string | null): string | null {
  if (!value) return null;
  const parsed = requireHttpUrl(value, "APP_ORIGIN");
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("APP_ORIGIN must be an origin without a path, query or hash.");
  }
  return parsed.origin;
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
  const supabaseUrl =
    readOptional(env.NEXT_PUBLIC_SUPABASE_URL) ??
    readOptional(env.SYMPOSIUM_SUPABASE_URL);
  const publishableKey = readOptional(
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
  const appOrigin = resolveAppOrigin(readOptional(env.APP_ORIGIN));

  if (runtime.mode === "api" && !databaseUrl) {
    throw new Error(
      "API mode requires SYMPOSIUM_DATABASE_URL. Refusing to fall back to demo data or synthetic fixtures.",
    );
  }

  if (runtime.mode === "api" && (!supabaseUrl || !publishableKey)) {
    throw new Error(
      "API mode requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Refusing to fall back to demo authentication.",
    );
  }

  if (supabaseUrl) {
    requireHttpUrl(supabaseUrl, "NEXT_PUBLIC_SUPABASE_URL");
  }

  if (runtime.deployment === "production" && runtime.mode === "demo") {
    throw new Error(
      "Refusing to start a production deployment in demo data mode.",
    );
  }

  if (runtime.deployment === "production" && runtime.mode === "api" && !appOrigin) {
    throw new Error(
      "A production deployment requires APP_ORIGIN for safe authentication redirects.",
    );
  }

  const auth: ServerAuthConfiguration | null =
    runtime.mode === "api" && supabaseUrl && publishableKey
      ? {
          supabaseUrl,
          publishableKey,
          appOrigin,
          secureCookies: runtime.deployment === "production",
        }
      : null;

  return {
    runtime,
    database: databaseUrl
      ? {
          databaseUrl,
          supabaseUrl,
          serviceRoleKey:
            readOptional(env.SUPABASE_SECRET_KEY) ??
            readOptional(env.SYMPOSIUM_SERVICE_ROLE_KEY),
        }
      : null,
    auth,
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
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    APP_ORIGIN: process.env.APP_ORIGIN,
  });
}

/** Server-only auth configuration. Demo mode never composes real auth. */
export function getServerAuthConfiguration(): ServerAuthConfiguration {
  assertServerOnly("getServerAuthConfiguration");
  const configuration = getServerConfiguration();
  if (configuration.runtime.mode !== "api" || !configuration.auth) {
    throw new Error(
      "Authentication is only available in api data mode with Supabase Auth configured.",
    );
  }
  return configuration.auth;
}
