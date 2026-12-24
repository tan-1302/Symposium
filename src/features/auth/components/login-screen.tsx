"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, LogOut, UserRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { loginInputSchema } from "@/domain/identity";
import type { Account } from "@/domain/account";
import { toUserMessage } from "@/domain/contracts";
import { AuthFrame, AuthTextField } from "@/features/auth/components/auth-frame";
import { useAuthActions } from "@/features/auth/use-auth-actions";

function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "/home";
  }
  if (value.startsWith("/login") || value.startsWith("/register")) {
    return "/home";
  }
  return value;
}

export function LoginScreen() {
  const runtime = useApplicationRuntime();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { clearActorState, signOut } = useAuthActions();
  const next = safeNext(searchParams.get("next"));
  const isApiMode = runtime.mode === "api";
  const showExpiredNotice =
    searchParams.get("expired") === "1" ||
    runtime.authState.status === "expired";

  const [accounts, setAccounts] = React.useState<Account[] | null>(
    isApiMode ? [] : null,
  );
  const [accountsError, setAccountsError] = React.useState<string | null>(null);
  const [email, setEmail] = React.useState("");
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const [pending, setPending] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>(
    {},
  );

  React.useEffect(() => {
    if (isApiMode) {
      return;
    }
    let cancelled = false;
    runtime.auth
      .listDemoAccounts()
      .then((result) => {
        if (!cancelled) setAccounts(result);
      })
      .catch(() => {
        if (!cancelled) {
          setAccountsError("Demo accounts could not be loaded.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isApiMode, runtime]);

  React.useEffect(() => {
    // Never keep a typed demo passphrase around after an auth transition.
    if (passwordRef.current) passwordRef.current.value = "";
  }, [runtime.authState.status]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    const password = passwordRef.current?.value ?? "";
    const parsed = loginInputSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        nextErrors[key] = [...(nextErrors[key] ?? []), issue.message];
      }
      setFieldErrors(nextErrors);
      return;
    }
    setPending("form");
    try {
      await clearActorState();
      await runtime.auth.signIn(parsed.data);
      if (passwordRef.current) passwordRef.current.value = "";
      router.replace(next);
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
      setPending(null);
    }
  }

  async function selectDemoAccount(account: Account) {
    setError(null);
    setFieldErrors({});
    setPending(`account:${account.userId}`);
    try {
      await clearActorState();
      await runtime.auth.signIn({
        email: account.email,
        password: "demo-only-passphrase-not-stored",
      });
      if (passwordRef.current) passwordRef.current.value = "";
      router.replace(next);
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setPending(null);
    }
  }

  const authenticated =
    runtime.authState.status === "authenticated" ? runtime.authState.account : null;

  return (
    <AuthFrame
      title="Sign in to Symposium"
      description={
        isApiMode
          ? "Sign in with your verified account. Your private workspace, settings and credentials are loaded from the server and isolated per session."
          : "Restore a mock session or choose a seeded demo identity. Account-specific research, settings and credentials remain isolated per session."
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {isApiMode ? "New to Symposium? " : "New to the demo? "}
            <Link
              href="/register"
              className="text-foreground underline decoration-hairline underline-offset-2"
            >
              {isApiMode ? "Create an account" : "Create a demo account"}
            </Link>
          </span>
          <Link
            href="/reset-password"
            className="text-foreground underline decoration-hairline underline-offset-2"
          >
            {isApiMode ? "Forgot password?" : "Forgot passphrase?"}
          </Link>
        </div>
      }
    >
      {showExpiredNotice ? (
        <p
          role="status"
          data-testid="login-expired-notice"
          className="mb-4 rounded-xl border border-hairline bg-black/5 px-3 py-2 text-caption text-foreground"
        >
          {isApiMode
            ? "Your session expired. Sign in again to continue."
            : "Your session expired or the account was disabled. Sign in again to continue."}
        </p>
      ) : null}

      {authenticated ? (
        <div className="flex flex-col gap-4" data-testid="login-signed-in">
          <div className="glass-inset flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="flex size-10 items-center justify-center rounded-xl border border-hairline"
              >
                <UserRound className="size-4" />
              </span>
              <div>
                <p className="text-ui-sm font-medium text-foreground">
                  Signed in as {authenticated.displayName}
                </p>
                <p className="text-caption text-subtle-foreground">
                  {authenticated.email} · @{authenticated.username}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="outline">
                {authenticated.platformRole === "admin"
                  ? "Administrator"
                  : "Regular user"}
              </Badge>
              <Badge tone="outline">{authenticated.status}</Badge>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              data-testid="login-continue"
              onClick={() => router.replace(next)}
            >
              Continue to workspace
              <ArrowRight aria-hidden className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="login-sign-out"
              disabled={pending !== null}
              onClick={() => void signOut()}
            >
              <LogOut aria-hidden className="size-3.5" />
              Sign out
            </Button>
            {authenticated.platformRole === "admin" ? (
              <Link
                href="/admin"
                className="inline-flex h-8 items-center rounded-xl border border-hairline px-3 text-ui-sm text-foreground"
              >
                Open administration
              </Link>
            ) : null}
          </div>
          <p className="text-caption text-subtle-foreground">
            {isApiMode
              ? "Sign out to switch accounts. Actor-scoped query caches are cancelled and cleared on auth changes."
              : "Choose another demo identity below to switch accounts. Actor-scoped query caches are cancelled and cleared before the switch."}
          </p>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)} className="grid gap-3" noValidate>
          <AuthTextField
            id="login-email"
            testId="login-email"
            label="Email address"
            type="email"
            value={email}
            onChange={setEmail}
            error={fieldErrors.email?.[0]}
            disabled={pending !== null}
            placeholder="avery@symposium.test"
          />
          <label htmlFor="login-password" className="flex flex-col gap-1.5">
            <span className="label-mono text-subtle-foreground">
              {isApiMode
                ? "Password"
                : "Demo passphrase (not stored or verified)"}
            </span>
            <input
              ref={passwordRef}
              id="login-password"
              data-testid="login-password"
              type="password"
              defaultValue=""
              autoComplete={isApiMode ? "current-password" : "off"}
              spellCheck={false}
              disabled={pending !== null}
              placeholder={
                isApiMode ? "Enter your password" : "Any non-empty demo value"
              }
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
                  ? "Credentials are sent only to the configured same-origin auth endpoint and are never stored in browser storage."
                  : "The mock accepts any non-empty value for known demo emails and never stores or checks it."}
              </span>
            )}
          </label>
          {error ? (
            <p
              role="alert"
              data-testid="login-error"
              className="rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
            >
              {error}
            </p>
          ) : null}
          <Button
            type="submit"
            size="sm"
            disabled={pending !== null}
            data-testid="login-submit"
          >
            {pending === "form"
              ? "Signing in..."
              : isApiMode
                ? "Sign in"
                : "Sign in with demo account"}
          </Button>
        </form>
      )}

      {!isApiMode ? (
        <section aria-labelledby="demo-accounts-heading" className="mt-6">
          <h2
            id="demo-accounts-heading"
            className="label-mono text-subtle-foreground"
          >
            Seeded demo identities
          </h2>
          {accountsError ? (
            <p role="alert" className="mt-2 text-caption text-foreground">
              {accountsError}
            </p>
          ) : accounts === null ? (
            <p role="status" className="mt-2 text-caption text-subtle-foreground">
              Loading demo identities...
            </p>
          ) : (
            <ul className="mt-2 grid gap-2">
              {accounts.map((account) => {
                const isCurrent = authenticated?.userId === account.userId;
                return (
                  <li key={account.userId}>
                    <button
                      type="button"
                      data-testid={`login-demo-account-${account.username}`}
                      className="glass-inset flex w-full flex-wrap items-center justify-between gap-2 rounded-2xl border border-hairline px-3.5 py-3 text-left transition-colors hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] disabled:opacity-60"
                      disabled={pending !== null || isCurrent}
                      onClick={() => void selectDemoAccount(account)}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-ui-sm font-medium text-foreground">
                          {account.displayName}
                          {isCurrent ? " (current)" : ""}
                        </span>
                        <span className="mt-0.5 block truncate text-caption text-subtle-foreground">
                          {account.email} · @{account.username}
                        </span>
                      </span>
                      <span className="flex flex-wrap gap-1.5">
                        <Badge
                          tone={account.platformRole === "admin" ? "solid" : "outline"}
                        >
                          {account.platformRole === "admin" ? "Administrator" : "User"}
                        </Badge>
                        {account.status !== "active" ? (
                          <Badge tone="solid">Disabled</Badge>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-caption text-subtle-foreground">
            Administrator access is a separate platform role, not workspace
            ownership. Regular workspace owners cannot open or call
            administration.
          </p>
        </section>
      ) : null}
    </AuthFrame>
  );
}
