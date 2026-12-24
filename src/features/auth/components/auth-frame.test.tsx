import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AuthPasswordField,
  AuthTextField,
} from "@/features/auth/components/auth-frame";

describe("auth fields", () => {
  it("renders an accessible password field with a visibility toggle", () => {
    const html = renderToStaticMarkup(
      <AuthPasswordField
        id="login-password"
        testId="login-password"
        label="Password"
        defaultValue=""
        autoComplete="current-password"
      />,
    );

    expect(html).toContain('type="password"');
    expect(html).toContain('aria-label="Show password"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-controls="login-password"');
    expect(html).toContain('data-testid="login-password-visibility"');
    // The toggle must not be a submit control inside the sign-in form.
    expect(html).toContain('type="button"');
    expect(html).not.toContain('value="secret"');
  });

  it("renders labels, hints and error associations without exposing secrets", () => {
    const html = renderToStaticMarkup(
      <AuthTextField
        id="login-email"
        testId="login-email"
        label="Email address"
        type="email"
        error="Enter a valid email."
      />,
    );

    expect(html).toContain('for="login-email"');
    expect(html).toContain("Email address");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="login-email-hint"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("Enter a valid email.");
  });

  it("does not render a value attribute unless a value is provided", () => {
    const html = renderToStaticMarkup(
      <AuthPasswordField id="p" testId="p" label="Password" />,
    );
    expect(html).not.toContain("value=");
  });
});
