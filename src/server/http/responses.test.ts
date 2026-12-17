import { describe, expect, it } from "vitest";
import { z } from "zod";

import { SymposiumError } from "@/domain/contracts";

import { assertSameOrigin } from "./csrf";
import {
  handleApiRoute,
  jsonData,
  jsonError,
  parseJsonBody,
} from "./responses";

const ORIGIN = "http://127.0.0.1:3000";

describe("CSRF origin validation", () => {
  it("allows same-origin and configured-origin mutations", () => {
    const same = new Request(`${ORIGIN}/api/v1/auth/login`, {
      method: "POST",
      headers: { origin: ORIGIN },
    });
    expect(() => assertSameOrigin(same, null)).not.toThrow();

    const configured = new Request("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });
    expect(() =>
      assertSameOrigin(configured, "http://localhost:3000"),
    ).not.toThrow();
  });

  it("rejects missing or cross-origin mutation Origins", () => {
    const missing = new Request(`${ORIGIN}/api/v1/auth/login`, { method: "POST" });
    expect(() => assertSameOrigin(missing, null)).toThrowError(/Origin/);

    const crossSite = new Request(`${ORIGIN}/api/v1/auth/login`, {
      method: "POST",
      headers: { origin: "https://evil.example" },
    });
    expect(() => assertSameOrigin(crossSite, null)).toThrowError(/Origin/);
  });

  it("does not apply the Origin rule to safe GET reads", () => {
    const read = new Request(`${ORIGIN}/api/v1/auth/session`);
    expect(() => assertSameOrigin(read, null)).not.toThrow();
  });
});

describe("API response helpers", () => {
  it("wraps data with no-store security headers", async () => {
    const response = jsonData({ ok: true });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.json()).toEqual({ data: { ok: true } });
  });

  it("emits the documented typed error envelope without secret detail", async () => {
    const response = jsonError(
      new SymposiumError("validation", "Invalid profile.", {
        fieldErrors: { username: ["required"] },
      }),
      "request-1",
    );
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body).toEqual({
      error: {
        code: "validation",
        message: "Invalid profile.",
        requestId: "request-1",
        fieldErrors: { username: ["required"] },
      },
    });
  });

  it("maps unknown errors to a safe internal envelope", async () => {
    const response = jsonError(new Error("database password=secret"), "request-2");
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain("secret");
    expect(JSON.parse(text).error.code).toBe("internal");
  });

  it("parses bounded JSON bodies and returns typed validation errors", async () => {
    const schema = z.object({ name: z.string().min(1) }).strict();
    const body = await parseJsonBody(
      new Request(`${ORIGIN}/api`, { method: "POST", body: '{"name":"ok"}' }),
      schema,
    );
    expect(body).toEqual({ name: "ok" });

    await expect(
      parseJsonBody(
        new Request(`${ORIGIN}/api`, { method: "POST", body: "{broken" }),
        schema,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });

    await expect(
      parseJsonBody(
        new Request(`${ORIGIN}/api`, { method: "POST", body: '{"name":1}' }),
        schema,
      ),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("turns handler exceptions into safe envelopes", async () => {
    const response = await handleApiRoute(async () => {
      throw new SymposiumError("forbidden", "Not allowed.");
    });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden");
  });
});