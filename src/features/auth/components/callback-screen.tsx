"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { AuthFrame } from "@/features/auth/components/auth-frame";

export function CallbackScreen() {
  const runtime = useApplicationRuntime();
  const searchParams = useSearchParams();
  const isApiMode = runtime.mode === "api";
  const type = searchParams.get("type");
  const authenticated =
    runtime.authState.status === "authenticated" ? runtime.authState.account : null;
  const hasCode = Boolean(searchParams.get("code") || searchParams.get("token_hash"));

  return (
    <AuthFrame
      isApiMode={runtime.mode === "api"}
      title="Authentication callback"
      description={
        isApiMode
          ? "Callback surface for email verification and password recovery. Codes and tokens are processed by the server callback endpoint and are never rendered or stored here."
          : "Mock callback surface for email verification and password recovery. Query parameters are never rendered here so recovery tokens or codes are not exposed in the interface."
      }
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
          {isApiMode
            ? hasCode
              ? "A callback parameter was present on this page, but the server callback endpoint is the only component allowed to exchange authentication codes. Nothing was read, displayed or stored here."
              : "No callback code is present on this page. Server-side callback handling completes verification and password recovery and redirects to an internal destination."
            : hasCode
              ? "A callback code was present, but this mock does not exchange authentication codes and did not read or display it."
              : "No real authentication code was exchanged. Real verification and recovery callbacks are completed server-side with Supabase Auth in API mode."}
        </p>
        <p className="text-subtle-foreground">
          Callback type:{" "}
          {type === "recovery"
            ? isApiMode
              ? "password recovery"
              : "password recovery (simulated)"
            : type === "signup"
              ? isApiMode
                ? "email verification"
                : "email verification (simulated)"
              : type === "magiclink"
                ? "magic link (unsupported)"
                : "none or unrecognised"}
          . Account verification, reauthentication and recovery loading states
          are handled by the server session and shown through the real auth flow.
        </p>
        <p className="text-subtle-foreground">
          Current {isApiMode ? "session" : "mock session"}:{" "}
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
