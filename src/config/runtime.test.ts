import { describe, expect, it } from "vitest";

import {
  assertDemoWiringAllowed,
  resolveRuntimeConfiguration,
} from "@/config/runtime";

describe("runtime configuration", () => {
  it("defaults to demo development mode", () => {
    expect(resolveRuntimeConfiguration()).toEqual({
      mode: "demo",
      apiBaseUrl: null,
      deployment: "development",
    });
  });

  it("accepts API mode with an explicit base URL", () => {
    expect(
      resolveRuntimeConfiguration({
        mode: "api",
        apiBaseUrl: "https://api.example.test",
        deployment: "production",
      }),
    ).toMatchObject({ mode: "api", deployment: "production" });
  });

  it("refuses API mode without a base URL", () => {
    expect(() => resolveRuntimeConfiguration({ mode: "api" })).toThrow(
      /API_BASE_URL/,
    );
  });

  it("rejects unknown modes", () => {
    expect(() => resolveRuntimeConfiguration({ mode: "shadow" })).toThrow(
      /Unsupported/,
    );
  });

  it("prevents demo wiring in API or production deployments", () => {
    expect(() =>
      assertDemoWiringAllowed({
        mode: "api",
        apiBaseUrl: "https://api.example.test",
        deployment: "development",
      }),
    ).toThrow(/Demo\/IndexedDB/);

    expect(() =>
      assertDemoWiringAllowed({
        mode: "demo",
        apiBaseUrl: null,
        deployment: "production",
      }),
    ).toThrow(/production deployment/);

    expect(() =>
      assertDemoWiringAllowed({
        mode: "demo",
        apiBaseUrl: null,
        deployment: "development",
      }),
    ).not.toThrow();
  });
});
