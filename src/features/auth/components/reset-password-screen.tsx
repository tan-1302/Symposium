"use client";

import * as React from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { passwordResetInputSchema } from "@/domain/identity";
import { toUserMessage } from "@/domain/contracts";
import { AuthFrame, AuthTextField } from "@/features/auth/components/auth-frame";

export function ResetPasswordScreen() {
  const runtime = useApplicationRuntime();
  const [email, setEmail] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setResult(null);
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

  return (
    <AuthFrame
      title="Request a recovery link"
      description="Account recovery is an honest placeholder in the mock frontend. The interface validates the request without pretending an email was delivered."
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
            className="rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
          >
            {error}
          </p>
        ) : null}
        {result ? (
          <div
            role="status"
            data-testid="reset-result"
            className="rounded-xl border border-hairline bg-black/5 px-3 py-2 text-caption text-foreground"
          >
            <p>{result}</p>
            <p className="mt-2 text-subtle-foreground">
              Simulated only: no email was sent. Password updates require a
              verified Supabase recovery session and will be implemented with
              real authentication in FE-12.
            </p>
          </div>
        ) : null}
        <Button
          type="submit"
          size="sm"
          disabled={pending}
          data-testid="reset-submit"
        >
          {pending ? "Validating request..." : "Request recovery link (simulated)"}
        </Button>
      </form>
    </AuthFrame>
  );
}
