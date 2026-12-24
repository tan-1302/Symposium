"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { AuthFrame } from "@/features/auth/components/auth-frame";

export function CallbackScreen() {
  const runtime = useApplicationRuntime();
  const searchParams = useSearchParams();
  const type = searchParams.get("type");
  const authenticated =
    runtime.authState.status === "authenticated" ? runtime.authState.account : null;
  const hasCode = Boolean(searchParams.get("code"));

  return (
    <AuthFrame
      title="Authentication callback"
      description="Mock callback surface for email verification and password recovery. Query parameters are never rendered here so recovery tokens or codes are not exposed in the interface."
      footer={
        <div className="flex flex-wrap gap-3">
          <Link
            href="/login"
            className="text-foreground underline decoration-hairline underline-offset-2"
          >
            Go to sign in
          </Link>
          <Link
            href="/home"
            className="text-foreground underline decoration-hairline underline-offset-2"
          >
            Open workspace
          </Link>
        </div>
      }
    >
      <div className="glass-inset grid gap-3 rounded-2xl border border-hairline p-4 text-caption text-foreground">
        <p data-testid="callback-status">
          {hasCode
            ? "A callback code was present, but this mock does not exchange authentication codes and did not read or display it."
            : "No real authentication code was exchanged. Real verification and recovery callbacks are completed server-side with Supabase Auth in FE-12."}
        </p>
        <p className="text-subtle-foreground">
          Callback type:{" "}
          {type === "recovery"
            ? "password recovery (simulated)"
            : type === "signup"
              ? "email verification (simulated)"
              : type === "magiclink"
                ? "magic link (unsupported in mock)"
                : "none or unrecognised"}
          . Account verification, reauthentication and recovery loading states
          will be wired to the real session adapter with verification.
        </p>
        <p className="text-subtle-foreground">
          Current mock session:{" "}
          {authenticated
            ? `signed in as ${authenticated.displayName} (${authenticated.email})`
            : runtime.authState.status === "expired"
              ? "expired"
              : "signed out"}
          .
        </p>
      </div>
    </AuthFrame>
  );
}
