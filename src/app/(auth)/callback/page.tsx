import { Suspense } from "react";

import { CallbackScreen } from "@/features/auth/components/callback-screen";

export default function CallbackPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center px-6">
          <p role="status" className="text-caption text-subtle-foreground">
            Loading callback status...
          </p>
        </main>
      }
    >
      <CallbackScreen />
    </Suspense>
  );
}
