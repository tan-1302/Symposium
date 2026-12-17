import { SymposiumError } from "@/domain/contracts";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * CSRF/origin guard for cookie-authenticated mutations. The request `Origin`
 * must exactly match the request origin or the configured application origin.
 * Non-browser callers must send a correct Origin header explicitly.
 */
export function assertSameOrigin(
  request: Request,
  appOrigin: string | null,
): void {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) return;

  const originHeader = request.headers.get("origin");
  if (!originHeader) {
    throw new SymposiumError(
      "forbidden",
      "Cross-site request rejected: missing Origin header.",
    );
  }

  let origin: string;
  try {
    origin = new URL(originHeader).origin;
  } catch {
    throw new SymposiumError(
      "forbidden",
      "Cross-site request rejected: invalid Origin header.",
    );
  }

  const allowed = new Set<string>([new URL(request.url).origin]);
  if (appOrigin) allowed.add(new URL(appOrigin).origin);

  if (!allowed.has(origin)) {
    throw new SymposiumError(
      "forbidden",
      "Cross-site request rejected: Origin is not allowed.",
    );
  }
}