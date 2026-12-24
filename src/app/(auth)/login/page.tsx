import { Suspense } from "react";

import { LoginScreen } from "@/features/auth/components/login-screen";

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center px-6">
          <p role="status" className="text-caption text-subtle-foreground">
            Loading sign-in...
          </p>
        </main>
      }
    >
      <LoginScreen />
    </Suspense>
  );
}
