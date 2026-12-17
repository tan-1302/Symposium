import { describe, expect, it } from "vitest";

import { authErrorToSymposiumError } from "./errors";

describe("auth error mapping", () => {
  it("maps invalid credentials to unauthenticated without provider detail", () => {
    const error = authErrorToSymposiumError({
      code: "invalid_credentials",
      message: "provider detail user@example.test",
      status: 400,
    });
    expect(error.code).toBe("unauthenticated");
    expect(error.httpStatus).toBe(401);
    expect(error.message).not.toContain("provider detail");
    expect(error.message).not.toContain("user@example.test");
  });

  it("maps an unconfirmed email to forbidden", () => {
    const error = authErrorToSymposiumError({ code: "email_not_confirmed" });
    expect(error.code).toBe("forbidden");
    expect(error.httpStatus).toBe(403);
  });

  it("maps weak password and expired OTP to validation", () => {
    expect(authErrorToSymposiumError({ code: "weak_password" }).code).toBe(
      "validation",
    );
    expect(authErrorToSymposiumError({ code: "otp_expired" }).code).toBe(
      "validation",
    );
    expect(authErrorToSymposiumError({ code: "same_password" }).message).toMatch(
      /different/i,
    );
  });

  it("maps rate limits and 5xx responses to retryable codes", () => {
    expect(
      authErrorToSymposiumError({ code: "over_email_send_rate_limit" }).code,
    ).toBe("rate_limited");
    expect(
      authErrorToSymposiumError({ code: "unknown", status: 503 }).code,
    ).toBe("transient");
  });

  it("maps reauthentication requirements to forbidden", () => {
    expect(
      authErrorToSymposiumError({ code: "reauthentication_needed" }).code,
    ).toBe("forbidden");
  });

  it("never copies unknown provider messages", () => {
    const error = authErrorToSymposiumError({
      code: "something_unknown",
      message: "raw secret token value",
      status: 400,
    });
    expect(error.code).toBe("internal");
    expect(error.message).not.toContain("raw secret");
  });
});