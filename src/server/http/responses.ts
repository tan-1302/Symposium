import { NextResponse } from "next/server";
import type { z } from "zod";

import {
  apiErrorSchema,
  parseContract,
  SymposiumError,
} from "@/domain/contracts";

export const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
} as const;

const MAX_JSON_BODY_LENGTH = 64_000;

export function newRequestId(): string {
  return crypto.randomUUID();
}

export function jsonData<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ data }, { status, headers: NO_STORE_HEADERS });
}

/**
 * Produce the documented API error envelope. Never includes raw provider
 * messages, causes, SQL details, tokens or request bodies.
 */
export function jsonError(error: unknown, requestId = newRequestId()): NextResponse {
  let code: SymposiumError["code"] = "internal";
  let message = "Something went wrong. Please try again.";
  let httpStatus = 500;
  let fieldErrors: Record<string, string[]> | undefined;

  if (error instanceof SymposiumError) {
    code = error.code;
    message = error.message;
    httpStatus = error.httpStatus;
    if (error.fieldErrors) {
      fieldErrors = {};
      for (const [key, messages] of Object.entries(error.fieldErrors)) {
        fieldErrors[key] = [...messages];
      }
    }
  }

  const body = apiErrorSchema.parse({
    error: {
      code,
      message,
      requestId,
      ...(fieldErrors ? { fieldErrors } : {}),
    },
  });

  return NextResponse.json(body, { status: httpStatus, headers: NO_STORE_HEADERS });
}

export async function parseJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T> {
  const text = await request.text();
  if (!text.trim()) {
    throw new SymposiumError("invalid_request", "A JSON request body is required.");
  }
  if (text.length > MAX_JSON_BODY_LENGTH) {
    throw new SymposiumError("invalid_request", "Request body is too large.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SymposiumError("invalid_request", "Request body must be valid JSON.");
  }

  return parseContract(schema, parsed, "request body");
}

export async function handleApiRoute(
  handler: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    return await handler();
  } catch (error) {
    return jsonError(error);
  }
}

export function redirectResponse(location: URL, status = 303): NextResponse {
  return NextResponse.redirect(location, { status, headers: NO_STORE_HEADERS });
}