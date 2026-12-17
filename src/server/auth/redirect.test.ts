import { describe, expect, it } from "vitest";

import {
  buildAuthCallbackUrl,
  resolveAppOrigin,
  safeNextPath,
} from "./redirect";

describe("auth redirect safety", () => {
  it("accepts internal site-relative paths", () => {
    expect(safeNextPath("/playground")).toBe("/playground");
    expect(safeNextPath("/reset-password?step=1#form")).toBe(
      "/reset-password?step=1#form",
    );
    expect(safeNextPath(" /playground ")).toBe("/playground");
  });

  it("rejects external, protocol-relative, backslash and control paths", () => {
    for (const candidate of [
      "https://evil.example",
      "http://evil.example/playground",
      "//evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
      "/play\nload",
      "playground",
      "",
      null,
      undefined,
    ]) {
      expect(safeNextPath(candidate)).toBe("/");
    }
  });

  it("builds the callback URL with a sanitized next parameter", () => {
    expect(buildAuthCallbackUrl("http://localhost:3000", "/playground")).toBe(
      "http://localhost:3000/api/v1/auth/callback?next=%2Fplayground",
    );
    expect(
      buildAuthCallbackUrl("http://localhost:3000", "https://evil.example"),
    ).toBe("http://localhost:3000/api/v1/auth/callback?next=%2F");
  });

  it("prefers the configured origin and restricts request-origin fallback", () => {
    expect(
      resolveAppOrigin(new Request("http://127.0.0.1:3000/api"), {
        appOrigin: "https://symposium.example",
        secureCookies: true,
      }),
    ).toBe("https://symposium.example");

    expect(
      resolveAppOrigin(new Request("http://localhost:3000/api"), {
        appOrigin: null,
        secureCookies: false,
      }),
    ).toBe("http://localhost:3000");

    expect(() =>
      resolveAppOrigin(new Request("https://evil.example/api"), {
        appOrigin: null,
        secureCookies: false,
      }),
    ).toThrow(/APP_ORIGIN is required/);

    expect(() =>
      resolveAppOrigin(new Request("http://localhost:3000/api"), {
        appOrigin: null,
        secureCookies: true,
      }),
    ).toThrow(/APP_ORIGIN is required/);
  });
});