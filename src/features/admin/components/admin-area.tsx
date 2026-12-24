"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LockKeyhole, LogOut, ShieldAlert, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { BrandMark } from "@/features/shell/components/brand-mark";
import { useAuthActions } from "@/features/auth/use-auth-actions";

function AdminFrame({
  children,
  dataTestId,
}: {
  children: React.ReactNode;
  dataTestId: string;
}) {
  return (
    <main
      data-testid={dataTestId}
      className="flex min-h-dvh items-center justify-center px-5 py-12"
    >
      <section className="surface-card w-full max-w-lg rounded-2xl p-6 text-center sm:p-8">
        {children}
      </section>
    </main>
  );
}

/**
 * FE-11 protected administration route. Unauthenticated, expired and regular
 * user sessions never mount the admin screen or its queries. The mock admin
 * service/repository independently verifies the persisted platform role.
 */
export function AdminArea({ children }: { children: React.ReactNode }) {
  const runtime = useApplicationRuntime();
  const router = useRouter();
  const { signOut } = useAuthActions();
  const authState = runtime.authState;
  const [signingOut, setSigningOut] = React.useState(false);

  React.useEffect(() => {
    // Provider focus/login events may lag behind a direct admin navigation;
    // revalidate through GET /auth/session + server-authorized admin probe in
    // API mode so a stale client role projection never stays on screen.
    void runtime.auth.refreshAuthorization().catch(() => undefined);
  }, [runtime]);

  React.useEffect(() => {
    // Read live auth service state rather than the effect closure: Next.js may
    // keep previously visited route trees suspended and replay stale effects
    // when a route resumes. The auth service reads the shared runtime directly.
    const liveStatus = runtime.auth.getState().status;
    if (liveStatus === "anonymous") {
      router.replace("/login?next=%2Fadmin");
    } else if (liveStatus === "expired") {
      router.replace("/login?expired=1&next=%2Fadmin");
    }
  }, [authState.status, router, runtime]);

  if (authState.status === "loading") {
    return (
      <AdminFrame dataTestId="admin-auth-loading">
        <p role="status" className="text-ui-sm text-muted-foreground">
          Verifying administrator session...
        </p>
      </AdminFrame>
    );
  }

  if (authState.status === "anonymous") {
    return (
      <AdminFrame dataTestId="admin-auth-required">
        <LockKeyhole aria-hidden className="mx-auto size-6 text-subtle-foreground" />
        <h1 className="mt-3 text-title-lg font-medium text-foreground">
          Sign in required
        </h1>
        <p className="mt-2 text-ui-sm text-muted-foreground">
          Administration is a protected area.{" "}
          {runtime.mode === "api"
            ? "Sign in with an administrator account to continue."
            : "Sign in with the seeded administrator demo identity to continue."}
        </p>
        <Link
          href="/login?next=%2Fadmin"
          className="glass-primary glass-primary-interactive mt-4 inline-flex h-11 items-center rounded-full px-5 text-ui-sm font-medium focus-ring"
        >
          Go to sign in
        </Link>
      </AdminFrame>
    );
  }

  if (authState.status === "expired") {
    return (
      <AdminFrame dataTestId="admin-auth-expired">
        <ShieldAlert aria-hidden className="mx-auto size-6 text-subtle-foreground" />
        <h1 className="mt-3 text-title-lg font-medium text-foreground">
          Session expired
        </h1>
        <p className="mt-2 text-ui-sm text-muted-foreground">
          {runtime.mode === "api"
            ? "Your session expired. Sign in again to access administration."
            : "Your session expired or the account was disabled. Sign in again to access administration."}
        </p>
        <Link
          href="/login?expired=1&next=%2Fadmin"
          className="glass-primary glass-primary-interactive mt-4 inline-flex h-11 items-center rounded-full px-5 text-ui-sm font-medium focus-ring"
        >
          Sign in again
        </Link>
      </AdminFrame>
    );
  }

  const account = authState.account;
  if (account.platformRole !== "admin") {
    return (
      <AdminFrame dataTestId="admin-access-denied">
        <ShieldAlert aria-hidden className="mx-auto size-6 text-subtle-foreground" />
        <p className="label-mono mt-3 text-subtle-foreground">
          Access denied
        </p>
        <h1 className="mt-1 font-serif text-title-lg font-semibold text-foreground">
          Administrative access required
        </h1>
        <p className="mt-2 text-ui-sm text-muted-foreground">
          You are signed in as {account.displayName} ({account.email}) with the
          regular platform role. Workspace ownership does not imply global
          administration, and this route has not mounted any administrative
          data or controls.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Link
            href="/home"
            className="inline-flex h-11 items-center rounded-full border border-hairline px-4 text-ui-sm text-foreground transition-colors hover:border-hairline-strong hover:bg-tint focus-ring"
          >
            Back to workspace
          </Link>
          <Link
            href="/login"
            className="inline-flex h-11 items-center rounded-full border border-hairline px-4 text-ui-sm text-foreground transition-colors hover:border-hairline-strong hover:bg-tint focus-ring"
          >
            Switch account
          </Link>
        </div>
        <p className="mt-3 text-caption text-subtle-foreground">
          {runtime.mode === "api"
            ? "The server rejects administrative requests for regular users; the client hides this area as a UX measure only."
            : "Mock repository/service calls are also rejected for regular users; server-side authorization is exercised in API mode."}
        </p>
      </AdminFrame>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="glass-chrome sticky top-0 z-30 border-b border-hairline">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <BrandMark className="size-10 rounded-2xl" />
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 font-serif text-title font-semibold tracking-[-0.015em] text-foreground">
                Symposium
                <span className="font-sans text-ui-sm font-medium text-muted-foreground">
                  Administration
                </span>
                <Badge tone="outline">
                  {runtime.mode === "api" ? "API session" : "Demo mode"}
                </Badge>
              </p>
              <p className="label-mono truncate text-subtle-foreground">
                Learning Across Dimensions · Protected platform area
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="admin-header-account"
              className="hidden text-caption text-subtle-foreground sm:inline"
            >
              <ShieldCheck aria-hidden className="mr-1 inline size-3.5" />
              {account.displayName} · {account.email}
            </span>
            <Link
              href="/home"
              className="inline-flex h-11 items-center rounded-full border border-hairline px-4 text-ui-sm text-foreground transition-colors hover:border-hairline-strong hover:bg-tint focus-ring"
            >
              Back to workspace
            </Link>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={signingOut}
              data-testid="admin-sign-out"
              onClick={async () => {
                setSigningOut(true);
                try {
                  await signOut();
                } finally {
                  setSigningOut(false);
                }
              }}
            >
              <LogOut aria-hidden className="size-3.5" />
              {signingOut ? "Signing out..." : "Sign out"}
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-6 pb-16 sm:px-6 lg:py-8">
        <div className="glass-inset rounded-2xl border border-hairline p-3 text-caption text-muted-foreground">
          <strong className="font-medium text-foreground">
            {runtime.mode === "api"
              ? "Server-authorized administration:"
              : "Demo administration:"}
          </strong>{" "}
          {runtime.mode === "api"
            ? "every administrative request is authorized by the configured backend. Live provider health, production usage accounting and generation jobs remain honestly unavailable until later backend milestones, and capabilities without a backend contract fail explicitly rather than using demo data."
            : "operations persist in local IndexedDB mock records and are audited. Route guards and mock service/repository authorization both reject regular users; live provider health, production usage accounting and billing remain honestly unavailable."}
        </div>
        {children}
      </main>
    </div>
  );
}
