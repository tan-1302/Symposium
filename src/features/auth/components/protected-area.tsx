"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LockKeyhole, ShieldAlert } from "lucide-react";

import { useApplicationRuntime } from "@/application/runtime/application-provider";

function safeNext(pathname: string | null): string {
  if (!pathname || !pathname.startsWith("/") || pathname.startsWith("//")) {
    return "/home";
  }
  if (pathname.startsWith("/login") || pathname.startsWith("/register")) {
    return "/home";
  }
  return pathname;
}

/**
 * Client-side mock route guard. Unauthenticated and expired sessions never
 * mount the workstation shell or its data queries. Real server enforcement is
 * delivered with Supabase/HTTP integration (FE-12).
 */
export function ProtectedArea({ children }: { children: React.ReactNode }) {
  const runtime = useApplicationRuntime();
  const router = useRouter();
  const pathname = usePathname();
  const authState = runtime.authState;
  const next = safeNext(pathname);

  React.useEffect(() => {
    void runtime.auth.refreshAuthorization().catch(() => undefined);
  }, [pathname, runtime.auth]);

  React.useEffect(() => {
    const liveStatus = runtime.auth.getState().status;
    if (liveStatus === "anonymous") {
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    } else if (liveStatus === "expired") {
      router.replace(
        `/login?expired=1&next=${encodeURIComponent(next)}`,
      );
    }
  }, [authState.status, next, router, runtime]);

  if (authState.status === "loading") {
    return (
      <main
        data-testid="auth-loading"
        className="flex min-h-screen items-center justify-center px-6"
      >
        <div className="surface-card flex items-center gap-3 rounded-2xl px-5 py-4">
          <span
            aria-hidden
            className="size-2 animate-pulse rounded-full bg-foreground"
          />
          <p role="status" className="text-ui-sm text-muted-foreground">
            {runtime.mode === "api"
              ? "Restoring session..."
              : "Restoring demo session..."}
          </p>
        </div>
      </main>
    );
  }

  if (authState.status === "anonymous") {
    return (
      <main
        data-testid="auth-required"
        className="flex min-h-screen items-center justify-center px-6"
      >
        <section className="surface-card w-full max-w-md rounded-2xl p-6 text-center">
          <LockKeyhole
            aria-hidden
            className="mx-auto size-6 text-subtle-foreground"
          />
          <h1 className="mt-3 text-title-lg font-medium text-foreground">
            Sign in required
          </h1>
          <p className="mt-2 text-ui-sm text-muted-foreground">
            {runtime.mode === "api"
              ? "This workspace route is protected. Sign in with your verified account to continue."
              : "This workspace route is protected. Sign in with a demo account to continue."}
          </p>
          <Link
            href={`/login?next=${encodeURIComponent(next)}`}
            className="mt-4 inline-flex h-9 items-center rounded-xl bg-foreground px-4 text-ui-sm font-medium text-background"
          >
            Go to sign in
          </Link>
        </section>
      </main>
    );
  }

  if (authState.status === "expired") {
    return (
      <main
        data-testid="auth-expired"
        className="flex min-h-screen items-center justify-center px-6"
      >
        <section className="surface-card w-full max-w-md rounded-2xl p-6 text-center">
          <ShieldAlert
            aria-hidden
            className="mx-auto size-6 text-subtle-foreground"
          />
          <h1 className="mt-3 text-title-lg font-medium text-foreground">
            Session expired
          </h1>
          <p className="mt-2 text-ui-sm text-muted-foreground">
            {runtime.mode === "api"
              ? "Your session expired. Sign in again to restore authorized access."
              : "Your demo session expired or its account was disabled. Sign in again to restore authorized access."}
          </p>
          <Link
            href={`/login?expired=1&next=${encodeURIComponent(next)}`}
            className="mt-4 inline-flex h-9 items-center rounded-xl bg-foreground px-4 text-ui-sm font-medium text-background"
          >
            Sign in again
          </Link>
        </section>
      </main>
    );
  }

  return <>{children}</>;
}
