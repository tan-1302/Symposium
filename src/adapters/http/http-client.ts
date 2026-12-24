/**
 * Centralized typed HTTP client for the API runtime.
 *
 * Responsibilities:
 * - validates outgoing request bodies and incoming response envelopes/DTOs;
 * - translates HTTP/network/validation failures into typed SymposiumError;
 * - supports caller cancellation, request timeouts and bounded safe retries;
 * - sends idempotency keys and never retries unsafe mutations;
 * - normalizes 401 responses through a single unauthenticated callback.
 *
 * It intentionally contains no React, Next.js or IndexedDB imports.
 */
import { z } from "zod";

import {
  apiErrorCodeSchema,
  idempotencyKeySchema,
  parseContract,
  SymposiumError,
  type ApiErrorCode,
} from "@/domain/contracts";
import {
  apiErrorBodySchema,
  apiSuccessEnvelopeSchema,
} from "@/adapters/http/contracts";

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export type HttpRetryMode = "none" | "safe" | "idempotent";

export type HttpQueryValue = string | number | boolean | null | undefined;

export interface HttpRequestOptions<T> {
  readonly method?: HttpMethod;
  readonly query?: Readonly<Record<string, HttpQueryValue>>;
  readonly body?: unknown;
  readonly bodySchema?: z.ZodType<unknown>;
  readonly bodyLabel?: string;
  readonly responseSchema: z.ZodType<T>;
  readonly signal?: AbortSignal;
  readonly idempotencyKey?: string;
  readonly timeoutMs?: number;
  readonly retry?: HttpRetryMode;
  /**
   * Set to false for auth-bootstrap/probe requests that must inspect 401
   * without triggering global session-expiry handling.
   */
  readonly handleUnauthenticated?: boolean;
}

export interface HttpClientOptions {
  readonly baseUrl: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly retryDelayMs?: number;
  readonly onUnauthenticated?: (error: SymposiumError) => void;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_RETRY_DELAY_MS = 50;
const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504]);

class HttpTimeoutError extends Error {
  constructor() {
    super("HTTP request timed out");
    this.name = "HttpTimeoutError";
  }
}

function cancelledError(): SymposiumError {
  return new SymposiumError("transient", "The request was cancelled.");
}

function malformedResponseError(cause?: unknown): SymposiumError {
  return new SymposiumError(
    "internal",
    "The server returned an unexpected response. Please try again later.",
    { cause },
  );
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" ||
      (typeof DOMException !== "undefined" &&
        error instanceof DOMException &&
        error.name === "AbortError"))
  );
}

function errorCodeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 400:
      return "invalid_request";
    case 401:
      return "unauthenticated";
    case 403:
      return "forbidden";
    case 404:
      return "not_found";
    case 409:
      return "conflict";
    case 422:
      return "validation";
    case 429:
      return "rate_limited";
    case 501:
      return "unsupported";
    case 503:
    case 502:
    case 504:
      return "transient";
    default:
      return status >= 500 ? "internal" : "invalid_request";
  }
}

function fallbackErrorMessage(code: ApiErrorCode): string {
  switch (code) {
    case "invalid_request":
      return "The request could not be completed because it was malformed.";
    case "unauthenticated":
      return "Your session is not active. Sign in again to continue.";
    case "forbidden":
      return "You do not have permission to perform that action.";
    case "not_found":
      return "The requested record was not found.";
    case "conflict":
      return "The record changed since it was loaded. Reload the latest version and try again.";
    case "validation":
      return "Some submitted fields are invalid. Review them and try again.";
    case "rate_limited":
      return "Too many requests. Wait a moment and try again.";
    case "transient":
      return "The service is temporarily unavailable. Please try again.";
    case "unsupported":
      return "This operation is not supported by the configured backend.";
    case "internal":
    default:
      return "The server could not complete the request. Please try again later.";
  }
}

function serializeQuery(
  query: Readonly<Record<string, HttpQueryValue>> | undefined,
): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    params.set(key, String(value));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

function buildUrl(
  baseUrl: string,
  path: string,
  query: Readonly<Record<string, HttpQueryValue>> | undefined,
): string {
  const normalizedBase = baseUrl.trim().replace(/\/+$/, "");
  if (!normalizedBase) {
    throw new Error("HTTP client baseUrl must not be empty.");
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const joined = `${normalizedBase}${normalizedPath}`;
  if (/^https?:\/\//i.test(joined)) {
    const url = new URL(joined);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined || value === null) continue;
      url.searchParams.set(key, String(value));
    }
    return url.toString();
  }
  return `${joined}${serializeQuery(query)}`;
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return signal?.aborted ? Promise.reject(cancelledError()) : Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancelledError());
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(cancelledError());
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function validateResponse<T>(
  schema: z.ZodType<T>,
  payload: unknown,
): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw malformedResponseError(parsed.error);
  }
  return parsed.data;
}

export class HttpClient {
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;
  private readonly onUnauthenticated?: (error: SymposiumError) => void;

  constructor(options: HttpClientOptions) {
    this.baseUrl = options.baseUrl;
    this.fetchImpl =
      options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.onUnauthenticated = options.onUnauthenticated;
  }

  private maxAttempts(
    method: HttpMethod,
    retry: HttpRetryMode | undefined,
    idempotencyKey: string | undefined,
  ): number {
    if (retry === "none") return 1;
    if (retry === "safe") return 2;
    if (retry === "idempotent") return 2;
    if (method === "GET") return 2;
    if (method === "DELETE" && !idempotencyKey) return 1;
    return idempotencyKey ? 2 : 1;
  }

  private parseErrorResponse(status: number, text: string): SymposiumError {
    let parsedJson: unknown;
    if (text.length > 0) {
      try {
        parsedJson = JSON.parse(text);
      } catch {
        parsedJson = undefined;
      }
    }
    if (parsedJson !== undefined) {
      const envelope = apiErrorBodySchema.safeParse(parsedJson);
      if (envelope.success) {
        const codeResult = apiErrorCodeSchema.safeParse(
          envelope.data.error.code,
        );
        if (codeResult.success) {
          return new SymposiumError(codeResult.data, envelope.data.error.message, {
            ...(envelope.data.error.fieldErrors
              ? { fieldErrors: envelope.data.error.fieldErrors }
              : {}),
          });
        }
      }
    }
    const code = errorCodeForStatus(status);
    return new SymposiumError(code, fallbackErrorMessage(code));
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    signal: AbortSignal | undefined,
    timeoutMs: number,
  ): Promise<Response> {
    if (signal?.aborted) throw cancelledError();
    const controller = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (timedOut) throw new HttpTimeoutError();
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  async request<T>(
    path: string,
    options: HttpRequestOptions<T>,
  ): Promise<T> {
    const method = options.method ?? "GET";
    const body =
      options.bodySchema !== undefined
        ? parseContract(
            options.bodySchema,
            options.body,
            options.bodyLabel ?? "request",
          )
        : options.body;
    const idempotencyKey = options.idempotencyKey
      ? parseContract(
          idempotencyKeySchema,
          options.idempotencyKey,
          "idempotency key",
        )
      : undefined;
    const url = buildUrl(this.baseUrl, path, options.query);
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    const maxAttempts = this.maxAttempts(
      method,
      options.retry,
      idempotencyKey,
    );

    let lastError: SymposiumError | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (options.signal?.aborted) throw cancelledError();
      let response: Response;
      try {
        const headers = new Headers();
        headers.set("Accept", "application/json");
        if (body !== undefined) {
          headers.set("Content-Type", "application/json");
        }
        if (idempotencyKey) {
          headers.set("Idempotency-Key", idempotencyKey);
        }
        response = await this.fetchWithTimeout(
          url,
          {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            credentials: "same-origin",
            cache: "no-store",
          },
          options.signal,
          timeoutMs,
        );
      } catch (error) {
        if (options.signal?.aborted || isAbortError(error)) {
          throw cancelledError();
        }
        if (error instanceof HttpTimeoutError) {
          lastError = new SymposiumError(
            "transient",
            "The request timed out. Please try again.",
          );
        } else {
          lastError = new SymposiumError(
            "transient",
            "The service could not be reached. Check your connection and try again.",
            { cause: error },
          );
        }
        if (attempt < maxAttempts) {
          await abortableDelay(this.retryDelayMs, options.signal);
          continue;
        }
        throw lastError;
      }

      if (options.signal?.aborted) throw cancelledError();

      let text: string;
      try {
        text = await response.text();
      } catch (error) {
        if (options.signal?.aborted || isAbortError(error)) {
          throw cancelledError();
        }
        throw new SymposiumError(
          "transient",
          "The response could not be read. Please try again.",
          { cause: error },
        );
      }

      if (!response.ok) {
        const translated = this.parseErrorResponse(response.status, text);
        if (
          RETRYABLE_HTTP_STATUSES.has(response.status) &&
          attempt < maxAttempts
        ) {
          lastError = translated;
          await abortableDelay(this.retryDelayMs, options.signal);
          continue;
        }
        if (
          response.status === 401 &&
          options.handleUnauthenticated !== false
        ) {
          try {
            this.onUnauthenticated?.(translated);
          } catch {
            // Session-expiry notification must never mask the typed error.
          }
        }
        throw translated;
      }

      if (text.length === 0) {
        throw malformedResponseError();
      }
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch (error) {
        throw malformedResponseError(error);
      }
      const envelope = apiSuccessEnvelopeSchema.safeParse(json);
      if (!envelope.success) {
        throw malformedResponseError(envelope.error);
      }
      const data = validateResponse(options.responseSchema, envelope.data.data);
      if (options.signal?.aborted) throw cancelledError();
      return data;
    }

    throw (
      lastError ??
      new SymposiumError("transient", fallbackErrorMessage("transient"))
    );
  }

  get<T>(
    path: string,
    responseSchema: z.ZodType<T>,
    options: Omit<
      HttpRequestOptions<T>,
      "responseSchema" | "method" | "body" | "bodySchema"
    > = {},
  ): Promise<T> {
    return this.request(path, {
      ...options,
      method: "GET",
      responseSchema,
    });
  }
}
