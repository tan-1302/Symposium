/**
 * Centralized typed HTTP client for the API runtime.
 *
 * Responsibilities:
 * - validates outgoing request bodies and incoming response envelopes/DTOs;
 * - translates HTTP/network/validation failures into typed SymposiumError;
 * - binds every request/retry/body-consumption to an immutable auth context;
 * - keeps caller cancellation and per-attempt timeout active end-to-end;
 * - sends idempotency keys and never retries unsafe mutations;
 * - normalizes current-context 401 responses through one callback.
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
import {
  authContextSupersededError,
  type BoundAuthContext,
} from "@/adapters/http/request-context";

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

export interface HttpMediaRequestOptions {
  readonly method: "GET" | "PUT";
  readonly body?: Blob;
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly responseType: "blob" | "void";
}

export interface HttpClientOptions {
  readonly baseUrl: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly retryDelayMs?: number;
  readonly onUnauthenticated?: (
    error: SymposiumError,
    context?: BoundAuthContext,
  ) => void;
  /** Internal: immutable auth context bound by ApiRuntime for one operation. */
  readonly authContext?: BoundAuthContext;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_RETRY_DELAY_MS = 50;
const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504]);

type AttemptAbortKind = "timeout" | "caller" | "context";

class AttemptAbortedError extends Error {
  constructor(readonly kind: AttemptAbortKind) {
    super(kind);
    this.name = "AttemptAbortedError";
  }
}

interface ErrorOutcome {
  readonly kind: "error";
  readonly status: number;
  readonly error: SymposiumError;
}

interface SuccessOutcome<T> {
  readonly kind: "success";
  readonly data: T;
}

type RequestOutcome<T> = SuccessOutcome<T> | ErrorOutcome;

function cancelledError(): SymposiumError {
  return new SymposiumError("transient", "The request was cancelled.");
}

function timedOutError(): SymposiumError {
  return new SymposiumError(
    "transient",
    "The request timed out. Please try again.",
  );
}

function abortedError(kind: AttemptAbortKind): SymposiumError {
  if (kind === "context") return authContextSupersededError();
  if (kind === "timeout") return timedOutError();
  return cancelledError();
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

function contextIsActive(context: BoundAuthContext | undefined): boolean {
  return !context || (!context.signal.aborted && context.isActive());
}

function abortableDelay(
  ms: number,
  callerSignal: AbortSignal | undefined,
  authContext: BoundAuthContext | undefined,
): Promise<void> {
  if (callerSignal?.aborted) {
    return Promise.reject(new AttemptAbortedError("caller"));
  }
  if (!contextIsActive(authContext)) {
    return Promise.reject(new AttemptAbortedError("context"));
  }
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
      authContext?.signal.removeEventListener("abort", onContextAbort);
    };
    const finish = (error?: AttemptAbortedError) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };
    const onCallerAbort = () => finish(new AttemptAbortedError("caller"));
    const onContextAbort = () => finish(new AttemptAbortedError("context"));
    const timer = setTimeout(() => {
      if (!contextIsActive(authContext)) {
        finish(new AttemptAbortedError("context"));
        return;
      }
      finish();
    }, ms);
    callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
    authContext?.signal.addEventListener("abort", onContextAbort, {
      once: true,
    });
  });
}

/**
 * Read a response body while racing every chunk against the request abort
 * signal. The same AbortController signal that drives fetch also covers header
 * receipt and body consumption; if an injected/synthetic body ignores signals,
 * the race still rejects promptly without waiting for the stalled stream.
 */
async function readBodyText(
  response: Response,
  signal: AbortSignal,
  getAbortKind: () => AttemptAbortKind | null,
): Promise<string> {
  if (signal.aborted) {
    throw new AttemptAbortedError(getAbortKind() ?? "caller");
  }
  const body = response.body;
  if (!body) return response.text();
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let signalAbort!: (error: AttemptAbortedError) => void;
  const abortPromise = new Promise<never>((_resolve, reject) => {
    signalAbort = reject;
  });
  void abortPromise.catch(() => undefined);
  const onAbort = () => {
    signalAbort(new AttemptAbortedError(getAbortKind() ?? "caller"));
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      const result = await Promise.race([reader.read(), abortPromise]);
      if (result.done) break;
      if (result.value) {
        text += decoder.decode(result.value, { stream: true });
      }
    }
    text += decoder.decode();
    return text;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

async function readBodyBlob(
  response: Response,
  signal: AbortSignal,
  getAbortKind: () => AttemptAbortKind | null,
): Promise<Blob> {
  if (signal.aborted) {
    throw new AttemptAbortedError(getAbortKind() ?? "caller");
  }
  const type = response.headers.get("content-type") ?? "";
  const body = response.body;
  if (!body) return new Blob([], { type });
  const reader = body.getReader();
  const chunks: BlobPart[] = [];
  let signalAbort!: (error: AttemptAbortedError) => void;
  const abortPromise = new Promise<never>((_resolve, reject) => {
    signalAbort = reject;
  });
  void abortPromise.catch(() => undefined);
  const onAbort = () => {
    signalAbort(new AttemptAbortedError(getAbortKind() ?? "caller"));
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      const result = await Promise.race([reader.read(), abortPromise]);
      if (result.done) break;
      if (result.value) chunks.push(result.value as unknown as BlobPart);
    }
    return new Blob(chunks, { type });
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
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
  private readonly onUnauthenticated?: (
    error: SymposiumError,
    context?: BoundAuthContext,
  ) => void;
  private readonly authContext?: BoundAuthContext;

  constructor(options: HttpClientOptions) {
    this.baseUrl = options.baseUrl;
    this.fetchImpl =
      options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.onUnauthenticated = options.onUnauthenticated;
    this.authContext = options.authContext;
  }

  /**
   * Create a lightweight client that shares transport configuration but binds
   * every request/retry/body read to one immutable originating auth context.
   */
  bindAuthContext(context: BoundAuthContext): HttpClient {
    return new HttpClient({
      baseUrl: this.baseUrl,
      fetchImpl: this.fetchImpl,
      timeoutMs: this.timeoutMs,
      retryDelayMs: this.retryDelayMs,
      onUnauthenticated: this.onUnauthenticated,
      authContext: context,
    });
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

  /**
   * Apply the per-attempt timeout and cancellation signals across the complete
   * attempt: dispatch, response headers, body/error-body consumption, parsing
   * and cleanup. Timeout budgets are per attempt (documented in FE-12A-R1);
   * retries are bounded and each attempt receives a fresh deadline.
   */
  private async withDeadline<T>(
    url: string,
    init: RequestInit,
    callerSignal: AbortSignal | undefined,
    timeoutMs: number,
    consume: (
      response: Response,
      signal: AbortSignal,
      getAbortKind: () => AttemptAbortKind | null,
    ) => Promise<T>,
  ): Promise<T> {
    const context = this.authContext;
    if (callerSignal?.aborted) throw new AttemptAbortedError("caller");
    if (!contextIsActive(context)) throw new AttemptAbortedError("context");
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new Error("HTTP timeoutMs must be a positive number.");
    }

    const controller = new AbortController();
    let abortKind: AttemptAbortKind | null = null;
    let rejectAbort!: (error: AttemptAbortedError) => void;
    const abortPromise = new Promise<never>((_resolve, reject) => {
      rejectAbort = reject;
    });
    void abortPromise.catch(() => undefined);
    const triggerAbort = (kind: AttemptAbortKind) => {
      if (abortKind === null) abortKind = kind;
      if (!controller.signal.aborted) controller.abort();
      rejectAbort(new AttemptAbortedError(abortKind));
    };
    const onCallerAbort = () => triggerAbort("caller");
    const onContextAbort = () => triggerAbort("context");
    callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
    context?.signal.addEventListener("abort", onContextAbort, { once: true });
    const timer = setTimeout(() => triggerAbort("timeout"), timeoutMs);

    try {
      if (abortKind) throw new AttemptAbortedError(abortKind);
      const response = await Promise.race([
        this.fetchImpl(url, {
          ...init,
          signal: controller.signal,
        }),
        abortPromise,
      ]);
      if (abortKind) throw new AttemptAbortedError(abortKind);
      if (!contextIsActive(context)) throw new AttemptAbortedError("context");
      if (callerSignal?.aborted) throw new AttemptAbortedError("caller");

      const result = await consume(response, controller.signal, () => abortKind);
      if (abortKind) throw new AttemptAbortedError(abortKind);
      if (!contextIsActive(context)) throw new AttemptAbortedError("context");
      if (callerSignal?.aborted) throw new AttemptAbortedError("caller");
      return result;
    } catch (error) {
      if (error instanceof AttemptAbortedError) throw error;
      if (abortKind) throw new AttemptAbortedError(abortKind);
      if (callerSignal?.aborted) throw new AttemptAbortedError("caller");
      if (!contextIsActive(context)) throw new AttemptAbortedError("context");
      if (error instanceof SymposiumError) throw error;
      if (isAbortError(error)) throw new AttemptAbortedError("caller");
      throw error;
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
      context?.signal.removeEventListener("abort", onContextAbort);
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
      if (!contextIsActive(this.authContext)) {
        throw authContextSupersededError();
      }
      try {
        const headers = new Headers();
        headers.set("Accept", "application/json");
        if (body !== undefined) {
          headers.set("Content-Type", "application/json");
        }
        if (idempotencyKey) {
          headers.set("Idempotency-Key", idempotencyKey);
        }
        const outcome = await this.withDeadline<RequestOutcome<T>>(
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
          async (response, signal, getAbortKind) => {
            const text = await readBodyText(response, signal, getAbortKind);
            if (signal.aborted) {
              throw new AttemptAbortedError(getAbortKind() ?? "caller");
            }
            if (!response.ok) {
              return {
                kind: "error",
                status: response.status,
                error: this.parseErrorResponse(response.status, text),
              };
            }
            if (text.length === 0) throw malformedResponseError();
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
            return {
              kind: "success",
              data: validateResponse(
                options.responseSchema,
                envelope.data.data,
              ),
            };
          },
        );

        if (outcome.kind === "success") return outcome.data;

        if (
          RETRYABLE_HTTP_STATUSES.has(outcome.status) &&
          attempt < maxAttempts
        ) {
          lastError = outcome.error;
          try {
            await abortableDelay(
              this.retryDelayMs,
              options.signal,
              this.authContext,
            );
          } catch (delayError) {
            if (delayError instanceof AttemptAbortedError) {
              throw abortedError(delayError.kind);
            }
            throw delayError;
          }
          continue;
        }
        if (
          outcome.status === 401 &&
          options.handleUnauthenticated !== false
        ) {
          if (!contextIsActive(this.authContext)) {
            throw authContextSupersededError();
          }
          try {
            this.onUnauthenticated?.(outcome.error, this.authContext);
          } catch {
            // Session-expiry notification must never mask the typed error.
          }
        }
        throw outcome.error;
      } catch (error) {
        if (error instanceof SymposiumError) throw error;
        if (error instanceof AttemptAbortedError) {
          if (error.kind !== "timeout") throw abortedError(error.kind);
          lastError = timedOutError();
          if (attempt < maxAttempts) {
            try {
              await abortableDelay(
                this.retryDelayMs,
                options.signal,
                this.authContext,
              );
            } catch (delayError) {
              if (delayError instanceof AttemptAbortedError) {
                throw abortedError(delayError.kind);
              }
              throw delayError;
            }
            continue;
          }
          throw lastError;
        }
        // Raw transport/stream failure.
        lastError = new SymposiumError(
          "transient",
          "The service could not be reached. Check your connection and try again.",
          { cause: error },
        );
        if (attempt < maxAttempts) {
          try {
            await abortableDelay(
              this.retryDelayMs,
              options.signal,
              this.authContext,
            );
          } catch (delayError) {
            if (delayError instanceof AttemptAbortedError) {
              throw abortedError(delayError.kind);
            }
            throw delayError;
          }
          continue;
        }
        throw lastError;
      }
    }

    throw lastError ?? timedOutError();
  }

  /**
   * Signed Storage upload/download request on an absolute URL. Uses the same
   * auth-context validation, caller cancellation and full-operation per-attempt
   * deadline as JSON API requests.
   */
  async requestMedia(
    url: string,
    options: HttpMediaRequestOptions,
  ): Promise<Blob | void> {
    if (options.signal?.aborted) throw cancelledError();
    if (!contextIsActive(this.authContext)) {
      throw authContextSupersededError();
    }
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    const headers = new Headers(options.headers);
    try {
      return await this.withDeadline(
        url,
        {
          method: options.method,
          headers,
          body: options.body,
          credentials: "omit",
          cache: "no-store",
        },
        options.signal,
        timeoutMs,
        async (response, signal, getAbortKind) => {
          if (!response.ok) {
            // Delayed/cancelled error bodies are covered by the same deadline.
            await readBodyText(response, signal, getAbortKind);
            throw new SymposiumError(
              response.status === 401 || response.status === 403
                ? "forbidden"
                : "transient",
              "The storage request could not be completed.",
            );
          }
          if (options.responseType === "blob") {
            return readBodyBlob(response, signal, getAbortKind);
          }
          await readBodyText(response, signal, getAbortKind);
          return undefined;
        },
      );
    } catch (error) {
      if (error instanceof AttemptAbortedError) {
        throw abortedError(error.kind);
      }
      if (error instanceof SymposiumError) throw error;
      throw new SymposiumError(
        "transient",
        "The storage request could not be completed. Please try again.",
        { cause: error },
      );
    }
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
