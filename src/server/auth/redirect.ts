/** Safe internal redirect handling for auth callbacks. */
const FALLBACK_PATH = "/";

function isSafePathCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f) return false;
    if (character === "\\") return false;
  }
  return true;
}

/**
 * Accept only a site-relative path. Rejects absolute URLs, protocol-relative
 * URLs, backslashes, control characters and any parsed origin escape.
 */
export function safeNextPath(
  value: string | null | undefined,
  fallback = FALLBACK_PATH,
): string {
  if (typeof value !== "string") return fallback;
  const candidate = value.trim();
  if (!candidate.startsWith("/") || candidate.startsWith("//")) {
    return fallback;
  }
  if (!isSafePathCharacter(candidate)) return fallback;

  try {
    const parsed = new URL(candidate, "https://symposium.invalid");
    if (parsed.origin !== "https://symposium.invalid") return fallback;
    if (!parsed.pathname.startsWith("/")) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** Canonical application origin for auth email links and redirects. */
export function resolveAppOrigin(
  request: Request,
  configuration: { readonly appOrigin: string | null; readonly secureCookies: boolean },
): string {
  if (configuration.appOrigin) return configuration.appOrigin;

  const requestUrl = new URL(request.url);
  if (configuration.secureCookies || !isLocalHostname(requestUrl.hostname)) {
    throw new Error(
      "APP_ORIGIN is required for authentication redirects outside local development.",
    );
  }
  return requestUrl.origin;
}

export function buildAuthCallbackUrl(
  appOrigin: string,
  nextPath: string,
): string {
  const url = new URL("/api/v1/auth/callback", appOrigin);
  url.searchParams.set("next", safeNextPath(nextPath));
  return url.toString();
}