import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { HttpClient } from "@/adapters/http/http-client";
import { SymposiumError } from "@/domain/contracts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  fieldErrors?: Record<string, string[]>,
): Response {
  return jsonResponse(
    {
      error: {
        code,
        message,
        ...(fieldErrors ? { fieldErrors } : {}),
      },
    },
    status,
  );
}

describe("HttpClient", () => {
  it("validates request bodies and response envelopes and sends same-origin JSON requests", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ data: { value: 4 } }),
    );
    const client = new HttpClient({
      baseUrl: "https://api.example.test/api/v1",
      fetchImpl,
    });
    const bodySchema = z.object({ text: z.string().trim().min(1) }).strict();
    const responseSchema = z.object({ value: z.number().int() }).strict();

    const result = await client.request("/items", {
      method: "POST",
      query: { filter: "active", empty: undefined, nullish: null },
      body: { text: "  hello  " },
      bodySchema,
      responseSchema,
      idempotencyKey: "create:item:0001",
    });

    expect(result).toEqual({ value: 4 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe(
      "https://api.example.test/api/v1/items?filter=active",
    );
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("same-origin");
    expect(init?.cache).toBe("no-store");
    const headers = new Headers(init?.headers);
    expect(headers.get("accept")).toBe("application/json");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("idempotency-key")).toBe("create:item:0001");
    expect(init?.body).toBe(JSON.stringify({ text: "hello" }));
  });

  it("rejects invalid request bodies without calling fetch", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const client = new HttpClient({
      baseUrl: "https://api.example.test/api/v1",
      fetchImpl,
    });
    await expect(
      client.request("/items", {
        method: "POST",
        body: { text: "" },
        bodySchema: z.object({ text: z.string().min(1) }).strict(),
        responseSchema: z.unknown(),
      }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects malformed and schema-invalid responses with typed internal errors", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("not json", { status: 200 }))
      .mockResolvedValueOnce(jsonResponse({ nope: true }))
      .mockResolvedValueOnce(jsonResponse({ data: { value: "wrong" } }));
    const client = new HttpClient({
      baseUrl: "https://api.example.test/api/v1",
      fetchImpl,
      retryDelayMs: 0,
    });
    const responseSchema = z.object({ value: z.number() }).strict();

    for (let index = 0; index < 3; index += 1) {
      await expect(
        client.get("/thing", responseSchema),
      ).rejects.toMatchObject({ code: "internal" });
    }
  });

  it("maps structured API errors and HTTP fallbacks without retrying non-retryable statuses", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        errorResponse(409, "conflict", "Version conflict.", {
          expectedVersion: ["Reload first."],
        }),
      )
      .mockResolvedValueOnce(new Response("gateway down", { status: 404 }));
    const client = new HttpClient({
      baseUrl: "/api/v1",
      fetchImpl,
      retryDelayMs: 0,
    });

    await expect(client.get("/a", z.unknown())).rejects.toMatchObject({
      code: "conflict",
      message: "Version conflict.",
      fieldErrors: { expectedVersion: ["Reload first."] },
    });
    await expect(client.get("/b", z.unknown())).rejects.toMatchObject({
      code: "not_found",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries safe GET and idempotent mutations on transient failures, but never unsafe mutations", async () => {
    const ok = () => jsonResponse({ data: { ok: true } });
    const transient = () => errorResponse(503, "transient", "Try again.");
    const schema = z.object({ ok: z.boolean() }).strict();

    const getFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(transient())
      .mockResolvedValueOnce(ok());
    const getClient = new HttpClient({
      baseUrl: "/api/v1",
      fetchImpl: getFetch,
      retryDelayMs: 0,
    });
    await expect(getClient.get("/x", schema)).resolves.toEqual({ ok: true });
    expect(getFetch).toHaveBeenCalledTimes(2);

    const postFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(transient())
      .mockResolvedValueOnce(ok());
    const postClient = new HttpClient({
      baseUrl: "/api/v1",
      fetchImpl: postFetch,
      retryDelayMs: 0,
    });
    await expect(
      postClient.request("/x", {
        method: "POST",
        body: { value: 1 },
        responseSchema: schema,
      }),
    ).rejects.toMatchObject({ code: "transient" });
    expect(postFetch).toHaveBeenCalledTimes(1);

    const idemFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(transient())
      .mockResolvedValueOnce(ok());
    const idemClient = new HttpClient({
      baseUrl: "/api/v1",
      fetchImpl: idemFetch,
      retryDelayMs: 0,
    });
    await expect(
      idemClient.request("/x", {
        method: "POST",
        body: { value: 1 },
        responseSchema: schema,
        idempotencyKey: "create:x:000001",
      }),
    ).resolves.toEqual({ ok: true });
    expect(idemFetch).toHaveBeenCalledTimes(2);
    const firstKey = new Headers(idemFetch.mock.calls[0][1]?.headers).get(
      "idempotency-key",
    );
    const secondKey = new Headers(idemFetch.mock.calls[1][1]?.headers).get(
      "idempotency-key",
    );
    expect(firstKey).toBe("create:x:000001");
    expect(secondKey).toBe(firstKey);
  });

  it("supports cancellation and request timeouts with typed transient errors", async () => {
    const controller = new AbortController();
    const hangingFetch = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    const client = new HttpClient({
      baseUrl: "/api/v1",
      fetchImpl: hangingFetch,
      timeoutMs: 5,
      retryDelayMs: 0,
    });

    const pending = client.get("/hang", z.unknown(), {
      signal: controller.signal,
      retry: "none",
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({
      code: "transient",
      message: "The request was cancelled.",
    });

    await expect(
      client.get("/hang", z.unknown(), { retry: "none" }),
    ).rejects.toMatchObject({
      code: "transient",
      message: "The request timed out. Please try again.",
    });
  });

  it("normalizes 401 through the unauthenticated callback unless explicitly suppressed", async () => {
    const onUnauthenticated = vi.fn();
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      errorResponse(401, "unauthenticated", "Session expired."),
    );
    const client = new HttpClient({
      baseUrl: "/api/v1",
      fetchImpl,
      retryDelayMs: 0,
      onUnauthenticated,
    });

    await expect(client.get("/private", z.unknown())).rejects.toBeInstanceOf(
      SymposiumError,
    );
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);

    fetchImpl.mockClear();
    await expect(
      client.get("/auth/session", z.unknown(), {
        handleUnauthenticated: false,
      }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it("wraps network failures as transient errors and retries GET once", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(jsonResponse({ data: { ok: true } }));
    const client = new HttpClient({
      baseUrl: "https://api.example.test/api/v1",
      fetchImpl,
      retryDelayMs: 0,
    });
    await expect(
      client.get("/retry", z.object({ ok: z.boolean() }).strict()),
    ).resolves.toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const failing = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    const failingClient = new HttpClient({
      baseUrl: "https://api.example.test/api/v1",
      fetchImpl: failing,
      retryDelayMs: 0,
    });
    await expect(
      failingClient.request("/mutate", {
        method: "POST",
        body: {},
        responseSchema: z.unknown(),
      }),
    ).rejects.toMatchObject({ code: "transient" });
    expect(failing).toHaveBeenCalledTimes(1);
  });
});
