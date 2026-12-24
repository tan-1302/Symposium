"use client";

import * as React from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import {
  passwordResetInputSchema,
  passwordUpdateInputSchema,
} from "@/domain/identity";
import { isConflictError, toUserMessage } from "@/domain/contracts";
import {
  AuthFrame,
  AuthPasswordField,
  AuthTextField,
} from "@/features/auth/components/auth-frame";
import { useAuthActions } from "@/features/auth/use-auth-actions";

export function ResetPasswordScreen() {
  const runtime = useApplicationRuntime();
  const { clearActorState } = useAuthActions();
  const isApiMode = runtime.mode === "api";
  const canSetNewPassword =
    isApiMode && runtime.authState.status === "authenticated";
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>(
    {},
  );
  const [result, setResult] = React.useState<string | null>(null);
  const [updated, setUpdated] = React.useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setResult(null);
    setFieldErrors({});
    if (canSetNewPassword) {
      if (password !== confirmPassword) {
        setError("The new passwords do not match.");
        return;
      }
      const parsed = passwordUpdateInputSchema.safeParse({ password });
      if (!parsed.success) {
        setError(
          parsed.error.issues[0]?.message ?? "Enter a valid new password.",
        );
        return;
      }
      setPending(true);
      try {
        if (!runtime.auth.updatePassword) {
          setError("Password updates are not available in this runtime.");
          return;
        }
        await runtime.auth.updatePassword(parsed.data);
        setPassword("");
        setConfirmPassword("");
        await clearActorState();
        await runtime.auth.signOut();
        setUpdated(true);
      } catch (cause) {
        if (isConflictError(cause)) {
          setError(
            "The password could not be updated because the recovery session changed. Request a new recovery link and try again.",
          );
        } else {
          setError(toUserMessage(cause));
        }
      } finally {
        setPending(false);
      }
      return;
    }
    const parsed = passwordResetInputSchema.safeParse({ email });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a valid email address.");
      return;
    }
    setPending(true);
    try {
      const response = await runtime.auth.requestPasswordReset(parsed.data);
      setResult(response.message);
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setPending(false);
    }
  }

  if (canSetNewPassword) {
    return (
      <AuthFrame
        isApiMode={isApiMode}
        title={updated ? "Password updated" : "Set a new password"}
        description={
          updated
            ? "Your password was updated and the recovery session was signed out."
            : "Your recovery link created a short-lived authenticated session. Choose a new password to finish account recovery."
        }
        footer={
          <Link
            href="/login"
            className="text-foreground underline decoration-hairline underline-offset-2"
          >
            Back to sign in
          </Link>
        }
      >
        {updated ? (
          <div
            role="status"
            data-testid="reset-password-updated"
            className="glass-inset grid gap-3 rounded-2xl border border-hairline p-4 text-caption text-foreground"
          >
            <p>Password updated. Sign in with your new password to continue.</p>
            <Link
              href="/login"
              className="text-foreground underline decoration-hairline underline-offset-2"
            >
              Go to sign in
            </Link>
          </div>
        ) : (
          <form
            onSubmit={(event) => void submit(event)}
            className="grid gap-3"
            noValidate
          >
            <AuthPasswordField
              id="reset-new-password"
              testId="reset-new-password"
              label="New password"
              value={password}
              onChange={setPassword}
              error={fieldErrors.password?.[0]}
              disabled={pending}
              autoComplete={isApiMode ? "new-password" : "off"}
              placeholder="Enter a new password"
            />
            <AuthPasswordField
              id="reset-confirm-password"
              testId="reset-confirm-password"
              label="Confirm new password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              disabled={pending}
              autoComplete={isApiMode ? "new-password" : "off"}
              placeholder="Repeat the new password"
            />
            {error ? (
              <p
                role="alert"
                data-testid="reset-error"
                className="rounded-xl border border-danger-border bg-danger-surface px-3.5 py-2.5 text-caption text-foreground"
              >
                {error}
              </p>
            ) : null}
            <Button
              type="submit"
              size="sm"
              className="mt-1 h-12 text-ui"
              disabled={pending}
              data-testid="reset-password-submit"
            >
              {pending ? "Updating password..." : "Update password"}
            </Button>
          </form>
        )}
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      isApiMode={isApiMode}
      title="Request a recovery link"
      description={
        isApiMode
          ? "Enter your account email to request a password recovery link. The response is intentionally generic and does not reveal whether an account exists."
          : "Account recovery is an honest placeholder in the mock frontend. The interface validates the request without pretending an email was delivered."
      }
      footer={
        <Link
          href="/login"
          className="text-foreground underline decoration-hairline underline-offset-2"
        >
          Back to sign in
        </Link>
      }
    >
      <form onSubmit={(event) => void submit(event)} className="grid gap-3" noValidate>
        <AuthTextField
          id="reset-email"
          testId="reset-email"
          label="Account email"
          type="email"
          value={email}
          onChange={setEmail}
          disabled={pending}
          placeholder="avery@symposium.test"
        />
        {error ? (
          <p
            role="alert"
            data-testid="reset-error"
            className="rounded-xl border border-danger-border bg-danger-surface px-3.5 py-2.5 text-caption text-foreground"
          >
            {error}
          </p>
        ) : null}
        {result ? (
          <div
            role="status"
            data-testid="reset-result"
            className="rounded-xl border border-hairline bg-tint px-3.5 py-2.5 text-caption text-foreground"
          >
            <p>{result}</p>
            <p className="mt-2 text-subtle-foreground">
              {isApiMode
                ? "No session was created. Open the recovery link from your email to establish a recovery session and choose a new password. Delivery is not confirmed by the API response."
                : "Simulated only: no email was sent. Password updates require a verified Supabase recovery session and are available in API mode."}
            </p>
          </div>
        ) : null}
        <Button
          type="submit"
          size="sm"
          className="mt-1 h-12 text-ui"
          disabled={pending}
          data-testid="reset-submit"
        >
          {pending
            ? isApiMode
              ? "Sending request..."
              : "Validating request..."
            : isApiMode
              ? "Send recovery link"
              : "Request recovery link (simulated)"}
        </Button>
      </form>
    </AuthFrame>
  );
}
