import { describe, expect, it } from "vitest";

import {
  assertServerOnly,
  resolveServerConfiguration,
} from "@/server/config";

const API_BASE = "http://127.0.0.1:3000/api/v1";
const DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

describe("server configuration", () => {
  it("keeps the demo default without a database", () => {
    const configuration = resolveServerConfiguration({});

    expect(configuration.runtime.mode).toBe("demo");
    expect(configuration.database).toBeNull();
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

  it("accepts api mode when the base URL and database are both configured", () => {
    const configuration = resolveServerConfiguration({
      NEXT_PUBLIC_SYMPOSIUM_DATA_MODE: "api",
      NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL: API_BASE,
      SYMPOSIUM_DATABASE_URL: DATABASE_URL,
      SYMPOSIUM_SUPABASE_URL: "http://127.0.0.1:54321",
      SYMPOSIUM_SERVICE_ROLE_KEY: "  ",
    });

    expect(configuration.runtime.mode).toBe("api");
    expect(configuration.database?.databaseUrl).toBe(DATABASE_URL);
    expect(configuration.database?.supabaseUrl).toBe("http://127.0.0.1:54321");
    expect(configuration.database?.serviceRoleKey).toBeNull();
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
