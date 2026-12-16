import { SymposiumError } from "@/domain/contracts";

export interface AuthErrorLike {
  readonly code?: string | null;
  readonly status?: number | null;
  readonly message?: string | null;
}

/**
 * Translate Supabase Auth errors into the shared typed error taxonomy. Provider
 * messages, tokens and account details are never copied into the response.
 */
export function authErrorToSymposiumError(error: AuthErrorLike): SymposiumError {
  const code = (error.code ?? "").toLowerCase();
  const status = typeof error.status === "number" ? error.status : null;

  if (
    code === "invalid_credentials" ||
    code === "invalid_grant" ||
    code === "user_not_found" ||
    code === "session_not_found" ||
    code === "refresh_token_not_found" ||
    code === "bad_jwt" ||
    code === "no_authorization"
  ) {
    return new SymposiumError("unauthenticated", "Invalid email or password.");
  }

  if (code === "email_not_confirmed") {
    return new SymposiumError(
      "forbidden",
      "Confirm your email address before signing in.",
    );
  }

  if (
    code === "weak_password" ||
    code === "same_password" ||
    code === "otp_expired" ||
    code === "invalid_otp" ||
    code === "bad_otp" ||
    code === "token_expired" ||
    code === "otp_disabled" ||
    code === "validation_failed"
  ) {
    return new SymposiumError(
      "validation",
      code === "weak_password"
        ? "Password does not meet the security requirements."
        : code === "same_password"
          ? "Choose a password different from your current password."
          : "The verification code or link is invalid or has expired.",
    );
  }

  if (
    code === "reauthentication_needed" ||
    code === "insufficient_aal" ||
    code === "not_allowed" ||
    code === "email_address_invalid" ||
    code === "email_address_not_authorized"
  ) {
    return new SymposiumError(
      "forbidden",
      "Please sign in again or verify the request before continuing.",
    );
  }

  if (
    code === "over_request_rate_limit" ||
    code === "over_email_send_rate_limit" ||
    code === "too_many_requests" ||
    status === 429
  ) {
    return new SymposiumError("rate_limited", "Too many requests. Try again shortly.");
  }

  if (status !== null && status >= 500) {
    return new SymposiumError(
      "transient",
      "The authentication service is temporarily unavailable. Try again.",
    );
  }

  return new SymposiumError("internal", "Authentication could not be completed.");
}