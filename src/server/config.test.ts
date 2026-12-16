import { describe, expect, it } from "vitest";

import {
  assertServerOnly,
  resolveServerConfiguration,
} from "@/server/config";

const API_BASE = "http://127.0.0.1:3000/api/v1";
const DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const SUPABASE_URL = "http://127.0.0.1:54321";
const PUBLISHABLE_KEY = "sb_publishable_test_placeholder";

describe("server configuration", () => {
  it("keeps the demo default without a database or real auth", () => {
    const configuration = resolveServerConfiguration({
      NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    });

    expect(configuration.runtime.mode).toBe("demo");
    expect(configuration.database).toBeNull();
    expect(configuration.auth).toBeNull();
  });

  it("requires an explicit API base URL in api mode", () => {
    expect(() =>
      resolveServerConfiguration({ NEXT_PUBLIC_SYMPOSIUM_DATA_MODE: "api" }),
    ).toThrowError(/API mode requires NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL/);
  });

  it("requires a database configuration in api mode and never falls back", () => {
    expect(() =>
      resolveServerConfiguration({
        NEXT_PUBLIC_SYMPOSIUM_DATA_MODE: "api",
        NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL: API_BASE,
      }),
    ).toThrowError(/SYMPOSIUM_DATABASE_URL/);
  });

  it("requires Supabase Auth URL and publishable key in api mode", () => {
    expect(() =>
      resolveServerConfiguration({
        NEXT_PUBLIC_SYMPOSIUM_DATA_MODE: "api",
        NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL: API_BASE,
        SYMPOSIUM_DATABASE_URL: DATABASE_URL,
      }),
    ).toThrowError(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("accepts api mode with database and Supabase Auth configured", () => {
    const configuration = resolveServerConfiguration({
      NEXT_PUBLIC_SYMPOSIUM_DATA_MODE: "api",
      NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL: API_BASE,
      SYMPOSIUM_DATABASE_URL: DATABASE_URL,
      NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
      SUPABASE_SECRET_KEY: "  ",
      APP_ORIGIN: "http://localhost:3000/",
    });

    expect(configuration.runtime.mode).toBe("api");
    expect(configuration.database?.databaseUrl).toBe(DATABASE_URL);
    expect(configuration.database?.supabaseUrl).toBe(SUPABASE_URL);
    expect(configuration.database?.serviceRoleKey).toBeNull();
    expect(configuration.auth).toEqual({
      supabaseUrl: SUPABASE_URL,
      publishableKey: PUBLISHABLE_KEY,
      appOrigin: "http://localhost:3000",
      secureCookies: false,
    });
  });

  it("uses the server secret key only for privileged configuration", () => {
    const configuration = resolveServerConfiguration({
      NEXT_PUBLIC_SYMPOSIUM_DATA_MODE: "api",
      NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL: API_BASE,
      SYMPOSIUM_DATABASE_URL: DATABASE_URL,
      NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
      SUPABASE_SECRET_KEY: "server-only-placeholder",
    });
    expect(configuration.database?.serviceRoleKey).toBe(
      "server-only-placeholder",
    );
  });

  it("requires APP_ORIGIN and secure cookies for a production api deployment", () => {
    const base = {
      NEXT_PUBLIC_SYMPOSIUM_DATA_MODE: "api",
      NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL: API_BASE,
      SYMPOSIUM_DEPLOYMENT: "production",
      SYMPOSIUM_DATABASE_URL: DATABASE_URL,
      NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    };
    expect(() => resolveServerConfiguration(base)).toThrowError(/APP_ORIGIN/);

    const configuration = resolveServerConfiguration({
      ...base,
      APP_ORIGIN: "https://symposium.example",
    });
    expect(configuration.auth?.secureCookies).toBe(true);
    expect(configuration.auth?.appOrigin).toBe("https://symposium.example");
  });

  it("rejects malformed Auth URLs, embedded credentials and non-origin APP_ORIGIN", () => {
    const base = {
      NEXT_PUBLIC_SYMPOSIUM_DATA_MODE: "api",
      NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL: API_BASE,
      SYMPOSIUM_DATABASE_URL: DATABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    };
    expect(() =>
      resolveServerConfiguration({ ...base, NEXT_PUBLIC_SUPABASE_URL: "not-a-url" }),
    ).toThrowError(/valid absolute URL/);
    expect(() =>
      resolveServerConfiguration({
        ...base,
        NEXT_PUBLIC_SUPABASE_URL: "https://user:pass@example.test",
      }),
    ).toThrowError(/embedded credentials/);
    expect(() =>
      resolveServerConfiguration({
        ...base,
        NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
        APP_ORIGIN: "http://localhost:3000/path",
      }),
    ).toThrowError(/origin without a path/);
  });

  it("refuses a production deployment in demo mode", () => {
    expect(() =>
      resolveServerConfiguration({ SYMPOSIUM_DEPLOYMENT: "production" }),
    ).toThrowError(/production deployment in demo data mode/);
  });

  it("allows the server guard to run outside a browser", () => {
    expect(() => assertServerOnly("test")).not.toThrow();
  });
});
