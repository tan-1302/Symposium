"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { registerInputSchema } from "@/domain/identity";
import { toUserMessage } from "@/domain/contracts";
import { isVerificationRequired } from "@/application/services/auth-service";
import { AuthFrame, AuthTextField } from "@/features/auth/components/auth-frame";
import { useAuthActions } from "@/features/auth/use-auth-actions";

export function RegisterScreen() {
  const runtime = useApplicationRuntime();
  const router = useRouter();
  const { clearActorState } = useAuthActions();
  const isApiMode = runtime.mode === "api";
  const [email, setEmail] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [workspaceName, setWorkspaceName] = React.useState("");
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const [pending, setPending] = React.useState(false);
  const [resendPending, setResendPending] = React.useState(false);
  const [verificationEmail, setVerificationEmail] = React.useState<string | null>(
    null,
  );
  const [verificationFeedback, setVerificationFeedback] = React.useState<
    string | null
  >(null);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>(
    {},
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    const password = passwordRef.current?.value ?? "";
    const parsed = registerInputSchema.safeParse({
      email,
      password,
      username,
      ...(workspaceName.trim() ? { workspaceName: workspaceName.trim() } : {}),
    });
    if (!parsed.success) {
      const nextErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        nextErrors[key] = [...(nextErrors[key] ?? []), issue.message];
      }
      setFieldErrors(nextErrors);
      return;
    }
    setPending(true);
    try {
      await clearActorState();
      const outcome = await runtime.auth.register(parsed.data);
      if (passwordRef.current) passwordRef.current.value = "";
      if (isVerificationRequired(outcome)) {
        setVerificationEmail(parsed.data.email);
        setVerificationFeedback(null);
        return;
      }
      router.replace("/home");
    } catch (cause) {
      if (passwordRef.current) passwordRef.current.value = "";
      const data =
        cause && typeof cause === "object" && "fieldErrors" in cause
          ? ((cause as { fieldErrors?: Record<string, string[]> }).fieldErrors ??
            {})
          : {};
      setFieldErrors(data);
      setError(toUserMessage(cause));
    } finally {
      setPending(false);
    }
  }

  async function resendVerification() {
    if (!verificationEmail || !runtime.auth.resendVerification) return;
    setResendPending(true);
    setVerificationFeedback(null);
    setError(null);
    try {
      await runtime.auth.resendVerification({ email: verificationEmail });
      setVerificationFeedback(
        "If that address still needs verification, a new verification email will be sent.",
      );
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setResendPending(false);
    }
  }

  if (verificationEmail) {
    return (
      <AuthFrame
        title="Check your email"
        description="Your registration request was accepted. Verify your email address before signing in."
        footer={
          <Link
            href="/login"
            className="text-foreground underline decoration-hairline underline-offset-2"
          >
            Back to sign in
          </Link>
        }
      >
        <div
          role="status"
          data-testid="register-verification-required"
          className="glass-inset grid gap-3 rounded-2xl border border-hairline p-4 text-caption text-foreground"
        >
          <p>
            We sent verification instructions to{" "}
            <span className="font-medium">{verificationEmail}</span> if the
            address can be registered. The response is intentionally generic so
            account existence is not disclosed.
          </p>
          <p className="text-subtle-foreground">
            Open the verification link from your inbox. It completes
            verification through the backend callback and then opens the
            workspace. If the message does not arrive, request another one.
          </p>
          {verificationFeedback ? (
            <p
              role="status"
              data-testid="register-resend-feedback"
              className="text-foreground"
            >
              {verificationFeedback}
            </p>
          ) : null}
          {error ? (
            <p
              role="alert"
              data-testid="register-error"
              className="text-foreground"
            >
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="register-resend-verification"
              disabled={resendPending || !runtime.auth.resendVerification}
              onClick={() => void resendVerification()}
            >
              {resendPending ? "Sending..." : "Resend verification email"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setVerificationEmail(null);
                setVerificationFeedback(null);
                setError(null);
              }}
            >
              Use a different email
            </Button>
          </div>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title={isApiMode ? "Create an account" : "Create a demo account"}
      description={
        isApiMode
          ? "Registration creates a server-backed account and private workspace with the regular-user role. Email verification is required before sign-in, and administrator access is never self-granted."
          : "Registration creates a local mock identity with its own empty private workspace and regular-user role. It never grants administrator permissions."
      }
      footer={
        <span>
          {isApiMode ? "Already have an account? " : "Already have a demo identity? "}
          <Link
            href="/login"
            className="text-foreground underline decoration-hairline underline-offset-2"
          >
            Sign in
          </Link>
        </span>
      }
    >
      {runtime.authState.status === "authenticated" ? (
        <p
          role="status"
          className="mb-4 rounded-xl border border-hairline bg-black/5 px-3 py-2 text-caption text-foreground"
        >
          You are currently signed in as{" "}
          {runtime.authState.account.displayName}.{" "}
          {isApiMode
            ? "Creating a verified account will require signing in with the new credentials."
            : "Creating a new demo account will switch sessions and clear the previous account's caches."}
        </p>
      ) : null}
      <form onSubmit={(event) => void submit(event)} className="grid gap-3" noValidate>
        <AuthTextField
          id="register-email"
          testId="register-email"
          label="Email address"
          type="email"
          value={email}
          onChange={setEmail}
          error={fieldErrors.email?.[0]}
          disabled={pending}
          placeholder="researcher@symposium.test"
        />
        <AuthTextField
          id="register-username"
          testId="register-username"
          label="Username"
          value={username}
          onChange={setUsername}
          error={fieldErrors.username?.[0]}
          hint="2–32 lowercase letters, numbers, dots, underscores or hyphens."
          disabled={pending}
          placeholder="new.researcher"
        />
        <AuthTextField
          id="register-workspace"
          testId="register-workspace"
          label="Workspace name (optional)"
          value={workspaceName}
          onChange={setWorkspaceName}
          error={fieldErrors.workspaceName?.[0]}
          disabled={pending}
          placeholder="Private research workspace"
        />
        <label htmlFor="register-password" className="flex flex-col gap-1.5">
          <span className="label-mono text-subtle-foreground">
            {isApiMode
              ? "Password"
              : "Synthetic demo passphrase (never stored)"}
          </span>
          <input
            ref={passwordRef}
            id="register-password"
            data-testid="register-password"
            type="password"
            defaultValue=""
            autoComplete={isApiMode ? "new-password" : "off"}
            spellCheck={false}
            disabled={pending}
            placeholder={isApiMode ? "Choose a strong password" : "DemoPass1234"}
            aria-invalid={fieldErrors.password ? true : undefined}
            className="h-10 rounded-xl border border-hairline bg-transparent px-3 text-ui-sm text-foreground outline-none placeholder:text-subtle-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] disabled:opacity-60"
          />
          {fieldErrors.password?.[0] ? (
            <span role="alert" className="text-caption text-foreground">
              {fieldErrors.password[0]}
            </span>
          ) : (
            <span className="text-caption text-subtle-foreground">
              {isApiMode
                ? "Validated against the server password policy. The password is sent only to the configured auth endpoint and is never stored in browser storage."
                : "Validated against the password policy (8+ characters, letter and number) but discarded immediately; it is never stored or hashed."}
            </span>
          )}
        </label>
        {error ? (
          <p
            role="alert"
            data-testid="register-error"
            className="rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
          >
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          size="sm"
          disabled={pending}
          data-testid="register-submit"
        >
          {pending
            ? "Creating account..."
            : isApiMode
              ? "Create account"
              : "Create demo account"}
        </Button>
      </form>
    </AuthFrame>
  );
}
